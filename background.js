// Two layers of blocking:
// 1. declarativeNetRequest rules catch normal page loads before they hit the network.
// 2. A tab watcher catches what those rules can't see: pages served from a site's own
//    service worker cache (x.com does this), in-app navigation in single-page apps,
//    and tabs that were already open when a site got blocked.
//
// Tabs in a tab group whose title contains the "allowGroup" setting (default "Claude",
// the group Claude for Chrome keeps its tabs in), or did when the group was made, are let
// through by both layers.

const DEFAULT_ALLOW_GROUP = "Claude";

importScripts("words.js", "shared.js");

// ---- Timers ----
// Every timer runs only while its page is on screen: the banner in the tab reports the seconds
// the page was visible and focused, and the worker takes them off. A tab in the background, a
// minimized window or another app in front uses no time.
//
//   pass  A typed reason on the breathe page: PASS_MINUTES for that one tab. passes[tabId]
//   feed  The free countdown on a feed site's scroll pages (see FEED_PATHS), shared by every tab
//         on that site. When it runs out, the site's feed pages rest FEED_REST_MINUTES, and they
//         stay shut once you're past the daily goal. freeSessions[site]
//   write Any page on a write-only site (see WRITE_ONLY_SITES): the writer covers it, nothing
//         counts down, and the time is logged as work.
//   work  Any other page on a feed site: a WORK_MINUTES timer that never blocks. At 0:00 the
//         widget asks what you're doing and counts overtime. workSessions[site]
//
// All live in storage.session, so they survive worker restarts and clear with the browser.
// A feed or work timer left alone for FEED_REST_MINUTES starts fresh next time.

const REST_MS = FEED_REST_MINUTES * 60e3;

// Send a tab somewhere. It may have closed since we looked, which is fine.
const goTo = (tabId, props) => chrome.tabs.update(tabId, props).catch(() => {});
const PASS_MS = PASS_MINUTES * 60e3;
const WORK_MS = WORK_MINUTES * 60e3;

async function getPasses() {
  const { passes = {} } = await chrome.storage.session.get("passes");
  const now = Date.now();
  for (const id of Object.keys(passes)) {
    const p = passes[id];
    if (!(p.left > 0) || now - (p.lastAt || 0) > REST_MS) delete passes[id];
  }
  return passes;
}

async function passFor(tabId, site) {
  const p = (await getPasses())[tabId];
  return p && (!site || p.site === site) ? p : null;
}

// One rung of the ladder (see LADDER in shared.js) buys this tab PASS_MINUTES on the site.
// `gate` is the rung the page showed; it has to be today's next one.
async function grantPass(tabId, site, text, url, gate) {
  const { intentions = {} } = await chrome.storage.sync.get("intentions");
  const { passLog = [] } = await chrome.storage.local.get("passLog");
  const expected = nextGate(passLog);
  if (gate !== expected) return { ok: false, problem: "Reload this page and try again", gate: expected };

  let clean;
  if (gate === "breath") {
    clean = `${BREATHS_NEEDED} slow breaths` + (text === "space" ? " (space bar)" : " (mic)");
  } else {
    const check = checkReason(String(text || ""), typedToday(passLog));
    if (!check.ok) return { ok: false, problem: check.problem };
    clean = text.trim().replace(/\s+/g, " ");
    if (gate === "goal") await chrome.storage.local.set({ goalToday: { day: dayKey(), text: clean } });
  }

  const { usedMin, goal } = await getFeedToday();
  const cutoff = Date.now() - LOG_KEEP_DAYS * 864e5;
  passLog.push({ at: Date.now(), kind: gate, site, url, reason: clean, intention: intentions[site]?.text || "", usedMinBefore: Math.round(usedMin), goal });
  await chrome.storage.local.set({ passLog: passLog.filter(e => e.at >= cutoff) });

  const passes = await getPasses();
  passes[tabId] = { site, left: PASS_MS, total: PASS_MS, lastAt: Date.now(), reason: clean };
  await chrome.storage.session.set({ passes });
  await syncRules();
  return { ok: true };
}

async function endPass(tabId) {
  const passes = await getPasses();
  const p = passes[tabId];
  delete passes[tabId];
  await chrome.storage.session.set({ passes });
  await syncRules();
  return p;
}

