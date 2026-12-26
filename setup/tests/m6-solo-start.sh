#!/usr/bin/env bash
# m6-solo-start.sh — Slack left for later (주인 12-02 17:47 «alias로 ‘lead’는 켜지게 만들어 둬야 slackmod를 쓰죠»): a 수강생 install
# (slack.enabled false · no token) → «slackmod start lead» = the bot window only, no Slack. Fake HOME (a space in its name) · a tmux
# socket folder of its own (the real bots are never seen) · claude = a stand-in that records its arguments and waits.
#   ① start: rc 0 · the «Slack 없이» line naming 강의 4부 «4-9» · tmux session lead with ONE window «main» (no bridge) · claude got no
#      --mcp-config and no server:slack-channel · status «켜짐(Slack 없이)» · start again = «이미 켜져 있습니다» · stop → gone
#   ② negative pair: Slack chosen (slack.enabled true) and no token → rc 5 «Slack 토큰이 아직 없습니다 → slackmod set-token» · no session
#   ⑧ «start» on a bot that is already up (12-27): same shape = the old line only · model / effort / permission changed · Slack token
#      added later · ps empty or arguments hidden = «확인하지 못했습니다», no ★ · Claude Code gone (window left at a shell) —
#      always rc 0, the process in the window is never touched · at that shell: a background job = still «꺼져», another program in
#      front = «확인하지 못했습니다», claude started by hand = ★ «이 키트로 켠 것이 아닌 …» (also with the launcher's own two options) ·
#      another program with those options = «확인하지 못했습니다»  ⑨ Slack bot: up and quiet · bridge gone (also while a bridge of
#      another install with the same bot name runs) · main window gone  ⓪ sub-session windows inherit both auto-update words
#   bash setup/tests/m6-solo-start.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
[ -z "${TMUX:-}" ] || { echo "FAIL TMUX is still set — refusing to touch tmux"; exit 1; }   # lib.sh unsets it (12-02 17:51)
command -v tmux >/dev/null 2>&1 || { echo "SKIP tmux 없음"; exit 0; }
T="$(mk_tmp m6-solo)"
mkdir -p "$T/ts" "$T/stub"
TSOCK="$T/ts/tmux-$(id -u)/default"   # the test server's socket, named outright: stopping it can never reach another server
trap 'tmux -S "$TSOCK" kill-server >/dev/null 2>&1; rm -rf "$T"' EXIT
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"
B="$T/bundle"; make_bundle "$B" "$P"
cat > "$T/stub/claude" <<'SH'
#!/bin/sh
[ "$1" = --version ] && { echo "9.9.9 (stub claude)"; exit 0; }
printf '%s\n' "$@" > "$HOME/claude-args.txt"
i=0; while [ ! -e "$HOME/claude-exit" ] && [ $i -lt 240 ]; do sleep 0.5; i=$((i + 1)); done   # up to 120 s · the file = quit now
SH
chmod 755 "$T/stub/claude"

