#!/usr/bin/env bash
# m6-sections.sh — the «나중에» columns (주인 12-02 16:24~16:31 · 강의 5장에서 다시 정함):
#   ① plan.py --intro NAME for every column: three fixed lines (header · 왜 · 안 하면) · unknown name → rc 2
#   ② install.sh --section keeps the same name list as plan.py SECTIONS · unknown name → rc 2 before anything else
#   ③ the fourth group all «나중에 / 계정 기본값» + «봇은 나중에» (one blank lead seat · Slack · 하위 · 라우터 kept) +
#      바깥 기억 나중에 → plan.py --out rc 0 → install.sh --plan in a fake HOME (a space in its name) rc 0 →
#      plan.py --pending: «나중에로 넘긴 것 N개» with one reopen line per column · «계정 기본값으로 둔 것» (effort · models)
#   ④ nothing left for later → «나중에로 넘긴 것 0개» (shown anyway) · ⑤ --repo with a space → the cd line is quoted
#   ⑥ every column opened on its own in a fresh fake HOME that has a setup.json: plan.py check rc 0 + --intro rc 0
#   bash setup/tests/m6-sections.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
PL="$SETUP_DIR/lib/plan.py"
ENTRY="$REPO_ROOT/install.sh"
T="$(mk_tmp m6-sec)"
trap 'rm -rf "$T"' EXIT
NAMES="$(python3 -I -B -c 'import importlib.util,sys; s=importlib.util.spec_from_file_location("p",sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); print(" ".join(m.SECTION_NAMES))' "$PL")"

# ① intros
n=0; badn=""
for s in $NAMES; do
  out="$(python3 -I "$PL" --intro "$s")"; rc=$?
  lines="$(printf '%s\n' "$out" | wc -l | tr -d ' ')"
  l1="$(printf '%s\n' "$out" | sed -n 1p)"; l2="$(printf '%s\n' "$out" | sed -n 2p)"; l3="$(printf '%s\n' "$out" | sed -n 3p)"
  case "$l1" in "["*"] "*) ;; *) badn="$badn $s:l1" ;; esac
  case "$l2" in "왜: "*) ;; *) badn="$badn $s:l2" ;; esac
  case "$l3" in "안 하면: "*) ;; *) badn="$badn $s:l3" ;; esac
  [ $rc -eq 0 ] && [ "$lines" = 3 ] || badn="$badn $s:rc$rc/$lines"
  n=$((n + 1))
done
[ -z "$badn" ] && [ "$n" -ge 17 ] && ok "① --intro: $n columns · three lines each ([머리] · 왜: · 안 하면:)" || no "① intros:$badn (n=$n)"
python3 -I "$PL" --intro nope > "$T/o" 2> "$T/e"; rc=$?
[ $rc -eq 2 ] && grep -q '모르는 칸 이름 nope' "$T/e" && [ ! -s "$T/o" ] && ok "① unknown column → rc 2 · names it on stderr" || no "① unknown rc=$rc"
# the intro words never carry the misspelled 잇다 forms (12-02 screen)
all="$(for s in $NAMES; do python3 -I "$PL" --intro "$s"; done)"
printf '%s' "$all" | grep -qE '(로|에) ?이(습니다|고 |지 않)|이지 않고 ' && no "① a misspelled 잇다 form in the intros" || ok "① intros: no misspelled 잇다 form"

# ② install.sh list = plan.py list · unknown → rc 2
EN="$(sed -n 's/^SECTIONS="\(.*\)"$/\1/p' "$ENTRY")"
[ "$EN" = "$NAMES" ] && ok "② install.sh SECTIONS = plan.py SECTION_NAMES ($(printf '%s' "$EN" | wc -w | tr -d ' ') names)" || no "② lists differ: install.sh «${EN}» · plan.py «${NAMES}»"
out="$("$BASHX" "$ENTRY" --section nope --no-launch 2>&1)"; rc=$?
[ $rc -eq 2 ] && printf '%s' "$out" | grep -q '^모르는 칸 이름: nope' && ok "② install.sh --section nope → rc 2 «모르는 칸 이름» (before the base check)" || no "② section nope rc=$rc: $(printf '%s' "$out" | head -2)"