// The shared feed countdown for a site. Returns { s } when it's running, { blocked, resting }
// when the site is resting or past the daily goal, or {} when nothing runs and start is false.
async function feedSession(site, start) {
  const now = Date.now();
  const { freeSessions = {} } = await chrome.storage.session.get("freeSessions");
  let s = freeSessions[site];
  if (s && s.left > 0 && now - s.lastAt > REST_MS) s = null;
  if (s && s.left > 0) return { s, all: freeSessions };
  const resting = !!(s && s.endedAt && now < s.endedAt + REST_MS);
  const { usedMin, goal } = await getFeedToday();
  if (resting || usedMin >= goal) return { blocked: true, resting };
  if (!start) return {};
  s = freeSessions[site] = { left: PASS_MS, total: PASS_MS, lastAt: now };
  await chrome.storage.session.set({ freeSessions });
  return { s, all: freeSessions };
}

function freshWork(w, now) {
  return w && now - w.lastAt <= REST_MS ? w : { left: WORK_MS, total: WORK_MS, lastAt: now, note: "" };
}

// ---- Meeting mode ----
// While you're in a Google Meet or Zoom call in a browser tab, nothing is blocked or timed: blocked
// and feed sites open straight away (to share your screen, look something up) and their time is
// logged as work. Leaving the call puts every block back.
const MEET_RE = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/;
const ZOOM_RE = /^https:\/\/([\w-]+\.)?zoom\.us\/(wc|j|s)\//;

// Runs inside the call tab. The leave button only exists once you've joined, so a tab sitting on
// the join screen doesn't count.
function inCallProbe() {
  return !!document.querySelector('[aria-label*="Leave call" i], [aria-label="Leave" i], [aria-label*="Leave meeting" i], .footer__leave-btn');
}

async function findCall() {
  const tabs = await chrome.tabs.query({ url: ["https://meet.google.com/*", "https://*.zoom.us/*", "https://zoom.us/*"] });
  for (const tab of tabs) {
    if (tab.discarded || !(MEET_RE.test(tab.url) || ZOOM_RE.test(tab.url))) continue;
    try {
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: inCallProbe });
      if (result) return { tabId: tab.id, app: /zoom\.us/.test(tab.url) ? "Zoom" : "Google Meet" };
    } catch {}
  }
  return null;
}

async function getMeeting() {
  const { meeting = null } = await chrome.storage.session.get("meeting");
  return meeting;
}

// Look for a call now. When one starts or ends, rebuild the blocks and log it.
let lastCallCheck = 0, callCheck = null;
function checkMeeting(force) {
  if (!force && Date.now() - lastCallCheck < 5000 && callCheck) return callCheck;
  lastCallCheck = Date.now();
  callCheck = (async () => {
    const was = await getMeeting();
    const call = await findCall();
    if (!!was === !!call) return was;
    const meeting = call ? { ...call, since: Date.now() } : null;
    await chrome.storage.session.set({ meeting });
    const { passLog = [] } = await chrome.storage.local.get("passLog");
    if (meeting) passLog.push({ at: Date.now(), kind: "meeting", site: meeting.app, url: "", reason: `On a ${meeting.app} call: sites open` });
    else passLog.push({ at: Date.now(), kind: "meeting", site: was.app, url: "", reason: `Call ended after ${formatMinutes((Date.now() - was.since) / 60e3)}: blocks back on` });
    await chrome.storage.local.set({ passLog });
    await refresh();
    return meeting;
  })();
  return callCheck;
}

chrome.alarms.onAlarm.addListener(a => { if (a.name === "meeting") checkMeeting(true); });
const watchCalls = () => chrome.alarms.create("meeting", { periodInMinutes: 0.5 });

