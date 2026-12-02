#!/usr/bin/env bash
# m6-lecture.sh — «인프런 강의 수강생이신가요?» (재경님 12-02 16:49): 예 = the lecture-later columns are not asked, one lead bot.
#   ① plan.py --lecture-skips: the fixed lines (10 columns · Slack · 하위 세션 · 라우터 = 4부 «4-9» · the rename line)
#   ② a 수강생 setup.json as the wizard writes it → plan rc 0 · normalize keeps lecture.student · install.sh --plan in a fake HOME
#      rc 0 · lead only · no Slack (재경님 17:12 «Slack연결은 4부에요. 수강생들은.») · no starter notes folder · --pending names
#      the lecture part per line · doctor: every Slack cell = 건너뜀 «강의 4부 «4-9 …»에서 함» (no 실패 from Slack)
#   ③ 아니오 path: a setup.json without «lecture» normalizes without it (the old file shape) · lecture.student not a bool → rc 2
#   ④ SKILL.md: 0-0 is the first question when started with no arguments · its two answers word for word
#   bash setup/tests/m6-lecture.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
PL="$SETUP_DIR/lib/plan.py"
T="$(mk_tmp m6-lec)"
trap 'rm -rf "$T"' EXIT

out="$(python3 -I -B "$PL" --lecture-skips)"; rc=$?
n="$(printf '%s\n' "$out" | grep -c '^  - .*: 이 부분은 ')"
[ $rc -eq 0 ] && [ "$n" = 10 ] && printf '%s' "$out" | grep -q '^  - 위키(노트 앱 폴더): 이 부분은 강의 2부 «2-12 km 설치와 첫 설정»' \
  && printf '%s' "$out" | grep -q '^  - 봇 만들기: 이 부분은 강의 4부 봇 만들기(ThisCode / ThisCodex)' && printf '%s' "$out" | grep -q 'slackmod rename lead <새 이름>' \
  && printf '%s' "$out" | grep -q '^  - Slack 연결: 이 부분은 강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 Slack 앱을 만들고 잇습니다' \
  && ok "① --lecture-skips: 10 columns (Slack 4부 «4-9») «이 부분은 강의 …» · lead + rename line" || no "① rc=$rc n=$n: $out"

H="$T/home student"; mkdir -p "$H/.slackmod"
python3 -I -B - "$T/st.json" <<'PY'
import json, sys
json.dump({'schema': 1, 'mode': 'quick', 'lecture': {'student': True},
           'slack': {'enabled': False},
           'wiki': {'path': None}, 'memory': 'later', 'children': True, 'router': {'mode': 'off'},
           'bots': [{'name': 'lead', 'role': 'lead', 'source': 'role-default'}], 'interview': {'when': 'later'},
           'pending': ['slack', 'bots', 'work', 'projects', 'memory'],
           'memory_setup': {'starter': False, 'starter_path': None, 'external_probe': 'not-run'}}, open(sys.argv[1], 'w'), ensure_ascii=False)
PY
out="$(python3 -I -B "$PL" "$T/st.json" --out "$H/.slackmod/setup.json" --home "$H" 2>&1)"; rc=$?
python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); sys.exit(0 if d.get("lecture")=={"student": True} else 1)' "$H/.slackmod/setup.json" 2>/dev/null; lrc=$?
[ $rc -eq 0 ] && [ $lrc -eq 0 ] && ok "② 수강생 setup.json: plan rc 0 · normalized file keeps lecture.student" || no "② plan rc=$rc: $out"
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"
B="$T/bundle"; make_bundle "$B" "$P"
out="$(env SHELL=/bin/zsh HOME="$H" "$BASHX" "$B/install.sh" --no-npm --plan "$H/.slackmod/setup.json" 2>&1)"; rc=$?
bots="$(ls "$H/.slackmod/bots" 2>/dev/null | tr '\n' ' ')"
if [ $rc -eq 0 ] && [ "$bots" = "lead " ] && [ ! -e "$H/SlackModWiki" ] \
   && python3 -I -c 'import json,sys; s=json.load(open(sys.argv[1])).get("session",{}); sys.exit(0 if "jev_route" not in s else 1)' "$H/.slackmod/bots/lead/harness.json"; then
  ok "② install.sh --plan (fake HOME): rc 0 · lead only · no router · no ~/SlackModWiki starter"
else no "② install rc=$rc bots=$bots"; printf '%s\n' "$out" | tail -5; fi
out="$(python3 -I -B "$PL" "$H/.slackmod/setup.json" --pending --home "$H" 2>&1)"; rc=$?
printf '%s\n' "$out" > "$T/p.txt"
[ $rc -eq 0 ] && [ "$(sed -n 1p "$T/p.txt")" = "나중에로 넘긴 것 8개 — 다시 열려면 터미널에서:" ] \
  && grep -q '^  - Slack 연결: 이 부분은 강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 Slack 앱을 만들고 잇습니다 — 그때까지는 새 tmux 창을 열거나 새 Ubuntu 창을 열어서, lead 입력하기(Slack 없이 켜짐) · 다시 열기: bash install.sh --section slack$' "$T/p.txt" \
  && grep -q '^  - 하위 세션 쓰기: 이 부분은 강의 4부 «4-9' "$T/p.txt" && grep -q '^  - 하위 라우터: 이 부분은 강의 4부 «4-9' "$T/p.txt" \
  && grep -q '^  - 봇 만들기: 이 부분은 강의 4부 봇 만들기(ThisCode / ThisCodex)에서 봇 이름 · 성격을 정합니다 — 지금은 lead 하나로 시작합니다 · 다시 열기: bash install.sh --section bots$' "$T/p.txt" \
  && grep -q '^    (이름만 바꾸려면 slackmod rename lead <새 이름> · 성격 = 봇 작업 폴더의 persona.md · CLAUDE.md)$' "$T/p.txt" \
  && grep -q '^  - 위키(노트 앱 폴더): 이 부분은 강의 2부 «2-12 km 설치와 첫 설정»' "$T/p.txt" \
  && grep -q '^  - 생각 깊이: 이 부분은 강의 1부 «1-4»' "$T/p.txt" && grep -q '^  - 쓸 수 있는 모델: 이 부분은 강의 1부 «1-4»' "$T/p.txt" \
  && ok "② --pending (수강생): 8 later (Slack · 하위 세션 · 라우터 = 4부 «4-9») + 2 account-default lines · reopen command · rename hint" || { no "② pending rc=$rc"; cat "$T/p.txt"; }
