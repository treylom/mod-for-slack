#!/usr/bin/env bash
# m9-attach-all.sh — after a reboot (12-27): «slackmod attach all» · «slackmod start all --attach» open one terminal window per
# running bot nobody is viewing. Fake HOME (a space in its name) · a tmux socket folder of its own (the real bots are never seen) ·
# FAKE «open» / wt.exe / x-terminal-emulator first on PATH (no real window is ever opened).
#   ① «start all» without --attach opens nothing and says «slackmod attach all» (only while a bot is unviewed) · with --attach it
#      opens the window
#   ② macOS Terminal / iTerm2: one «open -a» per running, unviewed bot · off and already viewed bots skipped
#   ③ the generated .command file, run with a bare environment like a new window, lands on that bot
#   ④ WSL wt.exe · Linux x-terminal-emulator  ⑤ tmux · cmux · herdr · SSH · unknown terminal · no terminal · inside Claude Code
#      = nothing opened, the line to type per bot  ⑧ «start <name> --attach»: a name that is not a bot, or a bot that did not start,
#      never opens a window — even when a tmux session of that name exists  ⑥ the window tool fails = the line to type  ⑦ Linux: fails at once / stays open
#   bash setup/tests/m9-attach-all.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
[ -z "${TMUX:-}" ] || { echo "FAIL TMUX is still set — refusing to touch tmux"; exit 1; }
command -v tmux >/dev/null 2>&1 || { echo "SKIP tmux 없음"; exit 0; }
script --version >/dev/null 2>&1 && { echo "SKIP 이 시험은 맥의 script 명령 꼴을 씁니다"; exit 0; }
T="$(mk_tmp m9-att)"
mkdir -p "$T/ts" "$T/stub" "$T/linux"
TSOCK="$T/ts/tmux-$(id -u)/default"
trap 'tmux -S "$TSOCK" kill-server >/dev/null 2>&1; rm -rf "$T"' EXIT
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"
B="$T/bundle"; make_bundle "$B" "$P"
LOG="$T/calls.log"
printf '#!/bin/sh\n[ "$1" = --version ] && { echo "9.9.9 (stub claude)"; exit 0; }\nsleep 120\n' > "$T/stub/claude"
for n in open wt.exe x-terminal-emulator; do
  d="$T/stub"; [ "$n" = open ] || d="$T/linux"
  printf '#!/bin/sh\n{ printf "%s"; for a in "$@"; do printf " [%%s]" "$a"; done; echo; } >> "%s"\n[ -z "${FAKE_HOLD:-}" ] || sleep 4\nexit "${FAKE_RC:-0}"\n' "$n" "$LOG" > "$d/$n"
done
printf '#!/bin/sh\necho Linux\n' > "$T/linux/uname"
chmod 755 "$T/stub/"* "$T/linux/"*
BASEPATH="$(dirname "$(command -v tmux)"):$(dirname "$(command -v python3)"):/usr/bin:/bin:/usr/sbin:/sbin"
STUBPATH="$T/stub:$BASEPATH"
[ "$(PATH="$STUBPATH" command -v open)" = "$T/stub/open" ] || { no "the fake «open» is not first on PATH — refusing to run"; finish; }

H="$T/home att"; mkdir -p "$H/.slackmod"
python3 -I -B -c 'import json,sys
d = {"schema": 1, "mode": "quick", "slack": {"enabled": False}, "router": {"mode": "off"}, "bots": [{"name": "lead", "role": "lead", "source": "role-default"}]}
json.dump(d, open(sys.argv[1], "w"))' "$T/s.json"
python3 -I -B "$SETUP_DIR/lib/plan.py" "$T/s.json" --out "$H/.slackmod/setup.json" --home "$H" > /dev/null \
  && env SHELL=/bin/zsh HOME="$H" PATH="$STUBPATH" "$BASHX" "$B/install.sh" --no-npm --plan "$H/.slackmod/setup.json" > "$T/inst.txt" 2>&1 \
  || { no "install rc=$?"; tail -5 "$T/inst.txt"; finish; }
SM_BIN="$H/.slackmod/bin/slackmod"
BASE=(env -i HOME="$H" TMUX_TMPDIR="$T/ts" SHELL=/bin/zsh TERM=xterm-256color LANG=en_US.UTF-8 SLACKMOD_SCREEN_WAIT=0)
# run a slackmod command in a terminal of its own (script = a real tty) · VARS = extra environment · LPATH = PATH
run_tty() { : > "$LOG"; OUT="$("${BASE[@]}" PATH="$LPATH" ${VARS[@]+"${VARS[@]}"} script -q /dev/null "$BASHX" "$SM_BIN" "$@" < /dev/null 2>&1 | tr -d '\r')"; RC=$?; }
run_pipe() { : > "$LOG"; OUT="$("${BASE[@]}" PATH="$LPATH" ${VARS[@]+"${VARS[@]}"} "$BASHX" "$SM_BIN" "$@" < /dev/null 2>&1)"; RC=$?; }
TM() { "${BASE[@]}" PATH="$BASEPATH" tmux "$@" 2>/dev/null; }
waitfor() { local n="$1" i=0; shift; while [ $i -lt "$n" ]; do "$@" && return 0; sleep 0.5; i=$((i + 1)); done; return 1; }
calls() { grep -c . "$LOG" 2>/dev/null; }
has_line() { printf '%s\n' "$OUT" | grep -qF -- "$1"; }

