# Update log

## 1.10.3 — Dec 21, 2026
- **Ask Claude reads both X feeds.** When you ask about your feed, it checks Following first (newest first, through X's live search of people you follow), then For you, and says where each post came from. Name one to get just that. Before, it read only For you, the tab X opens on.
- **Single posts open in the Claude app; the feed never does.** The Mac-wide block now lets through X's official page for one post (`platform.twitter.com`), and Ask Claude gives a **Read here** link to it beside the normal **On X** link. Everything on x.com itself stays blocked there. Run `tools/block-x/install.sh` again, or copy `block-x.pac` to `~/.block-x/`, then restart the Claude app.

## 1.10.2 — Dec 21, 2026
- **Ask Claude runs by itself.** Click it and Claude starts looking right away, with no Terminal window and nothing to press. When it's done, the session opens in the Claude desktop app with the answer in it, ready for follow-ups. While hidden it can only use the browser: no files, commands or other connectors. It stops after 10 minutes and opens what it has. Run `tools/ask-claude/install.sh` again to switch over.

## 1.10.1 — Dec 21, 2026
- **Ask Claude opens the Claude desktop app, not Terminal.** The Terminal session started without Claude in Chrome connected, so it found nothing. It now opens a new Code session with your request filled in; confirm the folder if asked, then press Return to send it. Run `tools/ask-claude/install.sh` again to switch over.

## 1.10 — Dec 21, 2026
- **Three breaths.** The breathe page is now 3 breaths of 3 seconds in and 5 out, with a dot lighting after each, then on to your redirect (24 seconds, was 8). "I need it" also asks for 3 breaths, down from 5.
- **Less text while you breathe.** Gone: the title, the sayings, "Heading to…" and most of the instructions. You see the flower, "in" / "out" and three dots, plus your own intention or #1 thing if you set one. On X, Ask Claude is only in the chooser.
- **Quieter Writer sidebar.** Just the X logo (click it for Write, Breathe or Ask Claude) and a small pencil for a new post. The background picture is an icon beside your name.

## 1.9 — Dec 21, 2026
- **The Writer now matches X's real composer.** Sizes, colours and the font are measured from X's own page, and the icons, logo, name and picture are read from it live. The sidebar is laid out like X's too. It follows X's theme: dark or light.
- **Photos and video attach right in the Writer.** Use the photo button, paste, or drop files anywhere. Up to 4 (JPG, PNG, WebP, GIF, MP4, MOV), with previews you can remove, and a post can be just photos. GIF search, polls, emoji and scheduling still open X's composer, now with your text and files in it and the right panel open. A draft keeps its attachments only while the tab is open.
- **Aurora background.** Slow northern lights behind the Writer when X is dark, and plain white when X is light. Your own background picture still wins if you pick one, and **Remove picture** goes back. The aurora stops when the Writer isn't showing, and holds still if your Mac is set to reduce motion.

## 1.8 — Dec 21, 2026
- **X: only the feed is closed.** Posts (like a link someone sends you), profiles, your own posts, notifications and search all open normally on the 10-minute work timer. Home, Explore and X's composer page are still covered.
- **On X's feed you choose: Write, Breathe or Ask Claude.** Write opens the Writer (and stays the pick for that tab), Breathe goes to the breathe page, and Ask Claude takes a question. There's still no way into the feed itself: the breathe page has no "I need it" for X.
- **The Writer looks like X's own draft window:** black card, your X picture beside "What's happening?", a blue "Everyone can reply", blue tools, a white Post pill and a Drafts link. Your background picture stays behind it. The sidebar has **My posts on X** (your profile) and **Breathe or ask Claude**.
- **Ask Claude** on the breathe page for X, LinkedIn and Substack (and in X's chooser): type what you're after and Claude Code opens in Terminal, in `~/Documents/claude-finds`, with a prompt to find it using Claude in Chrome and report back with links. It only reads. Set up once with `tools/ask-claude/install.sh` (no password). Each ask is in the log.
- **Substack dashboards stay open.** Checked: `yourpub.substack.com/publish`, posts, inbox, chat and profiles are work pages; only substack.com's home, Notes, Explore and leaderboards are timed feed.

## 1.7 (write-only branch) — Dec 21, 2026
- **x.com is write-only.** Every x.com page opens the **Writer**: a quiet page with one box, "What's on your mind today?", and nothing to scroll. No feed, profiles or DMs, and no breathe page or passes, even if x.com is on your block list. Only X's sign-in pages show through.
  - **Post** (or ⌘↵) sends through X's own composer, so it's a normal post. Photos, GIFs, polls and scheduling open X's full composer with your text already in it.
  - **Drafts** save with the button or ⌘S, and what you're typing is kept if you close the tab.
  - **My posts** lists what you sent from the Writer. Click one to copy it.
  - **Background** lets you pick your own picture (Shift-click for the default night scene).
  - Time in the Writer is logged as work, and the widget shows a violet "writing" pill.
- **x.com is blocked for the rest of the Mac, but not in Chrome.** `tools/block-x/install.sh` sets a system proxy rule that stops x.com and twitter.com in the Claude app's browser pane, Safari and other Mac apps, and removes the old `# block-x` lines from /etc/hosts. Site Blocker tells Chrome to skip that rule (new `proxy` permission), so in Chrome your tabs get the Writer and Claude for Chrome's tab group gets the real site to scroll. `tools/block-x/uninstall.sh` undoes it.
- **Claude for Chrome's tabs never get the Writer.**
- **Breathing is easier: 5 breaths, and any sound counts.** An out-breath passes if the mic hears anything above the room's noise, even briefly. No more blowing at the mic. With no mic, tap space during each out-breath.
- **Meeting mode is gone.** Being on a Google Meet or Zoom call no longer opens blocked or feed sites.

## 1.6.2 — Dec 13, 2026
- **Minimizing the widget makes it a tiny ring in the corner.** Click the widget and it shrinks to a 14px ring at the very top right, out of the way of YouTube's Create, bell and account buttons. Click the ring to bring the timer back. It stays small on every site until you click it again, and it pulses there instead of growing when time runs low.

## 1.6.1 — Dec 13, 2026
- **Fixed two background errors.** "No tab with id" came from sending a tab that had just closed to the breathe page. "Cannot read … left" came from a pass ending in the same moment its timer ticked. Both are handled now, and getting a pass and closing a tab now wait their turn with the timers.

## 1.6 — Dec 13, 2026
- **Meeting mode.** While you're in a Google Meet or Zoom call in a Chrome tab, nothing is blocked or timed. Blocked and feed sites open right away for screen sharing and look-ups, and a violet "call · open" pill shows on them. That time is logged as work, and the call's start and end show in the log. The blocker checks for a call every 30 seconds and whenever you open the breathe page. It only counts once you've actually joined (the Leave button is on screen). Leaving the call puts every block back. The Zoom desktop app doesn't count, only Zoom in the browser.
- **Getting back in now alternates.** Each time you ask in again today, the next step comes up, and each one earns 5 minutes:
  1. **Breathe.** 8 slow breaths, 3 in and 5 out with the flower, about a minute. The mic has to hear each out-breath, or that breath doesn't count. Leaving the tab restarts the breath. With no mic, you hold the space bar through each out-breath instead.
  2. **Why.** Type what you need.
  3. **Breathe** again.
  4. **#1 thing.** Type your #1 thing today and your next step on it. After that, it shows on the breathe page.
  5. Then it goes round again.
- **Real words only.** Typed reasons have to be mostly real English words, so keyboard mash like "dfdsf dsfds" doesn't pass anymore. Of last week's 238 reasons, every honest sentence still passes and none of the mash does.
- **Substack only times its feed.** Publications (any *.substack.com) and their dashboards are work. So are posts, chat, activity and profiles. The feed timer runs only on substack.com's home, Notes, Explore and leaderboards.

## 1.5.1 — Dec 9, 2026
- **Adding a site blocks it right away.** No more typing an intention first. Sites you blocked before keep their intention.

## 1.5 — Nov 29, 2026
- **Built-in feed sites.** x.com, linkedin.com, youtube.com, substack.com, tiktok.com, instagram.com, facebook.com and reddit.com are always timed and have no remove button. Only their feed pages use the feed timer, so events, DMs, search and posts never trip it. Sites you add yourself can still be removed.
- **More feed pages caught.** LinkedIn's /feed/foryou (and any /feed/… tab) and substack.com's home and Notes now count as feed.
- **Feed widget pops up with 2:00 left.** The first 3 minutes of feed time count quietly with nothing on screen. Then the widget pops up with 2 minutes left. Jumping in to check DMs doesn't nag you, but getting stuck scrolling does.

## 1.4.2 — Nov 29, 2026
- **Timer counts whenever the page is on screen.** 1.4 also required the page to have keyboard focus, so the timer froze after you typed a URL or while you were in a side panel. Now only a hidden tab, a minimized window or a fully covered window pauses it.
- **Widget stays visible.** It moves into fullscreen video with you, and comes back if a site rebuilds the page and drops it.
- **TikTok research is work time.** Only For You, Following, Friends, Explore and LIVE use the feed timer. Search, profiles and single videos get the 10-min work timer.
- **You see it coming.** In the last minute the widget opens up and says "feed closes at 0:00 · search & other pages stay open". The breathe page says the same once time's up.

## 1.4.1 — Nov 29, 2026
- **Adding a timed feed site shows it.** The list only showed about four sites, so a new one sorted near the end (youtube, tiktok, substack) was saved out of sight. The list now scrolls to it and highlights it.
- **Adding a blocked site to the timer asks to unblock it first**, with a reason, like the red button. Before, it was saved but stayed blocked and hidden while the popup said it was timed.
- Adding a site that's already timed says so.

## 1.4 — Nov 29, 2026
- **Timers only run while you're looking.** Every countdown pauses when the tab is in the background, the window is minimized or another app is in front. Before, they ran on the clock even behind other windows.
- **Only scroll pages use the feed timer.** The home feed, explore, Shorts, Reels and similar pages count toward the 5 minutes and your daily goal. Events, profiles, messages and single posts don't.
- **Work timer for everything else on a feed site.** A violet 10:00 countdown marked "work". It never blocks: at 0:00 it turns amber, counts overtime and asks what you're doing there. Answering starts another 10 minutes.
- **Work time in the log.** Each day shows work minutes per site, what you said you were doing, and the pages you spent it on.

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
