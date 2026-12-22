#!/usr/bin/python3
"""Chrome native messaging host for Site Blocker's "Ask Claude" button.

Chrome starts this when the extension calls chrome.runtime.sendNativeMessage. It reads one
message, {"prompt": "..."}, and opens a new Code session in the Claude desktop app with the
prompt filled in, ready to send. The app may ask to confirm the folder first. No shell is
involved.
Only Site Blocker can reach this host (allowed_origins in the manifest install.sh writes).
"""
import json, os, struct, subprocess, sys
from urllib.parse import quote

WORKDIR = os.path.expanduser("~/Documents/claude-finds")
APP = "com.anthropic.claudefordesktop"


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
        os.makedirs(WORKDIR, exist_ok=True)
        url = "claude://code/new?q=%s&folder=%s" % (quote(prompt, safe=""), quote(WORKDIR, safe=""))
        subprocess.run(["/usr/bin/open", "-b", APP, url], check=True, capture_output=True, timeout=20)
        reply({"ok": True})
    except subprocess.CalledProcessError as e:
        reply({"ok": False, "error": "The Claude app didn't open: " + e.stderr.decode(errors="replace").strip()[:200]})
    except Exception as e:
        reply({"ok": False, "error": str(e)[:200]})


main()