printf '501 100 1 /bin/zsh -l\n' > "$T/ps.txt"   # a student machine: no other Slack bridge running (this test host runs real bots)
DOC="$(env -i HOME="$H" PATH="/usr/bin:/bin" SLACKMOD_ROOT="$H/.slackmod" SLACKMOD_DOCTOR_FAKE_SLACK=/nonexistent SLACKMOD_DOCTOR_PS_FILE="$T/ps.txt" "$BASHX" "$SETUP_DIR/lib/doctor.sh" 2>&1)"
printf '%s\n' "$DOC" > "$T/doc.txt"
n4="$(grep -c '^건너뜀 · \[[0-9]*\] .*강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 함' "$T/doc.txt")"
nslk="$(grep -E '^(실패|주의) · ' "$T/doc.txt" | grep -ci 'slack\|토큰')"
[ "$n4" -ge 3 ] && [ "$nslk" = 0 ] && ! grep -q 'Slack 연결을 건너뛰기로 골랐음' "$T/doc.txt" \
  && ok "② doctor (수강생): $n4 Slack cells = 건너뜀 «강의 4부 «4-9 …»에서 함» · 실패/주의 mentioning Slack or token: 0 · $(grep '^요약: ' "$T/doc.txt" | tail -1)" \
  || { no "② doctor n4=$n4 slack-fail=$nslk"; grep -E '^(실패|주의|건너뜀)' "$T/doc.txt"; }

python3 -I -B - "$T/no.json" <<'PY'
import json, sys
json.dump({'schema': 1, 'mode': 'quick', 'slack': {'enabled': False}}, open(sys.argv[1], 'w'))
PY
out="$(python3 -I -B "$PL" "$T/no.json" --normalize --home "$H" 2>&1)"; rc=$?
[ $rc -eq 0 ] && ! printf '%s' "$out" | grep -q '"lecture"' && ok "③ 아니오 path: no «lecture» column in the normalized file (old shape)" || no "③ rc=$rc"
python3 -I -B - "$T/bad.json" <<'PY'
import json, sys
json.dump({'schema': 1, 'mode': 'quick', 'slack': {'enabled': False}, 'lecture': {'student': 'yes'}}, open(sys.argv[1], 'w'))
PY
out="$(python3 -I -B "$PL" "$T/bad.json" 2>&1)"; rc=$?
[ $rc -eq 2 ] && printf '%s' "$out" | grep -q 'setup.lecture.student' && ok "③ lecture.student not a bool → rc 2 (names the column)" || no "③ bad rc=$rc: $out"

SK="$SETUP_DIR/skills/mods-setup/SKILL.md"
first="$(grep -n '^## ' "$SK" | sed -n '/0-0\. 수강생 여부/=' | head -1)"
grep -q '셋 다 없으면 0-0번(수강생 여부)부터.' "$SK" && grep -q '«인프런 강의 수강생이신가요?» — \*\*예\*\* «강의 순서대로 설치합니다' "$SK" \
  && [ "$(grep -n '^## 0-0\. 수강생 여부' "$SK" | cut -d: -f1)" -lt "$(grep -n '^## 0-1\. ' "$SK" | cut -d: -f1)" ] \
  && grep -q 'plan.py LECTURE_PENDING 과 같음' "$SK" \
  && grep -qF '`| 하위 세션 쓰기 | 강의 4부에서 정함(지금은 기록만) | 기록만 |`' "$SK" && grep -qF '`| 하위 라우터 | 강의 4부에서 정함(지금은 기록만) | 기록만 |`' "$SK" \
  && grep -qF '`| Slack | 강의 4부에서 정함(지금은 잇지 않음) | 기록만 |`' "$SK" \
  && ok "④ SKILL.md: 0-0 수강생 여부 comes before 0-1 · no-argument start goes to 0-0 · answers word for word · 요약 표 Slack · 하위 세션 · 라우터 줄 글자 고정" || no "④ SKILL.md 0-0"
python3 -I -B -c 'import importlib.util,sys; s=importlib.util.spec_from_file_location("p",sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); sys.exit(0 if all(x in m.PENDING for x in m.LECTURE_PENDING) and all(k in m.SECTION_NAMES for k,_ in m.LECTURE_LATER) else 1)' "$PL" \
  && ok "④ LECTURE_PENDING ⊂ PENDING · LECTURE_LATER names ⊂ SECTIONS" || no "④ lecture tables"
finish
