#!/usr/bin/env bash
# m6-projects-lecture.sh — projects.py lists the lecture kit's folders under --home (12-02 Windows test: the practice vault in
# home did not show as a pairing candidate). Fake homes (a space in the name) · /tmp only:
#   A practice start + complete + old sample · B old sample only · C nothing · D start + complete, no old sample ·
#   E the start folder is a link (not listed) · F root = home and the start folder is also a git folder (one row, both whys)
#   --check: ~ · missing · bare name · $HOME · a file · home itself · a Windows path · empty · a link · note-folder counts
#   bash setup/tests/m6-projects-lecture.sh        rc 0 = all PASS
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
PJ="$HERE/lib/projects.py"
T="$(mktemp -d "${TMPDIR:-/tmp}/m6-proj.XXXXXX")"
trap 'rm -rf "$T"' EXIT
P=0; F=0
ok() { P=$((P + 1)); echo "PASS $1"; }
no() { F=$((F + 1)); echo "FAIL $1"; }
# order «name:lecture» of the candidates (lecture «-» when the field is absent)
rows() { python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(" ".join(c["name"]+":"+c.get("lecture","-") for c in d["candidates"]))' "$1"; }
mkhome() { local h="$T/$1"; mkdir -p "$h/work/app/.git" "$h/work/notes"; : > "$h/work/notes/CLAUDE.md"; printf '%s' "$h"; }
run() { python3 -I "$PJ" --root "$1/work" --depth 2 --home "$1" > "$T/out.json" 2> "$T/err"; RC=$?; }

H="$(mkhome 'home A both')"; mkdir -p "$H/practice-vault-start" "$H/practice-vault-complete" "$H/lecture-sample-vault"
run "$H"; got="$(rows "$T/out.json")"
want="practice-vault-start:start app:- notes:- practice-vault-complete:complete lecture-sample-vault:sample"
[ $RC -eq 0 ] && [ "$got" = "$want" ] && ok "A start + complete + old sample: start first · regular · complete · old sample last ($got)" || no "A rc=$RC got=$got"
python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); c=[x for x in d["candidates"] if x.get("lecture")]; sys.exit(0 if [x["why"] for x in c]==[["lecture_start"],["lecture_complete"],["lecture_sample"]] else 1)' "$T/out.json" \
  && ok "A why words: lecture_start · lecture_complete · lecture_sample" || no "A why words"

H="$(mkhome 'home B sample')"; mkdir -p "$H/lecture-sample-vault"
run "$H"; got="$(rows "$T/out.json")"
[ $RC -eq 0 ] && [ "$got" = "lecture-sample-vault:sample app:- notes:-" ] && ok "B old sample only: it goes first ($got)" || no "B rc=$RC got=$got"

H="$(mkhome 'home C none')"
run "$H"; got="$(rows "$T/out.json")"
[ $RC -eq 0 ] && [ "$got" = "app:- notes:-" ] && ok "C nothing from the kit: regular candidates only, no lecture field ($got)" || no "C rc=$RC got=$got"

H="$(mkhome 'home D practice')"; mkdir -p "$H/practice-vault-start" "$H/practice-vault-complete"
run "$H"; got="$(rows "$T/out.json")"
[ $RC -eq 0 ] && [ "$got" = "practice-vault-start:start app:- notes:- practice-vault-complete:complete" ] && ok "D start + complete, no old sample ($got)" || no "D rc=$RC got=$got"

H="$(mkhome 'home E link')"; mkdir -p "$T/elsewhere start"; ln -s "$T/elsewhere start" "$H/practice-vault-start"
run "$H"; got="$(rows "$T/out.json")"
[ $RC -eq 0 ] && [ "$got" = "app:- notes:-" ] && ! grep -q elsewhere "$T/out.json" && ok "E the start folder is a link → not listed ($got)" || no "E rc=$RC got=$got"

H="$(mkhome 'home F root')"; mkdir -p "$H/practice-vault-start/.git"
python3 -I "$PJ" --root "$H" --depth 2 --home "$H" > "$T/out.json" 2> "$T/err"; RC=$?
got="$(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print([(c["name"], c["why"]) for c in d["candidates"]][:1], len([c for c in d["candidates"] if c["name"]=="practice-vault-start"]))' "$T/out.json")"
[ $RC -eq 0 ] && [ "$got" = "[('practice-vault-start', ['git', 'lecture_start'])] 1" ] && ok "F root = home · start is also a git folder → one row, first, why git + lecture_start" || no "F rc=$RC got=$got"

H="$T/home G nohome"; mkdir -p "$H/work/app/.git" "$H/practice-vault-start"
python3 -I "$PJ" --root "$H/work" --depth 2 > "$T/out.json" 2> "$T/err"; RC=$?; got="$(rows "$T/out.json")"
[ $RC -eq 0 ] && [ "$got" = "app:-" ] && ok "G no --home → no lecture folders (the old call shape)" || no "G rc=$RC got=$got"

