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


// The pacer: "in" for INHALE_MS while the flower blooms, "out" for EXHALE_MS while it closes.
const cue = document.getElementById("cue");
let pacerStart = performance.now();
const BREATH_CYCLE = INHALE_MS + EXHALE_MS;
const phaseAt = now => ((now - pacerStart) % BREATH_CYCLE) < INHALE_MS ? "in" : "out";
// Start a fresh breath now, with the flower in step.
function restartPacer() {
  pacerStart = performance.now();
  for (const el of document.querySelectorAll(".flower, .petal")) for (const a of el.getAnimations()) a.currentTime = 0;
}
let shownPhase = "in";
setInterval(() => {
  const p = phaseAt(performance.now());
  if (p === shownPhase) return;
  shownPhase = p;
  cue.classList.add("fade");
  setTimeout(() => { cue.textContent = p; cue.classList.remove("fade"); }, 250);
}, 100);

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
  const { goalToday } = await chrome.storage.local.get("goalToday");
  if (params.get("ended")) {
    line.textContent = FEED_PATHS[SITE] && !sites.includes(SITE)
      ? `Your ${PASS_MINUTES} feed minutes on ${SITE} are up. Search and other pages still open.`
      : `Your ${PASS_MINUTES} minutes on ${SITE} are up`;
  } else if (allFeedSites(feedSites, sites).includes(SITE) && usedMin >= goal) {
    line.textContent = `That's your ${goal} min of feeds for today`;
  } else if (goalToday?.day === dayKey()) {
    line.textContent = `Your #1 thing: ${goalToday.text}`;
    line.classList.add("intention");
  } else if (intention) {
    line.textContent = intention;
    line.classList.add("intention");
  } else {
    line.textContent = SAYINGS[Math.floor(Math.random() * SAYINGS.length)];
  }
})();

// ---- "I need it": today's next rung of the ladder buys this tab PASS_MINUTES on this site ----
// breathe → type a reason → breathe → type your #1 thing → round again (LADDER in shared.js).
let redirectTimer = null;
const $ = id => document.getElementById(id);
const needIt = $("needIt"), form = $("passForm"), reason = $("reason"), hint = $("hint"), go = $("go");
let usedToday = [];
let gate = null;
let budgetText = "";

// No way into a write-only site's feed (x.com): its posts and profiles open on their own.
if (!SITE || WRITE_ONLY_SITES.includes(SITE)) needIt.hidden = true;
go.textContent = `Open for ${PASS_MINUTES} min`;

const LADDER_NAMES = { breath: "breathe", reason: "why", goal: "#1 thing" };
function showLadder(step) {
  const el = $("ladder");
  el.innerHTML = "";
  LADDER.forEach((g, i) => {
    const span = document.createElement("span");
    span.textContent = LADDER_NAMES[g];
    span.className = i < step ? "done" : i === step ? "now" : "";
    el.append(span);
  });
  el.hidden = false;
}

async function loadState() {
  try { return await chrome.runtime.sendMessage({ type: "gate" }); } catch { return null; }
}

needIt.onclick = async () => {
  // Getting in means staying here, so stop any auto-redirect.
  clearTimeout(redirectTimer);
  $("footer").hidden = true;
  const s = await loadState();
  if (!s) return;
  needIt.hidden = true;
  gate = s.gate;
  usedToday = s.used || [];
  showLadder(s.step);

  const { usedMin, goal } = await getFeedToday();
  budgetText = usedMin < goal ? `${Math.floor(usedMin)} of ${goal} min used today` : `${formatMinutes(usedMin - goal)} over today's ${goal} min`;

  if (gate === "breath") return runBreath();
  form.hidden = false;
  if (gate === "goal") {
    $("formTitle").textContent = "What's your #1 thing today, and your next step on it?";
    reason.placeholder = "e.g. finish the Q4 review: write the summary slide";
  } else {
    $("formTitle").textContent = `What do you need on ${SITE}?`;
    reason.placeholder = "e.g. replying to Ahsan's DM about the hackathon judges";
  }
  hint.classList.toggle("over", usedMin >= goal);
  reason.focus();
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

async function openSite(text) {
  const res = await chrome.runtime.sendMessage({ type: "pass", site: SITE, reason: text, url: ORIGINAL, gate });
  if (res?.gate) return location.reload(); // another tab used this rung meanwhile
  if (res?.ok) location.replace(ORIGINAL);
  return res;
}

form.onsubmit = async e => {
  e.preventDefault();
  if (go.disabled) return;
  go.disabled = true;
  const res = await openSite(reason.value);
  if (res && !res.ok) {
    hint.textContent = res.problem || "Couldn't open it, try again";
    go.disabled = false;
  }
};

// ---- Breathe: BREATHS_NEEDED slow breaths, 3 in and 5 out ----
// An out-breath counts if the mic hears anything above the room's noise during it, even
// briefly. A normal breath is enough; no need to blow at the mic.
// No mic (or it's refused): press the space bar at some point in each out-breath.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const median = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] || 0;
const mean = xs => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

async function listen() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const ac = new AudioContext();
    const hp = ac.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 200; // drop hum and rumble; breath noise sits above this
    const an = ac.createAnalyser();
    an.fftSize = 2048;
    ac.createMediaStreamSource(stream).connect(hp);
    hp.connect(an);
    const buf = new Float32Array(an.fftSize);
    return {
      method: "mic",
      level() {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        return Math.sqrt(sum / buf.length);
      },
      stop() { stream.getTracks().forEach(t => t.stop()); ac.close(); }
    };
  } catch {
    let down = false;
    const key = e => { if (e.code === "Space") { e.preventDefault(); down = e.type === "keydown"; } };
    addEventListener("keydown", key);
    addEventListener("keyup", key);
    return {
      method: "space",
      level: () => (down ? 1 : 0),
      stop() { removeEventListener("keydown", key); removeEventListener("keyup", key); }
    };
  }
}