// What a tab on this url is timing: { mode: "pass" | "feed" | "work" | "write" | "meeting", site }, or null.
async function modeFor(tabId, url) {
  const { sites, feedSites } = await getSettings();
  if (await getMeeting()) {
    const site = matchSite(url, sites) || matchSite(url, feedSites);
    return site ? { mode: "meeting", site } : null;
  }
  const blocked = matchSite(url, sites);
  if (blocked) return (await passFor(tabId, blocked)) ? { mode: "pass", site: blocked } : null;
  const site = matchSite(url, feedSites);
  if (!site) return null;
  if (isWritePage(site)) return { mode: "write", site };
  if (!isFeedPage(site, url)) return { mode: "work", site };
  return { mode: (await passFor(tabId, site)) ? "pass" : "feed", site };
}

// Run on every navigation (including in-page ones on single-page apps like LinkedIn): send the
// tab to the breathe page if it shouldn't be here, otherwise put the widget on it.
async function checkTab(tabId, url, tab) {
  const { sites, feedSites, allowGroup } = await getSettings();
  if (await isAllowedTab(tab, allowGroup)) return;
  if (MEET_RE.test(url) || ZOOM_RE.test(url)) checkMeeting(true);
  if (await getMeeting()) {
    if (matchSite(url, sites) || matchSite(url, feedSites)) showBanner(tabId);
    return;
  }
  const blocked = matchSite(url, sites);
  if (blocked) {
    if (await passFor(tabId, blocked)) showBanner(tabId);
    else goTo(tabId, { url: blockedUrl(blocked, url) });
    return;
  }
  const site = matchSite(url, feedSites);
  if (!site) return;
  if (isWritePage(site)) {
    showWriter(tabId);
    return void showBanner(tabId);
  }
  if (isFeedPage(site, url) && !(await passFor(tabId, site))) {
    const f = await feedSession(site, false);
    if (f.blocked) return void goTo(tabId, { url: blockedUrl(site, url, f.resting) });
  }
  showBanner(tabId);
}

// The feed countdown ran out: every tab on the site's feed pages goes to the breathe page.
// Tabs on its work pages stay where they are.
async function closeFeed(site, ended) {
  const { allowGroup } = await getSettings();
  for (const tab of await chrome.tabs.query({})) {
    if (!tab.url || !matchSite(tab.url, [site]) || !isFeedPage(site, tab.url)) continue;
    if ((await passFor(tab.id, site)) || (await isAllowedTab(tab, allowGroup))) continue;
    goTo(tab.id, { url: blockedUrl(site, tab.url, ended) });
  }
}

async function addFeedSeconds(secs) {
  const { feedSeconds = {} } = await chrome.storage.local.get("feedSeconds");
  const today = dayKey(), cutoff = dayKey(new Date(Date.now() - LOG_KEEP_DAYS * 864e5));
  feedSeconds[today] = (feedSeconds[today] || 0) + secs;
  for (const day of Object.keys(feedSeconds)) if (day < cutoff) delete feedSeconds[day];
  await chrome.storage.local.set({ feedSeconds });
}

// Work time per day and site, and the pages it went to, for the log.
async function logWork(site, url, title, secs) {
  const { workSeconds = {}, workPages = {} } = await chrome.storage.local.get(["workSeconds", "workPages"]);
  const today = dayKey(), cutoff = dayKey(new Date(Date.now() - LOG_KEEP_DAYS * 864e5));
  const day = workSeconds[today] ||= {};
  day[site] = (day[site] || 0) + secs;
  let path = "/";
  try { path = new URL(url).pathname.replace(/\/+$/, "") || "/"; } catch {}
  const pages = (workPages[today] ||= {})[site] ||= {};
  const page = pages[path] ||= { title: "", secs: 0 };
  page.secs += secs;
  if (title) page.title = title.replace(/^\(\d+\+?\)\s*/, "").slice(0, 160);
  for (const d of Object.keys(workSeconds)) if (d < cutoff) delete workSeconds[d];
  for (const d of Object.keys(workPages)) if (d < cutoff) delete workPages[d];
  await chrome.storage.local.set({ workSeconds, workPages });
}

