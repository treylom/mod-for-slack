#!/usr/bin/env bash
# m6-screen-words.sh — what the person must type or pick is written on the screen (주인 12-03 00:40 «뭘 입력해야 하는 지
#안나와 있는데요?»). Text only · no install · no network.
#   ① the clone line (README · install guide, Korean and English) carries a real GitHub address — no «<이 저장소 주소>» placeholder
#   ② install.sh: the English folder-trust screen is named and «그냥 Enter = 마법사가 열리지 않음» · the sudo / admin lines say the
#      password stays invisible while typed
#   ③ SKILL.md: arrow keys · «Type something.» · Esc said before the first choice · the two typed answers say where to type
#      («대화 입력창에 … 적고 Enter») · 수강생 get the 강의 4부 line instead of «--section slack»
#   ④ the history notice uses the choice's own name «읽지 않기» (the same word as the 0-1 choice)
#   negative pair: the old wordings are gone (placeholder · «중 하나를 적어 주세요» · «기록 읽지 않기»)
#   bash setup/tests/m6-screen-words.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
SK="$SETUP_DIR/skills/mods-setup/SKILL.md"; IN="$REPO_ROOT/install.sh"
DOCROOT="$REPO_ROOT"; [ -f "$DOCROOT/README.md" ] && [ -d "$DOCROOT/docs" ] || DOCROOT="$REPO_ROOT/public/root"   # public tree · private tree
GH='git clone https://github\.com/[A-Za-z0-9_.-]+/mod-for-slack mod-for-slack && cd mod-for-slack'

# ① clone line
bad=""; for f in README.md README.en.md docs/install.md docs/install.en.md; do
  [ -f "$DOCROOT/$f" ] || { bad="$bad $f(없음)"; continue; }
  grep -qE "^$GH\$" "$DOCROOT/$f" || bad="$bad $f"
done
[ -z "$bad" ] && ok "① clone line = a real github.com address in README · README.en · docs/install · docs/install.en" || no "① clone line:$bad"

# ② install.sh
if grep -qF '처음 한 번 영어 확인 창(«Yes, I trust this folder» / «No, exit»)이 뜨면 아래 화살표로 «Yes, I trust this folder» 를 고른 뒤 Enter 를 누르세요(그냥 Enter 는 «No, exit» 라서 마법사가 열리지 않습니다).' "$IN" \
   && [ "$(grep -c '비밀번호를 칠 때 화면에 글자가 안 보이는 것이 정상입니다 · 다 치고 Enter' "$IN")" = 2 ]; then
  ok "② install.sh: the English trust screen and its plain-Enter exit are said in Korean · both admin-password lines say the typing stays invisible"
else no "② install.sh wording"; fi

# ③ SKILL.md
l00="$(grep -n '^## 0-0\. 수강생 여부' "$SK" | cut -d: -f1)"; lq="$(grep -n '«인프런 강의 수강생이신가요?»' "$SK" | head -1 | cut -d: -f1)"
la="$(grep -n '고르는 질문은 위아래 화살표로 고르고 Enter 로 정합니다. 맨 아래 «Type something.» 은 직접 적고 싶을 때만 쓰고, Esc 는 질문을 닫아 버리니 누르지 마세요.' "$SK" | head -1 | cut -d: -f1)"
if [ -n "$la" ] && [ -n "$l00" ] && [ -n "$lq" ] && [ "$l00" -lt "$la" ] && [ "$la" -le "$lq" ] \
   && grep -qF '«사본으로 가져올까요? 대화 입력창에 전부 / 고르기 / 안 가져오기 가운데 하나를 적고 Enter 를 눌러 주세요(예: 전부)»' "$SK" \
   && grep -qF '«설치할까요? 대화 입력창에 설치 / 고치기 / 그만 가운데 하나를 적고 Enter 를 눌러 주세요(예: 설치)»' "$SK" \
   && grep -qF '**수강생(0-0 «예»)이면 이 줄 대신** «Slack 은 강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 잇습니다» 한 줄만 말합니다' "$SK"; then
  ok "③ SKILL.md: keys said before the first choice (0-0) · both typed answers say «대화 입력창에 … 적고 Enter» · 수강생 Slack line = 강의 4부"
else no "③ SKILL.md wording (0-0 line $l00 · keys line ${la:-none} · question line $lq)"; fi

# ④ history notice word = the choice
n="$(python3 -I -B "$SETUP_DIR/lib/history.py" --notice)"
printf '%s' "$n" | grep -qF '원하지 않으시면 «읽지 않기»를 고르세요.' && grep -qF '/ **읽지 않기**' "$SK" \
  && ok "④ history notice names the choice «읽지 않기» exactly as 0-1 shows it" || no "④ notice: [$n]"

# negative pair
old=""; for f in README.md README.en.md docs/install.md docs/install.en.md; do grep -qE '<이 저장소 주소>|<this repository' "$DOCROOT/$f" 2>/dev/null && old="$old $f"; done
grep -qF '중 하나를 적어 주세요' "$SK" && old="$old SKILL(적어 주세요)"
printf '%s' "$n" | grep -qF '기록 읽지 않기' && old="$old notice"
[ -z "$old" ] && ok "negative pair: no placeholder clone line · no «중 하나를 적어 주세요» · no «기록 읽지 않기» left" || no "old wording left:$old"
finish
