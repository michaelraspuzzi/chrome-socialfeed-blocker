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

importScripts("shared.js");

// ---- Passes ----
// Typing a real reason on the breathe page buys one tab PASS_MINUTES on that one site.
// Passes live in storage.session ({ [tabId]: { site, until } }) so they survive worker restarts.
async function getPasses() {
  const { passes = {} } = await chrome.storage.session.get("passes");
  const now = Date.now();
  for (const id of Object.keys(passes)) if (passes[id].until <= now) delete passes[id];
  return passes;
}

async function passFor(tabId, site) {
  const p = (await getPasses())[tabId];
  return p && (!site || p.site === site) ? p : null;
}

async function grantPass(tabId, site, reason, url) {
  const { intentions = {} } = await chrome.storage.sync.get("intentions");
  const { passLog = [] } = await chrome.storage.local.get("passLog");
  const today = dayKey();
  const usedToday = passLog.filter(e => dayKey(new Date(e.at)) === today).map(e => e.reason);
  const check = checkReason(reason, usedToday);
  if (!check.ok) return { ok: false, problem: check.problem };

  const { usedMin, goal } = await getFeedToday();
  const cutoff = Date.now() - LOG_KEEP_DAYS * 864e5;
  passLog.push({
    at: Date.now(), site, url, reason: reason.trim().replace(/\s+/g, " "),
    intention: intentions[site]?.text || "", usedMinBefore: Math.round(usedMin), goal
  });
  await chrome.storage.local.set({ passLog: passLog.filter(e => e.at >= cutoff) });

  const passes = await getPasses();
  const until = Date.now() + PASS_MINUTES * 60e3;
  passes[tabId] = { site, until, reason: reason.trim().replace(/\s+/g, " ") };
  await chrome.storage.session.set({ passes });
  chrome.alarms.create("pass-" + tabId, { when: until });
  await syncRules();
  return { ok: true, until };
}

// ---- Timed feed sites ----
// One free session per site: every tab on x.com shares the same countdown, so opening a new tab
// doesn't reset it. Sessions live in storage.session as { [site]: { until } }.
async function handleFeed(tabId, url, tab) {
  const { feedSites, allowGroup } = await getSettings();
  const site = matchSite(url, feedSites);
  if (!site || (await passFor(tabId, site)) || (await isAllowedTab(tab, allowGroup))) return;

  const now = Date.now();
  const { freeSessions = {} } = await chrome.storage.session.get("freeSessions");
  const s = freeSessions[site];
  let until;
  if (s && s.until > now) {
    until = s.until; // join the session already running in another tab
  } else {
    const resting = s && now < s.until + FEED_REST_MINUTES * 60e3;
    const { usedMin, goal } = await getFeedToday();
    if (resting || usedMin >= goal) {
      chrome.tabs.update(tabId, { url: blockedUrl(site, url, !!resting) });
      return;
    }
    until = now + PASS_MINUTES * 60e3;
    freeSessions[site] = { until };
    await chrome.storage.session.set({ freeSessions });
  }

  const passes = await getPasses();
  passes[tabId] = { site, until, free: true };
  await chrome.storage.session.set({ passes });
  chrome.alarms.create("pass-" + tabId, { when: until });
  showBanner(tabId); // may be too early on a loading page; the "complete" event shows it again
}

// Tabs whose pass just ended. The banner's last report (sent as the page goes away) arrives a
// moment after, so ticks from these tabs still count toward today for a short while.
const recentlyEnded = new Map();

async function endPass(tabId) {
  const passes = await getPasses();
  const p = passes[tabId];
  if (p) recentlyEnded.set(tabId, Date.now());
  delete passes[tabId];
  await chrome.storage.session.set({ passes });
  chrome.alarms.clear("pass-" + tabId);
  await syncRules();
  return p;
}

chrome.alarms.onAlarm.addListener(async alarm => {
  if (!alarm.name.startsWith("pass-")) return;
  const tabId = Number(alarm.name.slice(5));
  const { passes = {} } = await chrome.storage.session.get("passes");
  const p = passes[tabId];
  await endPass(tabId);
  if (!p) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    const { allowGroup } = await getSettings();
    if (matchSite(tab.url, [p.site]) && !(await isAllowedTab(tab, allowGroup))) {
      chrome.tabs.update(tabId, { url: blockedUrl(p.site, tab.url, true) });
    }
  } catch {} // tab is gone
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabId = sender.tab?.id;
  if (msg.type === "pass" && tabId != null) {
    grantPass(tabId, msg.site, msg.reason, msg.url).then(reply);
    return true;
  }
  if (msg.type === "passInfo" && tabId != null) {
    (async () => {
      const p = await passFor(tabId);
      if (!p) return reply(null);
      // The line under the timer: the reason you typed, else your intention for the site.
      const { intentions = {} } = await chrome.storage.sync.get("intentions");
      const note = p.reason || intentions[p.site]?.text || "";
      reply({ ...p, note, total: PASS_MINUTES * 60e3, ...(await getFeedToday()) });
    })();
    return true;
  }
  if (msg.type === "tick" && tabId != null) {
    // The banner reports seconds the page was actually visible. Only count tabs on a live pass.
    (async () => {
      const ended = recentlyEnded.get(tabId);
      if (!(await passFor(tabId)) && !(ended && Date.now() - ended < 60e3)) return reply(null);
      const secs = Math.min(Math.max(0, msg.secs | 0), 30);
      const { feedSeconds = {} } = await chrome.storage.local.get("feedSeconds");
      const today = dayKey();
      feedSeconds[today] = (feedSeconds[today] || 0) + secs;
      for (const day of Object.keys(feedSeconds)) if (day < dayKey(new Date(Date.now() - LOG_KEEP_DAYS * 864e5))) delete feedSeconds[day];
      await chrome.storage.local.set({ feedSeconds });
      reply(await getFeedToday());
    })();
    return true;
  }
});

