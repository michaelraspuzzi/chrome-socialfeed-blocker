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
  const [{ passLog = [], feedSeconds = {} }, { dailyGoal = DEFAULT_DAILY_GOAL }] = await Promise.all([
    chrome.storage.local.get(["passLog", "feedSeconds"]),
    chrome.storage.sync.get("dailyGoal")
  ]);

  const byDay = {};
  for (const e of passLog) (byDay[dayKey(new Date(e.at))] ||= []).push(e);
  for (const day of Object.keys(feedSeconds)) byDay[day] ||= [];
  const days = Object.keys(byDay).sort().reverse();

  $("empty").hidden = days.length > 0;
  const week = days.filter(d => d >= dayKey(new Date(Date.now() - 6 * 864e5)));
  const weekMin = week.reduce((n, d) => n + (feedSeconds[d] || 0) / 60, 0);
  const weekPasses = week.reduce((n, d) => n + byDay[d].length, 0);
  $("summary").textContent = days.length
    ? `Last 7 days: ${weekPasses} reason${weekPasses === 1 ? "" : "s"}, ${formatMinutes(weekMin)} on feeds (goal ${dailyGoal}m a day)`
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
        e.kind === "unblock" ? `Unblocked ${e.site}` : `${PASS_MINUTES} min on ${e.site}`,
        e.intention && `intention: ${e.intention}`
      ].filter(Boolean).join(" · ");
      if (e.kind === "unblock") li.classList.add("unblock");
      ol.append(li);
    }
    if (!byDay[day].length) ol.remove();
    $("days").append(section);
  }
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
