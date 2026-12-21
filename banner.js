// Injected into tabs on a timed site. The widget counts down whatever the tab is timing (see the
// Timers section in background.js) and reports the seconds the page is actually on screen.
// A background tab, a minimized window or a window fully covered by another app doesn't tick.
// (Keyboard focus doesn't matter: the page still counts while you're in the address bar or a side panel.)
//
//   feed         counts quietly; the widget pops up with FEED_SHOW_AT_MINUTES (2:00) left, so
//                hopping in to check DMs stays out of the way but getting stuck scrolling doesn't.
//                At 0:00 the worker sends the tab to the breathe page.
//   pass         teal ring, 5:00 → 0:00 from a typed reason, shown the whole time
//   meeting      you're on a Meet or Zoom call: nothing is timed, the violet pill says "on call"
//                and the time is logged as work
//   write        x.com's feed pages under the writer (writer.js): nothing counts down, the pill
//                shows today's minutes there, logged as work
//   work         violet ring, 10:00 → 0:00, then amber overtime (+1:23) and a box asking what
//                you're doing there. Answering starts a fresh 10 minutes. Never blocks.
(() => {
  if (window.__siteBlockerBanner) return;
  window.__siteBlockerBanner = true;

  const R = 15, C = 2 * Math.PI * R; // ring radius and circumference
  const TEAL = "#40c8e0", VIOLET = "#9d8cff", AMBER = "#f5a524";

  const host = document.createElement("div");
  host.style.cssText = "all: initial; position: fixed; inset: 0 0 auto 0; z-index: 2147483647; pointer-events: none;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { --t: ${TEAL}; font: 500 12px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; }
      .track { position: fixed; top: 0; left: 0; right: 0; height: 3px; background: rgba(0,0,0,.15); }
      .work .track { display: none; }
      .fill { height: 100%; width: 0; background: var(--t); transition: width 1s linear, background .4s; }
      .pill {
        position: fixed; top: 10px; right: 14px;
        display: flex; align-items: center; gap: 10px;
        padding: 6px 14px 6px 6px; border-radius: 999px;
        background: rgba(20, 20, 22, .86); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        box-shadow: 0 4px 20px rgba(0,0,0,.28);
        color: #f5f5f7; font-variant-numeric: tabular-nums; white-space: nowrap;
        pointer-events: auto; cursor: pointer; user-select: none;
        transition: opacity .3s;
      }
      .pill:hover { opacity: .35; }
      /* Minimized: a small ring tucked into the corner, clear of the site's own buttons. */
      .compact .pill { top: 2px; right: 2px; padding: 2px; gap: 0; background: rgba(20, 20, 22, .55); box-shadow: none; }
      .compact svg { width: 14px; height: 14px; }
      .compact .label { display: none; }
      .compact .track { height: 2px; }
      svg { width: 36px; height: 36px; flex: none; transform: rotate(-90deg); }
      .ring-bg { fill: none; stroke: rgba(255,255,255,.12); stroke-width: 3.5; }
      .ring { fill: none; stroke: var(--t); stroke-width: 3.5; stroke-linecap: round; transition: stroke-dashoffset 1s linear, stroke .4s; }
      .top { display: flex; align-items: baseline; gap: 6px; }
      .time { font-size: 18px; font-weight: 600; letter-spacing: -.02em; min-width: 46px; }
      .tag { display: none; font-size: 10px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--t); }
      .work .tag { display: inline; }
      .label { display: flex; flex-direction: column; gap: 1px; }
      .label small { font-size: 11px; font-weight: 400; opacity: .6; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
      .label small.note { opacity: .85; color: #6eebc8; }
      .work .label small.note { color: #c9c0ff; }
      .compact .label small, .compact .tag { display: none; }
      .ending .pill { animation: pulse 1s ease-in-out infinite; }
      .quiet .pill, .quiet .track { display: none; }
      .popped .pill { animation: popIn .5s cubic-bezier(.2,1.4,.4,1), pulse 1s ease-in-out .5s 3; }
      @keyframes popIn { from { transform: translateY(-24px) scale(.8); opacity: 0; } }
      @keyframes pulse { 50% { box-shadow: 0 0 0 5px rgba(64, 200, 224, .4); } }
      .ask {
        position: fixed; top: 62px; right: 14px; width: 290px; box-sizing: border-box;
        padding: 12px 14px; border-radius: 14px;
        background: rgba(20, 20, 22, .92); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        box-shadow: 0 6px 24px rgba(0,0,0,.3); color: #f5f5f7; pointer-events: auto;
      }
      .ask[hidden] { display: none; }
      .ask p { margin: 0 18px 8px 0; font-size: 13px; line-height: 1.35; }
      .ask input {
        width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px;
        border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.08);
        color: inherit; font: 400 13px/1.3 inherit; font-family: inherit; outline: none;
      }
      .ask input:focus { border-color: ${AMBER}; }
      .ask small { display: block; min-height: 14px; margin-top: 6px; font-size: 11px; opacity: .6; }
      .ask .x { position: absolute; top: 8px; right: 10px; border: 0; background: none; color: inherit; opacity: .5; font-size: 16px; cursor: pointer; padding: 0; }
    </style>
    <div class="wrap">
      <div class="track"><div class="fill"></div></div>
      <div class="pill" title="Click to shrink">
        <svg viewBox="0 0 36 36"><circle class="ring-bg" cx="18" cy="18" r="${R}"/><circle class="ring" cx="18" cy="18" r="${R}"/></svg>
        <span class="label">
          <span class="top"><span class="time">5:00</span><span class="tag">work</span></span>
          <small class="today"></small>
        </span>
      </div>
      <form class="ask" hidden>
        <button class="x" type="button" title="Ask me later">×</button>
        <p></p>
        <input autocomplete="off" spellcheck="false">
        <small></small>
      </form>
    </div>`;
  // Keep the widget on screen: some sites (TikTok, YouTube) rebuild the page and drop it, and
  // fullscreen video covers everything outside the fullscreen element.
  const mount = () => {
    const parent = document.fullscreenElement || document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  };
  mount();
  document.addEventListener("fullscreenchange", mount);

  const $ = s => root.querySelector(s);
  const wrap = $(".wrap"), ring = $(".ring"), ask = $(".ask"), input = $(".ask input"), hint = $(".ask small");
  ring.style.strokeDasharray = C;
  let info = null;    // what background.js `view` returns: { mode, site, left, total, note, usedMin, goal, workMin }
  let pending = 0;    // visible seconds not yet reported
  let url = location.href;
  let askDismissed = false;
  let wasQuiet = false;
  const SHOW_AT = 2 * 60e3; // FEED_SHOW_AT_MINUTES in shared.js (banner.js runs without it)

  // Click to minimize to a small corner dot, click the dot to bring it back. Remembered on every site.
  let small = false;
  const setSmall = v => { small = v; wrap.classList.toggle("compact", v); };
  chrome.storage.local.get("widgetSmall").then(r => setSmall(!!r.widgetSmall)).catch(() => {});
  $(".pill").onclick = () => {
    setSmall(!small);
    chrome.storage.local.set({ widgetSmall: small }).catch(() => {});
    render();
  };

  const clock = ms => {
    const s = Math.floor(Math.abs(ms) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  function render() {
    if (!info) return;
    const meeting = info.mode === "meeting", write = info.mode === "write";
    const work = info.mode === "work" || meeting || write;
    const over = info.mode === "work" && info.left <= 0;
    const color = over ? AMBER : work ? VIOLET : TEAL;
    const left = Math.max(0, Math.min(1, info.left / info.total));

    wrap.classList.toggle("work", work);
    // Feed time stays out of sight until the last FEED_SHOW_AT_MINUTES, then pops up.
    const quiet = info.mode === "feed" && info.left > SHOW_AT;
    if (wasQuiet && !quiet) {
      if (!small) wrap.classList.remove("compact");
      wrap.classList.add("popped");
      setTimeout(() => wrap.classList.remove("popped"), 4000);
    }
    wasQuiet = quiet;
    wrap.classList.toggle("quiet", quiet);
    wrap.style.setProperty("--t", color);
    ring.style.strokeDashoffset = over ? 0 : C * (1 - left);
    $(".time").textContent = meeting ? "call" : write ? Math.floor(info.workMin) + "m" : over ? "+" + clock(info.left) : clock(Math.max(0, info.left) + 999);
    $(".tag").textContent = meeting ? "open" : write ? "writing" : over ? "work · over" : "work";
    $(".fill").style.width = (1 - left) * 100 + "%";
    if (meeting || write) { ring.style.strokeDashoffset = 0; $(".fill").style.width = "0%"; }

    // Under the time: what you said you're doing (work), your reason or intention (feed), else today's minutes.
    const mins = work
      ? `${info.site} · ${Math.floor(info.workMin)} min work today`
      : `${info.site} · ${Math.floor(info.usedMin)} of ${info.goal} min today`;
    const today = $(".today");
    today.textContent = info.note || mins;
    today.classList.toggle("note", !!info.note);
    $(".pill").title = (info.note ? mins + "\n" : "") + (small ? "Click to show the timer" : "Click to make it small");
    // The last minute of feed time: open the widget up and say what's about to happen.
    const ending = !work && info.left <= 60e3;
    wrap.classList.toggle("ending", ending);
    if (ending || (info.mode === "feed" && !quiet)) {
      if (ending && !small) wrap.classList.remove("compact");
      today.textContent = info.mode === "pass" ? `${info.site} closes at 0:00` : `feed closes at 0:00 · other pages stay open`;
      today.classList.remove("note");
    }

    const showAsk = over && !askDismissed;
    if (showAsk && ask.hidden) {
      $(".ask p").textContent = `${Math.round(info.total / 60e3)} min on ${info.site}. What are you doing here?`;
      input.placeholder = info.note ? `still: ${info.note}` : "e.g. checking in guests for tonight's event";
      hint.textContent = "Enter starts another " + Math.round(info.total / 60e3) + " min";
    }
    ask.hidden = !showAsk;
  }

  function teardown() {
    host.remove();
    clearInterval(timer);
    removeEventListener("pagehide", onHide);
    document.removeEventListener("fullscreenchange", mount);
    window.__siteBlockerBanner = false;
  }

  async function send(secs, u) {
    return chrome.runtime.sendMessage({ type: "timer", secs, url: u, title: document.title });
  }

  // Report the visible seconds so far and take the worker's answer as the new state.
  async function sync() {
    const secs = pending, u = url;
    pending = 0;
    let v;
    try { v = await send(secs, u); } catch { return teardown(); } // extension reloaded
    if (u !== url) return; // navigated meanwhile; the newer sync wins
    if (!v) return teardown();
    if (info && v.mode !== info.mode) askDismissed = false;
    info = v;
    render();
  }

  // In-page navigation (LinkedIn feed → an event) can switch between feed and work timing.
  // The seconds so far belong to the old page, so report them against it first.
  async function navigated(oldUrl) {
    const secs = pending;
    pending = 0;
    askDismissed = false;
    try { if (secs) await send(secs, oldUrl); } catch {}
    sync();
  }

  let n = 0;
  const timer = setInterval(() => {
    if (location.href !== url) {
      const old = url;
      url = location.href;
      navigated(old);
      return;
    }
    mount();
    if (info && document.visibilityState === "visible") {
      pending++;
      info.left -= 1000;
      if (info.mode === "work" || info.mode === "write" || info.mode === "meeting") info.workMin += 1 / 60; else info.usedMin += 1 / 60;
    }
    render();
    // Report every 5 seconds, and right away when a feed countdown hits zero.
    if (++n % 5 === 0 || (info && info.mode !== "work" && info.mode !== "meeting" && info.mode !== "write" && info.left <= 0 && pending)) sync();
  }, 1000);

  // ---- "What are you doing here?" ----
  // Keys typed here shouldn't trigger the site's own shortcuts.
  for (const t of ["keydown", "keyup", "keypress"]) input.addEventListener(t, e => e.stopPropagation());
  input.oninput = () => { hint.textContent = ""; };
  $(".x").onclick = () => { askDismissed = true; render(); };
  ask.onsubmit = async e => {
    e.preventDefault();
    const note = input.value.trim() || (input.placeholder.startsWith("still: ") ? input.placeholder.slice(7) : "");
    if (!info || !note) return;
    let res;
    try { res = await chrome.runtime.sendMessage({ type: "workNote", site: info.site, url, note }); } catch {}
    if (!res?.ok) { hint.textContent = res?.problem || "try again"; return; }
    input.value = "";
    if (res.view) info = res.view;
    render();
  };

  function onHide() {
    if (!pending) return;
    const secs = pending;
    pending = 0;
    send(secs, url).catch(() => {});
  }
  addEventListener("pagehide", onHide);
  sync();
})();
