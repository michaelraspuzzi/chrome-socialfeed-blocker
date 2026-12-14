#!/usr/bin/env python3
"""Weekly Site Blocker report, read straight from Chrome's storage for the extension.

Prints a plain-text report for the 7 full days before today (or before --end YYYY-MM-DD),
compared with the 7 days before that. Run: python3 tools/weekly-report.py

Chrome keeps chrome.storage.local in a LevelDB folder. This copies it to a temp folder (Chrome
can stay open) and reads it with a small built-in LevelDB + Snappy reader, so it needs nothing
installed.
"""
import argparse, datetime as dt, glob, json, os, re, shutil, struct, sys, tempfile
from collections import Counter

CHROME = os.path.expanduser("~/Library/Application Support/Google/Chrome")
PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GOAL_DEFAULT = 15


# ---- Finding and reading the storage ----
def find_store():
    for prefs in glob.glob(os.path.join(CHROME, "*", "Secure Preferences")):
        try:
            settings = json.load(open(prefs))["extensions"]["settings"]
        except Exception:
            continue
        for ext_id, v in settings.items():
            if os.path.realpath(str(v.get("path", ""))) == os.path.realpath(PROJECT):
                path = os.path.join(os.path.dirname(prefs), "Local Extension Settings", ext_id)
                if os.path.isdir(path):
                    return path
    sys.exit("Couldn't find Site Blocker's storage in Chrome. Is the extension loaded from " + PROJECT + "?")


def varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 0x7F) << s; s += 7
        if c < 0x80:
            return r, i


def unsnappy(b):
    _, i = varint(b, 0)
    out = bytearray()
    while i < len(b):
        t = b[i]; i += 1; k = t & 3
        if k == 0:
            n = t >> 2
            if n >= 60:
                nb = n - 59; n = int.from_bytes(b[i:i + nb], "little"); i += nb
            n += 1; out += b[i:i + n]; i += n
            continue
        if k == 1:
            n = ((t >> 2) & 7) + 4; off = ((t >> 5) << 8) | b[i]; i += 1
        elif k == 2:
            n = (t >> 2) + 1; off = int.from_bytes(b[i:i + 2], "little"); i += 2
        else:
            n = (t >> 2) + 1; off = int.from_bytes(b[i:i + 4], "little"); i += 4
        for _ in range(n):
            out.append(out[-off])
    return bytes(out)


def read_table(path, out):
    data = open(path, "rb").read()

    def block(off, size):
        raw = data[off:off + size]
        return unsnappy(raw) if data[off + size] == 1 else raw

    def entries(b):
        nr = struct.unpack("<I", b[-4:])[0]; end = len(b) - 4 - 4 * nr; i = 0; key = b""
        while i < end:
            sh, i = varint(b, i); ns, i = varint(b, i); vl, i = varint(b, i)
            key = key[:sh] + b[i:i + ns]; i += ns; v = b[i:i + vl]; i += vl
            yield key, v

    foot = data[-48:]
    _, i = varint(foot, 0); _, i = varint(foot, i)
    io, i = varint(foot, i); isz, i = varint(foot, i)
    for _, handle in entries(block(io, isz)):
        o, j = varint(handle, 0); s, j = varint(handle, j)
        for ik, v in entries(block(o, s)):
            name, tag, seq = ik[:-8].decode(), ik[-8], int.from_bytes(ik[-7:], "little")
            if name not in out or out[name][0] < seq:
                out[name] = (seq, tag, v)