inst() { # inst <home> <slack enabled True|False> <student True|False>
  local H="$1"; mkdir -p "$H/.slackmod"
  python3 -I -B -c 'import json,sys
sl = {"enabled": True, "channel_id": "CTESTCHAN01", "owner_user_id": "UTESTUSER01", "guests": []} if sys.argv[2] == "True" else {"enabled": False}
d = {"schema": 1, "mode": "quick", "slack": sl, "router": {"mode": "off"}, "bots": [{"name": "lead", "role": "lead", "source": "role-default"}]}
if sys.argv[3] == "True": d["lecture"] = {"student": True}
json.dump(d, open(sys.argv[1], "w"))' "$T/s.json" "$2" "$3"
  python3 -I -B "$SETUP_DIR/lib/plan.py" "$T/s.json" --out "$H/.slackmod/setup.json" --home "$H" > /dev/null || return 9
  env SHELL=/bin/zsh HOME="$H" PATH="$T/stub:$PATH" "$BASHX" "$B/install.sh" --no-npm --plan "$H/.slackmod/setup.json" > "$T/inst.txt" 2>&1
}
# a person's terminal, not this test's runner: no Claude Code marks (a bot name is refused inside Claude Code — that is why the
# end screen says «새 창»), so the test server and its windows never carry them either
SM() { OUT="$(env -u CLAUDECODE -u MODS_HARNESS_SESSION_ID HOME="$H" TMUX_TMPDIR="$T/ts" SLACKMOD_SCREEN_WAIT=0 SHELL=/bin/zsh PATH="$T/stub:$PATH" "$BASHX" "$H/.slackmod/bin/slackmod" "$@" 2>&1)"; RC=$?; }
TM() { env -u CLAUDECODE -u MODS_HARNESS_SESSION_ID HOME="$H" TMUX_TMPDIR="$T/ts" tmux "$@" 2>/dev/null; }   # HOME: a server TM starts hands it to every new window
S='새 tmux 창을 열거나 새 Ubuntu 창을 열어서, lead 입력하기'   # 주인 12-02 17:57 (spacing only) — plan.py LEAD_START
UENV=(env -u CLAUDECODE -u MODS_HARNESS_SESSION_ID -u TMUX -u TMUX_PANE TERM=xterm-256color SLACKMOD_SCREEN_WAIT=0 SHELL=/bin/zsh)
waitfor() { # waitfor <tries of 0.5 s> <command…> → rc 0 once the command succeeds
  local n="$1" i=0; shift
  while [ $i -lt "$n" ]; do "$@" && return 0; sleep 0.5; i=$((i + 1)); done; return 1
}
on_lead() { [ "$(TM list-clients -F '#{client_session}' | sort -u | tr '\n' ' ')" = "lead " ]; }
gone() { ! kill -0 "$1" 2>/dev/null; }

H="$T/home solo"
inst "$H" False True || { no "install (수강생 · Slack 나중에) rc=$?"; tail -5 "$T/inst.txt"; finish; }
grep -q '^SM_CLAUDE=.*stub/claude' "$H/.slackmod/bots/lead/launch.sh" || { no "launch.sh does not name the stand-in claude"; finish; }
hc="$(sed -n "s/^SM_HARNESS_CONFIG=//p" "$H/.slackmod/bots/lead/launch.sh" | tr -d "'")"
python3 -I -B -c 'import json,sys; n=json.load(open(sys.argv[1]))["session"]["inherit_env_extra"]; sys.exit(0 if "DISABLE_AUTOUPDATER" in n and "FORCE_AUTOUPDATE_PLUGINS" in n else 1)' "$hc" \
  && ok "⓪ sub-session windows inherit DISABLE_AUTOUPDATER and FORCE_AUTOUPDATE_PLUGINS" || no "⓪ inherit_env_extra in [$hc]"
SM start lead
i=0; while [ ! -s "$H/claude-args.txt" ] && [ $i -lt 20 ]; do sleep 0.5; i=$((i + 1)); done
wins="$(TM list-windows -t "=lead" -F '#{window_name}' | tr '\n' ' ')"
if [ $RC -eq 0 ] && printf '%s' "$OUT" | grep -q '^lead: Slack 에 잇기 전이라 이 창에서만 대화합니다 — Slack 은 강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 잇습니다$' \
   && printf '%s' "$OUT" | grep -q '^lead: 켜졌습니다(Slack 없이)' && [ "$wins" = "main " ] && [ -s "$H/claude-args.txt" ] \
   && ! grep -q -e '^--mcp-config$' -e '^server:slack-channel$' -e '^--dangerously-load-development-channels$' "$H/claude-args.txt" \
   && grep -q '^--plugin-dir$' "$H/claude-args.txt"; then
  ok "① start (Slack 나중에 · 토큰 없음): rc 0 · «Slack 없이» line (강의 4부 «4-9») · one window «main», no bridge · claude: no Slack MCP · no Slack channel"
else no "① start rc=$RC windows=[$wins]"; printf '%s\n' "$OUT" | tail -5; cat "$H/claude-args.txt" 2>/dev/null | tr '\n' ' '; echo; fi
SM status
printf '%s' "$OUT" | grep -q '^lead *켜짐(Slack 없이)' && ok "① status: «켜짐(Slack 없이)»" || no "① status: $OUT"
SM start lead
[ $RC -eq 0 ] && printf '%s' "$OUT" | grep -q '이미 켜져 있습니다' && ok "① start again: «이미 켜져 있습니다» (rc 0 · no second session)" || no "① again rc=$RC: $OUT"