// Show the timer banner on every page load in a tab that has a pass.
async function showBanner(tabId) {
  try { await chrome.scripting.executeScript({ target: { tabId }, files: ["banner.js"] }); } catch {}
}


async function getSettings() {
  const { sites = [], redirect = "", allowGroup = DEFAULT_ALLOW_GROUP, feedSites = DEFAULT_FEED_SITES } =
    await chrome.storage.sync.get(["sites", "redirect", "allowGroup", "feedSites"]);
  // A blocked site is fully blocked, so it never also counts as a timed feed site.
  return { sites, redirect, allowGroup: allowGroup.trim().toLowerCase(), feedSites: feedSites.filter(s => !sites.includes(s)) };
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
  const excludedTabIds = [...new Set([...tabs.filter(t => groupIds.has(t.groupId)).map(t => t.id), ...passTabIds])];

  // Always land on the breathing screen first; it forwards to the redirect (if any).
  // \0 is the full original URL, stashed in the hash.
  const addRules = sites.map((site, i) => ({
    id: i + 1,
    priority: 1,
    action: { type: "redirect", redirect: { regexSubstitution: blockedUrl(site, "\\0") } },
    // requestDomains matches the domain and all its subdomains
    condition: {
      requestDomains: [site],
      regexFilter: "^.+$",
      resourceTypes: ["main_frame"],
      ...(excludedTabIds.length && { excludedTabIds })
    }
  }));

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
  if (!sites.length) return;
  const groupIds = await allowedGroupIds(allowGroup);
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (groupIds.has(tab.groupId)) continue;
    const site = tab.url && matchSite(tab.url, sites);
    if (site && !(await passFor(tab.id, site))) chrome.tabs.update(tab.id, { url: blockedUrl(site, tab.url) });
  }
}

async function refresh() {
  await syncRules();
  await sweepTabs();
  // Start timers on feed tabs that were already open.
  for (const tab of await chrome.tabs.query({})) if (tab.url) await handleFeed(tab.id, tab.url, tab);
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

chrome.runtime.onInstalled.addListener(refresh);
chrome.runtime.onStartup.addListener(refresh);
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
  const { freeSessions = {} } = await chrome.storage.session.get("freeSessions");
  for (const site of sites) delete freeSessions[site];
  await chrome.storage.session.set({ freeSessions });
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.groupId !== undefined) {
    // Rules first, so sending the tab back below doesn't get caught by the redirect rule.
    await syncRules();
    const { sites, allowGroup } = await getSettings();
    if (await isAllowedTab(tab, allowGroup)) {
      const url = originalUrl(tab.url);
      if (url) chrome.tabs.update(tabId, { url });
    } else {
      // Dragged out of an allowed group while on a blocked site.
      const site = tab.url && matchSite(tab.url, sites);
      if (site) chrome.tabs.update(tabId, { url: blockedUrl(site, tab.url) });
    }
  }

  if (changeInfo.status === "complete" && tab.url) {
    const p = await passFor(tabId);
    if (p && matchSite(tab.url, [p.site])) showBanner(tabId);
  }

  if (!changeInfo.url) return;
  const { sites, allowGroup } = await getSettings();
  const site = matchSite(changeInfo.url, sites);
  // A pass covers its own site only, so a pass on x.com doesn't open youtube.com in that tab.
  if (site && !(await passFor(tabId, site)) && !(await isAllowedTab(tab, allowGroup))) {
    chrome.tabs.update(tabId, { url: blockedUrl(site, changeInfo.url) });
  } else if (!site) {
    handleFeed(tabId, changeInfo.url, tab);
  }
});

chrome.tabs.onRemoved.addListener(async tabId => {
  if (await passFor(tabId)) await endPass(tabId);
  else syncRules();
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
    if (url) chrome.tabs.update(tab.id, { url });
  }
});