// Take `secs` visible seconds off whatever this tab is timing, then return what the widget shows.
// secs = 0 just reads (and starts the feed countdown if none is running).
async function tick(tabId, url, title, secs) {
  const m = await modeFor(tabId, url);
  if (!m) return null;
  const now = Date.now(), ms = secs * 1000;

  if (m.mode === "meeting" || m.mode === "write") {
    if (secs) await logWork(m.site, url, title, secs);
  } else if (m.mode === "work") {
    const { workSessions = {} } = await chrome.storage.session.get("workSessions");
    const w = workSessions[m.site] = freshWork(workSessions[m.site], now);
    w.left -= ms;
    w.lastAt = now;
    await chrome.storage.session.set({ workSessions });
    if (secs) await logWork(m.site, url, title, secs);
  } else {
    if (secs) await addFeedSeconds(secs);
    if (m.mode === "pass") {
      const passes = await getPasses();
      const p = passes[tabId];
      // The pass ended (tab closed, site blocked) between reading the mode and now.
      if (!p) return view(tabId, url);
      p.left -= ms;
      p.lastAt = now;
      await chrome.storage.session.set({ passes });
      if (p.left <= 0) await passEnded(tabId, p);
    } else {
      const f = await feedSession(m.site, true);
      if (f.blocked) {
        await closeFeed(m.site, f.resting);
      } else {
        f.s.left -= ms;
        f.s.lastAt = now;
        if (f.s.left <= 0) f.s.endedAt = now;
        await chrome.storage.session.set({ freeSessions: f.all });
        if (f.s.left <= 0) await closeFeed(m.site, true);
      }
    }
  }
  return view(tabId, url);
}

async function passEnded(tabId, p) {
  await endPass(tabId);
  try {
    const tab = await chrome.tabs.get(tabId);
    const { sites, allowGroup } = await getSettings();
    if (!matchSite(tab.url, [p.site]) || (await isAllowedTab(tab, allowGroup))) return;
    // On a blocked site the time's simply up. On a feed site the normal feed rules take over.
    if (sites.includes(p.site)) goTo(tabId, { url: blockedUrl(p.site, tab.url, true) });
    else if (isFeedPage(p.site, tab.url)) {
      const f = await feedSession(p.site, false);
      if (f.blocked) goTo(tabId, { url: blockedUrl(p.site, tab.url, true) });
    }
  } catch {} // tab is gone
}

async function view(tabId, url) {
  const m = await modeFor(tabId, url);
  if (!m) return null;
  const { intentions = {} } = await chrome.storage.sync.get("intentions");
  const intention = intentions[m.site]?.text || "";
  const base = { ...m, ...(await getFeedToday()) };

  if (m.mode === "meeting") {
    const { workSeconds = {} } = await chrome.storage.local.get("workSeconds");
    const meeting = await getMeeting();
    return { ...base, left: 1, total: 1, note: `open while you're on ${meeting?.app || "a call"}`, workMin: (workSeconds[dayKey()]?.[m.site] || 0) / 60 };
  }

  if (m.mode === "write") {
    const { workSeconds = {} } = await chrome.storage.local.get("workSeconds");
    return { ...base, left: 1, total: 1, note: "", workMin: (workSeconds[dayKey()]?.[m.site] || 0) / 60 };
  }

  if (m.mode === "work") {
    const { workSessions = {} } = await chrome.storage.session.get("workSessions");
    const { workSeconds = {} } = await chrome.storage.local.get("workSeconds");
    const w = freshWork(workSessions[m.site], Date.now());
    return { ...base, left: w.left, total: w.total, note: w.note, workMin: (workSeconds[dayKey()]?.[m.site] || 0) / 60 };
  }
  if (m.mode === "pass") {
    const p = await passFor(tabId, m.site);
    return p && { ...base, left: p.left, total: p.total, note: p.reason || intention };
  }
  const { freeSessions = {} } = await chrome.storage.session.get("freeSessions");
  const s = freeSessions[m.site];
  return s && s.left > 0 ? { ...base, left: s.left, total: s.total, note: intention } : null;
}

