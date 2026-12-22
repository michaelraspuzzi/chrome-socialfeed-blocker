#!/usr/bin/python3
"""Chrome native messaging host for Site Blocker's "Ask Claude" button.

Chrome starts this when the extension calls chrome.runtime.sendNativeMessage. It reads one
message, {"prompt": "...", "name": "..."}, starts a hidden worker (this file with --run) and
replies right away. The worker runs Claude Code with no window, connected to Claude in Chrome,
and when it's done opens that same session in the Claude desktop app, answer and all.

The hidden session can only use the browser: no files, commands, other connectors, page scripts,
form filling or uploads. Only Site Blocker can reach this host (allowed_origins in the manifest
install.sh writes), and nothing here goes through a shell.
"""
import json, os, struct, subprocess, sys, uuid
from urllib.parse import quote

WORKDIR = os.path.expanduser("~/Documents/claude-finds")
LOG = os.path.expanduser("~/.site-blocker/ask-claude.log")  # why the last run failed, if it did
CLAUDE = "__CLAUDE__"  # filled in by install.sh
APP = "com.anthropic.claudefordesktop"
TIMEOUT = 10 * 60
TOOLS = ["ToolSearch"] + ["mcp__claude-in-chrome__" + t for t in (
    "tabs_context_mcp", "tabs_create_mcp", "tabs_close_mcp", "navigate", "computer",
    "find", "read_page", "get_page_text", "browser_batch")]


def read_message():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        return None
    n = struct.unpack("<I", raw)[0]
    if n > 64 * 1024:
        return None
    return json.loads(sys.stdin.buffer.read(n).decode("utf-8"))


def reply(obj):
    data = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(data)) + data)
    sys.stdout.buffer.flush()


def open_app(url):
    subprocess.run(["/usr/bin/open", "-b", APP, url], timeout=20)


def run(name):
    """The hidden worker: the prompt comes in on stdin."""
    prompt = sys.stdin.read()
    session = str(uuid.uuid4())
    cmd = [CLAUDE, "-p", "--chrome", "--restricted", "--strict-mcp-config", "--tools", "ToolSearch",
           "--permission-mode", "dontAsk", "--session-id", session, "--name", name,
           "--allowedTools", ",".join(TOOLS)]
    try:
        r = subprocess.run(cmd, input=prompt, text=True, cwd=WORKDIR, timeout=TIMEOUT,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        ok, why = r.returncode == 0, r.stdout[-2000:]
    except subprocess.TimeoutExpired:
        ok, why = True, "stopped after %d minutes" % (TIMEOUT // 60)  # open what it has so far
    except OSError as e:
        ok, why = False, str(e)
    if ok:
        open_app("claude://resume?session=" + session)
    else:
        with open(LOG, "w") as f:
            f.write(why + "\n")
        # Couldn't run hidden: fall back to a new session with the request filled in.
        open_app("claude://code/new?q=%s&folder=%s" % (quote(prompt, safe=""), quote(WORKDIR, safe="")))


def main():
    try:
        msg = read_message() or {}
        prompt = str(msg.get("prompt", "")).strip()
        name = " ".join(str(msg.get("name", "")).split())[:80] or "Ask Claude"
        if not prompt or len(prompt) > 8000:
            return reply({"ok": False, "error": "empty or too long"})
        os.makedirs(WORKDIR, exist_ok=True)
        # Its own session, so it keeps going after Chrome closes this host.
        p = subprocess.Popen([sys.executable, os.path.abspath(__file__), "--run", name],
                             stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
        p.stdin.write(prompt.encode("utf-8"))
        p.stdin.close()
        reply({"ok": True})
    except Exception as e:
        reply({"ok": False, "error": str(e)[:200]})


if len(sys.argv) == 3 and sys.argv[1] == "--run":
    run(sys.argv[2])
else:
    main()