# ⑧ already on, but with another shape
SAME='lead: 이미 켜져 있습니다 · 보기: tmux attach -t lead'
UNKNOWN="$SAME (켤 때의 설정은 확인하지 못했습니다)"
pane() { TM list-panes -t "=lead:main" -F '#{pane_pid}'; }
differs() { # differs <words…> → rc 0 · «★ 지금 설정과 다릅니다:» with every word · the next step · the same process still in the window
  local w; [ $RC -eq 0 ] || return 1
  printf '%s' "$OUT" | grep -q '^lead: 이미 켜져 있습니다 · ★ 지금 설정과 다릅니다: ' || return 1
  for w in "$@"; do printf '%s' "$OUT" | grep -qF -- "$w" || return 1; done
  printf '%s' "$OUT" | grep -qF '새로 켜기(새 대화로 시작): 새 터미널 창에서 lead 를 치세요' && [ "$(pane)" = "$PANE0" ]
}
PANE0="$(pane)"
[ "$OUT" = "$SAME" ] && ok "⑧ same shape: the one line as before — no ★, no «확인하지 못했습니다»" || no "⑧ same: $OUT"
L="$H/.slackmod/bots/lead/launch.sh"; EF="$H/.slackmod/bots/lead/slack/.env"; cp "$L" "$T/launch.keep"; cp "$EF" "$T/env.keep"
{ sed -e "s/^SM_MODEL=.*/SM_MODEL='test-model-9'/" -e "s/^SM_PERMISSION=.*/SM_PERMISSION='ask'/" "$T/launch.keep"; echo "SM_EFFORT='high'"; } > "$L"
SM start lead
if differs '모델(설정 test-model-9 · 지금 ' '생각 깊이(설정 high · 지금 계정 기본)' '권한 확인 건너뛰기(설정 끔 · 지금 켬)' && ! printf '%s' "$OUT" | grep -q 'Slack 연결'; then
  ok "⑧ model · effort · permission changed in launch.sh → ★ with each, next step, rc 0, same process (solo stays solo: no Slack word)"
else no "⑧ changed rc=$RC: $OUT"; fi
REALPS="$(command -v ps)"; mkdir -p "$T/ps-none" "$T/ps-hidden"
printf '#!/bin/sh\nexit 0\n' > "$T/ps-none/ps"
printf '#!/bin/sh\n%s "$@" | sed "s/ --session-id .*//"\n' "$REALPS" > "$T/ps-hidden/ps"
chmod 755 "$T/ps-none/ps" "$T/ps-hidden/ps"
for k in ps-none ps-hidden; do   # the settings differ (above) but cannot be read → say so, never a difference
  OUT="$(env -u CLAUDECODE -u MODS_HARNESS_SESSION_ID HOME="$H" TMUX_TMPDIR="$T/ts" SHELL=/bin/zsh PATH="$T/$k:$T/stub:$PATH" "$BASHX" "$H/.slackmod/bin/slackmod" start lead 2>&1)"; RC=$?
  [ $RC -eq 0 ] && [ "$OUT" = "$UNKNOWN" ] && ok "⑧ $k: «켤 때의 설정은 확인하지 못했습니다» · no ★ · rc 0" || no "⑧ $k rc=$RC: $OUT"
done
cp "$T/launch.keep" "$L"
FAKE_BOT="xoxb-""111111111111-222222222222-TESTTESTTESTTESTTEST"; FAKE_APP="xapp-""1-ATEST-1111111111-aaaaaaaaaaaaaaaaaaaaaaaa"
printf '%s\n%s\n' "$FAKE_BOT" "$FAKE_APP" | python3 -I -B "$H/.slackmod/lib/slackmod_config.py" env-set-tokens --file "$EF" >/dev/null 2>&1
SM start lead --force   # --force: this computer may run other Slack bridges · not what is tested here
if differs 'Slack 연결 없이 켜져 있음' && ! printf '%s' "$OUT" | grep -q -e '모델(' -e '다리'; then
  ok "⑧ Slack token added later → ★ «Slack 연결 없이 켜져 있음» only · next step «lead» · rc 0 · same process"
