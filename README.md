# Social feed blocker

A Chrome extension that makes site blocks stick but still lets you in when you really need a site.

- **Block sites** in one step: type the domain and hit Add.
- **Breathe page** instead of the site: three slow breaths (3 seconds in, 5 out), then on to your redirect. The only text is your own intention or #1 thing, if you set one.
- **Getting in takes a step that alternates through the day:** 3 slow breaths (any sound above the room counts), then a typed reason in real words, then breathe again, then your #1 thing. Each earns 5 minutes, and every step is logged.
- **Timed feeds:** x.com, YouTube, Reddit and other feed sites open on a 5-minute countdown, rest for 30 minutes after, and shut once you hit your daily goal (15 min by default).
- **Only scroll pages count:** the feed timer runs on home feeds, explore, Shorts and Reels. Other pages on those sites (an event, a profile, messages) get a 10-minute **work** timer that never blocks, asks what you're doing when it runs out, and is logged separately.
- **x.com is write-only:** every page opens a Writer (compose, drafts, your posts) instead of the feed. Posting goes through X's own composer.
- **Timers run only while the tab is on screen.**
- **Countdown widget** in the top right of feed pages, with a teal bar across the top of the page.

## Ask Claude
On the breathe page for LinkedIn and Substack, and in X's chooser, **Ask Claude** looks for what you were after in the background with Claude in Chrome, then opens the finished session in the Claude desktop app. Set it up once with `tools/ask-claude/install.sh`.

## Block x.com for the rest of the Mac
`tools/block-x/install.sh` blocks x.com and twitter.com in every app that uses the Mac's proxy setting (the Claude app's browser pane, Safari, most apps). Chrome with this extension skips the rule, so the Writer and Claude for Chrome still work. It asks for your password once. `tools/block-x/uninstall.sh` undoes it.

## Install
1. Open `chrome://extensions` and turn on Developer mode.
2. Click **Load unpacked** and pick this folder.
3. After pulling changes, click the reload arrow on the extension.

See [CHANGELOG.md](CHANGELOG.md) for the update log.
