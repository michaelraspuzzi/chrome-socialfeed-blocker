// Injected into a tab with a pass. The widget counts down the pass (5:00 → 0:00) with a ring
// that drains, shows today's feed time against the daily goal, and reports the seconds the page
// is actually in front of you.
(() => {
  if (window.__siteBlockerBanner) return;
  window.__siteBlockerBanner = true;

  const R = 15, C = 2 * Math.PI * R; // ring radius and circumference

  const host = document.createElement("div");
  host.style.cssText = "all: initial; position: fixed; inset: 0 0 auto 0; z-index: 2147483647; pointer-events: none;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { --c: #40c8e0; --t: #40c8e0; }
      .track { position: fixed; top: 0; left: 0; right: 0; height: 3px; background: rgba(0,0,0,.15); }
      .fill { height: 100%; width: 0; background: var(--c); transition: width 1s linear, background .4s; }
      .pill {
        position: fixed; top: 10px; right: 14px;
        display: flex; align-items: center; gap: 10px;
        padding: 6px 14px 6px 6px; border-radius: 999px;
        background: rgba(20, 20, 22, .86); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        box-shadow: 0 4px 20px rgba(0,0,0,.28);
        color: #f5f5f7; font: 500 12px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
        font-variant-numeric: tabular-nums; white-space: nowrap;
        pointer-events: auto; cursor: pointer; user-select: none;
        transition: opacity .3s;
      }
      .pill:hover { opacity: .35; }
      .compact .pill { padding-right: 6px; }
      svg { width: 36px; height: 36px; flex: none; transform: rotate(-90deg); }
      .ring-bg { fill: none; stroke: rgba(255,255,255,.12); stroke-width: 3.5; }
      .ring { fill: none; stroke: var(--t); stroke-width: 3.5; stroke-linecap: round; transition: stroke-dashoffset 1s linear, stroke .4s; }
      .time { font-size: 18px; font-weight: 600; letter-spacing: -.02em; min-width: 46px; }
      .label { display: flex; flex-direction: column; gap: 1px; }
      .label small { font-size: 11px; font-weight: 400; opacity: .6; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
      .label small.note { opacity: .85; color: #6eebc8; }
      .compact .label small { display: none; }
      .ending .pill { animation: pulse 1s ease-in-out infinite; }
      @keyframes pulse { 50% { box-shadow: 0 0 0 5px rgba(64, 200, 224, .4); } }
    </style>
    <div class="wrap">
      <div class="track"><div class="fill"></div></div>
      <div class="pill" title="Click to shrink">
        <svg viewBox="0 0 36 36"><circle class="ring-bg" cx="18" cy="18" r="${R}"/><circle class="ring" cx="18" cy="18" r="${R}"/></svg>
        <span class="label">
          <span class="time">5:00</span>
          <small class="today"></small>
        </span>
      </div>
    </div>`;
  document.documentElement.appendChild(host);

  const $ = s => root.querySelector(s);
  const wrap = $(".wrap");
  const ring = $(".ring");
  ring.style.strokeDasharray = C;
  let info = null;    // { site, until, total, usedMin, goal }
  let pending = 0;    // visible seconds not yet reported

  $(".pill").onclick = () => wrap.classList.toggle("compact");

  const TEAL = "#40c8e0";

  function render() {
    if (!info) return;
    const msLeft = Math.max(0, info.until - Date.now());
    const s = Math.ceil(msLeft / 1000);
    const used = info.usedMin + pending / 60;
    
    // Countdown: the ring drains from full at 5:00 to empty at 0:00.
    const left = Math.min(1, msLeft / info.total);
    ring.style.strokeDashoffset = C * (1 - left);
    wrap.style.setProperty("--t", TEAL);
    $(".time").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

    // The thin teal bar across the top fills left to right over the 5 minutes.
    $(".fill").style.width = (1 - left) * 100 + "%";
    // Under the time: what you typed (reason or intention), else today's feed minutes.
    const mins = `${info.site} \u00b7 ${Math.floor(used)} of ${info.goal} min today`;
    const today = $(".today");
    today.textContent = info.note || mins;
    today.classList.toggle("note", !!info.note);
    $(".pill").title = (info.note ? mins + "\n" : "") + "Click to shrink";
    wrap.classList.toggle("ending", s <= 60);
  }

  async function load() {
    try {
      info = await chrome.runtime.sendMessage({ type: "passInfo" });
    } catch { info = null; }
    if (!info) { host.remove(); clearInterval(timer); window.__siteBlockerBanner = false; return; }
    render();
  }

  async function report() {
    if (!pending) return;
    const secs = pending;
    pending = 0;
    try {
      const today = await chrome.runtime.sendMessage({ type: "tick", secs });
      if (today && info) { info.usedMin = today.usedMin; info.goal = today.goal; }
    } catch {}
  }

  let n = 0;
  const timer = setInterval(() => {
    if (document.visibilityState === "visible" && document.hasFocus()) pending++;
    render();
    if (++n % 5 === 0) report();
  }, 1000);

  addEventListener("pagehide", report);
  load();
})();
