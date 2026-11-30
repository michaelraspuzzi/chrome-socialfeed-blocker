const $ = id => document.getElementById(id);
let currentTab = null;

// Turn "https://www.YouTube.com/watch?v=x" or "youtube.com" into "youtube.com"
function normalize(input) {
  let s = input.trim().toLowerCase();
  if (!s) return "";
  try {
    s = new URL(s.includes("://") ? s : "https://" + s).hostname;
  } catch {
    return "";
  }
  return s.replace(/^www\./, "");
}

async function getSites() {
  const { sites = [] } = await chrome.storage.sync.get("sites");
  return sites;
}

async function render() {
  const sites = await getSites();
  $("list").innerHTML = "";
  const { intentions = {} } = await chrome.storage.sync.get("intentions");
  for (const site of sites) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "site";
    name.textContent = site;
    const text = intentions[site]?.text;
    if (text) {
      const sub = document.createElement("small");
      sub.textContent = text;
      name.append(sub);
    }
    const del = document.createElement("button");
    del.className = "remove";
    del.title = "Unblock";
    del.setAttribute("aria-label", `Unblock ${site}`);
    del.onclick = () => removeSite(site);
    li.append(name, del);
    $("list").appendChild(li);
  }
  $("empty").hidden = sites.length > 0;

  // Feed sites that are also blocked are just blocked, so they're left out of this list.
  const { feedSites = DEFAULT_FEED_SITES } = await chrome.storage.sync.get("feedSites");
  $("feedList").innerHTML = "";
  for (const site of allFeedSites(feedSites, sites)) {
    const li = document.createElement("li");
    li.dataset.site = site;
    const name = document.createElement("span");
    name.textContent = site;
    const del = document.createElement("button");
    del.className = "remove grey";
    del.title = "Stop timing";
    del.setAttribute("aria-label", `Stop timing ${site}`);
    del.onclick = async () => {
      const { feedSites = DEFAULT_FEED_SITES } = await chrome.storage.sync.get("feedSites");
      await chrome.storage.sync.set({ feedSites: feedSites.filter(s => s !== site) });
      render();
    };
    if (isBuiltInFeed(site)) {
      // Built in: always timed. Only its scroll pages use the feed timer, so it can stay on.
      const lock = document.createElement("small");
      lock.className = "built-in";
      lock.textContent = "built in";
      lock.title = "Always timed. Only the feed pages count; events, messages and search use the work timer.";
      li.append(name, lock);
    } else {
      li.append(name, del);
    }
    $("feedList").appendChild(li);
  }

  const host = currentTab && normalize(currentTab.url || "");
  const btn = $("blockCurrent");
  const blockable = host && /^https?:/.test(currentTab.url);
  btn.disabled = !blockable || sites.includes(host);
  btn.textContent = !blockable ? "Can't block this page"
    : sites.includes(host) ? `${host} is blocked ✓`
    : `Block ${host}`;
}

// ---- The sheet: asks one question and resolves with the typed text, or null on cancel ----
function ask({ title, message, placeholder, okLabel, check }) {
  return new Promise(resolve => {
    $("sheetTitle").textContent = title;
    $("sheetMessage").textContent = message;
    $("sheetInput").placeholder = placeholder;
    $("sheetInput").value = "";
    $("sheetOk").textContent = okLabel;
    $("sheet").hidden = false;
    $("sheetInput").focus();

    const update = () => {
      const problem = check($("sheetInput").value);
      $("sheetOk").disabled = !!problem;
      $("sheetHint").textContent = $("sheetInput").value.trim() ? problem : "";
    };
    update();
    const done = value => {
      $("sheet").hidden = true;
      $("sheetInput").oninput = $("sheetInput").onkeydown = $("sheetForm").onsubmit = $("sheetCancel").onclick = null;
      resolve(value);
    };
    $("sheetInput").oninput = update;
    $("sheetInput").onkeydown = e => {
      if (e.key === "Escape") { e.preventDefault(); done(null); }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("sheetForm").requestSubmit(); }
    };
    $("sheetForm").onsubmit = e => {
      e.preventDefault();
      if (!$("sheetOk").disabled) done($("sheetInput").value.trim().replace(/\s+/g, " "));
    };
    $("sheetCancel").onclick = () => done(null);
  });
}

// An intention is short, but it has to say something: at least 3 words.
function checkIntention(text) {
  const words = text.trim().split(/\s+/).filter(w => /[a-z0-9]/i.test(w));
  return words.length >= 3 ? "" : `${3 - words.length} more word${words.length === 2 ? "" : "s"}`;
}

async function todaysReasons() {
  const { passLog = [] } = await chrome.storage.local.get("passLog");
  const today = dayKey();
  return { passLog, used: passLog.filter(e => dayKey(new Date(e.at)) === today).map(e => e.reason) };
}

async function addSite(raw) {
  const site = normalize(raw);
  if (!site) return flash("Enter a valid domain");
  const sites = await getSites();
  const { intentions = {} } = await chrome.storage.sync.get("intentions");

  const text = await ask({
    title: `Block ${site}`,
    message: "What's your intention? You'll see it when you reach for this site.",
    placeholder: "e.g. till my morning work is done",
    okLabel: "Block",
    check: checkIntention
  });
  if (text == null) return;

  intentions[site] = { text, at: Date.now() };
  // One write, so the background worker sees the site and its intention together.
  await chrome.storage.sync.set({
    sites: sites.includes(site) ? sites : [...sites, site].sort(),
    intentions
  });
  $("siteInput").value = "";
  render();
}