# ③ all «later» in a fake HOME
H="$T/home all later"; mkdir -p "$H"
python3 -I - "$T/later.json" "$H" <<'PY'
import json, sys
f, h = sys.argv[1], sys.argv[2]
d = {'schema': 1, 'mode': 'full', 'mux': 'auto',
     'slack': {'enabled': True, 'channel_id': 'CTESTCHAN01', 'owner_user_id': 'UTESTUSER01', 'guests': []},
     'wiki': {'path': None}, 'mcp': [], 'codex': False, 'doctor': True, 'browser': 'playwright', 'memory': 'later',
     'children': True, 'router': {'mode': 'on', 'judge': 'bundled'},
     'bots': [{'name': 'lead', 'role': 'lead', 'source': 'blank'}],
     'import': {'from': [], 'to': None},
     'interview': {'when': 'later'}, 'pending': ['bots', 'projects', 'memory', 'work'],
     'memory_setup': {'starter': True, 'starter_path': None, 'external_probe': 'not-run'}}
json.dump(d, open(f, 'w'), indent=2, ensure_ascii=False)
PY
mkdir -p "$H/.slackmod"
out="$(python3 -I "$PL" "$T/later.json" --out "$H/.slackmod/setup.json" --home "$H" 2>&1)"; rc=$?
[ $rc -eq 0 ] && ok "③ setup.json with «봇은 나중에» (one blank lead) + 작업 폴더 · 기억 · 업무 묻기 나중에 + 계정 기본값: plan.py rc 0" || no "③ plan rc=$rc: $out"
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"
B="$T/bundle"; make_bundle "$B" "$P"
out="$(env SHELL=/bin/zsh HOME="$H" "$BASHX" "$B/install.sh" --no-npm --plan "$H/.slackmod/setup.json" 2>&1)"; rc=$?
if [ $rc -eq 0 ] && [ -f "$H/.slackmod/bots/lead/harness.json" ] && [ -f "$H/.slackmod/bots/lead/slack/.env" ]; then
  ok "③ install.sh --plan in a fake HOME (space in the name): rc 0 · lead seat installed · Slack .env made"
else no "③ install rc=$rc"; printf '%s\n' "$out" | tail -6; fi
python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); s=d.get("session",{}); sys.exit(0 if "jev_route" in s and s.get("children", True) is not False else 1)' "$H/.slackmod/bots/lead/harness.json" \
  && ok "③ «봇은 나중에» keeps 하위 세션 + 하위 라우터 (harness.json session.jev_route · children not false) — not dropped to 빈 판" || no "③ children/router not kept: $(cat "$H/.slackmod/bots/lead/harness.json" 2>/dev/null | head -c 300)"
out="$(python3 -I "$PL" "$H/.slackmod/setup.json" --pending --home "$H" 2>&1)"; rc=$?
printf '%s\n' "$out" > "$T/pending.txt"
want_first="나중에로 넘긴 것 5개 — 다시 열려면 터미널에서:"
[ $rc -eq 0 ] && [ "$(sed -n 1p "$T/pending.txt")" = "$want_first" ] \
  && grep -q '^  - 봇 만들기(이름 · 성격): 강의에서는 5장에서 ThisCode / ThisCodex 로 만듭니다 · 이 설치기로 정하려면 bash install.sh --section bots$' "$T/pending.txt" \
  && grep -q '^  - 작업 폴더 잇기: bash install.sh --section projects$' "$T/pending.txt" \
  && grep -q '^  - 기억: bash install.sh --section memory$' "$T/pending.txt" \
  && grep -q '^  - 업무 묻기: bash install.sh --section work$' "$T/pending.txt" \
  && grep -q '^  - 위키(노트 앱 폴더): bash install.sh --section wiki$' "$T/pending.txt" \
  && grep -q '^계정 기본값으로 둔 것 2개 — 바꾸려면:$' "$T/pending.txt" \
  && grep -q '^  - 생각 깊이: bash install.sh --section effort$' "$T/pending.txt" \
  && grep -q '^  - 쓸 수 있는 모델: bash install.sh --section models$' "$T/pending.txt" \
  && grep -q '^미룬 칸(봇 만들기 · 작업 폴더 잇기 · 기억 · 업무 묻기)을 한 번에 이어 하려면: bash install.sh --resume$' "$T/pending.txt" \
  && ok "③ --pending: 나중에 5 (봇 만들기 → 5장 ThisCode / ThisCodex · 작업 폴더 · 기억 · 업무 묻기 · 위키) + 계정 기본값 2 (생각 깊이 · 모델) + --resume line" \
  || { no "③ pending rc=$rc"; cat "$T/pending.txt"; }