// Answering "what are you doing here?" when the work timer hits 0:00 starts a fresh one.
async function workNote(tabId, site, url, note) {
  const clean = String(note || "").trim().replace(/\s+/g, " ");
  if (clean.split(" ").filter(w => w.length > 1).length < 3) return { ok: false, problem: "a few more words" };
  const now = Date.now();
  const { workSessions = {} } = await chrome.storage.session.get("workSessions");
  const before = workSessions[site];
  workSessions[site] = { left: WORK_MS, total: WORK_MS, lastAt: now, note: clean };
  await chrome.storage.session.set({ workSessions });

  const { workLog = [] } = await chrome.storage.local.get("workLog");
  workLog.push({ at: now, site, url, note: clean, overMin: before ? Math.max(0, Math.round(-before.left / 60e3)) : 0 });
  const cutoff = now - LOG_KEEP_DAYS * 864e5;
  await chrome.storage.local.set({ workLog: workLog.filter(e => e.at >= cutoff) });
  return { ok: true, view: await view(tabId, url) };
}

// Ticks from several tabs can land at once; run them one at a time so none overwrite another.
let timerQueue = Promise.resolve();
function queued(fn) {
  const p = timerQueue.then(fn);
  timerQueue = p.catch(e => console.error("timer", e));
  return p;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabId = sender.tab?.id;
  if (tabId == null) return;
  if (msg.type === "pass") {
    queued(() => grantPass(tabId, msg.site, msg.reason, msg.url, msg.gate)).then(reply, () => reply({ ok: false, problem: "try again" }));
    return true;
  }
  // The breathe page asks which rung is next, and whether you're on a call (then it just opens).
  if (msg.type === "gate") {
    (async () => {
      const meeting = await checkMeeting(true);
      const { passLog = [] } = await chrome.storage.local.get("passLog");
      return { gate: nextGate(passLog), step: todaysEntries(passLog).filter(isGate).length % LADDER.length, meeting, used: typedToday(passLog) };
    })().then(reply, () => reply(null));
    return true;
  }
  if (msg.type === "timer") {
    const secs = Math.min(Math.max(0, msg.secs | 0), 30);
    queued(() => tick(tabId, msg.url || sender.tab.url, msg.title || "", secs)).then(reply, () => reply(null));
    return true;
  }
  // The writer asks whether to cover this page.
  if (msg.type === "writer") {
    modeFor(tabId, msg.url || sender.tab.url).then(m => reply({ show: m?.mode === "write" }), () => reply({ show: false }));
    return true;
  }
  if (msg.type === "workNote") {
    queued(() => workNote(tabId, msg.site, msg.url, msg.note)).then(reply, () => reply({ ok: false, problem: "try again" }));
    return true;
  }
});

// Put the widget on the page. banner.js skips itself if it's already there.
async function showBanner(tabId) {
  try { await chrome.scripting.executeScript({ target: { tabId }, files: ["banner.js"] }); } catch {}
}

// The writer covers a write-only site's feed pages. writer.js re-checks itself if it's already there.
async function showWriter(tabId) {
  try { await chrome.scripting.executeScript({ target: { tabId }, files: ["writer.js"] }); } catch {}
}

async function getSettings() {
  const { sites: stored = [], redirect = "", allowGroup = DEFAULT_ALLOW_GROUP, feedSites = DEFAULT_FEED_SITES } =
    await chrome.storage.sync.get(["sites", "redirect", "allowGroup", "feedSites"]);
  const sites = [...new Set([...stored, ...SYSTEM_BLOCKED])];
  // A blocked site is fully blocked, so it never also counts as a timed feed site.
  // A write-only site is never blocked: it always opens the writer.
  sites = sites.filter(s => !WRITE_ONLY_SITES.includes(s));
  return { sites, redirect, allowGroup: allowGroup.trim().toLowerCase(), feedSites: allFeedSites(feedSites, sites) };
}

// Returns the blocked site that matches url (e.g. "youtube.com" for m.youtube.com), or null.
function matchSite(url, sites) {
  let host;
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    host = u.hostname.toLowerCase();
  } catch {
    return null;
  }
  return sites.find(site => host === site || host.endsWith("." + site)) || null;
}

// The breathe page reads ?from= to know where you were headed and to count the block.
// The original URL rides along in the #hash so an allowed tab can be sent back to it.
// A pass running out lands on ?ended= instead, which isn't counted as a new block.
const blockedPath = (site, url = "", ended = false) =>
  "/blocked.html?" + (ended ? "ended=" : "from=") + encodeURIComponent(site) + (url ? "#" + url : "");
const blockedUrl = (site, url, ended) => chrome.runtime.getURL(blockedPath(site, url, ended));