# ── --check: the path the person typed (재경님 12-02 16:20 «타이핑 하라고») ──
H="$T/home K check"; mkdir -p "$H/practice-vault-start/notes" "$H/code app/src" "$H/vault/.obsidian"
for i in $(seq 1 23); do : > "$H/practice-vault-start/notes/n$i.md"; done
: > "$H/code app/README.md"; : > "$H/vault/a.md"; : > "$H/a file.txt"; mkdir -p "$H/practice-vault-start/.hidden"; : > "$H/practice-vault-start/.hidden/x.md"
chk() { OUT="$(python3 -I "$PJ" --check "$1" --home "$H" 2>"$T/err")"; RC=$?; }
# jf key… → the JSON values of those keys, «|»-joined (path → its last folder name only)
jf() { printf '%s' "$OUT" | python3 -I -c 'import json,os,sys; d=json.loads(sys.stdin.read()); print("|".join(os.path.basename(d[k]) if k in ("path","typed") else json.dumps(d.get(k), ensure_ascii=False) for k in sys.argv[1:]))' "$@"; }
chk '~/practice-vault-start'
[ $RC -eq 0 ] && [ "$(jf path typed notes note_folder obsidian lecture link)" = 'practice-vault-start|practice-vault-start|23|true|false|"start"|false' ] \
  && ok "check ~/practice-vault-start → that home folder · 23 notes (hidden folder not counted) · note folder · lecture start" || no "check tilde rc=$RC out=$OUT"
printf '%s' "$OUT" | grep -q '"path": "[^"]*/home K check/practice-vault-start"' && ok "check: «~» means --home" || no "check tilde home: $OUT"
chk '  "~/no-such-vault" '
[ $RC -eq 3 ] && [ "$(printf '%s\n' "$OUT" | wc -l | tr -d ' ')" = 1 ] && printf '%s' "$OUT" | grep -q '^그 폴더가 없습니다 — 철자를 다시 보거나 터미널에서 `ls ~` 로 이름을 확인하세요: .*/home K check/no-such-vault$' \
  && ok "check missing (quotes · spaces around) → rc 3 · one line «그 폴더가 없습니다 … ls ~ …: <path>»" || no "check missing rc=$RC out=$OUT"
chk 'code app'
[ $RC -eq 0 ] && [ "$(jf path notes note_folder)" = 'code app|1|false' ] && ok "check bare name with a space → under home · 1 note · not a note folder" || no "check bare rc=$RC out=$OUT"
chk '$HOME/vault'
[ $RC -eq 0 ] && [ "$(jf obsidian notes note_folder)" = 'true|1|true' ] && ok "check \$HOME/vault → .obsidian inside → note folder (1 note)" || no "check obsidian rc=$RC out=$OUT"
chk '~/a file.txt'
[ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q '^폴더가 아니라 파일입니다' && ok "check a file → rc 3 «폴더가 아니라 파일입니다»" || no "check file rc=$RC out=$OUT"
chk '~'
[ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q '^홈 폴더나 맨 위 폴더 전체는 이을 수 없습니다' && ok "check ~ (home itself) → rc 3" || no "check home rc=$RC out=$OUT"
chk 'C:\Users\me\My Notes'
[ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q ': /mnt/c/Users/me/My Notes$' && ok "check Windows path → read as /mnt/c/Users/me/My Notes (missing here → rc 3)" || no "check windows rc=$RC out=$OUT"
chk ''
[ $RC -eq 3 ] && printf '%s' "$OUT" | grep -q '^경로가 비었습니다' && ok "check empty → rc 3 «경로가 비었습니다»" || no "check empty rc=$RC out=$OUT"
mkdir -p "$T/real target"; ln -s "$T/real target" "$H/linked"
chk '~/linked'
[ $RC -eq 0 ] && [ "$(jf link path)" = 'true|real target' ] && ok "check a link → the real folder · link true" || no "check link rc=$RC out=$OUT"
# the wizard's two wordings for «위키로 잇기» (wiki «없음» / another wiki) and «작업 폴더로 잇기» first
SK="$HERE/skills/mods-setup/SKILL.md"
grep -q '| ⑪ 노트 폴더 | 작업 폴더로 잇기 → ' "$SK" && grep -q '(③ 위키가 «없음»이었으면) «위키(노트 앱 폴더)는 강의 km 설치 때 연결합니다' "$SK" && grep -q '(③ 위키가 다른 폴더면) «위키를 <지금 위키 폴더 이름> 에서 이 폴더로 바꿉니다»' "$SK" \
  && ok "SKILL.md ⑪ note folder: work folder first · «위키로 잇기» worded for wiki «없음» and for another wiki" || no "SKILL.md ⑪ note-folder table row"
echo "m6-projects-lecture: PASS $P · FAIL $F"
[ "$F" -eq 0 ]