# ④ nothing later · Slack off shows up as later
H2="$T/home none"; mkdir -p "$H2/.slackmod"
python3 -I - "$T/none.json" "$H2" <<'PY'
import json, sys
f, h = sys.argv[1], sys.argv[2]
d = {'schema': 1, 'mode': 'full', 'slack': {'enabled': True, 'channel_id': 'CTESTCHAN01', 'owner_user_id': 'UTESTUSER01', 'guests': []},
     'wiki': {'path': h + '/vault'}, 'bots': [{'name': 'lead', 'role': 'lead', 'source': 'role-default', 'effort': 'high', 'model': 'sonnet'}]}
json.dump(d, open(f, 'w'), indent=2, ensure_ascii=False)
PY
mkdir -p "$H2/vault"
python3 -I "$PL" "$T/none.json" --out "$H2/.slackmod/setup.json" --home "$H2" > /dev/null 2>&1
out="$(python3 -I "$PL" "$H2/.slackmod/setup.json" --pending --home "$H2" 2>&1)"; rc=$?
[ $rc -eq 0 ] && [ "$(printf '%s\n' "$out" | sed -n 1p)" = "나중에로 넘긴 것 0개" ] && ! printf '%s' "$out" | grep -q '계정 기본값' && ! printf '%s' "$out" | grep -q -- '--resume' \
  && ok "④ nothing later → «나중에로 넘긴 것 0개» (still printed) · no default block · no --resume line" || no "④ rc=$rc: $out"
python3 -I - "$T/noslack.json" <<'PY'
import json, sys
json.dump({'schema': 1, 'mode': 'quick', 'slack': {'enabled': False}}, open(sys.argv[1], 'w'))
PY
out="$(python3 -I "$PL" "$T/noslack.json" --pending --home "$H2" 2>&1)"; rc=$?
[ $rc -eq 0 ] && printf '%s' "$out" | grep -q '^  - Slack 연결: bash install.sh --section slack$' && ok "④ Slack skipped → listed as later even when pending is empty" || no "④ slack rc=$rc: $out"

# ⑤ --repo with a space → quoted cd
out="$(python3 -I "$PL" "$T/noslack.json" --pending --home "$H2" --repo "/tmp/kit 2" 2>&1)"
printf '%s' "$out" | grep -q '^  - Slack 연결: cd "/tmp/kit 2" && bash install.sh --section slack$' && ! printf '%s' "$out" | grep -q '설치 킷 폴더' \
  && ok "⑤ --repo «/tmp/kit 2» → cd \"…\" && bash install.sh … (quoted) · no «설치 킷 폴더» hint" || no "⑤ repo: $out"

# ⑥ each column opened on its own in a fresh fake HOME
n=0; badn=""
for s in $NAMES; do
  h="$T/solo $s"; mkdir -p "$h/.slackmod"
  python3 -I "$PL" "$T/none.json" --out "$h/.slackmod/setup.json" --home "$h" > /dev/null 2>&1
  python3 -I "$PL" "$h/.slackmod/setup.json" --home "$h" > /dev/null 2>&1 || badn="$badn $s:check"
  python3 -I "$PL" --intro "$s" > /dev/null 2>&1 || badn="$badn $s:intro"
  n=$((n + 1))
done
[ -z "$badn" ] && ok "⑥ $n columns opened on their own (fresh fake HOME each): setup.json check rc 0 + --intro rc 0" || no "⑥$badn"
# the wizard text: «--section» told for later is the terminal command (the slash command exists only inside install.sh's window)
SK="$SETUP_DIR/skills/mods-setup/SKILL.md"
! grep -q '`/mods-setup:setup --section [a-z]*`' "$SK" && grep -q 'plan.py" --intro NAME' "$SK" && grep -q 'plan.py" ~/.slackmod/setup.json --pending' "$SK" \
  && ok "SKILL.md: later = «bash install.sh --section …» · --section shows --intro first · end screen shows --pending" || no "SKILL.md wording"
finish
