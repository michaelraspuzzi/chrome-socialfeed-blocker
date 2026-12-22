// Shared by the background worker, the breathe page, the popup and the log page.

const PASS_MINUTES = 5;
const DEFAULT_DAILY_GOAL = 15; // minutes of feed time a day
const LOG_KEEP_DAYS = 90;

// Feed sites aren't blocked, but each visit runs on a PASS_MINUTES timer. When it runs out the
// site rests for FEED_REST_MINUTES (and stays shut once you're past the daily goal), unless you
// type a reason on the breathe page.
const DEFAULT_FEED_SITES = ["x.com", "linkedin.com", "youtube.com", "substack.com", "instagram.com", "facebook.com", "reddit.com", "tiktok.com"];
const FEED_REST_MINUTES = 30;

// Only a feed site's scroll pages (home feed, explore, shorts, reels) use the feed countdown.
// Every other page on it (an event, a profile, messages, a post you were sent) is work: it gets
// a softer WORK_MINUTES timer that never blocks, and its time is logged apart from feed time.
// Sites you add yourself have no list here, so the whole site counts as feed.
// Every site listed here is built in: always timed, and the popup has no remove button for it.
const WORK_MINUTES = 10;
// The feed widget stays out of sight for the first few minutes and pops up with this much left.
const FEED_SHOW_AT_MINUTES = 2;
const FEED_PATHS = {
  // /feed and /feed/foryou, /feed/following… but not /feed/update/<post> (a single post).
  "linkedin.com": [/^\/$/, /^\/feed(\/[^/]+)?\/?$/],
  // substack.com's reader: home, Notes, Explore, leaderboards. Everything else is work: every
  // publication (yours.substack.com, its /publish dashboard), posts, chat, activity, profiles.
  "substack.com": [/^\/$/, /^\/home\/?$/, /^\/notes\/?$/, /^\/explore(\/|$)/, /^\/leaderboard(\/|$)/, /^\/browse(\/|$)/],
  // X's composer (/compose, /intent, GIF search) opens over the home timeline, so it counts as feed too: the
  // writer steps aside for it but the timeline under it stays hidden.
  "x.com": [/^\/$/, /^\/home\/?$/, /^\/explore(\/|$)/, /^\/(compose|intent|i\/foundmedia)\//],
  "youtube.com": [/^\/$/, /^\/shorts(\/|$)/, /^\/feed(\/|$)/],
  "instagram.com": [/^\/$/, /^\/explore(\/|$)/, /^\/reels?(\/|$)/, /^\/stories(\/|$)/],
  "facebook.com": [/^\/$/, /^\/home(\.php)?\/?$/, /^\/watch(\/|$)/, /^\/reels?(\/|$)/],
  "reddit.com": [/^\/$/, /^\/(best|hot|new|top|rising)(\/|$)/, /^\/r\/[^/]+\/?$/, /^\/r\/[^/]+\/(hot|new|top|rising)(\/|$)/],
  "tiktok.com": [/^\/$/, /^\/(foryou|following|friends|explore|live)(\/|$)/]
};

// Write-only sites: their feed pages (FEED_PATHS) never show the feed. writer.js covers them
// with a choice: Write (a quiet composer that posts through X), Breathe, or Ask Claude. There's
// no pass into the feed. Every other page (a post, a profile, your notifications) opens normally
// on the work timer. (writer.js lets X's sign-in and its own composer through.)
const WRITE_ONLY_SITES = ["x.com"];
const isWritePage = (site, url) => WRITE_ONLY_SITES.includes(site) && isFeedPage(site, url);

// Sites where the breathe page (and X's chooser) offer "Ask Claude": it opens Claude Code in a
// terminal with a prompt to find what you were after, using Claude in Chrome (tools/ask-claude).
const ASK_CLAUDE_SITES = { "x.com": "X", "linkedin.com": "LinkedIn", "substack.com": "Substack" };
const NATIVE_HOST = "local.siteblocker.ask_claude";

// Built-in feed sites plus the ones you added, minus anything on the block list (blocking wins).
function allFeedSites(stored = [], blocked = []) {
  return [...new Set([...Object.keys(FEED_PATHS), ...stored])]
    .filter(s => !blocked.includes(s)).sort();
}
const isBuiltInFeed = site => site in FEED_PATHS;

// Sites whose feed lives on the main host only. A subdomain there (a Substack publication) is work.
const FEED_HOSTS = { "substack.com": ["substack.com", "www.substack.com"] };

function isFeedPage(site, url) {
  const rules = FEED_PATHS[site];
  if (!rules) return true;
  try {
    const u = new URL(url);
    if (FEED_HOSTS[site] && !FEED_HOSTS[site].includes(u.hostname.toLowerCase())) return false;
    return rules.some(r => r.test(u.pathname));
  } catch { return true; }
}

// ---- Getting back in: a ladder that alternates through the day ----
// Each time you ask in again today, the next step comes up: breathe, type a reason, breathe,
// type your #1 thing, then round again. Each step earns PASS_MINUTES.
const LADDER = ["breath", "reason", "breath", "goal"];
const BREATHS_NEEDED = 3;
const INHALE_MS = 3000, EXHALE_MS = 5000; // matches --breath and the bloom keyframes in blocked.css

const isGate = e => !e.kind || e.kind === "breath" || e.kind === "reason" || e.kind === "goal";
const todaysEntries = (passLog, day = dayKey()) => passLog.filter(e => dayKey(new Date(e.at)) === day);
function nextGate(passLog) {
  return LADDER[todaysEntries(passLog).filter(isGate).length % LADDER.length];
}
// Typed text used today, so the same reason can't be pasted twice.
const typedToday = passLog => todaysEntries(passLog).filter(e => !e.kind || e.kind === "reason" || e.kind === "goal" || e.kind === "unblock").map(e => e.reason);

// Local calendar day, so "today" rolls over at midnight where you are, not in UTC.
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Words that don't explain anything on their own. A reason needs enough words outside this list.
const FILLER = new Set(`
  a an the and or but so to of in on at for with from by is are was be am it its this that
  i im i'm me my mine we our you your just really very quite like some any all
  want wanna need needs gotta go going get got let lets let's please pls now rn quick quickly
  bored boring because cause cuz idk dunno whatever nothing something stuff things thing lol
  check checking see look looking browse browsing scroll scrolling feed fun break chill relax
  minute minutes min mins sec second bit while real quick only one more few
`.split(/\s+/).filter(Boolean));

// Is this an English word? Uses WORDS from words.js when the page loaded it, and undoes common
// endings ("meetings", "reviewed", "sharing") since the list mostly has base forms.
function isRealWord(w) {
  if (typeof WORDS === "undefined") return true;
  w = w.split(/['’]/)[0];
  if (!w || /^\d+$/.test(w) || WORDS.has(w)) return true;
  const ends = [["ies", "y"], ["es", ""], ["s", ""], ["ed", ""], ["ed", "e"], ["ing", ""], ["ing", "e"], ["ly", ""], ["er", ""], ["ers", ""], ["est", ""], ["d", ""]];
  return ends.some(([end, add]) => {
    if (!w.endsWith(end) || w.length < end.length + 3) return false;
    const base = w.slice(0, -end.length) + add;
    return WORDS.has(base) || (/([b-df-hj-np-tv-z])\1$/.test(base) && WORDS.has(base.slice(0, -1)));
  });
}

// Returns { ok, problem, meaningful } for a typed reason. `usedToday` is today's earlier reasons.
function checkReason(text, usedToday = []) {
  const clean = text.trim().replace(/\s+/g, " ");
  const words = clean.toLowerCase().match(/[a-z0-9'’]+/g) || [];
  const real = words.filter(isRealWord);
  const meaningful = new Set(real.filter(w => w.length >= 3 && !FILLER.has(w) && !/(.)\1{3,}/.test(w)));
  const norm = s => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  let problem = "";
  if (words.length < 6) problem = `${6 - words.length} more word${words.length === 5 ? "" : "s"}`;
  else if (real.length < words.length * 0.75) problem = "real words please, that reads like random letters";
  else if (meaningful.size < 3) problem = "say what you'll actually do there (who, what, why)";
  else if (clean.length < 30) problem = "a little more detail";
  else if (usedToday.some(r => norm(r) === norm(clean))) problem = "you used that reason already today, what's different this time?";
  return { ok: !problem, problem, meaningful: meaningful.size };
}

// 45 -> "45m", 135 -> "2h 15m", 1500 -> "1d 1h"
function formatMinutes(min) {
  min = Math.round(min);
  const d = Math.floor(min / 1440), h = Math.floor(min % 1440 / 60), m = min % 60;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

async function getFeedToday() {
  const [{ feedSeconds = {} }, { dailyGoal = DEFAULT_DAILY_GOAL }] = await Promise.all([
    chrome.storage.local.get("feedSeconds"),
    chrome.storage.sync.get("dailyGoal")
  ]);
  return { usedMin: (feedSeconds[dayKey()] || 0) / 60, goal: dailyGoal };
}
