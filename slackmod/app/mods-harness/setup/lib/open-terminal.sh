#!/usr/bin/env bash
# open-terminal.sh — open a NEW terminal window that finishes the bot's setup where a human can type:
#   ① paste the two Slack tokens (hidden input — «slackmod set-token <bot>») ② if Claude Code is not logged in: say «/login» and
#   open claude so the person can ③ start the bot («slackmod start <bot>»). A tool call has no keyboard, so this step is a must.
#   bash open-terminal.sh <bot> [--dry-run] [--tokens-saved]
#        --tokens-saved = the wizard already saved this bot's two tokens (slack-app-auto.py --keys): the window skips ①
#   bash open-terminal.sh --continue <bot> [--dry-run]   (이어 하기) 그 봇 작업 폴더에서 Claude Code 를 열어 마법사가 «나중에»로
#        미룬 칸(업무 묻기 · 작업 폴더 · 추천 …)을 이어 묻게 함 — Slack 연결 전에도 됨 · 봇이 아직 설치 전이면 홈 폴더에서 엶
# The first output line is always:   OPEN <backend> <command>      (<command> = what the new window runs)
# Which window opens (first match wins): herdr (HERDR_ENV=1: a new tab) · inside a tmux session ($TMUX: a new window) ·
# macOS (Terminal.app · iTerm2 when TERM_PROGRAM says so) · WSL (wt.exe new tab) · Linux (x-terminal-emulator) · none (the
# line to copy: «OPEN none …»). --dry-run (or MODS_SETUP_NO_OPEN=1) opens nothing and writes nothing — it only says what it would do.
# rc 0 opened (or dry-run) · 1 the backend failed (the line to paste is printed) · 2 bad bot name / not installed yet.
set -euo pipefail
BOT=""
DRY=0
CONTINUE=0
TOKENS_SAVED=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1; shift ;;
    --continue) CONTINUE=1; shift ;;
    --tokens-saved) TOKENS_SAVED=1; shift ;;
    -h|--help) sed -n 2,10p "$0"; exit 0 ;;
    -*) echo "모르는 옵션: $1" >&2; exit 2 ;;
    *) [ -z "$BOT" ] && BOT="$1" || { echo "봇 이름은 하나만" >&2; exit 2; }; shift ;;
  esac
done
[ "${MODS_SETUP_NO_OPEN:-0}" = 1 ] && DRY=1
[ -n "$BOT" ] || { echo "쓰는 법: open-terminal.sh <봇 이름> [--dry-run]" >&2; exit 2; }
printf '%s' "$BOT" | grep -qE '^[a-z][a-z0-9-]{0,31}$' || { echo "봇 이름은 소문자 영문으로 시작, 소문자·숫자·- 만: $BOT" >&2; exit 2; }
ROOT="${SLACKMOD_ROOT:-$HOME/.slackmod}"
case "$ROOT" in *\'*|*'
'*) echo "설치 폴더 경로에 작은따옴표·줄바꿈이 있으면 못 엽니다: $ROOT" >&2; exit 2 ;; esac
if [ "$CONTINUE" = 0 ] && { [ ! -f "$ROOT/bots.list" ] || ! grep -qx -- "$BOT" "$ROOT/bots.list"; }; then
  echo "봇 «${BOT}» 이(가) 설치돼 있지 않습니다($ROOT/bots.list) — 설치(install.sh --plan)를 먼저 하세요" >&2
  exit 2
fi
SCRIPT="$ROOT/state/first-run-$BOT.sh"
if [ "$CONTINUE" = 1 ]; then
  SCRIPT="$ROOT/state/continue-$BOT.sh"
  SETUP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
  REPO_DIR="${MODS_SETUP_REPO:-$(cd "$SETUP_DIR/.." && pwd -P)}"
  # 봇 작업 폴더: 설치됐으면 설정 파일의 work_dir · 아니면 ~/bots/<봇> 이 있으면 그것 · 아니면 홈
  WD=""
  if [ -f "$ROOT/config.json" ] && command -v python3 >/dev/null 2>&1; then
    WD="$(python3 -I -c 'import json,sys
try:
    for b in json.load(open(sys.argv[1])).get("bots", []):
        if isinstance(b, dict) and b.get("name") == sys.argv[2]:
            print(b.get("work_dir") or "")
except Exception:
    pass' "$ROOT/config.json" "$BOT" 2>/dev/null || true)"
  fi
  [ -n "$WD" ] && [ -d "$WD" ] || WD="$HOME/bots/$BOT"
  [ -d "$WD" ] || WD="$HOME"
  CLAUDE_CMD="$(command -v claude 2>/dev/null || true)"
  [ -n "$CLAUDE_CMD" ] || { [ -x "$HOME/.local/bin/claude" ] && CLAUDE_CMD="$HOME/.local/bin/claude"; } || CLAUDE_CMD=claude
  for v in "$WD" "$SETUP_DIR" "$REPO_DIR" "$CLAUDE_CMD"; do
    case "$v" in *\'*|*'
