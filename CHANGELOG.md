# Update log

## 1.3.2 — Nov 29, 2026
- **Blocking mid-timer works.** Adding a site to the block list now ends every running timer on it and sends those tabs to the breathe page right away. Before, a tab already on the site kept its pass and stayed open.
- **Time from a cut-short timer still counts.** The widget's last report, sent as the page closes, now counts toward today even when the timer just ended.
- **Teal countdown bar.** The thin bar across the top of the page fills left to right over the 5 minutes.

## 1.3.1 — Nov 29, 2026
- **Widget moved to the top right**, under the extension icons, so it stays out of the page's way.
- **Brand teal** ring and bar.
- **Your words under the timer.** The widget shows the reason you typed on the breathe page, or your intention for the site. When there is neither, it shows today's feed minutes, which are also on hover.

## 1.3 — Nov 29, 2026
- **Cleaner breathe page.** The flower, "Breathe", one line of text and a small "I need it" link. The line is "time's up", or your intention, or a saying.
- **Timed feed sites.** x.com, linkedin.com, youtube.com, instagram.com, facebook.com, reddit.com and tiktok.com aren't blocked, but each visit starts a 5:00 countdown widget:
  - All tabs on the same site share one countdown.
  - When it runs out, the site rests for 30 minutes.
  - Once you're past the daily goal, the sites stay shut until tomorrow.
  - Typing a reason opens a site for another 5 minutes anytime.
- **Timed Feed Sites list** in the popup, where you can add and remove sites.

## 1.2 — Nov 29, 2026
- **Pop-up for an intention when you block a site**, e.g. "block until morning work is done".
- **Pop-up for a reason before you unblock a site** with the red button. The reason is logged.
- **Countdown widget** with a draining ring on sites you opened with a reason.

## 1.1 — Nov 29, 2026
- **A typed reason gets you in.** At least 6 words, with 3 that say something real. "bored", "go" and reusing today's reasons don't pass.
- **5 minutes per reason**, then the site blocks again.
- **Every reason is recorded.** "See your reasons" in the popup lists them by day, with a CSV download.
- **Daily feed goal** (15 min by default), with a tracker in the popup and the widget.

## 1.0.6
- The starting point for this log: block sites, breathe page, optional redirect, and tabs in a "Claude" tab group allowed through.
