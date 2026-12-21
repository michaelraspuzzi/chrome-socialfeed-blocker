// Write-only x.com. X's feed pages (home, explore) are covered, and you pick what to do instead:
// Write (a quiet composer styled like X's own, with your drafts and the posts you sent from here),
// Breathe (the breathe page), or Ask Claude (Claude Code finds it for you in Claude in Chrome).
// Every other X page (a post, a profile) opens normally; background.js decides which is which.
//
// Posting goes through X's own composer: the text is pasted into the inline box at the top of
// the home page (hidden under the writer) and its Post button is pressed, so X does the sending.
// Photos, GIFs, polls and scheduling hand the text to X's full composer instead.
//
// background.js injects this on every x.com page and again on each navigation; a second
// injection just re-checks. Drafts, sent posts and the background live in storage.local.
(() => {
  if (window.__siteBlockerWriter) return void window.__siteBlockerWriter.recheck();

  const LIMIT = 280;
  const COMPOSE_PATHS = /^\/(compose|intent)\//;                          // X's composer, over the writer's page
  const SIGN_IN_PATHS = /^\/(login|logout|signup|i\/flow|i\/oauth2|account)(\/|$)/; // so you can still sign in
  const isWritePath = () => !COMPOSE_PATHS.test(location.pathname) && !SIGN_IN_PATHS.test(location.pathname);

  // ---- Page style: no scrolling and no timeline under the writer ----
  const pageStyle = document.createElement("style");
  pageStyle.textContent = `
    html[data-sb-writer] body { overflow: hidden !important; }
    html[data-sb-writer] [data-testid="sidebarColumn"] { display: none !important; }
    /* Posts stay in place but unseen, so the timeline doesn't keep loading more. The inline
       composer isn't a cell, so posting through it still works. */
    html[data-sb-writer] [data-testid="primaryColumn"] [data-testid="cellInnerDiv"] { visibility: hidden !important; }
  `;

  const host = document.createElement("div");
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483646; display: none;";
  const root = host.attachShadow({ mode: "closed" });

  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICONS = {
    pen: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
    image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5a1 1 0 1 0 0-.01",
    gif: "M3 5h18v14H3zM10 10H8v4h2v-1.5M13 10v4M16 14v-4h2.5M16 12h2",
    poll: "M5 6h2M10 6h9M5 12h2M10 12h6M5 18h2M10 18h8",
    clock: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M8 3h8",
    photo: "M4 7h3l2-2h6l2 2h3v12H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
    x: "M6 6l12 12M18 6L6 18",
    globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6",
    leaf: "M5 19c0-8 5-14 15-14 0 10-6 15-14 15M5 19l7-7",
    spark: "M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6z",
  };

  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .app {
        position: absolute; inset: 0; display: grid; grid-template-columns: 300px 1fr;
        color: #e9e7e4; font: 400 15px/1.4 Chirp, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
        -webkit-font-smoothing: antialiased; background: #0b0d12;
      }
      svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
      button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; padding: 0; }

      /* ---- Sidebar ---- */
      aside { display: flex; flex-direction: column; min-height: 0; padding: 18px 12px 14px; background: #101114; border-right: 1px solid rgba(255,255,255,.06); }
      .brand { display: flex; align-items: center; gap: 8px; padding: 4px 12px 18px; font-size: 20px; font-weight: 700; letter-spacing: -.01em; }
      .brand b { font-size: 22px; }
      .nav { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px; border-radius: 10px; text-align: left; font-size: 15px; }
      .nav:hover { background: rgba(255,255,255,.06); }
      .nav.on { background: rgba(255,255,255,.09); }
      .lists { flex: 1; min-height: 0; overflow-y: auto; margin-top: 18px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.15) transparent; }
      h3 { margin: 14px 12px 6px; font-size: 14px; font-weight: 600; color: #9a9893; }
      ul { list-style: none; margin: 0; padding: 0; }
      li { position: relative; display: flex; align-items: center; border-radius: 10px; }
      li:hover { background: rgba(255,255,255,.06); }
      li.on { background: rgba(255,255,255,.09); }
      li > button.open { flex: 1; min-width: 0; padding: 9px 12px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 15px; }
      li > button.del { display: none; padding: 6px 8px; opacity: .55; }
      li > button.del svg { width: 14px; height: 14px; }
      li:hover > button.del { display: block; }
      li > button.del:hover { opacity: 1; }
      li small { flex: none; padding-right: 12px; font-size: 12px; color: #6f6d69; }
      li:hover small { display: none; }
      .empty { padding: 6px 12px; font-size: 14px; color: #6f6d69; }
      .foot { display: flex; flex-direction: column; gap: 2px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,.06); }
      .foot .nav { font-size: 14px; color: #9a9893; padding: 8px 12px; }
      .foot .nav:hover { color: #e9e7e4; }
      .foot .nav[hidden] { display: none; }
      .foot svg { width: 18px; height: 18px; }

      /* ---- Main ---- */
      main { position: relative; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 40px; overflow: hidden; }
      .scene { position: absolute; inset: 10px 10px 10px 0; border-radius: 16px; overflow: hidden; background-color: #121620; background-size: cover; background-position: center; }
      .scene.default {
        background-image:
          radial-gradient(45% 40% at 16% 74%, rgba(255,128,48,.30), transparent 70%),
          radial-gradient(28% 22% at 74% 30%, rgba(255,196,120,.10), transparent 70%),
          radial-gradient(1.6px 1.6px at 22% 30%, rgba(255,214,150,.75), transparent),
          radial-gradient(1.6px 1.6px at 31% 24%, rgba(255,214,150,.55), transparent),
          radial-gradient(1.6px 1.6px at 46% 34%, rgba(255,214,150,.65), transparent),
          radial-gradient(1.6px 1.6px at 58% 21%, rgba(255,214,150,.45), transparent),
          radial-gradient(1.6px 1.6px at 67% 38%, rgba(255,214,150,.70), transparent),
          radial-gradient(1.6px 1.6px at 83% 27%, rgba(255,214,150,.50), transparent),
          radial-gradient(1.6px 1.6px at 90% 41%, rgba(255,214,150,.60), transparent),
          linear-gradient(180deg, #0c111c 0%, #141a27 44%, #231b16 60%, #1b140f 100%);
      }
      .scene.photo::after { content: ""; position: absolute; inset: 0; background: rgba(8,9,12,.28); }
      .rain {
        position: absolute; inset: -40px; opacity: .55; pointer-events: none;
        background-image:
          repeating-linear-gradient(103deg, transparent 0 37px, rgba(190,210,255,.06) 37px 38px),
          repeating-linear-gradient(98deg, transparent 0 61px, rgba(190,210,255,.045) 61px 62px);
        animation: rain 1.4s linear infinite;
      }
      .scene.photo .rain { display: none; }
      @keyframes rain { to { transform: translate(-10px, 40px); } }
      @media (prefers-reduced-motion: reduce) { .rain { animation: none; } }

      .center { position: relative; width: min(620px, 100%); display: flex; flex-direction: column; align-items: center; }
      /* The composer card, drawn like X's own draft window: black, avatar beside the text, a blue
         "Everyone can reply" line, a rule, blue tools and a white Post pill. */
      .card {
        width: 100%; padding: 12px 16px 12px; border-radius: 16px; background: #000;
        border: 1px solid #2f3336; box-shadow: 0 0 0 1px rgba(255,255,255,.04), 0 24px 70px rgba(0,0,0,.6);
      }
      .top { display: flex; align-items: center; justify-content: space-between; height: 34px; margin-bottom: 6px; }
      .close { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 999px; margin-left: -6px; color: #e7e9ea; }
      .close:hover { background: rgba(231,233,234,.1); }
      .drafts-link { color: #1d9bf0; font-weight: 700; font-size: 15px; padding: 0 12px; height: 32px; border-radius: 999px; }
      .drafts-link:hover { background: rgba(29,155,240,.1); }
      .compose { display: flex; gap: 12px; }
      .avatar { width: 40px; height: 40px; flex: none; border-radius: 999px; background: #333639 center / cover no-repeat; }
      .body { flex: 1; min-width: 0; padding-top: 6px; }
      textarea {
        display: block; width: 100%; min-height: 96px; max-height: 46vh; resize: none; overflow-y: auto;
        border: 0; outline: 0; padding: 0; background: transparent; color: #e7e9ea;
        font: 400 20px/1.3 inherit; font-family: inherit;
      }
      textarea::placeholder { color: #71767b; }
      .reply { display: inline-flex; align-items: center; gap: 4px; margin: 10px 0 12px; padding: 2px 8px 2px 0; color: #1d9bf0; font-size: 14px; font-weight: 700; }
      .reply svg { width: 15px; height: 15px; stroke-width: 2; }
      .bar { display: flex; align-items: center; gap: 6px; padding-top: 10px; border-top: 1px solid #2f3336; }
      .tools { display: flex; gap: 0; flex: 1; margin-left: -8px; }
      .tool { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 999px; color: #1d9bf0; }
      .tool:hover { background: rgba(29,155,240,.1); }
      .count { display: flex; align-items: center; gap: 6px; margin-right: 8px; font-size: 13px; font-variant-numeric: tabular-nums; color: #8d8b87; }
      .count svg { width: 22px; height: 22px; transform: rotate(-90deg); stroke-width: 2.4; }
      .count .bg { stroke: rgba(255,255,255,.14); }
      .count .fg { stroke: #1d9bf0; transition: stroke-dashoffset .15s, stroke .2s; }
      .count.warn .fg { stroke: #f5a524; } .count.warn { color: #f5a524; }
      .count.over .fg { stroke: #f4212e; } .count.over { color: #f4212e; }
      .count[hidden] { display: none; }
      .btn { display: inline-flex; flex: none; white-space: nowrap; align-items: center; gap: 7px; height: 40px; padding: 0 18px; border-radius: 999px; font-weight: 600; font-size: 15px; }
      .btn svg { width: 17px; height: 17px; }
      .save { border: 1px solid #536471; color: #e7e9ea; height: 36px; padding: 0 16px; }
      .save:hover:not(:disabled) { background: rgba(255,255,255,.07); }
      .post { background: #eff3f4; color: #0f1419; height: 36px; padding: 0 16px; font-weight: 700; }
      .post:hover:not(:disabled) { background: #d7dbdc; }
      .btn:disabled { opacity: .5; cursor: default; }
      .save:disabled { display: none; }

      /* ---- The chooser: Write, Breathe or Ask Claude ---- */
      .choose { position: relative; width: min(560px, 100%); display: flex; flex-direction: column; gap: 12px; }
      .choose h2 { margin: 0 0 8px; text-align: center; font-size: 28px; font-weight: 800; letter-spacing: -.02em; color: #fff; text-shadow: 0 2px 18px rgba(0,0,0,.5); }
      .choose p.sub { margin: -6px 0 10px; text-align: center; color: rgba(255,255,255,.7); text-shadow: 0 1px 8px rgba(0,0,0,.6); }
      .pick {
        display: flex; align-items: center; gap: 14px; width: 100%; padding: 16px 18px; border-radius: 16px; text-align: left;
        background: rgba(0,0,0,.82); border: 1px solid #2f3336; backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
      }
      .pick:hover { border-color: #536471; background: rgba(16,16,18,.9); }
      .pick svg { width: 24px; height: 24px; }
      .pick b { display: block; font-size: 17px; color: #e7e9ea; }
      .pick span { display: block; font-size: 14px; color: #71767b; margin-top: 2px; }
      .pick.write svg { color: #1d9bf0; } .pick.breathe svg { color: #6ee7b7; } .pick.claude svg { color: #d97757; }
      .askbox { display: none; padding: 14px 16px; border-radius: 16px; background: #000; border: 1px solid #2f3336; }
      .askbox.on { display: block; }
      .askbox textarea { min-height: 56px; font-size: 17px; }
      .askrow { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
      .askrow .status { flex: 1; margin: 0; }
      .askgo { background: #d97757; color: #fff; height: 36px; padding: 0 16px; }
      .view-write .choose, .view-choose .center { display: none; }
      .status { min-height: 20px; margin-top: 10px; font-size: 13px; color: #9a9893; }
      .status.ok { color: #6ee7b7; } .status.err { color: #fca5a5; }
      .status button { color: #e9e7e4; text-decoration: underline; }
      .hint { margin-top: 14px; font-size: 12px; color: rgba(255,255,255,.55); text-shadow: 0 1px 8px rgba(0,0,0,.6); }
      kbd { font: inherit; padding: 1px 5px; border-radius: 5px; background: rgba(255,255,255,.12); }

      @media (max-width: 900px) {
        .app { grid-template-columns: 1fr; }
        aside { display: none; }
        .scene { inset: 0; border-radius: 0; }
      }
    </style>
    <div class="app">
      <aside>
        <div class="brand"><b>𝕏</b> Writer</div>
        <button class="nav new">${icon(ICONS.pen)} New post</button>
        <div class="lists">
          <h3>Drafts</h3><ul class="drafts"></ul>
          <h3>My posts</h3><ul class="posts"></ul>
        </div>
        <div class="foot">
          <button class="nav profile" hidden>${icon(ICONS.user)} My posts on X</button>
          <button class="nav pick-again">${icon(ICONS.leaf)} Breathe or ask Claude</button>
          <button class="nav bgpick" title="Pick a picture for the background (Shift-click to go back to the default)">${icon(ICONS.photo)} Background</button>
          <input class="file" type="file" accept="image/*" hidden>
        </div>
      </aside>
      <main class="view-choose">
        <div class="scene default"><div class="rain"></div></div>
        <div class="choose">
          <h2>X’s feed is closed</h2>
          <p class="sub">Posts and profiles still open. What would you like to do?</p>
          <button class="pick write">${icon(ICONS.pen)}<div><b>Write</b><span>Draft and post, nothing to scroll</span></div></button>
          <button class="pick breathe">${icon(ICONS.leaf)}<div><b>Breathe</b><span>A slow breath, then on to something else</span></div></button>
          <button class="pick claude">${icon(ICONS.spark)}<div><b>Ask Claude</b><span>Claude Code finds it on X for you</span></div></button>
          <div class="askbox">
            <textarea class="askq" placeholder="What should Claude find on X? e.g. reactions to the AI for Science demos, for a memo" rows="2" maxlength="600"></textarea>
            <div class="askrow"><div class="status askstatus">Opens Claude Code in Terminal</div><button class="btn askgo" disabled>Ask Claude</button></div>
          </div>
        </div>
        <div class="center">
          <div class="card">
            <div class="top">
              <button class="close" title="Back to the choices">${icon(ICONS.x)}</button>
              <button class="drafts-link" title="Your drafts are in the list on the left">Drafts</button>
            </div>
            <div class="compose">
              <div class="avatar"></div>
              <div class="body">
                <textarea placeholder="What’s happening?" spellcheck="true" rows="3"></textarea>
                <div class="reply">${icon(ICONS.globe)} Everyone can reply</div>
              </div>
            </div>
            <div class="bar">
              <div class="tools">
                <button class="tool" data-tool="media" title="Add photos or video (opens X's composer)">${icon(ICONS.image)}</button>
                <button class="tool" data-tool="gif" title="Add a GIF (opens X's composer)">${icon(ICONS.gif)}</button>
                <button class="tool" data-tool="poll" title="Make a poll (opens X's composer)">${icon(ICONS.poll)}</button>
                <button class="tool" data-tool="schedule" title="Schedule (opens X's composer)">${icon(ICONS.clock)}</button>
              </div>
              <span class="count" hidden>
                <svg viewBox="0 0 24 24"><circle class="bg" cx="12" cy="12" r="9"/><circle class="fg" cx="12" cy="12" r="9"/></svg>
                <span class="num"></span>
              </span>
              <button class="btn save" disabled>Save draft</button>
              <button class="btn post" disabled>Post</button>
            </div>
            <div class="status"></div>
          </div>
          <div class="hint"><kbd>⌘</kbd> <kbd>↵</kbd> posts · the feed stays closed while you write</div>
        </div>
      </main>
    </div>`;

  const $ = s => root.querySelector(s);
  const text = $(".body textarea"), postBtn = $(".post"), saveBtn = $(".save"), status = $(".card .status");
  const count = $(".count"), ringFg = $(".count .fg");
  const RING = 2 * Math.PI * 9;
  ringFg.style.strokeDasharray = RING;

  // ---- State, kept in storage.local ----
  let drafts = [];     // [{ id, text, at }]
  let posts = [];      // [{ text, at }] sent from here
  let draftId = null;  // the draft open in the composer, if any
  let shown = false, alive = true;

  const store = (o) => chrome.storage.local.set(o).catch(() => {});
  async function load() {
    const r = await chrome.storage.local.get(["writerDrafts", "writerPosts", "writerCurrent", "writerBg"]);
    drafts = r.writerDrafts || [];
    posts = r.writerPosts || [];
    if (r.writerCurrent) { text.value = r.writerCurrent.text || ""; draftId = r.writerCurrent.draftId || null; }
    setBackground(r.writerBg);
    renderLists();
    update();
  }

  // ---- Helpers ----
  // X counts a link as 23 characters; everything else roughly by code point.
  const xLength = s => [...s.replace(/https?:\/\/\S+/g, "x".repeat(23))].length;
  const norm = s => s.replace(/\s+/g, " ").trim();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const v = fn();
      if (v) return v;
    }
    return null;
  }
  const ago = at => {
    const m = Math.round((Date.now() - at) / 60e3);
    if (m < 1) return "now";
    if (m < 60) return m + "m";
    if (m < 1440) return Math.round(m / 60) + "h";
    return Math.round(m / 1440) + "d";
  };
  function say(msg, kind = "") {
    status.className = "status " + kind;
    status.textContent = msg;
  }

  function update() {
    const n = xLength(text.value);
    const empty = !norm(text.value);
    postBtn.disabled = empty;
    saveBtn.disabled = empty;
    count.hidden = empty;
    count.classList.toggle("warn", n > LIMIT - 20 && n <= LIMIT);
    count.classList.toggle("over", n > LIMIT);
    ringFg.style.strokeDashoffset = RING * (1 - Math.min(1, n / LIMIT));
    $(".count .num").textContent = n > LIMIT - 20 ? LIMIT - n : "";
    count.title = n > LIMIT ? "Over 280: X only takes this with Premium" : `${n} of ${LIMIT}`;
    // Grow with the text.
    text.style.height = "auto";
    text.style.height = text.scrollHeight + "px";
  }

  function renderLists() {
    const dl = $(".drafts"), pl = $(".posts");
    dl.textContent = pl.textContent = "";
    if (!drafts.length) dl.innerHTML = `<div class="empty">No drafts yet</div>`;
    for (const d of [...drafts].sort((a, b) => b.at - a.at)) {
      const li = document.createElement("li");
      li.classList.toggle("on", d.id === draftId);
      li.innerHTML = `<button class="open"></button><small></small><button class="del" title="Delete draft">${icon(ICONS.x)}</button>`;
      li.querySelector(".open").textContent = norm(d.text);
      li.querySelector(".open").title = d.text;
      li.querySelector("small").textContent = ago(d.at);
      li.querySelector(".open").onclick = () => openDraft(d.id);
      li.querySelector(".del").onclick = () => deleteDraft(d.id);
      dl.appendChild(li);
    }
    if (!posts.length) pl.innerHTML = `<div class="empty">Posts you send from here show up here</div>`;
    for (const p of [...posts].sort((a, b) => b.at - a.at).slice(0, 50)) {
      const li = document.createElement("li");
      li.innerHTML = `<button class="open"></button><small></small>`;
      li.querySelector(".open").textContent = norm(p.text);
      li.querySelector(".open").title = p.text + "\n\nClick to copy";
      li.querySelector("small").textContent = ago(p.at);
      li.querySelector(".open").onclick = () => navigator.clipboard.writeText(p.text).then(() => say("Copied", "ok"), () => {});
      pl.appendChild(li);
    }
  }

  const saveCurrent = () => store({ writerCurrent: { text: text.value, draftId } });
  const persistDrafts = () => store({ writerDrafts: drafts });

  // Save what's in the composer as a draft (updating the open one). Returns its id.
  function saveDraft() {
    const t = text.value;
    if (!norm(t)) return null;
    let d = drafts.find(x => x.id === draftId);
    if (d) { d.text = t; d.at = Date.now(); }
    else { d = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: t, at: Date.now() }; drafts.push(d); }
    draftId = d.id;
    persistDrafts();
    saveCurrent();
    renderLists();
    return d.id;
  }

  function setComposer(t, id) {
    text.value = t;
    draftId = id;
    saveCurrent();
    renderLists();
    update();
    say("");
    text.focus();
    text.setSelectionRange(t.length, t.length);
  }

  function openDraft(id) {
    if (id === draftId) return text.focus();
    const current = drafts.find(x => x.id === draftId);
    // Don't lose unsaved words: keep them as a draft before switching.
    if (norm(text.value) && (!current || current.text !== text.value)) saveDraft();
    const d = drafts.find(x => x.id === id);
    if (d) setComposer(d.text, d.id);
  }

  function deleteDraft(id) {
    drafts = drafts.filter(x => x.id !== id);
    persistDrafts();
    if (id === draftId) { draftId = null; saveCurrent(); }
    renderLists();
  }

  function newPost() {
    if (norm(text.value)) saveDraft();
    setComposer("", null);
  }

  // Click one of X's own links so it navigates inside the app (no reload).
  function xNavigate(selector, fallback) {
    const a = document.querySelector(selector);
    if (a) a.click(); else location.assign(fallback);
  }

  // ---- Posting through X's own composer ----
  const inlineEditor = () => document.querySelector('[data-testid="primaryColumn"] [data-testid="tweetTextarea_0"]');
  const inlineButton = () => document.querySelector('[data-testid="primaryColumn"] [data-testid="tweetButtonInline"]');
  const enabled = b => b && b.getAttribute("aria-disabled") !== "true" && !b.disabled;

  // Put t into one of X's editors: paste first (keeps line breaks), typing as a fallback.
  async function fill(editor, t) {
    editor.focus();
    document.execCommand("selectAll");
    document.execCommand("delete");
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    if (await waitFor(() => norm(editor.innerText) === norm(t), 1200)) return true;
    editor.focus();
    document.execCommand("selectAll");
    document.execCommand("insertText", false, t);
    return !!(await waitFor(() => norm(editor.innerText) === norm(t), 1200));
  }

  let posting = false;
  async function post() {
    const t = text.value;
    if (posting || !norm(t)) return;
    posting = true;
    postBtn.disabled = saveBtn.disabled = true;
    say("Posting…");
    try {
      // The inline composer only lives on the home page; go there first from explore.
      if (!inlineEditor()) xNavigate('a[data-testid="AppTabBar_Home_Link"]', "/home");
      const editor = await waitFor(inlineEditor, 6000);
      if (!editor || !(await fill(editor, t))) throw new Error("X's composer didn't take the text");
      const button = await waitFor(() => enabled(inlineButton()) && inlineButton(), 3000);
      if (!button) throw new Error(xLength(t) > LIMIT ? "X won't take more than 280 characters on this account" : "X's Post button stayed off");
      button.click();
      // X empties its box once the post is sent.
      if (!(await waitFor(() => !norm(inlineEditor()?.innerText || ""), 10000))) throw new Error("X didn't confirm the post");
      posts.push({ text: t, at: Date.now() });
      if (draftId) drafts = drafts.filter(x => x.id !== draftId);
      await store({ writerPosts: posts.slice(-500), writerDrafts: drafts });
      setComposer("", null);
      say("Posted ✓", "ok");
      setTimeout(() => status.textContent === "Posted ✓" && say(""), 4000);
    } catch (e) {
      status.className = "status err";
      status.textContent = e.message + ". ";
      const b = document.createElement("button");
      b.textContent = "Open it in X's composer";
      b.onclick = () => handOff();
      status.appendChild(b);
      text.focus();
    } finally {
      posting = false;
      update();
    }
  }

  // Photos, GIFs, polls, scheduling: hand the text to X's full composer. It's kept as a draft too.
  async function handOff() {
    const t = text.value;
    if (norm(t)) saveDraft();
    const btn = document.querySelector('a[data-testid="SideNav_NewTweet_Button"]');
    if (btn) {
      btn.click();
      const editor = await waitFor(() => document.querySelector('[role="dialog"] [data-testid="tweetTextarea_0"]'), 4000);
      if (editor) {
        if (norm(t)) await fill(editor, t);
        return;
      }
    }
    location.assign("/intent/post" + (norm(t) ? "?text=" + encodeURIComponent(t) : ""));
  }

  // ---- Background picture ----
  function setBackground(dataUrl) {
    const scene = $(".scene");
    scene.classList.toggle("default", !dataUrl);
    scene.classList.toggle("photo", !!dataUrl);
    scene.style.backgroundImage = dataUrl ? `url("${dataUrl}")` : "";
  }
  // Shrink the picture so it fits in storage, and keep it as a data URL (x.com won't load other hosts).
  async function pickBackground(file) {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL("image/jpeg", 0.84);
    await store({ writerBg: url });
    setBackground(url);
  }

  // ---- Wiring ----
  text.addEventListener("input", () => { update(); saveCurrent(); if (status.classList.contains("err")) say(""); });
  text.addEventListener("keydown", e => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); post(); }
    if (e.key === "s" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (saveDraft()) say("Saved to drafts", "ok"); }
  });
  postBtn.onclick = post;
  saveBtn.onclick = () => { if (saveDraft()) say("Saved to drafts", "ok"); };
  $(".new").onclick = newPost;
  for (const b of root.querySelectorAll(".tool")) b.onclick = handOff;
  const file = $(".file");
  $(".bgpick").onclick = e => {
    if (e.shiftKey) { store({ writerBg: "" }); setBackground(""); return; }
    file.click();
  };
  file.onchange = () => { if (file.files[0]) pickBackground(file.files[0]).catch(() => say("Couldn't use that picture", "err")); file.value = ""; };

  // ---- The chooser: Write, Breathe or Ask Claude. Picking Write lasts for this tab. ----
  const main = $("main");
  let view = sessionStorage.getItem("sbXChoice") === "write" ? "write" : "choose";
  function setView(v) {
    view = v;
    main.className = "view-" + v;
    if (v === "write") { sessionStorage.setItem("sbXChoice", "write"); setTimeout(() => text.focus(), 30); }
    else sessionStorage.removeItem("sbXChoice");
  }
  $(".pick.write").onclick = () => setView("write");
  $(".pick.breathe").onclick = () => location.assign(chrome.runtime.getURL("blocked.html?from=x.com#" + location.href));
  const askbox = $(".askbox"), askq = $(".askq"), askgo = $(".askgo"), askstatus = $(".askstatus");
  $(".pick.claude").onclick = () => { askbox.classList.add("on"); askq.focus(); };
  askq.addEventListener("input", () => {
    askgo.disabled = askq.value.trim().split(/\s+/).filter(w => w.length > 1).length < 2;
    askstatus.className = "status askstatus";
    askstatus.textContent = "Opens Claude Code in Terminal";
  });
  askq.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!askgo.disabled) askgo.click(); } });
  askgo.onclick = async () => {
    askgo.disabled = true;
    askstatus.textContent = "Starting Claude…";
    let res;
    try { res = await chrome.runtime.sendMessage({ type: "askClaude", site: "x.com", query: askq.value, url: location.href }); }
    catch (e) { res = { ok: false, problem: String(e?.message || e) }; }
    if (res?.ok) { askstatus.className = "status askstatus ok"; askstatus.textContent = "Claude is on it in Terminal ✓"; askq.value = ""; }
    else {
      askstatus.className = "status askstatus err";
      askstatus.textContent = /native messaging host/i.test(res?.problem || "") ? "Run tools/ask-claude/install.sh once to set this up" : (res?.problem || "Claude didn't start");
      askgo.disabled = false;
    }
  };
  $(".close").onclick = () => setView("choose");
  $(".pick-again").onclick = () => setView("choose");
  $(".drafts-link").onclick = () => {
    const first = root.querySelector(".drafts li .open");
    if (first) first.focus(); else say("No drafts yet: Save draft keeps one here");
  };

  // Your picture and profile, read from X's own sidebar (it's under the writer).
  const PROFILE = 'a[data-testid="AppTabBar_Profile_Link"]';
  function fromPage() {
    const img = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"] img');
    if (img?.src) $(".avatar").style.backgroundImage = `url("${img.src}")`;
    const a = document.querySelector(PROFILE);
    $(".profile").hidden = !a;
    if (a) $(".profile").onclick = () => xNavigate(PROFILE, a.href);
  }

  // Keys typed in the writer shouldn't reach X's shortcuts (n, j, k, /).
  for (const t of ["keydown", "keyup", "keypress"]) host.addEventListener(t, e => e.stopPropagation());

  // ---- Show on feed pages, hide everywhere else ----
  function mount() {
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (!pageStyle.isConnected) (document.head || document.documentElement).appendChild(pageStyle);
  }

  function setShown(show, coverFeed) {
    if (coverFeed) document.documentElement.setAttribute("data-sb-writer", "");
    else document.documentElement.removeAttribute("data-sb-writer");
    if (show === shown) return;
    shown = show;
    host.style.display = show ? "block" : "none";
    if (show) {
      renderLists(); // refresh the "5m ago" times
      fromPage();
      setView(view);
      if (!posting && view === "write") setTimeout(() => text.focus(), 50);
    }
  }

  let checking = 0;
  async function recheck() {
    if (!alive) return;
    mount();
    const write = isWritePath(), compose = COMPOSE_PATHS.test(location.pathname);
    if (!write && !compose) return setShown(false, false);
    const id = ++checking;
    let res;
    try { res = await chrome.runtime.sendMessage({ type: "writer", url: location.href }); }
    catch { return teardown(); } // the extension was reloaded
    if (id !== checking) return;
    // While posting we hop from explore to home: stay up the whole time.
    setShown((write && !!res?.show) || (posting && shown), !!res?.show);
  }

  function teardown() {
    alive = false;
    clearInterval(watch);
    host.remove();
    pageStyle.remove();
    document.documentElement.removeAttribute("data-sb-writer");
    window.__siteBlockerWriter = null;
  }

  let lastPath = location.pathname;
  const watch = setInterval(() => {
    if (location.pathname !== lastPath) { lastPath = location.pathname; recheck(); }
    else if (shown) mount(); // X sometimes rebuilds the page
  }, 400);

  window.__siteBlockerWriter = { recheck };
  mount();
  load().then(recheck, recheck);
})();
