#!/bin/bash
# Undoes install.sh: turns off the automatic proxy rule on every network service and stops the
# rule file server. Asks for your password once.
set -uo pipefail

LABEL="local.block-x"
sudo -v
networksetup -listallnetworkservices | tail -n +2 | grep -v '^\*' | while IFS= read -r svc; do
  sudo networksetup -setautoproxystate "$svc" off
done
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/.block-x"
echo BLOCK-X-REMOVED
