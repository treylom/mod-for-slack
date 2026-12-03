#!/usr/bin/env bash
# m6-opencodex.sh — the wizard's OpenCodex step and the GitHub star lines (주인 12-02 23:23 «opencodex 설치도 바로 하자고 했는데..
# star추천 링크도 주고..» · 23:26 «설치 마법사에 opencodex도 주려고 했어요»). Fake HOME (a space in its name) · npm / ocx = stand-ins on
# a PATH of their own (the real npm is never run · nothing is downloaded).
#   ① texts: about (2 lines) · student (1 line · «묻지 않고») · later (3 lines · the README install line word for word) · --star-line (3 lines · the mod for slack address = the
#      cloned copy's github.com remote with any user:password part dropped · ssh form too · not github / no remote → a plain line)
#   ② install: already there → rc 0 «이미 있어 그대로 둠» and npm never called · npm missing → rc 3 · Windows npm seen from WSL (/mnt/…)
#      → rc 3 · npm prefix outside the home folder → rc 3 and no install · install ok → rc 0 with the exact npm arguments and the
#      «OpenCodex 쓰기 시작» lines · npm fails → rc 1 + its last line + the later lines · «ocx --version» fails → «ocx version» is used
#   ③ SKILL.md: 4-2 question and both answers · 수강생 line right after --lecture-skips and the fixed summary row · 7번 5 · 답 파일 모드
#      skips it · 끝 말 = later lines · star lines before the last start line · ⑤ 코덱스 «OpenCodex 와는 다른 도구» kept
#      negative pair: the same order check fails on a copy whose star lines come after the start line
#   bash setup/tests/m6-opencodex.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
T="$(mk_tmp m6-ocx)"
trap 'rm -rf "$T"' EXIT
OC="$SETUP_DIR/lib/opencodex.py"; PL="$SETUP_DIR/lib/plan.py"; SK="$SETUP_DIR/skills/mods-setup/SKILL.md"
CMD='npm install -g --allow-scripts=bun @bitkyc08/opencodex'

# ── ① texts ─────────────────────────────────────────────────────────────
a="$(python3 -I -B "$OC" about)"; s="$(python3 -I -B "$OC" student)"; l="$(python3 -I -B "$OC" later)";
if [ "$(printf '%s\n' "$a" | wc -l | tr -d ' ')" = 2 ] && printf '%s' "$a" | grep -q 'https://github.com/lidge-jun/opencodex' \
   && printf '%s' "$a" | grep -q '⑤ 코덱스(Codex CLI)와는 다른 도구' \
   && [ "$(printf '%s\n' "$s" | wc -l | tr -d ' ')" = 1 ] && printf '%s' "$s" | grep -q '묻지 않고 설치 단계에서 함께 깝니다 — 강의에서 이 도구를 보여 드립니다' \
   && [ "$(printf '%s\n' "$l" | wc -l | tr -d ' ')" = 3 ] && [ "$(printf '%s\n' "$l" | head -1)" = "OpenCodex 는 나중에 터미널에서 이 한 줄로 깝니다(Node 18 이상 · 윈도우는 Ubuntu 창에서): $CMD" ] \
   && printf '%s' "$l" | grep -q '경고일 뿐이고 설치는 그대로 끝납니다' && printf '%s' "$l" | grep -q 'ocx start 를 치고 브라우저에서 http://localhost:10100 을 엽니다'; then
  ok "① texts: about 2 lines (repo address · «⑤ 코덱스(Codex CLI)와는 다른 도구») · student 1 line · later 3 lines (README line word for word)"
