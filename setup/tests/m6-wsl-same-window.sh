#!/usr/bin/env bash
# m6-wsl-same-window.sh — WSL: after the wizard closes (/exit), the bot name works in the SAME window (주인 12-12 강의: «설치기로 설치하고
#나니까 자동으로 lead alias 안 만들어 주잖아»). The names were never missing — the kit puts them in ~/.bashrc (zsh = ~/.zshrc), which
# only a newly opened shell reads, and the wizard's window was opened before that. On WSL at a terminal, the root install.sh now runs
# claude as a child and then opens a fresh shell in this window that reads that file. Fake tools · temp HOME · nothing starts a bot.
#   ① WSL · terminal · bots installed → after claude closes: one line «이 창에서 바로 … 입력하면» · a fresh bash in the same window
#      where «type <bot>» = the alias and «command -v slackmod» = ~/.slackmod/bin/slackmod · claude got MODS_SETUP_SAME_WINDOW=1
#   ①b claude closes with rc 7 → the same window shell still opens (set -e does not stop it)
#   ② negatives — the one exec line as before (no fresh shell · no line · no flag): macOS · Linux that is not WSL ·
#      WSL without a terminal · WSL with no bot installed (rc = claude's rc)
#   ③ plan.py --start-line: with MODS_SETUP_SAME_WINDOW=1 one more line right after the start line · without it byte-for-byte as before
#   ④ slackmod/install.sh «다음:» with the flag → one more line under «1) source» · without it unchanged
#   bash setup/tests/m6-wsl-same-window.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
T="$(mk_tmp m6-wsw)"; trap 'rm -rf "$T"' EXIT
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"   # the public layout has slackmod/ where the dev tree has port/

# --- a tree in the public layout (root install.sh · setup/ · slackmod/) ---
TREE="$T/pub"; mkdir -p "$TREE/setup"
cp "$REPO_ROOT/install.sh" "$TREE/install.sh"; chmod 755 "$TREE/install.sh"
cp -R "$SETUP_DIR/.claude-plugin" "$TREE/setup/"
make_bundle "$TREE/slackmod" "$P"
TREE="$(cd "$TREE" && pwd -P)"

# --- a HOME with the kit really installed (bash → ~/.bashrc), the way the wizard leaves it ---
H="$T/home"; mkdir -p "$H"; H="$(cd "$H" && pwd -P)"
env SHELL=/bin/bash HOME="$H" "$BASHX" "$TREE/slackmod/install.sh" --no-npm > "$T/kit.1.log" 2>&1
fill_config "$H"
env SHELL=/bin/bash HOME="$H" "$BASHX" "$TREE/slackmod/install.sh" --no-npm > "$T/kit.2.log" 2>&1; krc=$?
if [ $krc -eq 0 ] && grep -q '^alias chonggwal=' "$H/.bashrc" && [ -s "$H/.slackmod/bots.list" ]; then :; else
  no "setup: kit install rc=$krc"; tail -5 "$T/kit.2.log"; finish; fi
EMPTY="$T/empty-home"; mkdir -p "$EMPTY"

