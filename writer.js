// Write-only x.com. X's feed pages (home, explore) are covered, and you pick what to do instead:
// Write (a quiet composer styled like X's own, with your drafts and the posts you sent from here),
// Breathe (the breathe page), or Ask Claude (Claude Code finds it for you in Claude in Chrome).
// Every other X page (a post, a profile) opens normally; background.js decides which is which.
//
// Posting goes through X's own composer: the text is pasted into the inline box at the top of
// the home page (hidden under the writer) and its Post button is pressed, so X does the sending.
// Photos and video are given to that box's own upload input. GIFs, polls, emoji and scheduling
// hand the text and files to X's full composer instead.
//
// background.js injects this on every x.com page and again on each navigation; a second
// injection just re-checks. Drafts, sent posts and the background live in storage.local.
(() => {
  if (window.__siteBlockerWriter) return void window.__siteBlockerWriter.recheck();

  const LIMIT = 280;
  const COMPOSE_PATHS = /^\/(compose|intent|i\/foundmedia)\//;                          // X's composer, over the writer's page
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
    smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5c1.8 2.3 5.2 2.3 7 0M9 9.5v.5M15 9.5v.5",
    leaf: "M5 19c0-8 5-14 15-14 0 10-6 15-14 15M5 19l7-7",
    spark: "M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6z",
  };

  // Sizes and colours are measured from X's own page: a 600px card, 20/24 TwitterChirp (already
  // loaded by the page), 36px Post pill, grey tools. The theme follows X's (see syncTheme).
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      .app {
        --bg: #000; --card: #141414; --text: #e7e9ea; --muted: #71767b; --line: #2f3336; --tool: #8b9095;
        --hover: rgba(231,233,234,.1); --blue: #1d9bf0; --post: #eff3f4; --post-text: #0f1419; --post-hover: #d7dbdc;
        --shadow: 0 24px 80px rgba(0,0,0,.55); --on-scene: #fff; --on-scene-muted: rgba(255,255,255,.72);
        position: absolute; inset: 0; display: grid; grid-template-columns: 275px 1fr;
        color: var(--text); background: var(--bg);
        font: 400 15px/20px TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .app.light {
        --bg: #fff; --card: #fff; --text: #0f1419; --muted: #536471; --line: #eff3f4; --tool: #536471;
        --hover: rgba(15,20,25,.08); --post: #0f1419; --post-text: #fff; --post-hover: #272c30;
        --shadow: 0 0 0 1px #e1e8ed, 0 8px 28px rgba(101,119,134,.16); --on-scene: #0f1419; --on-scene-muted: #536471;
      }
      svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
      svg.x-own { fill: currentColor; stroke: none; } /* icons borrowed from the page */
      button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; padding: 0; }
      button:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }

      /* ---- Sidebar, laid out like X's ---- */
      aside { display: flex; flex-direction: column; min-height: 0; padding: 4px 12px 12px; background: var(--bg); border-right: 1px solid var(--line); z-index: 1; }
      .brand { width: 52px; height: 52px; display: grid; place-items: center; font-size: 28px; line-height: 1; }
      .brand svg { width: 28px; height: 28px; }
      .nav { display: flex; align-items: center; gap: 18px; padding: 12px; border-radius: 999px; align-self: flex-start; font-size: 20px; line-height: 24px; text-align: left; }
      .nav svg { width: 26px; height: 26px; }
      .nav:hover { background: var(--hover); }
      .new { width: 90%; height: 52px; margin: 12px 0 4px; border-radius: 999px; background: var(--post); color: var(--post-text); font-size: 17px; font-weight: 700; }
      .new:hover { background: var(--post-hover); }
      .lists { flex: 1; min-height: 0; overflow-y: auto; margin-top: 12px; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
      h3 { margin: 14px 12px 4px; font-size: 15px; font-weight: 700; }
      ul { list-style: none; margin: 0; padding: 0; }
      li { display: flex; align-items: center; border-radius: 12px; }
      li:hover, li.on { background: var(--hover); }
      li > button.open { flex: 1; min-width: 0; padding: 9px 12px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      li > button.del { display: none; padding: 6px 10px; color: var(--muted); }
      li > button.del svg { width: 14px; height: 14px; }
      li:hover > button.del, li > button.del:focus-visible { display: block; }
      li > button.del:hover { color: var(--text); }
      li small { flex: none; padding-right: 12px; font-size: 13px; color: var(--muted); }
      li:hover small { display: none; }
      .empty { padding: 4px 12px; color: var(--muted); }
      .foot { display: flex; flex-direction: column; padding-top: 8px; }
      .foot .nav { font-size: 15px; line-height: 20px; gap: 12px; padding: 9px 12px; color: var(--muted); }
      .foot .nav svg { width: 20px; height: 20px; }
      .foot .nav:hover { color: var(--text); }
      .profile { display: flex; align-items: center; gap: 12px; padding: 12px; margin-top: 4px; border-radius: 999px; text-align: left; }
      .profile:hover { background: var(--hover); }
      .profile b, .profile span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 165px; }
      .profile span { color: var(--muted); }

      /* ---- Behind the card: aurora when X is dark, plain when it's light, or your picture ---- */
      main { position: relative; min-width: 0; display: flex; flex-direction: column; align-items: center; padding: 11vh 24px 24px; overflow-y: auto; }
      main.view-choose { justify-content: center; padding-top: 24px; }
      .scene { position: absolute; inset: 0; overflow: hidden; background: #02050b center / cover no-repeat; }
      .scene.aurora {
        background-image:
          radial-gradient(60% 45% at 30% 38%, rgba(40,220,150,.30), transparent 70%),
          radial-gradient(50% 40% at 72% 30%, rgba(110,80,230,.26), transparent 70%),
          linear-gradient(180deg, #050a1a, #02050b 70%);
      }
      .scene canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: none; }
      .scene.aurora canvas.on { display: block; }
      .scene.photo::after { content: ""; position: absolute; inset: 0; background: rgba(0,0,0,.28); }
      .scene.plain { background: var(--bg); }

      /* ---- The composer ---- */
      .center { position: relative; width: 100%; max-width: 600px; }
      .card { width: 100%; border-radius: 16px; background: var(--card); box-shadow: var(--shadow); }
      .card.drop { outline: 2px solid var(--blue); outline-offset: 2px; }
      .top { display: flex; align-items: center; height: 53px; padding: 0 16px 0 8px; }
      .close { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 999px; }
      .close:hover { background: var(--hover); }
      .link { height: 32px; padding: 0 16px; border-radius: 999px; color: var(--blue); font-size: 14px; font-weight: 700; }
      .link:hover { background: rgba(29,155,240,.1); }
      .save { margin-left: auto; } .save:disabled { visibility: hidden; }
      .compose { display: flex; gap: 11px; padding: 16px 16px 0; }
      .avatar { width: 40px; height: 40px; flex: none; border-radius: 999px; background: var(--line) center / cover no-repeat; }
      .body { flex: 1; min-width: 0; max-height: 52vh; overflow-y: auto; padding-top: 6px; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
      textarea {
        display: block; width: 100%; min-height: 96px; resize: none; overflow: hidden;
        border: 0; outline: 0; padding: 0; background: transparent; color: var(--text); caret-color: var(--blue);
        font-family: inherit; font-size: 20px; line-height: 24px;
      }
      textarea::placeholder { color: var(--muted); opacity: 1; }
      .has-media textarea { min-height: 24px; margin-bottom: 12px; }
      .media { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .media:empty { display: none; }
      .shot { position: relative; height: 288px; border-radius: 16px; overflow: hidden; background: #000; }
      .shot:only-child { grid-column: 1 / -1; height: auto; min-height: 120px; }
      .shot img, .shot video { display: block; width: 100%; height: 100%; object-fit: cover; }
      .shot:only-child img, .shot:only-child video { height: auto; max-height: 420px; object-fit: contain; }
      .media.many .shot { height: 180px; }
      .shot button { position: absolute; top: 4px; right: 4px; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 999px; color: #fff; background: rgba(15,20,25,.75); }
      .shot button:hover { background: rgba(39,44,48,.85); }
      .shot button svg { width: 18px; height: 18px; }
      .reply { display: inline-flex; align-items: center; gap: 4px; margin: 10px 0 10px 43px; padding: 0 12px 0 8px; height: 24px; border-radius: 999px; color: var(--blue); font-size: 14px; font-weight: 700; }
      .reply:hover { background: rgba(29,155,240,.1); }
      .reply svg { width: 16px; height: 16px; }
      .bar { display: flex; align-items: center; margin: 0 16px; min-height: 56px; border-top: 1px solid var(--line); }
      .tools { display: flex; flex: 1; margin-left: -6px; gap: 4px; }
      .tool { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 999px; color: var(--tool); }
      .tool:hover { background: var(--hover); color: var(--text); }
      .count { display: flex; align-items: center; gap: 6px; margin-right: 12px; font-size: 13px; font-variant-numeric: tabular-nums; color: var(--muted); }
      .count svg { width: 24px; height: 24px; transform: rotate(-90deg); stroke-width: 2; }
      .count .bg { stroke: var(--line); }
      .count .fg { stroke: var(--blue); transition: stroke-dashoffset .15s, stroke .2s; }
      .count.warn .fg { stroke: #ffd400; }
      .count.over .fg { stroke: #f4212e; } .count.over { color: #f4212e; }
      .btn { flex: none; height: 36px; padding: 0 16px; border-radius: 999px; font-size: 15px; font-weight: 700; white-space: nowrap; }
      .post { background: var(--post); color: var(--post-text); }
      .post:hover:not(:disabled) { background: var(--post-hover); }
      .btn:disabled { opacity: .5; cursor: default; }
      .status { padding: 0 16px 14px; font-size: 14px; color: var(--muted); }
      .status:empty { display: none; }
      .status.ok { color: #00ba7c; } .status.err { color: #f4212e; }
      .status button { color: var(--blue); }
      .status button:hover { text-decoration: underline; }

      /* ---- The chooser: Write, Breathe or Ask Claude ---- */
      .choose { position: relative; width: 100%; max-width: 520px; display: flex; flex-direction: column; gap: 12px; }
      .choose h2 { margin: 0; text-align: center; font-size: 31px; line-height: 36px; font-weight: 800; color: var(--on-scene); }
      .choose p.sub { margin: 0 0 12px; text-align: center; color: var(--on-scene-muted); }
      .pick { display: flex; align-items: center; gap: 16px; width: 100%; padding: 16px; border-radius: 16px; text-align: left; background: var(--card); box-shadow: var(--shadow); }
      .pick:hover { background: color-mix(in srgb, var(--card) 92%, var(--text)); }
      .pick svg { width: 24px; height: 24px; }
      .pick b { display: block; font-size: 17px; }
      .pick span { display: block; color: var(--muted); }
      .askbox { display: none; padding: 16px 16px 12px; border-radius: 16px; background: var(--card); box-shadow: var(--shadow); }
      .askbox.on { display: block; }
      .askbox textarea { min-height: 72px; font-size: 17px; }
      .askrow { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
      .askrow .status { flex: 1; padding: 0; }
      .askgo { background: var(--post); color: var(--post-text); }
      .view-write .choose, .view-choose .center { display: none; }

      @media (max-width: 900px) {
        .app { grid-template-columns: 1fr; }
        aside { display: none; }
        .app.lists-open aside { display: flex; position: absolute; inset: 0 auto 0 0; width: 275px; }
      }
    </style>
    <div class="app">
      <aside>
        <div class="brand">𝕏</div>
        <button class="nav pick-again">${icon(ICONS.leaf)} Breathe or Claude</button>
        <button class="new">New post</button>
        <div class="lists">
          <h3>Drafts</h3><ul class="drafts"></ul>
          <h3>Sent from here</h3><ul class="posts"></ul>
        </div>
        <div class="foot">
          <button class="nav bgpick">${icon(ICONS.photo)} Background picture</button>
          <button class="nav bgreset" hidden>${icon(ICONS.x)} Remove picture</button>
          <input class="file" type="file" accept="image/*" hidden>
        </div>
        <button class="profile" title="See your posts on X" hidden><div class="avatar"></div><div><b class="who"></b><span class="handle"></span></div></button>
      </aside>
      <main class="view-choose">
        <div class="scene aurora"><canvas></canvas></div>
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
              <button class="close" aria-label="Back to the choices" title="Back to the choices">${icon(ICONS.x)}</button>
              <button class="link save" title="Save draft (⌘S)" disabled>Save</button>
              <button class="link drafts-link">Drafts</button>
            </div>
            <div class="compose">
              <div class="avatar"></div>
              <div class="body">
                <textarea placeholder="What’s happening?" aria-label="Post text" spellcheck="true" rows="1"></textarea>
                <div class="media"></div>
              </div>
            </div>
            <button class="reply" title="Change who can reply (opens X's composer)">${icon(ICONS.globe)} Everyone can reply</button>
            <div class="bar">
              <div class="tools">
                <button class="tool" data-tool="media" aria-label="Add photos or video" title="Add photos or video">${icon(ICONS.image)}</button>
                <button class="tool" data-tool="gif" aria-label="Add a GIF" title="Add a GIF (opens X's composer)">${icon(ICONS.gif)}</button>
                <button class="tool" data-tool="poll" aria-label="Add a poll" title="Add a poll (opens X's composer)">${icon(ICONS.poll)}</button>
                <button class="tool" data-tool="emoji" aria-label="Add emoji" title="Add emoji (opens X's composer)">${icon(ICONS.smile)}</button>
                <button class="tool" data-tool="schedule" aria-label="Schedule post" title="Schedule post (opens X's composer)">${icon(ICONS.clock)}</button>
              </div>
              <input class="attach" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime" multiple hidden>
              <span class="count" hidden>
                <svg viewBox="0 0 24 24"><circle class="bg" cx="12" cy="12" r="9"/><circle class="fg" cx="12" cy="12" r="9"/></svg>
                <span class="num"></span>
              </span>
              <button class="btn post" title="Post (⌘↵)" disabled>Post</button>
            </div>
            <div class="status"></div>
          </div>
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
  let media = [];      // [{ file, url }] attached to the open post. Kept in memory only.
  const draftMedia = new Map(); // draft id -> its media, for as long as this tab is open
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
    postBtn.disabled = posting || (empty && !media.length);
    saveBtn.disabled = posting || empty;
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

  // ---- Photos and video ----
  const MAX_MEDIA = 4;
  const MEDIA_TYPES = $(".attach").accept.split(",");
  function renderMedia() {
    const box = $(".media");
    box.textContent = "";
    box.classList.toggle("many", media.length > 2);
    $(".card").classList.toggle("has-media", !!media.length);
    for (const m of media) {
      const shot = document.createElement("div");
      shot.className = "shot";
      const el = document.createElement(m.file.type.startsWith("video/") ? "video" : "img");
      if (el.tagName === "VIDEO") { el.controls = true; el.muted = true; } else el.alt = m.file.name;
      el.src = m.url;
      const x = document.createElement("button");
      x.innerHTML = icon(ICONS.x);
      x.title = "Remove";
      x.setAttribute("aria-label", "Remove " + m.file.name);
      x.onclick = () => { if (posting) return; URL.revokeObjectURL(m.url); media = media.filter(o => o !== m); renderMedia(); update(); text.focus(); };
      shot.append(el, x);
      box.appendChild(shot);
    }
  }
  function addMedia(files) {
    if (posting) return;
    const ok = [...files].filter(f => MEDIA_TYPES.includes(f.type));
    const room = MAX_MEDIA - media.length;
    media = media.concat(ok.slice(0, room).map(file => ({ file, url: URL.createObjectURL(file) })));
    if (ok.length < files.length) say("X takes JPG, PNG, WebP, GIF, MP4 and MOV files", "err");
    else if (ok.length > room) say(`X takes up to ${MAX_MEDIA} photos or videos in a post`, "err");
    else say("");
    renderMedia();
    update();
    text.focus();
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
      li.querySelector(".open").textContent = norm(p.text) || "Photo or video";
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
    draftMedia.set(d.id, media);
    persistDrafts();
    saveCurrent();
    renderLists();
    return d.id;
  }

  function setComposer(t, id) {
    text.value = t;
    draftId = id;
    media = draftMedia.get(id) || [];
    renderMedia();
    saveCurrent();
    renderLists();
    update();
    say("");
    text.focus();
    text.setSelectionRange(t.length, t.length);
  }

  function openDraft(id) {
    if (posting || id === draftId) return text.focus();
    const current = drafts.find(x => x.id === draftId);
    // Don't lose unsaved words: keep them as a draft before switching.
    if (norm(text.value) && (!current || current.text !== text.value || media.length)) saveDraft();
    const d = drafts.find(x => x.id === id);
    if (d) setComposer(d.text, d.id);
  }

  function deleteDraft(id) {
    drafts = drafts.filter(x => x.id !== id);
    draftMedia.delete(id);
    persistDrafts();
    if (id === draftId) { draftId = null; saveCurrent(); }
    renderLists();
  }

  function newPost() {
    if (posting) return;
    setView("write");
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

  // Give files to one of X's composers through its own upload box, so X does the uploading.
  async function attach(scope, files) {
    const input = await waitFor(() => scope()?.querySelector('input[data-testid="fileInput"]'), 4000);
    if (!input) return false;
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return !!(await waitFor(() => scope()?.querySelectorAll('[data-testid="attachments"] :is(img, video)').length >= files.length, 15000));
  }
  const column = () => document.querySelector('[data-testid="primaryColumn"]');
  const dialog = () => document.querySelector('[role="dialog"]');
  const inlineMedia = () => column()?.querySelector('[data-testid="attachments"]');

  // A failed try can leave its photos in X's inline box; take them out so they don't post twice.
  async function clearInlineMedia() {
    for (let i = 0; i < 8 && inlineMedia(); i++) {
      const b = inlineMedia().querySelector('[aria-label="Remove media"]');
      if (!b) break;
      b.click();
      await sleep(250);
    }
    if (inlineMedia()) throw new Error("X's composer is still holding an earlier photo");
  }

  let posting = false;
  async function post() {
    const t = text.value, files = media.map(m => m.file);
    if (posting || (!norm(t) && !files.length)) return;
    posting = true;
    text.readOnly = true;
    update();
    say(files.length ? "Uploading…" : "Posting…");
    try {
      // The inline composer only lives on the home page; go there first from explore.
      if (!inlineEditor()) xNavigate('a[data-testid="AppTabBar_Home_Link"]', "/home");
      const editor = await waitFor(inlineEditor, 6000);
      if (!editor) throw new Error("X's composer didn't open");
      await clearInlineMedia();
      if (!(await fill(editor, t))) throw new Error("X's composer didn't take the text");
      if (files.length && !(await attach(column, files))) throw new Error("X didn't take the attachment");
      // With video, X keeps Post off until it has processed the file.
      const button = await waitFor(() => enabled(inlineButton()) && inlineButton(), files.length ? 120000 : 3000);
      if (!button) throw new Error(xLength(t) > LIMIT ? "X won't take more than 280 characters on this account" : "X's Post button stayed off");
      button.click();
      // X empties its box once the post is sent.
      const sent = () => inlineEditor() && !norm(inlineEditor().innerText) && !inlineMedia();
      if (!(await waitFor(sent, files.length ? 180000 : 10000))) throw new Error("X didn't confirm the post, so check your profile before trying again");
      posts.push({ text: t, at: Date.now() });
      if (draftId) { drafts = drafts.filter(x => x.id !== draftId); draftMedia.delete(draftId); }
      await store({ writerPosts: posts.slice(-500), writerDrafts: drafts });
      for (const m of media) URL.revokeObjectURL(m.url);
      setComposer("", null);
      say("Your post was sent", "ok");
      setTimeout(() => status.textContent === "Your post was sent" && say(""), 4000);
    } catch (e) {
      status.className = "status err";
      status.textContent = e.message + ". ";
      const b = document.createElement("button");
      b.textContent = "Open in X's composer";
      b.onclick = () => handOff();
      status.appendChild(b);
    } finally {
      posting = false;
      text.readOnly = false;
      update();
      text.focus();
    }
  }

  // GIFs, polls, emoji, scheduling: hand the text and files to X's full composer and press the
  // matching button there. The text is kept as a draft too.
  const X_TOOLS = {
    media: '[aria-label="Add photos or video"]', gif: '[data-testid="gifSearchButton"]', poll: '[data-testid="createPollButton"]',
    emoji: '[aria-label="Add emoji"]', schedule: '[data-testid="scheduleOption"]',
  };
  async function handOff(tool) {
    if (posting) return;
    const t = text.value, files = media.map(m => m.file);
    if (norm(t)) saveDraft();
    const btn = document.querySelector('a[data-testid="SideNav_NewTweet_Button"]');
    if (btn) {
      btn.click();
      const editor = await waitFor(() => dialog()?.querySelector('[data-testid="tweetTextarea_0"]'), 4000);
      if (editor) {
        if (norm(t)) await fill(editor, t);
        if (files.length) await attach(dialog, files);
        if (tool) dialog()?.querySelector(X_TOOLS[tool])?.click();
        return;
      }
    }
    location.assign("/intent/post" + (norm(t) ? "?text=" + encodeURIComponent(t) : ""));
  }

  // ---- Theme and background ----
  let photo = "";
  function syncTheme() {
    // X paints its theme on <body>: white, black, or dim blue.
    const [r, g, b, a = 1] = (getComputedStyle(document.body || document.documentElement).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    const light = a > 0 ? r + g + b > 380 : matchMedia("(prefers-color-scheme: light)").matches;
    $(".app").classList.toggle("light", light);
    $(".scene").className = "scene " + (photo ? "photo" : light ? "plain" : "aurora");
    if (shown && !photo && !light) aurora.start(); else aurora.stop();
  }
  function setBackground(dataUrl) {
    photo = dataUrl || "";
    $(".scene").style.backgroundImage = photo ? `url("${photo}")` : "";
    $(".bgreset").hidden = !photo;
    syncTheme();
  }

  // Slow curtains of light over a night sky, drawn a little under full size at 30 frames a second.
  // Without WebGL the CSS gradient on .scene.aurora shows instead.
  const aurora = (() => {
    const canvas = $(".scene canvas");
    let gl, uTime, uSize, frame = 0, last = 0;
    const FRAG = `
      precision highp float;
      uniform float T; uniform vec2 R;
      float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { return n(p) * .55 + n(p * 2.1 + 7.) * .3 + n(p * 4.3 + 19.) * .15; }
      vec3 curtain(vec2 u, float s, float base, float tall) {
        float x = u.x * 1.5 + s * 9. + (fbm(vec2(u.x * 1.3 + s, T * .035)) - .5) * 1.6;
        float foot = base + (fbm(vec2(x * .9, T * .045 + s * 3.)) - .5) * .42;
        float d = u.y - foot;
        float rays = .45 + .55 * n(vec2(x * 16., T * .22 + s)) * (.6 + .6 * n(vec2(x * 41., T * .3)));
        float glow = smoothstep(-.035, .05, d) * exp(-max(d, 0.) / (tall * (.6 + .8 * n(vec2(x * 5., T * .1)))));
        float patchy = smoothstep(.25, .75, fbm(vec2(x * .7 - T * .02, s * 5.)));
        vec3 c = mix(vec3(.10, .95, .55), vec3(.10, .62, .85), smoothstep(0., .22, d));
        c = mix(c, vec3(.48, .24, .92), smoothstep(.12, .5, d));
        return c * glow * rays * patchy;
      }
      void main() {
        vec2 q = gl_FragCoord.xy / R, u = vec2(q.x * R.x / R.y, q.y);
        vec3 c = mix(vec3(.006, .014, .03), vec3(.012, .02, .06), q.y);
        c += curtain(u, .0, .46, .26) * .85 + curtain(u, 1.7, .58, .20) * .55 + curtain(u, 3.1, .34, .16) * .35;
        c += vec3(.01, .07, .05) * exp(-abs(q.y - .38) * 5.);
        vec2 g = u * 90.; float st = h(floor(g));
        c += step(.988, st) * smoothstep(.22, 0., length(fract(g) - .5)) * (.25 + .5 * h(floor(g) + 3.)) * smoothstep(.25, .7, q.y);
        c = 1. - exp(-c * 1.35);
        gl_FragColor = vec4(c + (h(gl_FragCoord.xy + fract(T)) - .5) / 160., 1.);
      }`;
    function init() {
      gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
      if (!gl) return false;
      const prog = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }"], [gl.FRAGMENT_SHADER, FRAG]]) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        gl.attachShader(prog, sh);
      }
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const p = gl.getAttribLocation(prog, "p");
      gl.enableVertexAttribArray(p);
      gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      uTime = gl.getUniformLocation(prog, "T");
      uSize = gl.getUniformLocation(prog, "R");
      canvas.classList.add("on");
      return true;
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    function draw(now) {
      frame = requestAnimationFrame(draw);
      if (now - last < (still.matches ? 1000 : 32)) return;
      last = now;
      const w = Math.max(1, Math.round(canvas.clientWidth / 1.5)), hgt = Math.max(1, Math.round(canvas.clientHeight / 1.5));
      if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; gl.viewport(0, 0, w, hgt); }
      gl.uniform1f(uTime, still.matches ? 40 : 40 + (now / 1000) % 3600);
      gl.uniform2f(uSize, w, hgt);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    let ready = null;
    return {
      start() { if (ready === null) ready = init(); if (ready && !frame) frame = requestAnimationFrame(draw); },
      stop() { cancelAnimationFrame(frame); frame = 0; },
    };
  })();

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
  function saveAndSay() {
    if (saveDraft()) say(media.length ? "Saved to drafts. Attachments are only kept while this tab is open" : "Saved to drafts", "ok");
  }
  text.addEventListener("input", () => { update(); saveCurrent(); if (status.classList.contains("err")) say(""); });
  text.addEventListener("keydown", e => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); post(); }
    if (e.key === "s" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveAndSay(); }
  });
  postBtn.onclick = post;
  saveBtn.onclick = () => { saveAndSay(); };
  $(".new").onclick = newPost;
  const attachInput = $(".attach");
  for (const b of root.querySelectorAll(".tool")) b.onclick = () => b.dataset.tool === "media" ? attachInput.click() : handOff(b.dataset.tool);
  $(".reply").onclick = () => handOff();
  attachInput.onchange = () => { if (attachInput.files.length) addMedia([...attachInput.files]); attachInput.value = ""; };
  text.addEventListener("paste", e => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); addMedia(files); }
  });
  // Drop files anywhere on the writer.
  const dragging = e => [...(e.dataTransfer?.types || [])].includes("Files");
  host.addEventListener("dragover", e => { if (dragging(e)) { e.preventDefault(); $(".card").classList.add("drop"); } });
  host.addEventListener("dragleave", e => { if (!e.relatedTarget) $(".card").classList.remove("drop"); });
  host.addEventListener("drop", e => {
    if (!dragging(e)) return;
    e.preventDefault();
    e.stopPropagation();
    $(".card").classList.remove("drop");
    setView("write");
    addMedia([...e.dataTransfer.files]);
  });
  const file = $(".file");
  $(".bgpick").onclick = () => file.click();
  $(".bgreset").onclick = () => { store({ writerBg: "" }); setBackground(""); };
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
    $(".app").classList.toggle("lists-open"); // only matters in a narrow window, where the list is hidden
    const first = root.querySelector(".drafts li .open");
    if (first) first.focus(); else say("No drafts yet");
  };

  // Your name, picture and X's own icons, read from the page under the writer. X draws its page
  // after we load, so this runs until it has them all.
  const PROFILE = 'a[data-testid="AppTabBar_Profile_Link"]';
  let gotPage = false;
  function fromPage() {
    if (gotPage) return;
    const me = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]'), a = document.querySelector(PROFILE);
    const pic = me?.querySelector("img")?.src;
    if (pic) for (const el of root.querySelectorAll(".avatar")) el.style.backgroundImage = `url("${pic}")`;
    if (a) {
      const handle = new URL(a.href).pathname.slice(1);
      $(".handle").textContent = "@" + handle;
      $(".who").textContent = (me?.innerText || "").split("\n").find(l => l.trim() && !l.startsWith("@")) || "My posts";
      $(".profile").hidden = false;
      $(".profile").onclick = () => xNavigate(PROFILE, a.href);
    }
    const borrow = (from, to) => {
      const svg = from?.querySelector("svg");
      if (!svg || !to) return false;
      const copy = svg.cloneNode(true);
      copy.setAttribute("class", "x-own");
      copy.removeAttribute("style");
      to.replaceChildren(copy);
      return true;
    };
    borrow(document.querySelector('header h1 a'), $(".brand"));
    const bar = column()?.querySelector('[data-testid="toolBar"]');
    for (const b of root.querySelectorAll(".tool")) borrow(bar?.querySelector(X_TOOLS[b.dataset.tool]), b);
    gotPage = !!(pic && a && bar);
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
    syncTheme();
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
    aurora.stop();
    host.remove();
    pageStyle.remove();
    document.documentElement.removeAttribute("data-sb-writer");
    window.__siteBlockerWriter = null;
  }

  let lastPath = location.pathname;
  const watch = setInterval(() => {
    if (location.pathname !== lastPath) { lastPath = location.pathname; recheck(); }
    else if (shown) { mount(); fromPage(); syncTheme(); } // X sometimes rebuilds the page
  }, 400);

  window.__siteBlockerWriter = { recheck };
  mount();
  load().then(recheck, recheck);
})();