async function runBreath() {
  const box = $("breathe"), dots = $("dots"), status = $("breathStatus"), meter = $("meterFill");
  box.hidden = false;
  dots.innerHTML = "<i></i>".repeat(BREATHS_NEEDED);
  const say = t => { status.textContent = t; };
  say("Allow the microphone so it can hear you breathe out");

  const mic = await listen();
  $("breathTitle").textContent = mic.method === "mic"
    ? `${BREATHS_NEEDED} slow breaths with the flower: in for 3, out for 5`
    : `No mic, so tap the space bar while you breathe out`;

  let floor = 0;
  if (mic.method === "mic") {
    say("Quiet for a moment while it listens to the room…");
    const xs = [];
    for (const end = performance.now() + 1500; performance.now() < end; await sleep(50)) xs.push(mic.level());
    floor = median(xs);
  }
  // Just above the room: a quiet breath clears it, steady background hum doesn't.
  const threshold = () => Math.max(floor * 1.5, floor + 0.0008);
  say("Breathe in with the flower");
  restartPacer();

  let done = 0, cycle = -1, ins = [], outs = [];
  while (done < BREATHS_NEEDED) {
    await sleep(50);
    if (document.hidden) {
      // Leaving the page doesn't count as breathing: that breath starts over.
      cycle = -2;
      continue;
    }
    if (cycle === -2) { restartPacer(); cycle = -1; say("Welcome back. Breathe in with the flower"); }

    const t = performance.now() - pacerStart;
    const c = Math.floor(t / BREATH_CYCLE);
    if (c !== cycle) {
      if (cycle >= 0) {
        let ok;
        if (mic.method === "mic") {
          const thr = threshold();
          // Two readings above the room (a tenth of a second) is enough.
          const heard = outs.filter(v => v > thr).length;
          ok = heard >= 2;
          // Follow the room if it gets quieter or louder, using its quietest moments.
          floor = 0.7 * floor + 0.3 * Math.min(median(ins), median(outs));
          console.debug("breath", { heard, in: mean(ins).toFixed(4), out: mean(outs).toFixed(4), thr: thr.toFixed(4), ok });
        } else {
          ok = outs.some(v => v > 0);
        }
        if (ok) {
          done++;
          dots.children[done - 1].className = "on";
          say(done < BREATHS_NEEDED ? `${done} of ${BREATHS_NEEDED}` : "Opening…");
        } else {
          say(mic.method === "mic"
            ? "Didn't hear that one. Try breathing out a little closer to the mic"
            : "Tap space while you breathe out");
        }
      }
      cycle = c;
      ins = [];
      outs = [];
    }
    const v = mic.level();
    ((t % BREATH_CYCLE) < INHALE_MS ? ins : outs).push(v);
    meter.style.width = Math.min(100, mic.method === "mic" ? (v / (threshold() * 2)) * 100 : v * 100) + "%";
    meter.classList.toggle("heard", mic.method === "mic" ? v > threshold() : v > 0);
  }
  mic.stop();
  const res = await openSite(mic.method);
  if (res && !res.ok) say(res.problem || "Couldn't open it, try again");
}

// ---- "Ask Claude to find it": Claude Code searches the site for you in Claude in Chrome ----
function stopRedirect() {
  clearTimeout(redirectTimer);
  document.getElementById("footer").hidden = true;
}
const askBtn = $("askBtn"), askForm = $("askForm"), askQuery = $("askQuery"), askGo = $("askGo"), askHint = $("askHint");
const ASK_NAME = ASK_CLAUDE_SITES[SITE];
if (ASK_NAME) askBtn.hidden = false;
askBtn.onclick = () => {
  stopRedirect();
  askBtn.hidden = true;
  askForm.hidden = false;
  $("askTitle").textContent = `What should Claude find on ${ASK_NAME}?`;
  askQuery.placeholder = SITE === "x.com"
    ? "e.g. what people said about the AI for Science demos this week, for a memo"
    : "e.g. recent posts from people at Anthropic about education";
  askQuery.focus();
};
askQuery.oninput = () => {
  askGo.disabled = askQuery.value.trim().split(/\s+/).filter(w => w.length > 1).length < 2;
  askHint.className = "hint";
  askHint.textContent = "Opens Claude Code in Terminal";
};
askQuery.onkeydown = e => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); askForm.requestSubmit(); }
};
askForm.onsubmit = async e => {
  e.preventDefault();
  askGo.disabled = true;
  askHint.textContent = "Starting Claude…";
  let res;
  try { res = await chrome.runtime.sendMessage({ type: "askClaude", site: SITE, query: askQuery.value, url: ORIGINAL }); }
  catch (err) { res = { ok: false, problem: String(err?.message || err) }; }
  if (res?.ok) {
    askHint.className = "hint";
    askHint.textContent = "Claude is on it in Terminal ✓";
    askQuery.value = "";
  } else {
    askHint.className = "hint over";
    askHint.textContent = /native messaging host/i.test(res?.problem || "")
      ? "Run tools/ask-claude/install.sh once to set this up"
      : res?.problem || "Claude didn't start";
    askGo.disabled = false;
  }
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