// Claude for Chrome creates its group as "Claude" / "Claude (MCP)", then renames it to the
// task ("⌛ Google Meet videos to YouTube"). So a group counts as allowed if its title matches
// now OR matched at any point since it was created. Those ids live in storage.session, which
// outlives service-worker restarts and is cleared with the browser (when group ids reset too).
const titleMatches = (group, allowGroup) =>
  !!allowGroup && (group.title || "").toLowerCase().includes(allowGroup);

async function rememberedGroupIds() {
  const { allowedGroups = [] } = await chrome.storage.session.get("allowedGroups");
  return new Set(allowedGroups);
}

async function rememberGroup(group, allowGroup) {
  if (!titleMatches(group, allowGroup)) return false;
  const ids = await rememberedGroupIds();
  if (!ids.has(group.id)) await chrome.storage.session.set({ allowedGroups: [...ids, group.id] });
  return true;
}

async function forgetGroup(groupId) {
  const ids = await rememberedGroupIds();
  if (ids.delete(groupId)) await chrome.storage.session.set({ allowedGroups: [...ids] });
}

// Groups whose title contains allowGroup (case-insensitive), now or earlier. Empty setting = none.
async function allowedGroupIds(allowGroup) {
  if (!allowGroup) return new Set();
  const groups = await chrome.tabGroups.query({});
  const remembered = await rememberedGroupIds();
  return new Set(groups.filter(g => titleMatches(g, allowGroup) || remembered.has(g.id)).map(g => g.id));
}

async function isAllowedTab(tab, allowGroup) {
  if (!allowGroup || tab.groupId == null || tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) return false;
  try {
    const group = await chrome.tabGroups.get(tab.groupId);
    return titleMatches(group, allowGroup) || (await rememberedGroupIds()).has(group.id);
  } catch {
    return false;
  }
}

// Session rules (unlike dynamic ones) can skip specific tabs, so they're rebuilt whenever a
// tab joins or leaves an allowed group. Calls are chained so two rebuilds never overlap.
let rulesQueue = Promise.resolve();
function syncRules() {
  rulesQueue = rulesQueue.then(rebuildRules).catch(e => console.error("syncRules", e));
  return rulesQueue;
}

async function rebuildRules() {
  const { sites, allowGroup } = await getSettings();
  for (const g of await chrome.tabGroups.query({})) await rememberGroup(g, allowGroup);
  const groupIds = await allowedGroupIds(allowGroup);
  const tabs = groupIds.size ? await chrome.tabs.query({}) : [];
  const passTabIds = Object.keys(await getPasses()).map(Number);
  const onCall = !!(await getMeeting());
  const excludedTabIds = [...new Set([...tabs.filter(t => groupIds.has(t.groupId)).map(t => t.id), ...passTabIds])];

  // Always land on the breathing screen first; it forwards to the redirect (if any).
  // \0 is the full original URL, stashed in the hash.
  // On a call nothing is blocked, so there are no rules at all.
  // System-blocked sites (SYSTEM_BLOCKED) can't load anyway, so they keep their rule on a call
  // and in every tab: the breathe page beats a "site can't be reached" error.
  const ruled = onCall ? SYSTEM_BLOCKED : sites;
  const addRules = ruled.map((site, i) => {
    const always = SYSTEM_BLOCKED.includes(site);
    return {
      id: i + 1,
      priority: 1,
      action: { type: "redirect", redirect: { regexSubstitution: blockedUrl(site, "\\0") } },
      // requestDomains matches the domain and all its subdomains
      condition: {
        requestDomains: [site],
        regexFilter: "^.+$",
        resourceTypes: ["main_frame"],
        ...(!always && excludedTabIds.length && { excludedTabIds })
      }
    };
  });

  // Versions before 1.0.5 used dynamic rules, which can't exclude tabs. Clear them out.
  const dynamic = await chrome.declarativeNetRequest.getDynamicRules();
  if (dynamic.length) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: dynamic.map(r => r.id) });
  }

  const existing = await chrome.declarativeNetRequest.getSessionRules();
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: existing.map(r => r.id),
    addRules
  });
}