else no "⑧ token later rc=$RC: $OUT"; fi
cp "$T/env.keep" "$EF"
: > "$H/claude-exit"   # the stand-in quits → the launcher turns into a plain shell in the same window
left_shell() { ! ps -p "$PANE0" -o args= 2>/dev/null | grep -q '_run-main'; }
if waitfor 20 left_shell; then
  SM start lead
  differs 'Claude Code 가 꺼져 있고 창만 남음' && ok "⑧ Claude Code gone (window left at a shell) → ★ «Claude Code 가 꺼져 있고 창만 남음» · rc 0 · nothing restarted" || no "⑧ dead rc=$RC: $OUT"
else no "⑧ the stand-in claude did not exit"; fi
rm -f "$H/claude-exit"
# the window is at a shell now and a person may use it: a background job (a prompt helper) · a program of their own · claude by hand
typed() { TM send-keys -t "=lead:main" "$1" Enter; }
running() { ps -ww -eo args= | grep -F -- "$1" | grep -qv grep; }
typed 'sleep 41 &'
if waitfor 20 running 'sleep 41'; then
  SM start lead
  differs 'Claude Code 가 꺼져 있고 창만 남음' && ok "⑧ shell with a background job only → still «꺼져 있고 창만 남음»" || no "⑧ background job rc=$RC: $OUT"
else no "⑧ the background job did not start"; fi
typed 'sleep 43'
if waitfor 20 running 'sleep 43'; then
  SM start lead
  [ $RC -eq 0 ] && [ "$OUT" = "$UNKNOWN" ] && ok "⑧ another program in front → «확인하지 못했습니다», never «꺼져 있고»" || no "⑧ other program rc=$RC: $OUT"
else no "⑧ the program did not start"; fi
TM send-keys -t "=lead:main" C-c
typed "'$T/stub/claude' --continue"
if waitfor 20 running 'stub/claude --continue'; then
  SM start lead
  if differs '이 키트로 켠 것이 아닌 Claude Code 가 돌고 있음' '지금 tmux 세션 lead 에서 돌던 것은 모두 끝납니다' && ! printf '%s' "$OUT" | grep -q '꺼져 있고' && running 'stub/claude --continue'; then
    ok "⑧ claude started by hand in the bot window → ★ «이 키트로 켠 것이 아닌 …» (not «꺼져 있고») · says the session ends · still running"
  else no "⑧ by hand rc=$RC: $OUT"; fi
else no "⑧ the hand-started claude did not start"; fi
stopped() { ! running "$1"; }
: > "$H/claude-exit"; waitfor 20 stopped 'stub/claude --continue'; rm -f "$H/claude-exit"
# the launcher's two options alone do not make it this bot: by hand with the same options · another program with the same options
typed "'$T/stub/claude' --session-id 11111111-1111-4111-8111-111111111111 --append-system-prompt-file /dev/null"
if waitfor 20 running 'stub/claude --session-id 11111111'; then
  SM start lead
  differs '이 키트로 켠 것이 아닌 Claude Code 가 돌고 있음' && ok "⑧ claude by hand with --session-id and --append-system-prompt-file → still ★ «이 키트로 켠 것이 아닌 …»" || no "⑧ by hand + options rc=$RC: $OUT"
else no "⑧ the hand-started claude (options) did not start"; fi
: > "$H/claude-exit"; waitfor 20 stopped 'stub/claude --session-id 11111111'; rm -f "$H/claude-exit"
printf '#!/bin/sh\nsleep 45\n' > "$T/stub/other-tool"; chmod 755 "$T/stub/other-tool"
typed "'$T/stub/other-tool' --session-id 22222222-2222-4222-8222-222222222222 --append-system-prompt-file /x/claude"
if waitfor 20 running 'stub/other-tool --session-id'; then
  SM start lead
  [ $RC -eq 0 ] && [ "$OUT" = "$UNKNOWN" ] && ok "⑧ another program with the same options → «확인하지 못했습니다»" || no "⑧ other program + options rc=$RC: $OUT"
