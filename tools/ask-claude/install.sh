#!/bin/bash
# Sets up the "Ask Claude" button: registers host.py as a Chrome native messaging host that only
# Site Blocker can call. No password needed. It opens a new Code session in the Claude
# desktop app, in ~/Documents/claude-finds.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
NAME="local.siteblocker.ask_claude"
EXT_ID="${1:-lncogfoajpngjakeimehkkplpajcbhim}"   # Site Blocker's id in chrome://extensions
DEST="$HOME/.site-blocker"
HOSTS="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"

mkdir -p "$DEST" "$HOSTS" "$HOME/Documents/claude-finds"
cp "$HERE/host.py" "$DEST/ask-claude-host.py"
chmod 755 "$DEST/ask-claude-host.py"

cat > "$HOSTS/$NAME.json" <<EOF
{
  "name": "$NAME",
  "description": "Site Blocker: open a Claude session to find something",
  "path": "$DEST/ask-claude-host.py",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
EOF
echo "ASK-CLAUDE-INSTALLED"