'*) echo "경로에 작은따옴표·줄바꿈이 있으면 못 엽니다: $v" >&2; exit 2 ;; esac
  done
fi
CMD="sh '$SCRIPT'"

# what the new window runs (written only on a real run — state/ is outside the install fingerprint)
script_text() {
  cat <<EOS
#!/bin/sh
# made by open-terminal.sh — runs in the new window: tokens → login check → start $BOT
BOT='$BOT'
ROOT='$ROOT'
PATH="\$ROOT/bin:\$PATH"; export PATH
stay() { exec "\${SHELL:-sh}"; }
echo "== \$BOT 마무리: 토큰 넣기 → 로그인 확인 → 봇 켜기 =="
$(if [ "$TOKENS_SAVED" = 1 ]; then echo 'echo "토큰은 설치 마법사가 이미 저장했습니다 — 건너뜀 (다시 넣기: slackmod set-token '"$BOT"')"'; else echo 'SLACKMOD_ROOT="$ROOT" slackmod set-token "$BOT" || { echo "토큰이 저장되지 않았습니다. 다시 하려면: slackmod set-token $BOT"; stay; }'; fi)
if command -v claude >/dev/null 2>&1 && ! claude auth status >/dev/null 2>&1; then
  echo
  echo "Claude Code 에 로그인이 안 돼 있습니다. 지금 claude 를 엽니다 — 화면이 뜨면 /login 을 입력하고 Enter."
  echo "  브라우저가 열리면 Claude 계정으로 로그인하고 허용 단추를 누른 뒤 이 터미널로 돌아옵니다."
  echo "  브라우저가 저절로 안 열리면(윈도우 WSL 에서 생길 수 있음) 화면에 나온 https:// 로 시작하는 주소를 복사해 브라우저 주소 칸에 붙여 넣으세요."
  echo "  로그인이 끝났다는 글이 보이면 /exit 를 입력하고 Enter 로 나오세요 — 그다음은 자동으로 이어집니다."
  claude || true
  claude auth status >/dev/null 2>&1 || { echo "로그인이 확인되지 않았습니다. 로그인한 뒤 다시: slackmod start \$BOT"; stay; }
fi
SLACKMOD_ROOT="\$ROOT" slackmod start "\$BOT" || stay
echo
echo "처음 켤 때 봇 창에 확인 화면(폴더 신뢰 · 권한 건너뛰기 경고)이 남아 있을 수 있습니다 — 그때는 아래 화살표로 «Yes» → Enter."
printf '봇 창을 지금 볼까요? Enter = 들어가기 (나오기 = Ctrl+b 뗀 뒤 d) · n = 건너뛰기: '
ans=n; read ans || ans=n
case "\$ans" in
  n|N|no) echo "나중에 보려면: slackmod attach \$BOT" ;;
  *) SLACKMOD_ROOT="\$ROOT" slackmod attach "\$BOT" ;;
esac
stay
EOS
}

continue_text() {
  cat <<EOS
#!/bin/sh
# made by open-terminal.sh --continue — runs in the new window: the setup wizard's postponed steps, in the bot's own folder
cd '$WD' 2>/dev/null || cd "\$HOME"
echo "== $BOT 설치 이어 하기: 이 폴더에서 Claude Code 를 엽니다 — 미뤄 둔 칸(업무 묻기 · 작업 폴더 · 추천 …)을 이어서 묻습니다 =="
echo "(처음 한 번 영어 확인 창이 뜨면 아래 화살표로 «Yes, I trust this folder» 를 고른 뒤 Enter — 그냥 Enter 는 «No, exit» 라서 닫힘 · 끝나면 /exit)"
MODS_SETUP_REPO='$REPO_DIR'; export MODS_SETUP_REPO
exec '$CLAUDE_CMD' --plugin-dir '$SETUP_DIR' "/mods-setup:setup --resume"
EOS
}
[ "$CONTINUE" = 1 ] && script_text() { continue_text; }