else no "⑧ the other program did not start"; fi
SM stop lead
TM has-session -t "=lead" && no "① stop: session still there" || { printf '%s' "$OUT" | grep -q '^lead: 껐습니다' && ok "① stop: session gone" || no "① stop: $OUT"; }

# ③ the end screen's words (주인 12-02 17:57): one sentence, the same everywhere it is shown · the old «이 터미널에서» wording is gone
PL="$SETUP_DIR/lib/plan.py"; SK="$SETUP_DIR/skills/mods-setup/SKILL.md"; DR="$SETUP_DIR/lib/doctor.sh"
sl="$(python3 -I -B "$PL" "$H/.slackmod/setup.json" --start-line --home "$H" 2>&1)"; slrc=$?
FS="처음 켤 때 봇 창에 영어 확인 창이 두 번 뜹니다(«Yes, I trust this folder» · «Yes, I accept») — 아래 화살표로 «Yes» 를 고른 뒤 Enter 를 누르세요. 그냥 Enter 는 «No, exit» 라서 봇이 꺼집니다(처음 한 번만 묻습니다)."
LN="다음 강의(플러그인 설치)는 이 마법사 창에서 /exit 를 쳐서 닫은 뒤, 같은 창에서 claude 를 쳐서 엽니다."   # 수강생만 (12-03 걷기 표 3번)
if [ $slrc -eq 0 ] && [ "$sl" = "$(printf '%s\n' "봇 켜기: ${S} (맥은 Ubuntu 창 대신 새 터미널 창) — Slack 없이 켜집니다" "$FS" "$LN")" ] \
   && python3 -I -B "$PL" --lecture-skips | grep -qF "봇은 lead 하나로 만듭니다(설치 뒤 ${S} — Slack 에 잇기 전에는 Slack 없이 켜짐)" \
   && python3 -I -B "$PL" "$H/.slackmod/setup.json" --pending --home "$H" | grep -qF "Slack 앱을 만들고 잇습니다 — 그때까지는 $S(Slack 없이 켜짐) · 다시 열기:" \
   && grep -qF "지금은 Slack 을 잇지 않음 — ${S} = Slack 없이 켜짐)" "$DR" \
   && grep -qF "\`| 봇 | lead 하나(설치 뒤 ${S} — Slack 없이 켜짐) | 적용 |\`" "$SK" \
   && grep -qF '**맨 끝 줄 = 봇 켜는 법**: `python3 -I "$SETUP/lib/plan.py" ~/.slackmod/setup.json --start-line` 이 낸 줄을 **글자 그대로**' "$SK" \
   && grep -qF "끝 말 맨 끝 줄 = 10번의 \`--start-line\` 이 낸 줄(글자 그대로 · «${S}»" "$SK"; then
  ok "③ end screen: --start-line = «봇 켜기: ${S} …» · the same words in --lecture-skips · --pending · 요약 표 봇 줄 · 점검 글 · SKILL.md 10번 맨 끝 줄"
else no "③ end-screen words rc=$slrc: [$sl]"; fi
if grep -n -e '이 터미널에서 켜' -e '이 터미널에서 Slack 없이' -e 'lead 를 치면' -e 'lead 는 만들어만' -e '켜지 않습니다\. 강의 4부' "$PL" "$DR" "$SK"; then no "③ old wording still there (above)"
else ok "③ negative: no «이 터미널에서 켜» · «lead 를 치면» · «만들어만» left in plan.py · doctor.sh · SKILL.md"; fi

# ④ the bot-name command the sentence tells you to type: the install wrote «alias lead='slackmod open lead'» into ~/.zshrc
grep -qx "alias lead='slackmod open lead'" "$H/.zshrc" && ok "④ ~/.zshrc: alias lead='slackmod open lead'" || no "④ no lead alias in ~/.zshrc"