def read_log(path, out):
    data = open(path, "rb").read()
    recs, buf, pos, B = [], b"", 0, 32768
    while pos < len(data):
        end = (pos // B + 1) * B
        if end - pos < 7:
            pos = end; continue
        n, t = struct.unpack("<HB", data[pos + 4:pos + 7])
        if n == 0 and t == 0:
            pos = end; continue
        frag = data[pos + 7:pos + 7 + n]; pos += 7 + n
        if t == 1: recs.append(frag)
        elif t == 2: buf = frag
        elif t == 3: buf += frag
        elif t == 4: recs.append(buf + frag); buf = b""
    for r in recs:
        seq = struct.unpack("<Q", r[:8])[0]; count = struct.unpack("<I", r[8:12])[0]; i = 12
        for k in range(count):
            tag = r[i]; i += 1
            kl, i = varint(r, i); key = r[i:i + kl].decode(); i += kl
            v = b""
            if tag == 1:
                vl, i = varint(r, i); v = r[i:i + vl]; i += vl
            if key not in out or out[key][0] <= seq + k:
                out[key] = (seq + k, tag, v)


def load():
    src = find_store()
    tmp = tempfile.mkdtemp()
    try:
        for f in os.listdir(src):
            if f.endswith((".ldb", ".log")):
                shutil.copy(os.path.join(src, f), tmp)
        out = {}
        num = lambda f: int(re.sub(r"\D", "", os.path.basename(f)) or 0)
        for f in sorted(glob.glob(os.path.join(tmp, "*.ldb")), key=num):
            read_table(f, out)
        for f in sorted(glob.glob(os.path.join(tmp, "*.log")), key=num):
            read_log(f, out)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return {k: json.loads(v) for k, (_, tag, v) in out.items() if tag == 1}


# ---- The report ----
def day_of(ms):
    return dt.datetime.fromtimestamp(ms / 1000)


def part_of_day(h):
    if h >= 22 or h < 5: return "late night (10p-5a)"
    if h < 9: return "early (5-9a)"
    if h < 12: return "morning (9a-12p)"
    if h < 18: return "afternoon (12-6p)"
    return "evening (6-10p)"


def is_gate(e):
    return e.get("kind") in (None, "breath", "reason", "goal")


def summarize(d, start, end):
    days = [start + dt.timedelta(n) for n in range((end - start).days)]
    keys = [x.isoformat() for x in days]
    feed = {k: d.get("feedSeconds", {}).get(k, 0) / 60 for k in keys}
    work = {k: sum(d.get("workSeconds", {}).get(k, {}).values()) / 60 for k in keys}
    work_sites = Counter()
    for k in keys:
        for site, secs in d.get("workSeconds", {}).get(k, {}).items():
            work_sites[site] += secs / 60
    log = [e for e in d.get("passLog", []) if start <= day_of(e["at"]).date() < end]
    gates = [e for e in log if is_gate(e)]
    return dict(keys=keys, feed=feed, work=work, work_sites=work_sites, log=log, gates=gates)


def report(d, end):
    goal = GOAL_DEFAULT
    w = summarize(d, end - dt.timedelta(7), end)
    p = summarize(d, end - dt.timedelta(14), end - dt.timedelta(7))
    total, prev = sum(w["feed"].values()), sum(p["feed"].values())
    lines = []
    say = lines.append
    first = dt.date.fromisoformat(w["keys"][0]); last = dt.date.fromisoformat(w["keys"][-1])
    say(f"Site Blocker week: {first:%a %b %-d} to {last:%a %b %-d}")
    say("")
    change = f"{(total - prev) / prev * 100:+.0f}% vs the week before ({prev:.0f} min)" if prev else "no data for the week before"
    say(f"Feed time: {total:.0f} min ({total / 60:.1f} h), {change}")
    say(f"Daily goal {goal} min: under on {sum(v <= goal for v in w['feed'].values())} of 7 days")
    say(f"Getting back in: {len(w['gates'])} times (last week {len(p['gates'])})")
    say("")
    say("By day (feed min / work min on feed sites / times back in)")
    for k in w["keys"]:
        n = sum(1 for e in w["gates"] if day_of(e["at"]).date().isoformat() == k)
        flag = "  OVER" if w["feed"][k] > goal else ""
        say(f"  {dt.date.fromisoformat(k):%a %b %-d}: {w['feed'][k]:4.0f} / {w['work'][k]:4.0f} / {n:2d}{flag}")
    say("")
    if w["gates"]:
        say("When you asked back in (part of day)")
        for part, n in Counter(part_of_day(day_of(e["at"]).hour) for e in w["gates"]).most_common():
            say(f"  {part}: {n}")
        say("")
        say("Which sites")
        for site, n in Counter(e.get("site", "?") for e in w["gates"]).most_common(6):
            say(f"  {site}: {n}")
        say("")
        say("How you got back in")
        kinds = Counter(e.get("kind") or "reason" for e in w["gates"])
        say("  " + ", ".join(f"{k}: {n}" for k, n in kinds.most_common()))
        say("")
        late = [e for e in w["gates"] if day_of(e["at"]).hour >= 22 or day_of(e["at"]).hour < 5]
        block = [e for e in w["gates"] if (lambda t: (9, 0) <= (t.hour, t.minute) < (11, 30))(day_of(e["at"]))]
        say(f"After 10pm (no-laptop time): {len(late)} times" + (", " + ", ".join(sorted({f'{day_of(e['at']):%a}' for e in late}, key=lambda s: 'MonTueWedThuFriSatSun'.index(s))) if late else ""))
        say(f"During the 9-11:30am #1 thing block: {len(block)} times")
        say("")
    calls = [e for e in w["log"] if e.get("kind") == "meeting" and e.get("reason", "").startswith("On a")]
    say(f"Meeting mode: {len(calls)} call{'s' if len(calls) != 1 else ''} opened sites")
    goals = [e for e in w["log"] if e.get("kind") == "goal"]
    if goals:
        say("")
        say("Your #1 things this week")
        for e in goals:
            say(f"  {day_of(e['at']):%a %-I:%M%p}: {e['reason']}")
    reasons = [e for e in w["log"] if e.get("kind") in (None, "reason")]
    if reasons:
        say("")
        say("What you typed to get in (latest 10)")
        for e in reasons[-10:]:
            say(f"  {day_of(e['at']):%a %-I:%M%p} {e.get('site', '')}: {e['reason']}")
    if w["work_sites"]:
        say("")
        say("Work time on feed sites: " + ", ".join(f"{s} {m:.0f}m" for s, m in w["work_sites"].most_common(5)))
    return "\n".join(lines)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--end", help="first day NOT included, YYYY-MM-DD (default today)")
    a = ap.parse_args()
    end = dt.date.fromisoformat(a.end) if a.end else dt.date.today()
    print(report(load(), end))