# --- which backend ---
BACKEND=none
VIA=""
UNAME="$(uname -s 2>/dev/null || echo unknown)"
if [ "${HERDR_ENV:-}" = 1 ]; then
  BACKEND=herdr
  HBIN="${HERDR_BIN_PATH:-}"; case "$HBIN" in /*) ;; *) HBIN=herdr ;; esac
  VIA="$HBIN tab create --workspace ${HERDR_WORKSPACE_ID:-?} --cwd $HOME --label $BOT-setup  →  $HBIN pane run <새 탭의 pane> ' exec $CMD'"
elif [ -n "${TMUX:-}" ] && command -v tmux >/dev/null 2>&1; then
  BACKEND=tmux
  VIA="tmux new-window -n $BOT-setup \"$CMD\""
elif [ "$UNAME" = Darwin ] && command -v osascript >/dev/null 2>&1; then
  if [ "${TERM_PROGRAM:-}" = iTerm.app ]; then
    BACKEND=macos-iterm
    VIA="osascript: tell application \"iTerm2\" to create window with default profile command \"$CMD\""
  else
    BACKEND=macos-terminal
    VIA="osascript: tell application \"Terminal\" to do script \"$CMD\""
  fi
elif [ "$UNAME" = Linux ] && { [ -n "${WSL_DISTRO_NAME:-}" ] || grep -qi microsoft /proc/version 2>/dev/null; } && command -v wt.exe >/dev/null 2>&1; then
  BACKEND=wsl-wt
  VIA="wt.exe -w 0 new-tab --title $BOT-setup wsl.exe -d ${WSL_DISTRO_NAME:-Ubuntu} -- sh '$SCRIPT'"
elif [ "$UNAME" = Linux ] && command -v x-terminal-emulator >/dev/null 2>&1; then
  BACKEND=linux-terminal
  VIA="x-terminal-emulator -e sh '$SCRIPT'"
fi

echo "OPEN $BACKEND $CMD"
if [ "$BACKEND" = none ]; then
  echo "열 수 있는 터미널 창 도구를 못 찾았습니다. 새 터미널 창을 직접 열고 위 «OPEN none» 뒤의 한 줄을 붙여 넣으세요."
  echo "(그 창에서: 토큰 넣기 — 화면에 안 보임 → 로그인이 안 돼 있으면 /login → 봇 켜기)"
  if [ "$DRY" = 1 ]; then echo "(미리 보기 — 아무것도 안 씀)"; exit 0; fi
  mkdir -p "$ROOT/state"; script_text > "$SCRIPT"; chmod 755 "$SCRIPT"
  echo "(그 한 줄이 실행할 파일을 만들어 두었습니다: $SCRIPT)"
  exit 0
fi
echo "  방법: $VIA"
if [ "$CONTINUE" = 1 ]; then echo "  새 창이 할 일: $WD 에서 Claude Code 를 열고 설치 마법사의 미뤄 둔 칸을 이어서 묻기(/mods-setup:setup --resume)"
elif [ "$TOKENS_SAVED" = 1 ]; then echo "  새 창이 할 일: ① (토큰은 이미 저장됨 — 건너뜀) ② 로그인 안 돼 있으면 /login 안내 ③ slackmod start $BOT"
else echo "  새 창이 할 일: ① slackmod set-token $BOT (붙여 넣어도 화면에 안 보임) ② 로그인 안 돼 있으면 /login 안내 ③ slackmod start $BOT"; fi
if [ "$DRY" = 1 ]; then echo "(미리 보기 — 창을 열지도, 파일을 쓰지도 않았습니다)"; exit 0; fi

mkdir -p "$ROOT/state"
script_text > "$SCRIPT"; chmod 755 "$SCRIPT"
as_esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }
fail() { echo "열지 못했습니다($BACKEND) — 새 터미널 창에 이 한 줄을 붙여 넣으세요:  $CMD"; exit 1; }
case "$BACKEND" in
  herdr)
    OUTJ="$("$HBIN" tab create --workspace "${HERDR_WORKSPACE_ID:-}" --cwd "$HOME" --label "$BOT-setup" 2>/dev/null)" || fail
    PANE="$(printf '%s' "$OUTJ" | python3 -I -c 'import json,sys
try:
    print(json.loads(sys.stdin.read().strip().split("\n")[-1])["result"]["root_pane"]["pane_id"])
except Exception:
    pass' 2>/dev/null)"
    [ -n "$PANE" ] || fail
    "$HBIN" pane run "$PANE" " exec $CMD" >/dev/null 2>&1 || fail ;;
  tmux)
    tmux new-window -n "$BOT-setup" "$CMD" || fail ;;
  macos-terminal)
    osascript -e 'tell application "Terminal"' -e 'activate' -e "do script \"$(as_esc "$CMD")\"" -e 'end tell' >/dev/null || fail ;;
  macos-iterm)
    osascript -e 'tell application "iTerm2"' -e 'activate' -e "create window with default profile command \"$(as_esc "$CMD")\"" -e 'end tell' >/dev/null || fail ;;
  wsl-wt)
    wt.exe -w 0 new-tab --title "$BOT-setup" wsl.exe -d "${WSL_DISTRO_NAME:-Ubuntu}" -- sh "$SCRIPT" || fail ;;
  linux-terminal)
    x-terminal-emulator -e sh "$SCRIPT" || fail ;;
esac
echo "새 창을 열었습니다 ($BACKEND) — 그 창에서 안내대로 하세요."