# ⑤ «새 Ubuntu 창» = a new terminal outside tmux: type lead → the bot starts without Slack and this terminal is attached to it
rm -f "$H/claude-args.txt"
sleep 90 | "${UENV[@]}" HOME="$H" ZDOTDIR="$H" TMUX_TMPDIR="$T/ts" PATH="$T/stub:$PATH" script -q /dev/null zsh -i -c lead > "$T/open5.txt" 2>&1 &   # stdin stays open (an empty one = ^D typed into the window)
SP=$!
if waitfor 30 on_lead; then
  wins="$(TM list-windows -t "=lead" -F '#{window_name}' | tr '\n' ' ')"
  waitfor 20 test -s "$H/claude-args.txt"
  if [ "$wins" = "main " ] && ! grep -q -e '^--mcp-config$' -e '^server:slack-channel$' "$H/claude-args.txt" 2>/dev/null && [ -s "$H/claude-args.txt" ]; then
    ok "⑤ new terminal (no tmux): «lead» → bot started without Slack (one window main · no Slack MCP) · this terminal attached to it"
  else no "⑤ windows=[$wins] args=$(tr '\n' ' ' < "$H/claude-args.txt" 2>/dev/null)"; fi
else no "⑤ «lead» in a new terminal: no client on session lead"; tr -d '\r' < "$T/open5.txt" | tail -5; fi
TM detach-client -s lead; waitfor 10 gone "$SP" || kill "$SP" 2>/dev/null
SM stop lead

# ⑥ «새 tmux 창» = a window of a running tmux (a client attached): type lead → the bot starts and this client moves to it
ush="$(printf 'env -u CLAUDECODE -u MODS_HARNESS_SESSION_ID HOME=%q ZDOTDIR=%q TMUX_TMPDIR=%q SLACKMOD_SCREEN_WAIT=0 SHELL=/bin/zsh PATH=%q zsh -i' "$H" "$H" "$T/ts" "$T/stub:$PATH")"
TM new-session -d -s user -x 160 -y 40 "$ush"
sleep 90 | "${UENV[@]}" HOME="$H" TMUX_TMPDIR="$T/ts" script -q /dev/null tmux attach -t =user > "$T/open6.txt" 2>&1 &
CP=$!
has_client() { [ -n "$(TM list-clients -F '#{client_session}')" ]; }
upane() { TM capture-pane -p -t "=user:" -S -40 | grep -v '^$'; }   # (a pane target needs «=user:» — a bare «=user» is not found)
prompt_up() { [ -n "$(upane)" ]; }
moved() { upane | grep -q 'lead 봇 창으로 옮겼습니다'; }
if waitfor 20 has_client && waitfor 20 prompt_up; then
  TM send-keys -t "=user:" lead Enter
  if waitfor 30 on_lead && [ "$(TM list-windows -t "=lead" -F '#{window_name}' | tr '\n' ' ')" = "main " ] && waitfor 10 moved; then
    ok "⑥ new tmux window: «lead» → bot started without Slack · the client switched to session lead («lead 봇 창으로 옮겼습니다»)"
  else no "⑥ clients=[$(TM list-clients -F '#{client_session}' | tr '\n' ' ')] sessions=[$(TM list-sessions -F '#{session_name}' | tr '\n' ' ')]"
    upane | tail -12; fi
else no "⑥ no client attached to the user session"; tr -d '\r' < "$T/open6.txt" | tail -3; fi
TM detach-client -s user; TM detach-client -s lead; waitfor 10 gone "$CP" || kill "$CP" 2>/dev/null

