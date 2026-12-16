#!/bin/sh
# lane: session · 11-01 fresh restart helper (lib/fresh.js · 내부 작업 기록 · bot-NNNNNN).
# Run by the tmux server (`tmux run-shell -b`), never by the session it restarts, so it outlives that process.
# The steps of the 11-01 13:43 hand restart (relaunch1.sh A), one pane, one checked pid:
#   remain-on-exit on (this pane) → /exit typed → wait → still there: the SAME pid (start time checked) gets TERM, never
#   KILL, never a pattern · respawn mode: the pane's empty shell (its own pid, only when the pane shows a shell) gets HUP →
#   the dead pane runs its own start command again (respawn-pane, no -k, no command · asked with the restarted pid's own
#   PATH, 11-04) = a new session id · loop mode: the pane's own start loop does it (its screen is reset once the old pid
#   ended). Both: OK only once the same program is back on the pane's terminal as a pid that was not there before /exit,
#   and its ready screen shows (the dev-channels confirm screen first: Enter once, then the ready screen). Then gap_s, then
#   the lock folder goes (the next bot may go).
# Args: socket(""=default) pane pid lstart mode(respawn|loop) exit_wait_s gap_s lock_dir log_file [tmux_bin]
# tmux_bin = the absolute tmux the session lane itself found. The tmux server runs this with ITS OWN environment, whose PATH
# may not hold tmux (11-03 live: the server was started with PATH=/usr/bin:/bin:/usr/sbin:/sbin, tmux is in /opt/homebrew/bin
# → every `tmux` here was «command not found» and the pane tty read as '' — bot-NNNNNN).
#
# 11-13 (내부 작업 기록 · bot-NNNNNN-4) — what the 11-11 23:39 / 11-12 16:21 · 16:59 FAILs showed:
#  · a wait that ran out was the end of it: 10 s after TERM (bot: the pid ended later, an empty shell stayed 35 min) and
#    30 s after the confirm Enter (bot · bot: the same new pid was the bot for the next 3 h). Now: TERM_S (60) after
#    TERM, and a wait that runs out turns into a LATE watch — the lock is given back, nothing more is typed, never KILL —
#    that goes on with the restart when the pid ends (LATE_S) or the ready screen shows (READY_LATE_S). FAIL only after it.
#  · nobody was told: every LATE / FAIL (and the OK after a LATE) leaves one small file in <log dir>/notice.d — kind, why,
#    pane, pid, nothing free-form — that the session lane's sweep of the bots in session.fresh.notify reads (index.js).
#  · tmux shows what a run-shell job prints, and any exit status but 0, as a view-mode notice over a pane — without -t that
#    is the most recently used session's pane (bot' «returned 3» lay over bot's pane), and a pane in a mode takes
#    send-keys itself (the program gets none). So: nothing is printed, the exit status is 0 (the verdict = the log line and
#    the notice file; MH_FRESH_RC=1 = the real status, for tests), and a mode on OUR pane is left before anything is typed.
SOCK=$1; PANE=$2; PID=$3; LSTART=$4; MODE=$5; WAIT=$6; GAP=$7; LOCK=$8; LOG=$9; TB=${10:-}
exec >/dev/null 2>&1
umask 077
t() { if [ -n "$SOCK" ]; then "$TB" -S "$SOCK" "$@"; else "$TB" "$@"; fi; }
say() { printf '%s fresh %s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$PANE" "$*" >> "$LOG"; }
num() { case "$1" in ''|*[!0-9]*) echo "$2" ;; *) echo "$1" ;; esac; }
TERM_S=$(num "${MH_FRESH_TERM_S:-}" 60); LATE_S=$(num "${MH_FRESH_LATE_S:-}" 1800)
READY_LATE_S=$(num "${MH_FRESH_READY_LATE_S:-}" 600); RELOCK_S=$(num "${MH_FRESH_RELOCK_S:-}" 900)
# HOLD=1: the lock folder is ours (the lane took it for this run) · 0 after a LATE watch gave it back — then it may be
# another bot's, and is neither waited on (gap) nor removed here
HOLD=1; NOTED=
unlock() { [ "$HOLD" = 1 ] && rmdir "$LOCK" 2>/dev/null; HOLD=0; }
# note <late|fail|ok> <why>: fixed words only (the reader builds its own text — a file is no authority)
note() {
  nd=${LOG%/*}/notice.d; mkdir -p "$nd" 2>/dev/null; nf="$nd/$(date +%s)-${PANE#%}-$$-$1"
  printf 'at=%s\nkind=%s\nwhy=%s\npane=%s\npid=%s\n' "$(date +%s)" "$1" "$2" "$PANE" "$PID" > "$nf.tmp" 2>/dev/null && mv "$nf.tmp" "$nf.txt" 2>/dev/null
  NOTED=1
}
done_() {
  say "$1"
  case "$1" in
    FAIL*) case "$1" in *"after TERM"*) note fail term ;; *"ready screen"*|*"confirm screen"*) note fail ready ;; *"lock stayed"*) note fail lock ;; *) note fail start ;; esac ;;
    OK*) [ -z "$NOTED" ] || note ok late ;;
  esac
  if [ "$HOLD" = 1 ]; then sleep "$GAP"; rmdir "$LOCK" 2>/dev/null; fi
  [ "${MH_FRESH_RC:-}" = 1 ] && exit "$2"
  exit 0
}
alive() { kill -0 "$PID" 2>/dev/null && [ "$(ps -o lstart= -p "$PID" 2>/dev/null | sed 's/^ *//;s/ *$//')" = "$LSTART" ]; }
case "$PANE" in %[0-9]*) ;; *) done_ "refused: pane id $PANE" 2 ;; esac
case "$PID" in ''|*[!0-9]*) done_ "refused: pid $PID" 2 ;; esac
case "$MODE" in respawn|loop) ;; *) done_ "refused: mode $MODE" 2 ;; esac
# tmux_bin, in order: the 10th arg (the lane's own find) · tmux on this PATH · the binary of the tmux server running this job.
# A run-shell job carries TMUX=<socket>,<server pid>,<session> and the server's process name is the path it was started by
# (11-03 copy-server probe · live server 2862 = /opt/homebrew/bin/tmux) — so a glue that still calls with 9 args (no bot
# restart since) works. No fixed path list: a fixed tmux run outside a server job would talk to the default server
# (bot-NNNNNN-2).
if [ -z "$TB" ]; then TB=$(command -v tmux 2>/dev/null); case "$TB" in /*) ;; *) TB= ;; esac; fi
if [ -z "$TB" ] && [ -n "${TMUX:-}" ]; then
  TS=${TMUX%%,*}; TR=${TMUX#*,}; TP=${TR%%,*}
  case "$TP" in ''|*[!0-9]*) done_ "refused: no tmux to run (TMUX '$TMUX' names no server pid)" 2 ;; esac
  [ -z "$SOCK" ] || [ "$TS" = "$SOCK" ] || done_ "refused: no tmux to run (this job's server socket '$TS' is not '$SOCK')" 2
  TB=$(ps -o comm= -p "$TP" 2>/dev/null | sed 's/^ *//;s/ *$//')
  case "$TB" in /*/tmux) ;; *) done_ "refused: no tmux to run (the server pid $TP runs '$TB', not an absolute tmux)" 2 ;; esac
fi
case "$TB" in /*) [ -x "$TB" ] || done_ "refused: tmux '$TB' is not an executable file" 2 ;;
  *) done_ "refused: no tmux to run (none given, none on this PATH: $PATH)" 2 ;; esac
alive || done_ "refused: pid $PID is not the process recorded (start time differs or gone)" 2
# the pid must run on THIS pane's terminal (its tty = the pane's tty) — never type /exit into another pane (verifier ③ 1-A)
PTTY=$(t display-message -p -t "$PANE" '#{pane_tty}' 2>/dev/null | sed 's#^/dev/##')
OTTY=$(ps -o tty= -p "$PID" 2>/dev/null | sed 's/^ *//;s/ *$//')
[ -n "$PTTY" ] || done_ "refused: could not read the pane $PANE tty ($( { t display-message -p -t "$PANE" '#{pane_tty}' 2>&1 >/dev/null; } | head -n 1))" 2
[ "$PTTY" = "$OTTY" ] || done_ "refused: pid $PID is on tty '$OTTY', the pane $PANE on '$PTTY'" 2
# 11-04 (bot-NNNNNN-3 · 11-03 23:55 bot: «OK: pane started again» but the pane said «bot-mods.zsh:42: command not
# found: claude» = an empty shell). What must come back = the same program name (ps comm = its argv0) on this pane's
# terminal — checked at the end, a pane that merely started again is not «OK».
C=$(ps -o comm= -p "$PID" 2>/dev/null | sed 's/^ *//;s/ *$//'); CN=${C##*/}
case "$C" in ''|-*|*[[:space:]]*) done_ "refused: pid $PID has no plain program name ('$C') to look for after the restart" 2 ;; esac
case "$CN" in ''|-*) done_ "refused: pid $PID has no plain program name ('$C') to look for after the restart" 2 ;; esac
BACK=${MH_FRESH_BACK_S:-60}; case "$BACK" in ''|*[!0-9]*) BACK=60 ;; esac
# respawn mode: tmux gives the new pane the PATH of the CLIENT asking respawn-pane, over any -e PATH (11-04 copy server
# exp-mech: -e alone = the server PATH /usr/bin:/bin:/usr/sbin:/sbin) — and this job's client is the server's own env, with
# no /opt/homebrew/bin → the launcher's `claude` = «command not found». So, before anything is typed: take the PATH from the
# environment of the very pid we restart (ps -E = argv, then the env block) — only a PATH that finds its program name; two
# different such PATHs (a value holding « PATH=… ») = refused, never guessed. loop mode needs none (the pane's own shell
# keeps its PATH).
BP=
if [ "$MODE" = respawn ]; then
  ARGV=$(ps -ww -o command= -p "$PID" 2>/dev/null); FULL=$(ps -ww -E -o command= -p "$PID" 2>/dev/null)
  REST=${FULL#"$ARGV"}
  # unreadable env (an Apple platform binary: ps -E shows the argv alone) = REST empty · FULL not starting with ARGV = REST
  # unchanged — both = not read (verifier 11-04 frA LOW · the old test missed the first)
  { [ -n "$ARGV" ] && [ "$REST" != "$FULL" ] && [ -n "$REST" ]; } || done_ "refused: could not read the environment of pid $PID" 2
  while :; do
    case "$REST" in *" PATH="*) REST=${REST#*" PATH="} ;; *) break ;; esac
    v=${REST%%" "*}
    # the value must end where the next variable starts (« NAME=») — a PATH with a space in it would be cut here (verifier
    # 11-04 LOW H) → not carried
    nt=${REST#"$v"}; nt=${nt# }; nt=${nt%%" "*}
    if [ -n "$nt" ]; then case "$nt" in [A-Za-z_]*=*) case "${nt%%=*}" in *[!A-Za-z0-9_]*) continue ;; esac ;; *) continue ;; esac; fi
    case "$v" in ''|*[!A-Za-z0-9/._:+@-]*|:*|*:|*::*) continue ;; esac
    case ":$v" in *:[!/]*) continue ;; esac
    w=$(PATH=$v; command -v "$CN" 2>/dev/null)
    # a well-formed PATH that does not find the program = refused, not skipped: else a « PATH=…» held inside another
    # variable's value would be carried when the real PATH does not find it (verifier 11-04 frA A3)
    case "$w" in /*) [ -x "$w" ] || done_ "refused: a PATH in pid $PID's environment does not find '$CN' — not guessing which one is real" 2 ;;
      *) done_ "refused: a PATH in pid $PID's environment does not find '$CN' — not guessing which one is real" 2 ;; esac
    if [ -z "$BP" ]; then BP=$v; elif [ "$BP" != "$v" ]; then done_ "refused: pid $PID's environment holds two different PATHs that find '$CN' — not guessing" 2; fi
  done
  [ -n "$BP" ] || done_ "refused: no PATH in pid $PID's environment finds '$CN' — the pane would come back without it" 2
fi
# every pid under the same name on this pane's terminal NOW, before anything is typed (the pid itself, and what it left
# there: a child of the same name that outlives it · verifier 11-04 frA c3 — the old one was taken for the new one) —
# back() never takes any of these for «the program came back»
OLDP=" $PID $(ps -A -o pid=,tty=,comm= 2>/dev/null | awk -v t="$PTTY" -v c="$CN" '{p=$1; y=$2; $1=""; $2=""; sub(/^ +/, ""); n=$0; sub(/.*\//, "", n); if (y == t && n == c) printf "%s ", p}')"
say "start pid $PID mode $MODE${BP:+ · PATH carried: $BP} · same name on its terminal before:$OLDP"
# newp: the lowest pid under the same name on the pane's terminal that was not there before /exit ('' = none)
newp() {
  tt=$(t display-message -p -t "$PANE" '#{pane_tty}' 2>/dev/null | sed 's#^/dev/##')
  # by the name's last part: a bot may start it by path once and by name the next time (verifier 11-04 LOW G · bot)
  [ -n "$tt" ] && ps -A -o pid=,tty=,comm= 2>/dev/null | awk -v t="$tt" -v c="$CN" -v o="$OLDP " '{p=$1; y=$2; $1=""; $2=""; sub(/^ +/, ""); n=$0; sub(/.*\//, "", n); if (y == t && n == c && index(o, " " p " ") == 0) print p}' | sort -n | head -n 1
}
# unmode <what is typed next>: a pane in a tmux mode (someone scrolled up = copy-mode · a tmux notice = view-mode) takes
# send-keys itself and the program gets nothing (11-13 copy-server probe: «/exit» + Enter never arrived) — the mode is left
# first (-X cancel = a tmux command to the mode, nothing typed to the program · one per stacked mode, 5 at most)
unmode() {
  um=0
  while [ "$um" -lt 5 ]; do
    case "$(t display-message -p -t "$PANE" '#{pane_in_mode}' 2>/dev/null)" in ''|0) return 0 ;; esac
    [ "$um" = 0 ] && say "the pane is in a tmux mode ($(t display-message -p -t "$PANE" '#{pane_mode}' 2>/dev/null)) — left before $1"
    t send-keys -t "$PANE" -X cancel; um=$((um + 1))
  done
}
t set-option -p -t "$PANE" remain-on-exit on || done_ "refused: could not set remain-on-exit" 2
unmode "/exit is typed"
t send-keys -t "$PANE" -l /exit
t send-keys -t "$PANE" Enter
n=0; while alive && [ "$n" -lt "$WAIT" ]; do sleep 1; n=$((n + 1)); done
if alive; then
  say "pid $PID still there after ${WAIT}s — TERM (that pid only)"
  kill -TERM "$PID" 2>/dev/null
  # TERM_S by the clock (the old «10 rounds of sleep 1» ran 12 s and was the edge of what the log holds: 86 ended 2–12 s
  # after TERM, 1 did not). Still there = a LATE watch, not the end: the lock goes back (other bots may restart), the pid is
  # watched LATE_S more — never KILL — and when it ends the restart goes on from here, under the lock taken again.
  T0=$(date +%s)
  while alive && [ $(( $(date +%s) - T0 )) -lt "$TERM_S" ]; do sleep 1; done
  if alive; then
    say "LATE: pid $PID still there ${TERM_S}s after TERM — no KILL · the lock is given back · watching up to ${LATE_S}s more for it to end, then starting it again"
    note late term; unlock
    while alive && [ $(( $(date +%s) - T0 )) -lt $((TERM_S + LATE_S)) ]; do sleep 2; done
    alive && done_ "FAIL: pid $PID did not end within $((TERM_S + LATE_S))s after TERM — left as it is (no KILL)" 3
    say "pid $PID ended $(( $(date +%s) - T0 ))s after TERM (late) — taking the lock again"
    # loop mode: the screen reset (below) must come before the pane's loop starts the next one — not after a wait for the
    # lock, when the new one's confirm screen would be wiped with the old lines (verifier 11-13 D-1)
    if [ "$MODE" = loop ]; then
      t send-keys -R -t "$PANE" || done_ "FAIL: loop mode — could not clear the pane $PANE screen, so the old one's screen could pass for the new one's — left as it is" 3
      t clear-history -t "$PANE"; CLEARED=1
      say "screen cleared (loop mode: the old one's lines must not pass for the new one's)"
    fi
    R0=$(date +%s)
    while :; do
      # respawn mode: someone may have started it by hand in the shell the old one left — then there is nothing to do
      # (loop mode: the pane's own loop starts it, and its confirm screen is still ours to answer)
      if [ "$MODE" = respawn ]; then hb=$(newp); [ -z "$hb" ] || done_ "OK: '$C' is already back on the pane $PANE terminal as pid $hb (started by someone else while this watched) — nothing done" 0; fi
      if mkdir "$LOCK" 2>/dev/null; then HOLD=1; break; fi
      [ $(( $(date +%s) - R0 )) -lt "$RELOCK_S" ] || done_ "FAIL: pid $PID ended late, but the restart lock stayed taken ${RELOCK_S}s — not started again" 3
      sleep 5
    done
  fi
fi
say "pid $PID ended"
# loop mode: the pane is not respawned, so its screen still shows what the old one drew — a TERM'd program may die without
# leaving the alternate screen, and tmux keeps those lines when the next one enters it again (verifier 11-04 frB T8: the old
# «bypass permissions» line passed for the new one's ready screen → «OK» while the new one waited on its confirm screen).
# Reset the pane's terminal now (send-keys -R types nothing to the program · copy server exp_reset R1): from here on every
# line on it was drawn after the old one ended. The start loop waits before it starts again (bot: `sleep 5`); if the
# new one already drew before this, its screen is gone and the confirm step FAILs — never a false OK (R2). respawn mode:
# respawn-pane gives a cleared screen of its own.
if [ "$MODE" = loop ] && [ -z "${CLEARED:-}" ]; then
  t send-keys -R -t "$PANE" || done_ "FAIL: loop mode — could not clear the pane $PANE screen, so the old one's screen could pass for the new one's — left as it is" 3
  t clear-history -t "$PANE"
  say "screen cleared (loop mode: the old one's lines must not pass for the new one's)"
fi
# back(): '<C>' on the pane's terminal — a pid not in OLDP (the old one and what it left there), the same pid in two looks
# 3 s apart (a short `claude plugin list` of the launcher is not the session) · sets CP
back() {
  CP=; prev=; end=$(( $(date +%s) + BACK ))
  while [ "$(date +%s)" -lt "$end" ]; do
    cp=$(newp)
    if [ -n "$cp" ] && [ "$cp" = "$prev" ]; then CP=$cp; return 0; fi
    prev=$cp; sleep 3
  done
  return 1
}
# on_pane <pid>: alive, on the pane's terminal now, under the same name
on_pane() {
  tt=$(t display-message -p -t "$PANE" '#{pane_tty}' 2>/dev/null | sed 's#^/dev/##')
  [ -n "$tt" ] && kill -0 "$1" 2>/dev/null || return 1
  [ "$(ps -o tty= -p "$1" 2>/dev/null | sed 's/^ *//;s/ *$//')" = "$tt" ] || return 1
  n=$(ps -o comm= -p "$1" 2>/dev/null | sed 's/^ *//;s/ *$//'); [ "${n##*/}" = "$CN" ]
}
# then the dev-channels confirm screen (relaunch1.sh r2 · 10-28 bot: a new claude waiting there never joins its
# channel): ≤30 s, its two lines on this pane's screen → Enter once (this pane only) · then the ready screen must show
# FAIL-CLOSED (advisor 11-04): neither the confirm screen nor the ready screen («bypass permissions», two looks in a row)
# within the window = FAIL, never «OK» — a dialog whose words we do not know must not pass as «back».
# look(): the bottom 15 non-empty lines of the screen (an answered screen of an earlier start may stand above · loop panes)
#   isd=1 = the confirm screen = BOTH its title line «Loading development channels» and, below it, its option line «I am
#     using this for local development» (each in the 2.1.312 binary · `strings`: 2 hits each; «Enter to confirm» is not
#     provable there, so it is not used), the title standing BELOW the last «bypass permissions» line · the option line
#     alone (a quote in a conversation) is not it (verifier 11-04 frB C3/C5)
#   isr=1 = otherwise a «bypass permissions» line = the ready screen
look() {
  scr=$(t capture-pane -p -J -t "$PANE" 2>/dev/null)
  bot=$(printf '%s\n' "$scr" | grep -v '^[[:space:]]*$' | tail -n 15)
  dl=$(printf '%s\n' "$bot" | grep -n -F 'I am using this for local development' | tail -n 1 | cut -d: -f1)
  hl=$(printf '%s\n' "$bot" | grep -n -F 'Loading development channels' | tail -n 1 | cut -d: -f1)
  bl=$(printf '%s\n' "$bot" | grep -n -F 'bypass permissions' | tail -n 1 | cut -d: -f1)
  isd=0; isr=0
  if [ -n "$dl" ] && [ -n "$hl" ] && [ "$hl" -lt "$dl" ] && { [ -z "$bl" ] || [ "$hl" -gt "$bl" ]; }; then isd=1
  elif [ -n "$bl" ]; then isr=1; fi
}
# lateq <what ran out>: a confirm-step window ran out (11-12 16:21 · 16:59: 30 s after the Enter, and the same pid was the
# bot for the next 3 h) = not the end. First time: the screen's last lines are kept (so the next one shows WHAT stood
# there — the log alone could not say), one LATE line + notice, the lock goes back; then true while READY_LATE_S lasts.
# Nothing more is typed in a LATE watch — the one Enter stays the only key.
RL0=
lateq() {
  if [ -z "$RL0" ]; then
    RL0=$(date +%s); sf="${LOG%/*}/screen-${PANE#%}-$RL0.txt"; printf '%s\n' "$bot" > "$sf" 2>/dev/null
    say "LATE: $1 — nothing more is typed · the lock is given back · watching up to ${READY_LATE_S}s more for the ready screen (the screen's last lines: $sf)"
    note late ready; unlock
    return 0
  fi
  [ $(( $(date +%s) - RL0 )) -lt "$READY_LATE_S" ]
}
confirm() {
  d=0; r=0; i=0; tries=${MH_FRESH_CONFIRM_TRIES:-15}; case "$tries" in ''|*[!0-9]*) tries=15 ;; esac
  while :; do
    # the pid back() found is gone = not this step's to judge: stays() looks for it again once (or FAILs)
    on_pane "$CP" || { say "pid $CP is gone during the confirm step"; return 2; }
    look
    if [ "$isd" = 1 ]; then d=1; break; fi
    if [ "$isr" = 1 ]; then r=$((r + 1)); [ "$r" -ge 2 ] && break; else r=0; fi
    sleep 2; i=$((i + 1))
    if [ "$i" -ge "$tries" ]; then
      lateq "neither the dev-channels confirm screen nor a ready screen («bypass permissions») on the pane within $((tries * 2))s" ||
        done_ "FAIL: neither the dev-channels confirm screen nor a ready screen («bypass permissions») on the pane within $((tries * 2))s, nor in the ${READY_LATE_S}s watched after — left as it is" 3
    fi
  done
  if [ "$d" != 1 ]; then say "no dev-channels confirm screen (ready screen seen${RL0:+ · late: $(( $(date +%s) - RL0 ))s into the watch}) — nothing sent"; return 0; fi
  say "dev-channels confirm screen seen → Enter once"
  unmode "the confirm Enter"
  pre=$scr; t send-keys -t "$PANE" Enter; E0=$(date +%s)
  # answered = the READY screen shows (two looks in a row) — a screen that merely moved (one more line under the confirm
  # screen: the Enter ignored · verifier 11-04 frB C12a) is not answered
  r=0; i=0
  while :; do
    sleep 2
    on_pane "$CP" || { say "pid $CP is gone after the Enter"; return 2; }
    look
    if [ "$isr" = 1 ]; then r=$((r + 1)); [ "$r" -ge 2 ] && { say "ready screen after the Enter${RL0:+ (late: $(( $(date +%s) - E0 ))s after it)}"; return 0; }; else r=0; fi
    i=$((i + 1))
    if [ "$i" -ge "$tries" ]; then
      lateq "one Enter on the dev-channels confirm screen, but no ready screen («bypass permissions») within $((tries * 2))s after it" && continue
      [ "$scr" != "$pre" ] || done_ "FAIL: the dev-channels confirm screen did not change after one Enter, nor in the ${READY_LATE_S}s watched after — left as it is" 3
      done_ "FAIL: one Enter on the dev-channels confirm screen, but no ready screen («bypass permissions») within $((tries * 2))s after it, nor in the ${READY_LATE_S}s watched after — left as it is" 3
    fi
  done
}
# stays(): after the confirm step the pid back() found must still be there 5 s later · gone = look again once (a launcher's
# short `claude plugin list` may have been what back() saw · verifier 11-04 MED A4/B2) — gone again = not back
# confirm() returns 0 ONLY after it saw the ready screen (with or without the confirm screen first); 2 = the pid looked gone
# during it = nothing judged → always the full second round (back + confirm), never «OK» on a later on_pane alone: one
# failed tty read must not skip the screen check (verifier 11-04 round 2 MED · fault-injected display-message)
stays() {
  confirm; c=$?
  if [ "$c" = 0 ]; then sleep 5; on_pane "$CP" && return 0; fi
  say "pid $CP is gone again — looking once more"
  back || return 1
  confirm || return 1
  sleep 5
  on_pane "$CP"
}
if [ "$MODE" = loop ]; then
  back || done_ "FAIL: loop mode — no '$C' back on the pane $PANE terminal within ${BACK}s (pane command: $(t display-message -p -t "$PANE" '#{pane_current_command}' 2>/dev/null)) — left as it is" 3
  stays || done_ "FAIL: loop mode — '$C' came up but did not stay on the pane $PANE terminal — left as it is" 3
  done_ "OK: loop mode — the pane's own start loop started '$C' again as pid $CP" 0