// Send every open tab that's on a blocked site to the breathing screen.
async function sweepTabs() {
  const { sites, allowGroup } = await getSettings();
  if (!sites.length || (await getMeeting())) return;
  const groupIds = await allowedGroupIds(allowGroup);
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (groupIds.has(tab.groupId)) continue;
    const site = tab.url && matchSite(tab.url, sites);
    if (site && !(await passFor(tab.id, site))) goTo(tab.id, { url: blockedUrl(site, tab.url) });
  }
}

async function refresh() {
  await syncRules();
  await sweepTabs();
  // Put the widget on feed tabs that were already open.
  for (const tab of await chrome.tabs.query({})) if (tab.url) await checkTab(tab.id, tab.url, tab);
}

// A tab can hit a blocked site a moment before Claude for Chrome moves it into its group.
// When a breathe-screen tab joins an allowed group, send it on to where it was headed.
function originalUrl(tabUrl) {
  if (!tabUrl || !tabUrl.startsWith(chrome.runtime.getURL("/blocked.html"))) return null;
  const hash = tabUrl.indexOf("#");
  if (hash < 0) return null;
  const url = tabUrl.slice(hash + 1);
  return /^https?:\/\//.test(url) ? url : null;
}

chrome.runtime.onInstalled.addListener(() => { watchCalls(); refresh(); checkMeeting(true); });
chrome.runtime.onStartup.addListener(() => { watchCalls(); refresh(); checkMeeting(true); });
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "sync") return;
  // Blocking a site you're on mid-timer: end every pass on it so the block takes over now.
  if (changes.sites) {
    const before = changes.sites.oldValue || [];
    const added = (changes.sites.newValue || []).filter(s => !before.includes(s));
    if (added.length) await endPassesFor(added);
  }
  refresh();
});

async function endPassesFor(sites) {
  for (const [id, p] of Object.entries(await getPasses())) {
    if (sites.includes(p.site)) await endPass(Number(id));
  }
  const { freeSessions = {}, workSessions = {} } = await chrome.storage.session.get(["freeSessions", "workSessions"]);
  for (const site of sites) { delete freeSessions[site]; delete workSessions[site]; }
  await chrome.storage.session.set({ freeSessions, workSessions });
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.groupId !== undefined) {
    // Rules first, so sending the tab back below doesn't get caught by the redirect rule.
    await syncRules();
    const { sites, allowGroup } = await getSettings();
    if (await isAllowedTab(tab, allowGroup)) {
      const url = originalUrl(tab.url);
      if (url) goTo(tabId, { url });
    } else {
      // Dragged out of an allowed group while on a blocked site.
      const site = tab.url && matchSite(tab.url, sites);
      if (site) goTo(tabId, { url: blockedUrl(site, tab.url) });
    }
  }

  // changeInfo.url also fires for in-page navigation (LinkedIn going from an event to the feed).
  // A pass covers its own site only, so a pass on x.com doesn't open youtube.com in that tab.
  const url = changeInfo.url || (changeInfo.status === "complete" && tab.url);
  if (url) checkTab(tabId, url, tab);
});

chrome.tabs.onRemoved.addListener(async tabId => {
  if ((await getMeeting())?.tabId === tabId) checkMeeting(true);
  queued(async () => {
    if (await passFor(tabId)) await endPass(tabId);
    else syncRules();
  });
});

chrome.tabGroups.onCreated.addListener(async group => {
  const { allowGroup } = await getSettings();
  if (await rememberGroup(group, allowGroup)) syncRules();
});
chrome.tabGroups.onRemoved.addListener(group => forgetGroup(group.id));

// Renaming a group can make it start matching. Once a group has matched it stays allowed
// (see rememberGroup), so Claude renaming its group to the task title doesn't re-block it.
chrome.tabGroups.onUpdated.addListener(async group => {
  const { allowGroup } = await getSettings();
  await rememberGroup(group, allowGroup);
  await syncRules();
  if (!(await allowedGroupIds(allowGroup)).has(group.id)) {
    sweepTabs();
    return;
  }
  const tabs = await chrome.tabs.query({ groupId: group.id });
  for (const tab of tabs) {
    const url = originalUrl(tab.url);
    if (url) goTo(tab.id, { url });
  }
});
