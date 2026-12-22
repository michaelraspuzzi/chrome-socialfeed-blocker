#!/bin/bash
# Blocks x.com for the whole Mac with a system proxy rule, except in Chrome with Site Blocker
# (which bypasses it, so the Writer and Claude for Chrome still work there).
# X's official single-post page (platform.twitter.com) is let through, so posts can be read anywhere.
#   1. Copies block-x.pac to ~/.block-x and serves it at http://127.0.0.1:47219/block-x.pac
#      from a login agent (macOS only reads proxy rule files over http).
#   2. Points every enabled network service's automatic proxy setting at it.
#   3. Removes the old "# block-x" lines from /etc/hosts, which blocked Chrome too.
# Asks for your password once (steps 2 and 3). Undo with uninstall.sh.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="$HOME/.block-x"
PORT=47219
URL="http://127.0.0.1:$PORT/block-x.pac"
LABEL="local.block-x"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
cp "$HERE/block-x.pac" "$DIR/block-x.pac"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string><string>-m</string><string>http.server</string>
    <string>$PORT</string><string>--bind</string><string>127.0.0.1</string>
    <string>--directory</string><string>$DIR</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/dev/null</string>
  <key>StandardErrorPath</key><string>/dev/null</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"

for i in 1 2 3 4 5 6 7 8 9 10; do
  curl -sf -o /dev/null "$URL" && break
  sleep 0.5
done
curl -sf -o /dev/null "$URL" || { echo "The rule file server didn't start"; exit 1; }

sudo -v
networksetup -listallnetworkservices | tail -n +2 | grep -v '^\*' | while IFS= read -r svc; do
  sudo networksetup -setautoproxyurl "$svc" "$URL"
  sudo networksetup -setautoproxystate "$svc" on
  echo "proxy rule on: $svc"
done

sudo sed -i '' '/# block-x/,/# end block-x/d' /etc/hosts
sudo dscacheutil -flushcache
sudo killall -HUP mDNSResponder
echo BLOCK-X-INSTALLED