# ① start all: without --attach nothing opens · with it the window of the bot it started opens
LPATH="$STUBPATH"; VARS=(TERM_PROGRAM=Apple_Terminal)
HINT='보는 창이 없는 봇이 있습니다 — 창까지 열기: slackmod attach all'
run_tty start all
[ $RC -eq 0 ] && has_line 'lead: 켜졌습니다' && [ "$(calls)" = 0 ] && has_line "$HINT" && ok "① «start all» without --attach: bot started · no window opened · says how to open them" || no "① start all rc=$RC calls=$(calls): $OUT"
run_tty start lead
[ $RC -eq 0 ] && ! has_line "$HINT" && ok "① «start lead» (one bot): no window line" || no "① one bot rc=$RC: $OUT"
sleep 30 | "${BASE[@]}" PATH="$BASEPATH" script -q /dev/null tmux attach -t =lead > "$T/seen.txt" 2>&1 &
seen() { TM list-clients -F '#{client_session}' | grep -qx lead; }
unseen() { ! seen; }
waitfor 20 seen || no "① setup: no client on «lead»"
run_tty start all
[ $RC -eq 0 ] && ! has_line "$HINT" && ok "① «start all» with every bot viewed: no window line" || no "① viewed rc=$RC: $OUT"
TM detach-client -s lead; waitfor 10 unseen
run_tty start all --attach
F="$H/.slackmod/state/attach-lead.command"
[ $RC -eq 0 ] && has_line 'lead: 이미 켜져 있습니다' && has_line 'lead: 새 창을 열었습니다' && [ "$(cat "$LOG")" = "open [-a] [Terminal] [$F]" ] && [ -x "$F" ] \
  && ok "① «start all --attach»: one «open -a Terminal <file>» for the running bot · rc 0" || no "① --attach rc=$RC log=$(cat "$LOG"): $OUT"

# ② three more names: docs (running, nobody looks) · watch (running, a window looks at it) · memo (off)
printf 'docs\nwatch\nmemo\n' >> "$H/.slackmod/bots.list"
TM new-session -d -s docs -n main 'sleep 120'
TM new-session -d -s watch -n main 'sleep 120'
sleep 60 | "${BASE[@]}" PATH="$BASEPATH" script -q /dev/null tmux attach -t =watch > "$T/watch.txt" 2>&1 &
viewed() { TM list-clients -F '#{client_session}' | grep -qx -- "$1"; }
waitfor 20 viewed watch || no "② setup: no client on «watch»"
for pair in 'Apple_Terminal Terminal' 'iTerm.app iTerm'; do
  VARS=(TERM_PROGRAM="${pair%% *}"); run_tty attach all; app="${pair##* }"
  if [ $RC -eq 0 ] && [ "$(calls)" = 2 ] && grep -qF "open [-a] [$app] [$F]" "$LOG" && grep -qF "open [-a] [$app] [$H/.slackmod/state/attach-docs.command]" "$LOG" \
     && has_line 'watch: 이미 보고 있는 창이 있어 건너뜁니다' && has_line 'memo: 꺼져 있어 건너뜁니다' && ! grep -q -e watch -e memo "$LOG"; then
    ok "② $app: lead and docs opened · watch (viewed) and memo (off) skipped"
  else no "② $app rc=$RC log=$(tr '\n' ' ' < "$LOG"): $OUT"; fi
done

# ③ the file the new window runs: bare environment (no PATH of ours, no TMUX_TMPDIR) → it still finds tmux, the private server, the bot
sleep 60 | env -i HOME="$H" TERM=xterm-256color PATH=/usr/bin:/bin script -q /dev/null "$F" > "$T/cmd.txt" 2>&1 &
if waitfor 20 viewed lead; then ok "③ attach-lead.command in a bare environment: the new window is attached to lead"
else no "③ no client on lead: $(tr -d '\r' < "$T/cmd.txt" | tail -3)"; fi
TM detach-client -s lead

# ④ WSL (wt.exe) · Linux (x-terminal-emulator with a display)
LPATH="$T/linux:$STUBPATH"; VARS=(WSL_DISTRO_NAME=Ubuntu)
run_tty attach all
[ $RC -eq 0 ] && [ "$(calls)" = 2 ] && grep -qxF "wt.exe [-w] [new] [new-tab] [--title] [lead] [wsl.exe] [-d] [Ubuntu] [--] [bash] [$F]" "$LOG" \
  && ok "④ WSL: one wt.exe window per unviewed bot (wsl.exe -d Ubuntu -- bash <file>)" || no "④ wsl rc=$RC log=$(tr '\n' ' ' < "$LOG"): $OUT"
