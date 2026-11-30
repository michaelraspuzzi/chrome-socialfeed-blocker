const SAYINGS = [
  "create > consume",
  "be here now",
  "build, don't scroll",
  "one thing first",
  "small steps count",
  "progress over perfection",
  "focus is freedom",
  "make something today",
  "deep work wins",
  "stay curious",
  "choose your inputs",
  "do the hard thing",
  "rest is productive",
  "momentum beats motivation",
  "less noise, more signal",
  "attention is precious",
  "presence over pixels",
  "you've got this",
  "ship it",
  "go outside"
];

// One full breath (in + out) before forwarding. Matches --breath in blocked.css.
const BREATH_MS = 8000;
const HOLD_MS = BREATH_MS;

const KEEP_DAYS = 30;

// A fresh block arrives with ?from=site. Count it once, then swap the param for ?seen=
// so reloading, going back, or restoring the tab shows the same page without counting again.
async function tally() {
  const params = new URLSearchParams(location.search);
  const fresh = params.get("from");
  const site = fresh || params.get("seen") || params.get("ended");
  if (!site) return;

  const today = dayKey();
  const { blockCount = 0, daily = {} } = await chrome.storage.local.get(["blockCount", "daily"]);
  const counts = daily[today] || {};

  if (fresh) {
    counts[site] = (counts[site] || 0) + 1;
    daily[today] = counts;
    // Drop days older than KEEP_DAYS so storage doesn't grow forever.
    const cutoff = dayKey(new Date(Date.now() - KEEP_DAYS * 864e5));
    for (const day of Object.keys(daily)) if (day < cutoff) delete daily[day];
    await chrome.storage.local.set({ blockCount: blockCount + 1, daily });
    // Keep the #hash: it holds the original URL the background worker may send the tab back to.
    history.replaceState(null, "", "?seen=" + encodeURIComponent(site) + location.hash);
  }
}
tally();


// "in" while the flower blooms, "out" while it closes
const cue = document.getElementById("cue");
let inhaling = true;
setInterval(() => {
  cue.classList.add("fade");
  setTimeout(() => {
    inhaling = !inhaling;
    cue.textContent = inhaling ? "in" : "out";
    cue.classList.remove("fade");
  }, 300);
}, BREATH_MS / 2);

const params = new URLSearchParams(location.search);
const SITE = params.get("from") || params.get("seen") || params.get("ended") || "";
// Where the tab was headed, stashed in the #hash by the background worker.
const ORIGINAL = /^#https?:\/\//.test(location.hash) ? location.hash.slice(1) : SITE && "https://" + SITE;

// One line under "Breathe": time's up > your intention > a saying.
const line = document.getElementById("line");
(async () => {
  const { intentions = {}, feedSites = DEFAULT_FEED_SITES, sites = [] } =
    await chrome.storage.sync.get(["intentions", "feedSites", "sites"]);
  const intention = intentions[SITE]?.text;
  const { usedMin, goal } = await getFeedToday();
  if (params.get("ended")) {
    line.textContent = FEED_PATHS[SITE] && !sites.includes(SITE)
      ? `Your ${PASS_MINUTES} feed minutes on ${SITE} are up. Search and other pages still open.`
      : `Your ${PASS_MINUTES} minutes on ${SITE} are up`;
  } else if (feedSites.includes(SITE) && !sites.includes(SITE) && usedMin >= goal) {
    line.textContent = `That's your ${goal} min of feeds for today`;
  } else if (intention) {
    line.textContent = intention;
    line.classList.add("intention");
  } else {
    line.textContent = SAYINGS[Math.floor(Math.random() * SAYINGS.length)];
  }
})();

// ---- "I need it": a typed reason buys this tab PASS_MINUTES on this site ----
let redirectTimer = null;
const needIt = document.getElementById("needIt");
const form = document.getElementById("passForm");
const reason = document.getElementById("reason");
const hint = document.getElementById("hint");
const go = document.getElementById("go");
let usedToday = [];

if (!SITE) needIt.hidden = true;
reason.placeholder = `What do you need on ${SITE}?`;
let budgetText = "";
go.textContent = `Open for ${PASS_MINUTES} min`;

needIt.onclick = async () => {
  // Writing a reason means staying here, so stop any auto-redirect.
  clearTimeout(redirectTimer);
  document.getElementById("footer").hidden = true;
  needIt.hidden = true;
  form.hidden = false;
  reason.focus();

  const { passLog = [] } = await chrome.storage.local.get("passLog");
  const today = dayKey();
  usedToday = passLog.filter(e => dayKey(new Date(e.at)) === today).map(e => e.reason);

  const { usedMin, goal } = await getFeedToday();
  budgetText = usedMin < goal ? `${Math.floor(usedMin)} of ${goal} min used today` : `${formatMinutes(usedMin - goal)} over today's ${goal} min`;
  hint.classList.toggle("over", usedMin >= goal);
  update();
};

function update() {
  const { ok, problem } = checkReason(reason.value, usedToday);
  go.disabled = !ok;
  // Empty box: show today's feed time. Typing: say what's missing.
  hint.textContent = reason.value.trim() ? (ok ? "" : problem) : budgetText;
}
reason.oninput = update;
reason.onkeydown = e => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
};

form.onsubmit = async e => {
  e.preventDefault();
  if (go.disabled) return;
  go.disabled = true;
  const res = await chrome.runtime.sendMessage({ type: "pass", site: SITE, reason: reason.value, url: ORIGINAL });
  if (!res?.ok) {
    hint.textContent = res?.problem || "Couldn't open it, try again";
    go.disabled = false;
    return;
  }
  location.replace(ORIGINAL);
};

chrome.storage.sync.get("redirect", ({ redirect = "" }) => {
  if (!redirect) return; // no redirect set: stay here and breathe

  let host = redirect;
  try { host = new URL(redirect).hostname.replace(/^www\./, ""); } catch {}
  document.getElementById("dest").textContent = `Heading to ${host}`;
  document.getElementById("footer").hidden = false;

  const fill = document.getElementById("fill");
  fill.animate([{ width: "0%" }, { width: "100%" }], { duration: HOLD_MS, easing: "linear", fill: "forwards" });

  // replace() so the back button doesn't bounce you through this page again
  redirectTimer = setTimeout(() => location.replace(redirect), HOLD_MS);
});
