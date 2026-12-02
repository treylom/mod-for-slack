#!/usr/bin/env bash
# m6-rename.sh — «slackmod rename <old> <new>» (재경님 12-02 16:49 «처음에는 ‘lead’하나 만들게 하고, 이 lead를 봇 만드는 이름이나
# 성격에 따라 바꿀 수 있게»). Fake HOME (a space in its name) · a tmux socket folder with no server (the real bots are never seen).
#   ① install lead → rename lead tofu: rc 0 · token file moved byte-identical · persona.md moved · config / setup.json names and
#      folders · alias tofu (no alias lead) · launch.sh for tofu · the Slack-name and undo lines ② unknown / taken / bad name →
#      rc 2 and nothing changed ③ rename back → lead again with the same token file · the token bait never printed
#   bash setup/tests/m6-rename.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
T="$(mk_tmp m6-ren)"
trap 'rm -rf "$T"' EXIT
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"
B="$T/bundle"; make_bundle "$B" "$P"
H="$T/home ren"; mkdir -p "$H/.slackmod" "$T/tmuxsock"
BAIT="xoxb-""999999999999-888888888888-BAITBAITBAITBAITBAIT"
python3 -I -B - "$T/s.json" <<'PY'
import json, sys
json.dump({'schema': 1, 'mode': 'full', 'slack': {'enabled': True, 'channel_id': 'CTESTCHAN01', 'owner_user_id': 'UTESTUSER01', 'guests': []},
           'bots': [{'name': 'lead', 'role': 'lead', 'source': 'role-default'}]}, open(sys.argv[1], 'w'))
PY
python3 -I -B "$SETUP_DIR/lib/plan.py" "$T/s.json" --out "$H/.slackmod/setup.json" --home "$H" > /dev/null
out="$(env SHELL=/bin/zsh HOME="$H" "$BASHX" "$B/install.sh" --no-npm --plan "$H/.slackmod/setup.json" 2>&1)"; rc=$?
[ $rc -eq 0 ] || { no "install lead rc=$rc"; printf '%s\n' "$out" | tail -5; finish; }
printf 'SLACK_BOT_TOKEN=%s\n' "$BAIT" >> "$H/.slackmod/bots/lead/slack/.env"
printf '# 성격\n총괄\n' > "$H/bots/lead/persona.md"
TOK="$(sha_of "$H/.slackmod/bots/lead/slack/.env")"
SM() { OUT="$(env HOME="$H" TMUX_TMPDIR="$T/tmuxsock" SHELL=/bin/zsh "$BASHX" "$H/.slackmod/bin/slackmod" "$@" 2>&1)"; RC=$?; }

SM rename lead tofu
names="$(python3 -I -c 'import json,sys; print(",".join(b["name"] for b in json.load(open(sys.argv[1]))["bots"]))' "$H/.slackmod/config.json")"
snames="$(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(",".join(b["name"]+":"+b["work_dir"].rsplit("/",1)[1] for b in d["bots"]))' "$H/.slackmod/setup.json")"
if [ $RC -eq 0 ] && [ "$names" = tofu ] && [ "$snames" = "tofu:tofu" ] && [ ! -e "$H/.slackmod/bots/lead" ] && [ ! -e "$H/bots/lead" ] \
   && [ "$(sha_of "$H/.slackmod/bots/tofu/slack/.env")" = "$TOK" ] && [ "$(mode_of "$H/.slackmod/bots/tofu/slack/.env")" = 600 ] \
   && [ -f "$H/bots/tofu/persona.md" ] && grep -q "^alias tofu=" "$H/.zshrc" && ! grep -q "^alias lead=" "$H/.zshrc" \
   && grep -q tofu "$H/.slackmod/bots/tofu/launch.sh" && ! grep -q "bots/lead" "$H/.slackmod/bots/tofu/launch.sh"; then
  ok "① rename lead tofu: rc 0 · token file moved (same bytes · 0600) · persona.md moved · config + setup.json · alias tofu only · launch.sh tofu"
else no "① rename rc=$RC names=$names setup=$snames"; printf '%s\n' "$OUT" | tail -6; ls "$H/.slackmod/bots" "$H/bots"; fi
printf '%s' "$OUT" | grep -q 'Slack 에 보이는 이름(앱 이름 «mod-for-slack lead» · 봇 표시 이름 «lead»)은 Slack 쪽 설정이라 그대로입니다' \
  && printf '%s' "$OUT" | grep -q '^되돌리기: slackmod rename tofu lead$' && printf '%s' "$OUT" | grep -q 'persona.md 와 CLAUDE.md' \
  && ok "① says: Slack-side names stay (App Home Display Name) · personality files · undo line" || no "① lines: $OUT"
printf '%s' "$OUT" | grep -q BAITBAIT && no "① the token bait was printed" || ok "① the token value never printed"

before="$(listing "$H")"
SM rename nope x1; r1=$RC
SM rename tofu tofu; r2=$RC
SM rename tofu Bad_Name; r3=$RC
[ $r1 -eq 2 ] && [ $r2 -eq 2 ] && [ $r3 -eq 2 ] && [ "$(listing "$H")" = "$before" ] \
  && ok "② unknown bot / taken name / bad name → rc 2 each · nothing changed" || no "② rc $r1 $r2 $r3 · changed=$([ "$(listing "$H")" = "$before" ] && echo no || echo yes)"

SM rename tofu lead
names="$(python3 -I -c 'import json,sys; print(",".join(b["name"] for b in json.load(open(sys.argv[1]))["bots"]))' "$H/.slackmod/config.json")"
[ $RC -eq 0 ] && [ "$names" = lead ] && [ "$(sha_of "$H/.slackmod/bots/lead/slack/.env")" = "$TOK" ] && [ -f "$H/bots/lead/persona.md" ] && grep -q "^alias lead=" "$H/.zshrc" \
  && ok "③ rename back tofu lead: rc 0 · lead again · same token file · persona.md back" || { no "③ back rc=$RC names=$names"; printf '%s\n' "$OUT" | tail -4; }
finish