VARS=(DISPLAY=:0)
run_tty attach all
linux_two() { [ "$(calls)" = 2 ]; }
waitfor 10 linux_two
[ $RC -eq 0 ] && grep -qxF "x-terminal-emulator [-e] [bash] [$F]" "$LOG" && ok "④ Linux: x-terminal-emulator -e bash <file> per unviewed bot" || no "④ linux rc=$RC log=$(tr '\n' ' ' < "$LOG"): $OUT"

# ⑤ nothing is opened: the line to type, per unviewed bot
LPATH="$STUBPATH"
nothing() { # nothing <label> <runner> <word in the reason> <env…>
  local label="$1" runner="$2" why="$3"; shift 3
  VARS=("$@"); "$runner" attach all
  if [ $RC -eq 0 ] && [ "$(calls)" = 0 ] && has_line "$why" && has_line '  slackmod attach lead' && has_line '  slackmod attach docs' \
     && ! has_line '  slackmod attach watch' && ! has_line '  slackmod attach memo'; then ok "⑤ $label: nothing opened · the line per bot"
  else no "⑤ $label rc=$RC calls=$(calls): $OUT"; fi
}
nothing 'inside tmux' run_tty 'tmux 안에서는' TERM_PROGRAM=Apple_Terminal "TMUX=$TSOCK,1,0"
nothing 'cmux' run_tty 'cmux 에서는' TERM_PROGRAM=Apple_Terminal CMUX_WORKSPACE_ID=w1
nothing 'herdr pane' run_tty 'herdr 안에서는' TERM_PROGRAM=Apple_Terminal HERDR_ENV=1 HERDR_BIN_PATH=/nonexistent/herdr
nothing 'SSH' run_tty '원격(SSH)' TERM_PROGRAM=Apple_Terminal 'SSH_CONNECTION=1 2 3 4'
nothing 'unknown terminal' run_tty '이 터미널에서는' TERM_PROGRAM=ghostty
nothing 'no terminal' run_pipe '사람 터미널이 아니라서' TERM_PROGRAM=Apple_Terminal
nothing 'inside Claude Code' run_tty 'Claude Code(봇 창) 안에서는' TERM_PROGRAM=Apple_Terminal CLAUDECODE=1

# ⑥ the window tool fails → the line to type
VARS=(TERM_PROGRAM=Apple_Terminal FAKE_RC=1); run_tty attach all
[ $RC -eq 0 ] && has_line 'lead: 새 창을 못 열었습니다' && has_line '  slackmod attach lead' && ok "⑥ «open» fails → «못 열었습니다» + the line to type · rc 0" || no "⑥ rc=$RC: $OUT"
# ⑦ Linux: the terminal program fails at once → the line to type · one that stays open (like xterm) → opened
LPATH="$T/linux:$STUBPATH"; VARS=(DISPLAY=:0 FAKE_RC=1); run_tty attach all
[ $RC -eq 0 ] && has_line 'lead: 새 창을 못 열었습니다' && has_line '  slackmod attach lead' && ! has_line '새 창을 열었습니다' \
  && ok "⑦ Linux: x-terminal-emulator fails → «못 열었습니다» + the line to type · rc 0" || no "⑦ linux fail rc=$RC: $OUT"
VARS=(DISPLAY=:0 FAKE_HOLD=1); run_tty attach all
[ $RC -eq 0 ] && has_line 'lead: 새 창을 열었습니다' && ! has_line '못 열었습니다' && ok "⑦ Linux: a terminal that stays open → «새 창을 열었습니다»" || no "⑦ linux hold rc=$RC: $OUT"
TM detach-client -s watch
# ⑧ a name this kit does not know (a tmux session of that name exists) · a registered bot that fails to start
LPATH="$STUBPATH"; VARS=(TERM_PROGRAM=Apple_Terminal)
TM new-session -d -s stranger -n main 'sleep 60'
run_tty start stranger --attach
[ $RC -ne 0 ] && [ "$(calls)" = 0 ] && ! has_line '새 창을 열었습니다' && ok "⑧ «start <not a bot> --attach»: refused · no window" || no "⑧ stranger rc=$RC calls=$(calls): $OUT"
run_tty start docs --attach   # in bots.list, but nothing installed for it: the start fails while its session is up
[ $RC -ne 0 ] && [ "$(calls)" = 0 ] && ! has_line '새 창을 열었습니다' && ok "⑧ «start <bot> --attach» when the start fails: no window" || no "⑧ docs rc=$RC calls=$(calls): $OUT"
run_tty start lead --attach
[ $RC -eq 0 ] && [ "$(calls)" = 1 ] && has_line 'lead: 새 창을 열었습니다 · 안 보이면 새 터미널 창에서: slackmod attach lead' && ok "⑧ positive pair: «start lead --attach» → one window · says what to type if it does not show" || no "⑧ lead rc=$RC calls=$(calls): $OUT"
finish