# --- fake tools: system utilities + claude · node · python3 · git · tmux · uuidgen · curl · a chosen uname ---
SYS="env bash sh grep awk sed ls sort tail head basename dirname cat tr cut mkdir rm cp mv date stat wc"
fake() { printf '%s\n' "$2" > "$1"; chmod 755 "$1"; }
mk_tools() { # mk_tools <dir> <uname word> <claude rc>
  local d="$1" s; rm -rf "$d"; mkdir -p "$d"
  for s in $SYS; do ln -s "$(command -v "$s")" "$d/$s"; done
  fake "$d/uname" "#!/bin/sh
echo $2"
  fake "$d/claude" "#!/bin/sh
if [ \"\$1\" = --version ]; then echo '2.1.309 (Claude Code)'; exit 0; fi
{ printf 'ARGC=%s\n' \"\$#\"; printf 'REPO=%s\n' \"\${MODS_SETUP_REPO:-}\"; printf 'SAME=%s\n' \"\${MODS_SETUP_SAME_WINDOW:-}\"; } > \"\$CLAUDE_LOG\"
exit $3"
  fake "$d/node" '#!/bin/sh
echo 22'
  for s in python3 git tmux uuidgen curl; do fake "$d/$s" '#!/bin/sh
exit 0'; done
  # mac: install.sh asks xcode-select -p for the command line tools (12-10) — present here
  fake "$d/xcode-select" '#!/bin/sh
[ "$1" = -p ] && echo /Library/Developer/CommandLineTools; exit 0'
}
printf 'Linux version 5.15.167.4-microsoft-standard-WSL2 (gcc) #1 SMP\n' > "$T/proc-wsl"
printf 'Linux version 6.8.0-49-generic (buildd@lcy02) #49-Ubuntu SMP\n' > "$T/proc-plain"

# in_tty <input> <cmd…> — runs cmd with a terminal on stdin and stdout (BSD script on macOS · util-linux script elsewhere)
# (the input comes 2 s late: an interactive bash drops what was typed before its first prompt — measured on macOS bash 3.2)
in_tty() {
  local input="$1"; shift
  if script -q /dev/null true < /dev/null > /dev/null 2>&1; then
    { sleep 2; printf '%s' "$input"; } 2>/dev/null | script -q /dev/null "$@"
  else
    { sleep 2; printf '%s' "$input"; } 2>/dev/null | script -qec "$(printf '%q ' "$@")" /dev/null
  fi
  return "${PIPESTATUS[1]}"   # script's rc (= the command's) · the late writer may get SIGPIPE when the command ended first
}
# run_root <home> <tools> <proc file> tty|pipe → OUT · RC · LOG (the fake claude's record)
INPUT='type chonggwal
command -v slackmod
echo SHELL-WAS-HERE
exit
'
run_root() {
  local home="$1" tools="$2" procf="$3" how="$4"
  LOG="$T/claude.$RANDOM.log"; rm -f "$LOG"
  local cmd=(env -i HOME="$home" SHELL=/bin/bash TERM=dumb PATH="$tools" CLAUDE_LOG="$LOG" MODS_SETUP_PROC_VERSION="$procf" "$BASHX" "$TREE/install.sh")
  if [ "$how" = tty ]; then OUT="$(in_tty "$INPUT" "${cmd[@]}" 2>&1)"; RC=$?; OUT="$(printf '%s' "$OUT" | tr -d '\r')"
  else OUT="$(printf '%s' "$INPUT" | "${cmd[@]}" 2>&1)"; RC=$?; fi
}
LINE_RE='설치 마법사를 닫았습니다 — 이 창에서 바로 chonggwal · docbot 입력하면 봇이 켜집니다'

# ① WSL · terminal · bots installed
mk_tools "$T/t-wsl" Linux 0
run_root "$H" "$T/t-wsl" "$T/proc-wsl" tty
if printf '%s' "$OUT" | grep -q "$LINE_RE" \
   && printf '%s' "$OUT" | grep -q "chonggwal is aliased to \`slackmod open chonggwal'" \
   && printf '%s' "$OUT" | grep -qx "$H/.slackmod/bin/slackmod" \
   && printf '%s' "$OUT" | grep -qx 'SHELL-WAS-HERE' \
   && grep -qx 'SAME=1' "$LOG" && grep -qx "REPO=$TREE" "$LOG" && grep -qx 'ARGC=3' "$LOG"; then
  ok "① WSL · terminal: claude closes → «$(printf '%s' "$OUT" | grep -o "$LINE_RE")…» · fresh bash in the same window: type chonggwal = alias · slackmod = ~/.slackmod/bin · claude got MODS_SETUP_SAME_WINDOW=1"
else no "① WSL tty: rc=$RC"; printf '%s\n' "$OUT" | tail -12; cat "$LOG" 2>/dev/null; fi
# ①b claude rc 7
mk_tools "$T/t-wsl7" Linux 7
run_root "$H" "$T/t-wsl7" "$T/proc-wsl" tty
printf '%s' "$OUT" | grep -q "chonggwal is aliased to" && printf '%s' "$OUT" | grep -q "$LINE_RE" \
  && ok "①b claude closes with rc 7 → the same-window shell still opens" || { no "①b rc=$RC"; printf '%s\n' "$OUT" | tail -6; }

# ② negatives — exec claude as before
neg() { # neg <label> <home> <tools> <proc file> tty|pipe <want rc>
  local label="$1"; run_root "$2" "$3" "$4" "$5"
  if [ "$RC" -eq "$6" ] && ! printf '%s' "$OUT" | grep -q 'is aliased to' && ! printf '%s' "$OUT" | grep -qx 'SHELL-WAS-HERE' \
     && ! printf '%s' "$OUT" | grep -q '설치 마법사를 닫았습니다' && [ -f "$LOG" ] && grep -qx 'SAME=' "$LOG" && grep -qx 'ARGC=3' "$LOG"; then
    ok "② $label → the one exec line as before (no fresh shell · no line · no flag · rc $RC)"
  else no "② $label rc=$RC (want $6)"; printf '%s\n' "$OUT" | tail -6; cat "$LOG" 2>/dev/null; fi
}
mk_tools "$T/t-mac" Darwin 0
neg "macOS · terminal" "$H" "$T/t-mac" "$T/proc-wsl" tty 0
mk_tools "$T/t-lin" Linux 0
neg "Linux, not WSL · terminal" "$H" "$T/t-lin" "$T/proc-plain" tty 0
neg "WSL · no terminal (piped)" "$H" "$T/t-wsl" "$T/proc-wsl" pipe 0
# WSL · terminal · nothing installed: claude runs as a child, no fresh shell, its rc comes back
mk_tools "$T/t-wsl5" Linux 5
run_root "$EMPTY" "$T/t-wsl5" "$T/proc-wsl" tty
if ! printf '%s' "$OUT" | grep -qx 'SHELL-WAS-HERE' && ! printf '%s' "$OUT" | grep -q '설치 마법사를 닫았습니다' && grep -qx 'SAME=1' "$LOG" \
   && [ -z "$(ls -A "$EMPTY")" ]; then
  ok "② WSL · terminal · no bot installed → no fresh shell · no line · HOME untouched"
else no "② WSL no bots: rc=$RC"; printf '%s\n' "$OUT" | tail -6; fi
run_root "$EMPTY" "$T/t-wsl5" "$T/proc-wsl" pipe
[ "$RC" -eq 5 ] && ok "②b WSL · no terminal · claude rc 5 → rc 5 (the exec line)" || no "②b rc=$RC"

# ③ plan.py --start-line
PL="$SETUP_DIR/lib/plan.py"
mkdir -p "$T/st"
printf '{"schema":1,"mode":"quick","slack":{"enabled":false},"router":{"mode":"off"},"bots":[{"name":"lead","role":"lead","source":"role-default"}]}\n' > "$T/st/setup.json"
base="$(env -u MODS_SETUP_SAME_WINDOW python3 -I -B "$PL" "$T/st/setup.json" --start-line --home "$H" 2>&1)"; brc=$?
flag="$(env MODS_SETUP_SAME_WINDOW=1 python3 -I -B "$PL" "$T/st/setup.json" --start-line --home "$H" 2>&1)"; frc=$?
SW='이 마법사 창에서 /exit 를 쳐서 닫은 뒤, 같은 창에서 바로 lead 입력해도 됩니다(설치기가 셸 설정을 다시 읽은 새 셸을 이 창에 엽니다).'
first="$(printf '%s\n' "$base" | head -1)"; rest="$(printf '%s\n' "$base" | tail -n +2)"
if [ $brc -eq 0 ] && [ $frc -eq 0 ] && printf '%s' "$first" | grep -q '^봇 켜기: 새 tmux 창을 열거나 새 Ubuntu 창을 열어서, lead 입력하기' \
   && ! printf '%s' "$base" | grep -qF "$SW" && [ "$flag" = "$(printf '%s\n%s\n%s' "$first" "$SW" "$rest")" ]; then
  ok "③ --start-line: flag → «${SW}» right after the start line · no flag → as before (LEAD_START kept)"
else no "③ start-line brc=$brc frc=$frc"; printf 'BASE:\n%s\nFLAG:\n%s\n' "$base" "$flag"; fi

# ④ slackmod/install.sh «다음:»
H4="$T/home4"; mkdir -p "$H4"
env SHELL=/bin/bash HOME="$H4" "$BASHX" "$TREE/slackmod/install.sh" --no-npm > /dev/null 2>&1; fill_config "$H4"
o1="$(env -u MODS_SETUP_SAME_WINDOW SHELL=/bin/bash HOME="$H4" "$BASHX" "$TREE/slackmod/install.sh" --no-npm 2>&1)"
o2="$(env MODS_SETUP_SAME_WINDOW=1 SHELL=/bin/bash HOME="$H4" "$BASHX" "$TREE/slackmod/install.sh" --no-npm 2>&1)"
NX='     (설치 마법사로 깔았으면: 마법사 창에서 /exit 를 쳐서 닫으면 같은 창에서 바로 켜기 이름을 쓸 수 있습니다 — source 안 해도 됨)'
if printf '%s\n' "$o2" | grep -qxF "$NX" && ! printf '%s\n' "$o1" | grep -qF '설치 마법사로 깔았으면' \
   && [ "$(printf '%s\n' "$o2" | grep -A1 -x "  1) source $H4/.bashrc" | tail -1)" = "$NX" ]; then
  ok "④ «다음:» flag → one line under «1) source» · no flag → no such line"
else no "④ 다음:"; printf '%s\n' "$o2" | tail -8; fi
finish
