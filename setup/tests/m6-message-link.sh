#!/usr/bin/env bash
# m6-message-link.sh — the shipped Slack rules (item 8 of discord-comms.md · claude-code · codex · general) tell a bot to link THE
# MESSAGE, not the thread (재경님 12-02 18:47 «‘스레드’링크가 아니라, 해당 채널의 메시지 or 해당 채널의 마지막 메시지를 링크 걸도록»):
#   ① all three files: the reply form «…/p<the reply's ts …>?thread_ts=<the thread's ts>&cid=<channel_id>» · «last message of that
#      thread (or of the channel)» · «not the thread's first message»
#   ② negative: the old «Opening or pointing to a thread = include its permalink» line is gone from all three
#   ③ the three item-8 lines are the same words
#   bash setup/tests/m6-message-link.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
R="$REPO_ROOT/public/root/rules"; [ -d "$R" ] || R="$REPO_ROOT/rules"   # source tree · public repo
n=0
for f in claude-code general codex; do
  F="$R/$f/discord-comms.md"
  [ -f "$F" ] || { no "① $f: no $F"; continue; }
  n=$((n + 1))
  if grep -qF "8. **Pointing someone to Slack = the link of that message, not of the thread (maintainer directives 2026-10-03 · 2026-12-02).**" "$F" \
     && grep -qF '`…/p<the reply'"'"'s ts with the dot removed>?thread_ts=<the thread'"'"'s ts>&cid=<channel_id>`' "$F" \
     && grep -qF 'link the message you want read, not the thread'"'"'s first message' "$F" \
     && grep -qF 'If there is no single message to point at, link the last message of that thread (or of the channel).' "$F"; then
    ok "① $f: item 8 = the message's own link (reply → ?thread_ts=…&cid=…) · none to point at → the last message of the thread / channel"
  else no "① $f item 8"; grep -n '^8\. ' "$F" | cut -c1-160; fi
  if grep -q 'Opening or pointing to a thread = include its permalink' "$F"; then no "② $f: old thread-permalink line still there"
  else ok "② negative $f: no «Opening or pointing to a thread = include its permalink»"; fi
done
[ "$n" -eq 3 ] && [ "$(for f in claude-code general codex; do grep '^8\. \*\*Pointing someone' "$R/$f/discord-comms.md"; done | sed 's/ This tool is shipped.*//' | sort -u | wc -l | tr -d ' ')" = 1 ] \
  && ok "③ the three item-8 lines are the same words" || no "③ item 8 differs between the three files (or a file is missing)"
finish
