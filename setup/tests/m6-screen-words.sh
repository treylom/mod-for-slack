#!/usr/bin/env bash
# m6-screen-words.sh — what the person must type or pick is written on the screen (주인 12-03 00:40 «뭘 입력해야 하는 지
#안나와 있는데요?»). Text only · no install · no network.
#   ① the clone line (README · install guide, Korean and English) carries a real GitHub address — no «<이 저장소 주소>» placeholder
#   ② install.sh: the English folder-trust screen is named and «그냥 Enter = 마법사가 열리지 않음» · the sudo / admin lines say the
#      password stays invisible while typed
#   ③ SKILL.md: arrow keys · «Type something.» · Esc said before the first choice · import and «설치할까요?» are picked in the
#      choice window (AskUserQuestion · 주인 12-07 «다 채팅으로 치는 거 너무 번거로운데») — no «대화 입력창에 … 적고 Enter» left ·
#      수강생 get the 강의 4부 line instead of «--section slack»
#   ④ the history notice uses the choice's own name «읽지 않기» (the same word as the 0-1 choice)
#   ⑤ 녹화 걷기 표(12-03) 2·3·4·6·7 lines
#   negative pair: the old wordings are gone (placeholder · «중 하나를 적어 주세요» · «기록 읽지 않기» · the old 8-1 login order)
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
   && grep -qF '`AskUserQuestion`(머리 «가져오기») «사본으로 가져올까요?» — **전부 가져오기** / **고르기** / **안 가져오기**' "$SK" \
   && grep -qF '`AskUserQuestion`(머리 «요약 확인») «설치할까요?» — **설치** / **칸 고치기** / **그만두기**' "$SK" \
   && [ "$(grep -c '대화 입력창' "$SK")" = 1 ] && grep -qF '«대화 입력창에 … 적고 Enter» 처럼 글로 쳐서 답하게 하지 않습니다' "$SK" \
   && grep -qF '**수강생(0-0 «예»)이면 이 줄 대신** «Slack 은 강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 잇습니다 — 그때 토큰을 넣고 켤 때 «lead: 이미 켜져 있습니다» 가 나오면 새 우분투 창(맥은 새 터미널 창)에서 lead 를 쳐서 다시 켜세요» 한 줄만 말합니다' "$SK"; then
  ok "③ SKILL.md: keys said before the first choice (0-0) · import and «설치할까요?» are choice windows · «대화 입력창» only in the rule that bans it · 수강생 Slack line = 강의 4부 + «이미 켜져 있습니다 → 새 창에서 lead»"
else no "③ SKILL.md wording (0-0 line $l00 · keys line ${la:-none} · question line $lq)"; fi

# ④ history notice word = the choice
n="$(python3 -I -B "$SETUP_DIR/lib/history.py" --notice)"
printf '%s' "$n" | grep -qF '원하지 않으시면 «읽지 않기»를 고르세요.' && grep -qF '/ **읽지 않기**' "$SK" \
  && ok "④ history notice names the choice «읽지 않기» exactly as 0-1 shows it" || no "④ notice: [$n]"

# ⑤ 녹화 걷기 표(12-03) 2·3·4·6·7: permission screen · 수강생 end line (/exit → claude) · OpenCodex 수강생 = 강의 1-9 ·
#    the guide's address when Aside is not used · 8-1 = log in to Slack first, then «시작»
OCP="$SETUP_DIR/lib/opencodex.py"
if grep -qF '도중에 영어 «Do you want to proceed?» 창이 뜨면 «Yes» 를 고른 뒤 Enter 를 누르세요.' "$SK" \
   && grep -qF "LECTURE_NEXT = '다음 강의(플러그인 설치)는 이 마법사 창에서 /exit 를 쳐서 닫은 뒤, 같은 창에서 claude 를 쳐서 엽니다.'" "$SETUP_DIR/lib/plan.py" \
   && grep -qF '(수강생은 `install --student`' "$SK" && grep -qF '강의 1-9 에서 합니다' "$OCP" \
   && grep -qF '설치할 때 받은 GitHub 주소 뒤에 /blob/main/docs/slack-app.md 를 붙여 엽니다' "$SK" \
   && grep -qF '그 브라우저에서 Slack 에 아직 로그인하지 않았으면 지금 https://slack.com 에 먼저 로그인해 두세요(비밀번호는 여기 쓰지 마세요). 로그인돼 있으면 아래 고르는 창에서 «시작»을 고른 뒤 Enter 를 누르세요.' "$SK"; then
  ok "⑤ walk-through fixes: permission screen line · 수강생 /exit → claude line · OpenCodex --student · guide address · Slack login before «시작»"
else no "⑤ walk-through wording"; fi

# negative pair
old=""; for f in README.md README.en.md docs/install.md docs/install.en.md; do grep -qE '<이 저장소 주소>|<this repository' "$DOCROOT/$f" 2>/dev/null && old="$old $f"; done
grep -qF '중 하나를 적어 주세요' "$SK" && old="$old SKILL(적어 주세요)"
grep -qF 'Slack 로그인 화면이 나오면 그 브라우저에서 직접 로그인하세요' "$SK" && old="$old SKILL(8-1 로그인 뒤 순서)"
printf '%s' "$n" | grep -qF '기록 읽지 않기' && old="$old notice"
[ -z "$old" ] && ok "negative pair: no placeholder clone line · no «중 하나를 적어 주세요» · no «기록 읽지 않기» left" || no "old wording left:$old"
finish