else no "① texts"; printf '%s\n---\n%s\n---\n%s\n' "$a" "$s" "$l"; fi
star() { # star <origin url or «none»> → the --star-line output for a git repo with that origin
  local R="$T/r-$RANDOM"; mkdir -p "$R"; git -C "$R" init -q 2>/dev/null
  [ "$1" = none ] || git -C "$R" remote add origin "$1"
  python3 -I -B "$PL" --star-line --repo "$R"
}
H1='도움이 되셨다면 GitHub 에서 별(Star)을 눌러 응원해 주세요:'; O1='  - OpenCodex(lidge-jun 님): https://github.com/lidge-jun/opencodex'
s1="$(star 'https://someone:not-a-real-secret@github.com/example-owner/mod-for-slack.git')"; s2="$(star 'git@github.com:example-owner/mod-for-slack.git')"
s3="$(star 'https://gitlab.example.com/x/mod-for-slack.git')"; s4="$(star none)"
if [ "$s1" = "$(printf '%s\n' "$H1" '  - mod for slack: https://github.com/example-owner/mod-for-slack' "$O1")" ] && ! printf '%s' "$s1" | grep -q 'not-a-real-secret' \
   && [ "$s2" = "$s1" ] && [ "$s3" = "$(printf '%s\n' "$H1" '  - mod for slack: 이 마법사를 받아 온 GitHub 저장소' "$O1")" ] && [ "$s4" = "$s3" ]; then
  ok "① --star-line: three lines · address = the clone's github.com remote (user:password dropped · ssh form same) · other host / no remote → plain line"
else no "① star"; printf '%s\n--\n%s\n--\n%s\n--\n%s\n' "$s1" "$s2" "$s3" "$s4"; fi

# ── ② install with stand-ins ────────────────────────────────────────────
H="$T/home dir"
mkhome() { rm -rf "$H"; mkdir -p "$H/stub"; }
stub_ocx() { # stub_ocx <dir> <how: ok|noflag>
  mkdir -p "$1"
  if [ "$2" = noflag ]; then
    printf '#!/bin/sh\n[ "$1" = version ] && { echo "opencodex 2.100.12-stub"; exit 0; }\nexit 9\n' > "$1/ocx"
  else
    printf '#!/bin/sh\n[ "$1" = --version ] && { echo "opencodex 2.100.12-stub"; exit 0; }\nexit 9\n' > "$1/ocx"
  fi
  chmod 755 "$1/ocx"
}
stub_npm() { # stub_npm <prefix printed by «npm prefix -g»> <install rc>
  cat > "$H/stub/npm" <<SH
#!/bin/sh
echo "\$*" >> "\$HOME/npm-calls.txt"
[ "\$1" = prefix ] && { echo "$1"; exit 0; }
if [ "\$1" = install ]; then
  [ "$2" = 0 ] || { echo "npm error code E404"; echo "npm error 404 stand-in failure"; exit $2; }
  mkdir -p "$1/bin"; printf '#!/bin/sh\n[ "\$1" = --version ] && { echo "opencodex 2.100.12-stub"; exit 0; }\nexit 9\n' > "$1/bin/ocx"; chmod 755 "$1/bin/ocx"
  echo "added 102 packages in 1s"; exit 0
fi
exit 0
SH
  chmod 755 "$H/stub/npm"
}
run() { OUT="$(env -i HOME="$H" PATH="$H/stub:$H/prefix/bin:/usr/bin:/bin" python3 -I -B "$OC" install 2>&1)"; RC=$?; }

mkhome; stub_ocx "$H/stub" ok; stub_npm "$H/prefix" 0; run
if [ $RC -eq 0 ] && printf '%s' "$OUT" | grep -qx 'OpenCodex: 이미 있어 그대로 둠(opencodex 2.100.12-stub)' && printf '%s' "$OUT" | grep -q '^OpenCodex 쓰기 시작: ① 새 터미널 창' \
   && [ ! -e "$H/npm-calls.txt" ]; then ok "② already there: rc 0 · «이미 있어 그대로 둠(<판>)» · next lines · npm never called"
else no "② already rc=$RC"; printf '%s\n' "$OUT"; fi

