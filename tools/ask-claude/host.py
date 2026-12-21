#!/usr/bin/python3
"""Chrome native messaging host for Site Blocker's "Ask Claude" button.

Chrome starts this when the extension calls chrome.runtime.sendNativeMessage. It reads one
message, {"prompt": "..."}, saves the prompt to a file, and opens a new Terminal window running
Claude Code with it. The prompt never goes through the shell: the command only reads the file.
Only Site Blocker can reach this host (allowed_origins in the manifest install.sh writes).
"""
import json, os, struct, subprocess, sys, time

WORKDIR = os.path.expanduser("~/Documents/claude-finds")
CLAUDE = os.environ.get("SB_CLAUDE") or "__CLAUDE__"  # filled in by install.sh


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


def main():
    try:
        msg = read_message() or {}
        prompt = str(msg.get("prompt", "")).strip()
        if not prompt or len(prompt) > 8000:
            return reply({"ok": False, "error": "empty or too long"})
        os.makedirs(os.path.join(WORKDIR, ".prompts"), exist_ok=True)
        path = os.path.join(WORKDIR, ".prompts", time.strftime("%Y%m%d-%H%M%S") + ".txt")
        with open(path, "w") as f:
            f.write(prompt)
        # Only fixed paths go in the command; the prompt is read from the file.
        cmd = 'cd "%s" && "%s" "$(cat "%s")"' % (WORKDIR, CLAUDE, path)
        subprocess.run(
            ["/usr/bin/osascript",
             "-e", "on run argv",
             "-e", 'tell application "Terminal" to activate',
             "-e", 'tell application "Terminal" to do script (item 1 of argv)',
             "-e", "end run", cmd],
            check=True, capture_output=True, timeout=20)
        reply({"ok": True})
    except subprocess.CalledProcessError as e:
        reply({"ok": False, "error": "Terminal didn't open: " + e.stderr.decode(errors="replace").strip()[:200]})
    except Exception as e:
        reply({"ok": False, "error": str(e)[:200]})


main()