# ⑦ negative: inside Claude Code (the wizard's own window) the bot name is refused — the reason the sentence says «새 창»
OUT="$(env CLAUDECODE=1 HOME="$H" TMUX_TMPDIR="$T/ts" PATH="$T/stub:$PATH" "$BASHX" "$H/.slackmod/bin/slackmod" open lead 2>&1)"; RC=$?
[ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q '봇 창 안에서는 봇을 다시 켜지 않습니다' && ok "⑦ negative: inside Claude Code «lead» → rc 3 refused (so: a new window)" || no "⑦ rc=$RC: $OUT"
tmux -S "$TSOCK" kill-server >/dev/null 2>&1

H="$T/home slack"; rm -f "$T/s.json"
inst "$H" True False || { no "install (Slack 고름) rc=$?"; tail -5 "$T/inst.txt"; finish; }
SM start lead
if [ $RC -eq 5 ] && printf '%s' "$OUT" | grep -q 'lead: Slack 토큰이 아직 없습니다 → slackmod set-token lead' && ! TM has-session -t "=lead" && [ ! -e "$H/claude-args.txt" ]; then
  ok "② negative pair: Slack chosen + no token → rc 5 · set-token line · no session · claude not run (never quietly without Slack)"
else no "② rc=$RC"; printf '%s\n' "$OUT" | tail -3; fi

# ⑨ a Slack bot (the bridge = a small node stand-in that listens like the bridge does): up and quiet · bridge gone · main window gone
cat > "$H/.slackmod/app/channel-server/dist/server.js" <<'JS'
const fs = require('fs'), net = require('net')
process.chdir(process.env.CLAUDE_CHANNEL_SLACK_DIR)   // a short socket path
try { fs.unlinkSync('primary.sock') } catch {}
fs.writeFileSync('primary.pid', String(process.pid))
net.createServer((c) => c.end()).listen('primary.sock')
setInterval(() => { if (fs.existsSync('bridge-exit')) process.exit(0) }, 200)
JS
BD="$H/.slackmod/bots/lead/slack"
printf '%s\n%s\n' "$FAKE_BOT" "$FAKE_APP" | python3 -I -B "$H/.slackmod/lib/slackmod_config.py" env-set-tokens --file "$BD/.env" >/dev/null 2>&1
SM start lead --force
waitfor 20 test -s "$H/claude-args.txt"
SM start lead --force
[ $RC -eq 0 ] && [ "$OUT" = "$SAME" ] && ok "⑨ Slack bot up as configured → the one line, no ★" || no "⑨ quiet rc=$RC: $OUT"
: > "$BD/bridge-exit"
nobridge() { ! ps -ww -eo args= | grep -F "$H/.slackmod/bin/slackmod _run-bridge lead" | grep -qv grep; }
if waitfor 20 nobridge; then
  SM start lead --force
  [ $RC -eq 0 ] && printf '%s' "$OUT" | grep -q '^lead: 이미 켜져 있습니다 · ★ 지금 설정과 다릅니다: Slack 다리가 꺼져 있음$' && ok "⑨ bridge gone → ★ «Slack 다리가 꺼져 있음»" || no "⑨ bridge rc=$RC: $OUT"
else no "⑨ the bridge stand-in did not stop"; fi
mkdir -p "$T/other install/bin"   # another install with the same bot name: its bridge must not count for this one (ends by itself: a file, or 60 s)
printf '#!/bin/sh\ni=0; while [ ! -e "%s" ] && [ $i -lt 120 ]; do sleep 0.5; i=$((i + 1)); done\n' "$T/other-exit" > "$T/other install/bin/slackmod"
sh "$T/other install/bin/slackmod" _run-bridge lead &
if waitfor 20 running 'other install/bin/slackmod _run-bridge lead'; then
  SM start lead --force
  [ $RC -eq 0 ] && printf '%s' "$OUT" | grep -q '^lead: 이미 켜져 있습니다 · ★ 지금 설정과 다릅니다: Slack 다리가 꺼져 있음$' && ok "⑨ bridge gone while another install's bridge «lead» runs → still ★ «Slack 다리가 꺼져 있음»" || no "⑨ other bridge rc=$RC: $OUT"
else no "⑨ the other install's bridge did not start"; fi
: > "$T/other-exit"
TM kill-window -t "=lead:main"
SM start lead --force
[ $RC -eq 0 ] && printf '%s' "$OUT" | grep -q '^lead: 이미 켜져 있습니다 · ★ 지금 설정과 다릅니다: 봇 창(main)이 없음$' && ok "⑨ main window gone → ★ «봇 창(main)이 없음»" || no "⑨ no main rc=$RC: $OUT"
SM stop lead
tmux -S "$TSOCK" kill-server >/dev/null 2>&1
sl="$(python3 -I -B "$PL" "$H/.slackmod/setup.json" --start-line --home "$H" 2>&1)"
[ "$sl" = "$(printf '%s\n' "봇 켜기: ${S} (맥은 Ubuntu 창 대신 새 터미널 창) — Slack 토큰을 넣은 뒤에 켜집니다" "$FS")" ] && ok "② Slack chosen: the same sentence · «Slack 토큰을 넣은 뒤에 켜집니다»" || no "② start-line: [$sl]"
finish