mkhome; run
if [ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q '^OpenCodex: 깔지 않음 — npm(Node)이 이 창에서 보이지 않습니다' && printf '%s' "$OUT" | grep -qF "$CMD"; then
  ok "② no npm: rc 3 · reason · the hand-install line"
else no "② no npm rc=$RC"; printf '%s\n' "$OUT"; fi

mkhome
OUT="$(env -i HOME="$H" PATH="/usr/bin:/bin" python3 -I -B -c 'import sys; sys.path.insert(0, sys.argv[1]); import opencodex as o
o.shutil.which = lambda n: "/mnt/c/Program Files/nodejs/npm" if n == "npm" else None
sys.exit(o.install())' "$SETUP_DIR/lib" 2>&1)"; RC=$?
if [ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q '윈도우 쪽 npm(/mnt/c/Program Files/nodejs/npm)이 잡혀 있습니다' && printf '%s' "$OUT" | grep -qF "$CMD"; then
  ok "② Windows npm from WSL (/mnt/c/…): rc 3 · «Ubuntu 안에 Node» · hand line"
else no "② /mnt rc=$RC"; printf '%s\n' "$OUT"; fi

mkhome; stub_npm "$T/outside-prefix" 0; run
if [ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q "홈 폴더 밖($T/outside-prefix)에 깔게 되어 있어 마법사가 대신 깔지 않습니다" \
   && ! grep -q '^install' "$H/npm-calls.txt" && [ ! -e "$T/outside-prefix" ]; then
  ok "② npm prefix outside the home folder: rc 3 · no «npm install» call · nothing written there"
else no "② outside rc=$RC"; printf '%s\n' "$OUT"; cat "$H/npm-calls.txt" 2>/dev/null; fi

mkhome; stub_npm "$H/prefix" 0; run
if [ $RC -eq 0 ] && [ "$(grep '^install' "$H/npm-calls.txt")" = 'install -g --allow-scripts=bun @bitkyc08/opencodex' ] \
   && printf '%s' "$OUT" | grep -qx "OpenCodex: 까는 중 — $CMD" && printf '%s' "$OUT" | grep -qx 'OpenCodex: 설치함(opencodex 2.100.12-stub)' \
   && printf '%s' "$OUT" | grep -q '^OpenCodex 쓰기 시작: ① 새 터미널 창(윈도우는 새 Ubuntu 창)에서 ocx start ② 브라우저에서 http://localhost:10100 열기' \
   && printf '%s' "$OUT" | grep -q '^OpenCodex 를 지우려면 npm uninstall -g @bitkyc08/opencodex (slackmod undo 로는 돌아가지 않습니다)'; then
  ok "② install: rc 0 · npm got exactly «install -g --allow-scripts=bun @bitkyc08/opencodex» · «설치함(<판>)» · start + remove lines"
else no "② install rc=$RC"; printf '%s\n' "$OUT"; cat "$H/npm-calls.txt" 2>/dev/null; fi

# 수강생 (걷기 표 4번): «install --student» = the same install, but «쓰는 법은 강의 1-9» instead of the «쓰기 시작» steps · a
# stray argument is refused (rc 2 · npm never called)
mkhome; stub_npm "$H/prefix" 0
OUT="$(env -i HOME="$H" PATH="$H/stub:$H/prefix/bin:/usr/bin:/bin" python3 -I -B "$OC" install --student 2>&1)"; RC=$?
if [ $RC -eq 0 ] && [ "$(grep '^install' "$H/npm-calls.txt")" = 'install -g --allow-scripts=bun @bitkyc08/opencodex' ] \
   && printf '%s' "$OUT" | grep -qx 'OpenCodex: 설치함(opencodex 2.100.12-stub)' \
   && printf '%s' "$OUT" | grep -qx 'OpenCodex 쓰는 법(ocx start · 브라우저 화면 · 로그인)은 강의 1-9 에서 합니다 — 지금은 깔아 두기만 했습니다.' \
   && ! printf '%s' "$OUT" | grep -q -e '쓰기 시작' -e 'ocx start ②'; then
  ok "② install --student: rc 0 · same npm call · «강의 1-9» line · no «쓰기 시작» steps"
else no "② --student rc=$RC"; printf '%s\n' "$OUT"; fi
mkhome; stub_npm "$H/prefix" 0
OUT="$(env -i HOME="$H" PATH="$H/stub:$H/prefix/bin:/usr/bin:/bin" python3 -I -B "$OC" install --studnet 2>&1)"; RC=$?
[ $RC -eq 2 ] && ! grep -q '^install' "$H/npm-calls.txt" 2>/dev/null && ok "② negative: «install --studnet» → rc 2 · npm not called" || no "② stray arg rc=$RC: $OUT"

mkhome; stub_npm "$H/prefix" 7; run
if [ $RC -eq 1 ] && printf '%s' "$OUT" | grep -qx 'OpenCodex: 설치 실패(끝 코드 7) — 마지막 줄:' && printf '%s' "$OUT" | grep -q 'npm error 404 stand-in failure' \
   && printf '%s' "$OUT" | grep -qF "$CMD" && ! printf '%s' "$OUT" | grep -q '쓰기 시작'; then
  ok "② npm fails: rc 1 · its last lines · the hand-install line · no «쓰기 시작»"
else no "② fail rc=$RC"; printf '%s\n' "$OUT"; fi

mkhome; stub_ocx "$H/stub" noflag; run
printf '%s' "$OUT" | grep -qx 'OpenCodex: 이미 있어 그대로 둠(opencodex 2.100.12-stub)' && ok "② «ocx --version» refused → «ocx version» is read" || { no "② version fallback"; printf '%s\n' "$OUT"; }
grep -n 'sudo' "$OC" | grep -v 'never calls sudo' | grep -q . && no "② opencodex.py mentions sudo outside the docstring" || ok "② opencodex.py never runs sudo (only the docstring says so)"

# ── ③ SKILL.md ──────────────────────────────────────────────────────────
order_ok() { # star lines are mentioned in 10번 before «맨 끝 줄 = 봇 켜는 법»
  awk '/^## 10\. 끝 말/{f=1} f && /^## 답 파일 모드/{f=0} f' "$1" | python3 -I -B -c 'import sys; t=sys.stdin.read(); a=t.find("--star-line"); b=t.find("맨 끝 줄 = 봇 켜는 법"); sys.exit(0 if 0 <= a < b else 1)'
}
if grep -q '^## 4-2\. OpenCodex' "$SK" && grep -q '«OpenCodex 도 설치할까요?» — \*\*설치(추천)\*\* / \*\*나중에\*\*' "$SK" \
   && grep -q '| 4-2 OpenCodex | 설치(추천) → «설치 단계에서 npm 으로 함께 깝니다 — 로그인과 AI 서비스 잇기는 설치 뒤 직접» · 나중에 → «깔지 않고 끝 화면에 직접 까는 한 줄을 보여 드립니다» |' "$SK" \
   && grep -q 'lecture-skips` 가 낸 줄을 \*\*글자 그대로\*\* 보여 줍니다.*이어서 `python3 -I "$SETUP/lib/opencodex.py" student` 가 낸 한 줄을 글자 그대로' "$SK" \
   && grep -qF '`| OpenCodex | 설치(강의에서 보여 줌 · 묻지 않음) | 적용 |`' "$SK" \
   && grep -qF '5. **OpenCodex**(4-2 에서 «설치»를 골랐거나 수강생일 때 · 4번이 끝 코드 0 일 때만) — `python3 -I "$SETUP/lib/opencodex.py" install; echo "끝 코드=$?"`' "$SK" \
   && grep -qF 'OpenCodex 는 깔지 않습니다(7번 5 건너뜀 — 끝 말에 `opencodex.py later` 세 줄)' "$SK" \
   && grep -qF '`python3 -I "$SETUP/lib/opencodex.py" later` 가 낸 세 줄을 글자 그대로' "$SK" \
   && grep -q '이름이 비슷한 OpenCodex 와는 다른 도구입니다. \*\*이 마법사는 코덱스를 설치하지 않습니다\*\*' "$SK" && order_ok "$SK"; then
  ok "③ SKILL.md: 4-2 question · answers word for word · 수강생 line + summary row · 7번 5 · 답 파일 모드 · 끝 말 later + star before the last line · ⑤ kept"
else no "③ SKILL.md wording"; fi
M="$T/SKILL-moved.md"
python3 -I -B -c 'import sys; t=open(sys.argv[1],encoding="utf-8").read()
assert t.count("--star-line") == 1 and t.count("맨 끝 줄 = 봇 켜는 법") == 1
t = t.replace("--star-line", "(별 줄)").replace("맨 끝 줄 = 봇 켜는 법", "맨 끝 줄 = 봇 켜는 법 · 그 뒤에 --star-line")
open(sys.argv[2], "w", encoding="utf-8").write(t)' "$SK" "$M"
order_ok "$M" && no "③ negative: star lines after the start line still pass the order check" || ok "③ negative pair: a copy with the star lines after «맨 끝 줄» fails the order check"
finish
