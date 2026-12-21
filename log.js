const $ = id => document.getElementById(id);

const fmtDay = key => {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = dayKey(), yesterday = dayKey(new Date(Date.now() - 864e5));
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
};
const fmtTime = t => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

async function render() {
  const [{ passLog = [], feedSeconds = {}, workSeconds = {}, workPages = {}, workLog = [] }, { dailyGoal = DEFAULT_DAILY_GOAL }] = await Promise.all([
    chrome.storage.local.get(["passLog", "feedSeconds", "workSeconds", "workPages", "workLog"]),
    chrome.storage.sync.get("dailyGoal")
  ]);

  const byDay = {};
  for (const e of passLog) (byDay[dayKey(new Date(e.at))] ||= []).push(e);
  for (const day of Object.keys(feedSeconds)) byDay[day] ||= [];
  for (const day of Object.keys(workSeconds)) byDay[day] ||= [];
  const notesByDay = {};
  for (const e of workLog) (notesByDay[dayKey(new Date(e.at))] ||= []).push(e);
  const days = Object.keys(byDay).sort().reverse();

  $("empty").hidden = days.length > 0;
  const week = days.filter(d => d >= dayKey(new Date(Date.now() - 6 * 864e5)));
  const weekMin = week.reduce((n, d) => n + (feedSeconds[d] || 0) / 60, 0);
  const weekPasses = week.reduce((n, d) => n + byDay[d].filter(isGate).length, 0);
  const weekWork = week.reduce((n, d) => n + Object.values(workSeconds[d] || {}).reduce((a, b) => a + b, 0) / 60, 0);
  $("summary").textContent = days.length
    ? `Last 7 days: ${weekPasses} reason${weekPasses === 1 ? "" : "s"}, ${formatMinutes(weekMin)} on feeds (goal ${dailyGoal}m a day), ${formatMinutes(weekWork)} of work on feed sites`
    : "";

  $("days").innerHTML = "";
  for (const day of days) {
    const used = (feedSeconds[day] || 0) / 60;
    const ratio = used / dailyGoal;
    const section = document.createElement("section");
    section.innerHTML = `
      <div class="day-head">
        <h2></h2>
        <span class="used"></span>
      </div>
      <div class="track"><div class="fill"></div></div>
      <ol></ol>`;
    section.querySelector("h2").textContent = fmtDay(day);
    section.querySelector(".used").textContent = `${Math.round(used)} / ${dailyGoal} min`;
    const fill = section.querySelector(".fill");
    fill.style.width = Math.min(100, ratio * 100) + "%";
    fill.className = "fill " + (ratio >= 1 ? "over" : ratio >= .66 ? "near" : "");

    const ol = section.querySelector("ol");
    for (const e of byDay[day].sort((a, b) => b.at - a.at)) {
      const li = document.createElement("li");
      li.innerHTML = `<time></time><div><p class="reason"></p><p class="meta"></p></div>`;
      li.querySelector("time").textContent = fmtTime(e.at);
      li.querySelector(".reason").textContent = e.reason;
      li.querySelector(".meta").textContent = [
        e.kind === "unblock" ? `Unblocked ${e.site}`
          : e.kind === "meeting" ? `${e.site} call`
          : e.kind === "claude" ? `Asked Claude to find it on ${e.site}`
          : `${PASS_MINUTES} min on ${e.site}` + (e.kind === "breath" ? " · breathed" : e.kind === "goal" ? " · #1 thing" : ""),
        e.intention && `intention: ${e.intention}`
      ].filter(Boolean).join(" · ");
      if (e.kind === "unblock" || e.kind === "meeting" || e.kind === "claude") li.classList.add("unblock");
      ol.append(li);
    }
    if (!byDay[day].length) ol.remove();
    section.append(...workBlocks(workSeconds[day] || {}, workPages[day] || {}, notesByDay[day] || []));
    $("days").append(section);
  }
}

// Work time on a feed site that day: total, what you said you were doing, and the pages it went to.
function workBlocks(secsBySite, pagesBySite, notes) {
  return Object.entries(secsBySite).sort((a, b) => b[1] - a[1]).map(([site, secs]) => {
    const div = document.createElement("div");
    div.className = "work";
    div.innerHTML = `<div class="work-head"><span class="chip">work</span><b></b><span class="used"></span></div><ul></ul>`;
    div.querySelector("b").textContent = site;
    div.querySelector(".used").textContent = formatMinutes(secs / 60);
    const ul = div.querySelector("ul");
    for (const e of notes.filter(e => e.site === site).sort((a, b) => a.at - b.at)) {
      const li = document.createElement("li");
      li.className = "note";
      li.textContent = `${fmtTime(e.at)} · ${e.note}` + (e.overMin ? ` (after ${e.overMin}m over)` : "");
      ul.append(li);
    }
    const pages = Object.entries(pagesBySite[site] || {}).sort((a, b) => b[1].secs - a[1].secs);
    for (const [path, p] of pages.slice(0, 8)) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `https://${site}${path}`;
      a.target = "_blank";
      a.textContent = p.title || path;
      li.append(a, ` · ${formatMinutes(p.secs / 60) === "0m" ? "<1m" : formatMinutes(p.secs / 60)}`);
      ul.append(li);
    }
    if (pages.length > 8) {
      const li = document.createElement("li");
      li.textContent = `+ ${pages.length - 8} more pages`;
      ul.append(li);
    }
    return div;
  });
}

$("csv").onclick = async () => {
  const { passLog = [] } = await chrome.storage.local.get("passLog");
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["time", "kind", "site", "reason", "intention", "url"].join(",")]
    .concat(passLog.map(e => [new Date(e.at).toISOString(), e.kind || "pass", e.site, e.reason, e.intention, e.url].map(q).join(",")));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" }));
  a.download = `site-blocker-reasons-${dayKey()}.csv`;
  a.click();
};

chrome.storage.onChanged.addListener(render);
render();