// Unblocking takes the same kind of reason as a pass, and it's logged with them.
async function removeSite(site) {
  const { intentions = {} } = await chrome.storage.sync.get("intentions");
  const { used } = await todaysReasons();
  const intention = intentions[site]?.text || "";

  const reason = await ask({
    title: `Unblock ${site}?`,
    message: intention ? `Your intention was: ${intention}. Why unblock it now?` : "Why unblock it now?",
    placeholder: "e.g. running the meetup's X account all week for the launch",
    okLabel: "Unblock",
    check: text => checkReason(text, used).problem
  });
  if (reason == null) return false;

  const { passLog } = await todaysReasons();
  passLog.push({ at: Date.now(), kind: "unblock", site, url: "", reason, intention });
  const cutoff = Date.now() - LOG_KEEP_DAYS * 864e5;
  await chrome.storage.local.set({ passLog: passLog.filter(e => e.at >= cutoff) });

  const sites = await getSites();
  delete intentions[site];
  await chrome.storage.sync.set({ sites: sites.filter(s => s !== site), intentions });
  render();
  flash(`${site} unblocked`);
  return true;
}

const MINUTES_PER_BLOCK = 10;

async function renderStats() {
  const { blockCount = 0 } = await chrome.storage.local.get("blockCount");
  $("blockCount").textContent = blockCount.toLocaleString();
  $("timeSaved").textContent = formatMinutes(blockCount * MINUTES_PER_BLOCK);
  const { usedMin, goal } = await getFeedToday();
  $("feedToday").textContent = `${Math.floor(usedMin)}/${goal}m`;
  const ratio = usedMin / goal;
  $("feedFill").style.width = Math.min(100, ratio * 100) + "%";
  $("feedFill").className = ratio >= 1 ? "over" : ratio >= .66 ? "near" : "";
  $("goalInput").value = goal;
}

$("feedForm").onsubmit = async e => {
  e.preventDefault();
  const site = normalize($("feedInput").value);
  if (!site) return flash("Enter a valid domain");
  const { feedSites = DEFAULT_FEED_SITES } = await chrome.storage.sync.get("feedSites");
  const already = allFeedSites(feedSites).includes(site);
  // Blocking wins over timing, so a blocked site has to come off the block list first.
  // That's the same unblock (with a reason) as the red button.
  const wasBlocked = (await getSites()).includes(site);
  if (wasBlocked && !(await removeSite(site))) return flash(`${site} is still blocked`);
  if (!already) await chrome.storage.sync.set({ feedSites: [...feedSites, site].sort() });
  $("feedInput").value = "";
  await render();
  // The list scrolls, so bring the site into view; otherwise it can land below the fold.
  const li = $("feedList").querySelector(`li[data-site="${CSS.escape(site)}"]`);
  if (li) {
    const ul = $("feedList");
    ul.scrollTop = li.offsetTop - ul.offsetTop - (ul.clientHeight - li.offsetHeight) / 2;
    li.classList.add("added");
  }
  flash(already && !wasBlocked ? `${site} is already on a timer` : `${site} is on a ${PASS_MINUTES}-min timer`);
};

$("goalForm").onsubmit = async e => {
  e.preventDefault();
  const n = Math.round(Number($("goalInput").value));
  if (!(n >= 1 && n <= 600)) return flash("Pick 1–600 minutes");
  await chrome.storage.sync.set({ dailyGoal: n });
  renderStats();
  flash(`Goal: ${n} min of feeds a day`);
};

let flashTimer;
function flash(msg) {
  $("status").textContent = msg;
  $("status").classList.add("show");
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => $("status").classList.remove("show"), 1800);
}

$("addForm").onsubmit = e => {
  e.preventDefault();
  addSite($("siteInput").value);
  $("siteInput").value = "";
};

// The background worker redirects the tab as soon as the site is saved.
$("blockCurrent").onclick = () => addSite(currentTab.url);

$("redirectForm").onsubmit = async e => {
  e.preventDefault();
  let url = $("redirectInput").value.trim();
  if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  if (url) {
    try { new URL(url); } catch { return flash("Invalid URL"); }
    const sites = await getSites();
    if (sites.includes(normalize(url))) return flash("Redirect target is blocked — that would loop");
  }
  $("redirectInput").value = url;
  await chrome.storage.sync.set({ redirect: url });
  flash(url ? "Redirect saved" : "Showing block page");
};

// Matches the default in background.js.
const DEFAULT_ALLOW_GROUP = "Claude";

$("allowGroupForm").onsubmit = async e => {
  e.preventDefault();
  const allowGroup = $("allowGroupInput").value.trim();
  await chrome.storage.sync.set({ allowGroup });
  flash(allowGroup ? `Letting through “${allowGroup}” tabs` : "Blocking every tab");
};

$("version").textContent = "v" + (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version);

(async () => {
  [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { redirect = "", allowGroup = DEFAULT_ALLOW_GROUP } = await chrome.storage.sync.get(["redirect", "allowGroup"]);
  $("redirectInput").value = redirect;
  $("allowGroupInput").value = allowGroup;
  render();
  renderStats();
})();