fi
n=0
while [ "$n" -lt 20 ]; do
  [ "$(t display-message -p -t "$PANE" '#{pane_dead}')" = 1 ] && break
  cur=$(t display-message -p -t "$PANE" '#{pane_current_command}')
  pp=$(t display-message -p -t "$PANE" '#{pane_pid}')
  case "$cur" in zsh|bash|sh|-zsh|-bash)
    if [ -n "$pp" ] && [ "$pp" != "$PID" ]; then say "empty shell $pp — HUP (that pid only)"; kill -HUP "$pp" 2>/dev/null; fi ;;
  esac
  sleep 1; n=$((n + 1))
done
[ "$(t display-message -p -t "$PANE" '#{pane_dead}')" = 1 ] || done_ "FAIL: the pane did not end (its command: $(t display-message -p -t "$PANE" '#{pane_current_command}')) — not respawned" 3
# ask respawn-pane AS a client running with the bot's PATH (what the new pane gets) · -e PATH too, in case a later tmux
# puts -e first
if [ -n "$SOCK" ]; then /usr/bin/env PATH="$BP" "$TB" -S "$SOCK" respawn-pane -e "PATH=$BP" -t "$PANE"
else /usr/bin/env PATH="$BP" "$TB" respawn-pane -e "PATH=$BP" -t "$PANE"; fi || done_ "FAIL: respawn-pane refused" 3
n=0; NP=
while [ "$n" -lt 60 ]; do
  np=$(t display-message -p -t "$PANE" '#{pane_pid}')
  if [ "$(t display-message -p -t "$PANE" '#{pane_dead}')" = 0 ] && [ -n "$np" ] && [ "$np" != "$PID" ]; then NP=$np; break; fi
  sleep 1; n=$((n + 1))
done
[ -n "$NP" ] || done_ "FAIL: the pane did not come back within 60s" 3
say "pane started again (pane pid $NP) — waiting for '$C' on it"
back || done_ "FAIL: the pane started again (pane pid $NP) but no '$C' on its terminal within ${BACK}s (pane command: $(t display-message -p -t "$PANE" '#{pane_current_command}' 2>/dev/null)) — left as it is" 3
stays || done_ "FAIL: the pane started again (pane pid $NP) and '$C' came up but did not stay on its terminal — left as it is" 3
done_ "OK: pane started again (pane pid $NP) · '$C' back as pid $CP" 0
