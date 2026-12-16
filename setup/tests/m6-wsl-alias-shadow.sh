#!/usr/bin/env bash
# m6-wsl-alias-shadow.sh — WSL: a same-name alias already in ~/.bashrc (made by hand, e.g. «alias lead=…») no longer stops the kit
# install at «5) 켜기 이름» (주인 12-12 강의 «설치하고 나니까 자동으로 lead alias 안 만들어 주잖아» · «윈도우에서는 그냥 만들게»).
# Before: rc-merge refused (rc 1) → install.sh stopped with rc 1 and wrote NO mod-for-slack block, so lead never came from the kit.
#   ① rc-merge unit: conflict without --shadow-ok → rc 1 · out file not written (macOS · Linux: as before)
#   ② rc-merge --shadow-ok: rc 0 · the hand alias kept · the block placed LAST · one stderr line naming «lead» · no value printed
#   ③ --shadow-ok with the block earlier and the hand alias after it → the block moves to the end (one block only)
#   ④ --shadow-ok twice → «same» (a second install = 바뀜 0)
#   ⑤ install.sh as WSL (stand-in uname Linux + MODS_SETUP_PROC_VERSION) with «alias lead=…» in ~/.bashrc → rc 0 · «주의» line ·
#      a fresh interactive bash resolves «lead» to «slackmod open lead» · a second run: rc 0 and the rc file byte-identical
#   ⑥ install.sh on this Mac (Darwin, not WSL) with the same file → rc 1 and the rc file unchanged (Mac behaviour kept)
#   bash setup/tests/m6-wsl-alias-shadow.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
T="$(mk_tmp m6-was)"; trap 'rm -rf "$T"' EXIT
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"
CFG="$P/lib/slackmod_config.py"
BEGIN_MARK="$(python3 -I -B -c 'import sys; sys.path.insert(0, sys.argv[1]); import slackmod_config as c; print(c.RC_BEGIN)' "$P/lib")"
END_MARK="$(python3 -I -B -c 'import sys; sys.path.insert(0, sys.argv[1]); import slackmod_config as c; print(c.RC_END)' "$P/lib")"
BLOCK="$T/block"; printf '%s\nalias lead='"'"'slackmod open lead'"'"'\nalias lead-stop='"'"'slackmod stop lead'"'"'\n%s\n' "$BEGIN_MARK" "$END_MARK" > "$BLOCK"

# ① no flag → refuse
printf '# my settings\nalias lead='"'"'echo hand-made'"'"'\n' > "$T/rc1"
python3 -I -B "$CFG" rc-merge --rc "$T/rc1" --block "$BLOCK" --out "$T/out1" --alias lead --alias lead-stop > "$T/o1" 2> "$T/e1"; r=$?
[ $r -eq 1 ] && [ ! -e "$T/out1" ] && grep -q 'already defined' "$T/e1" && ok "① no --shadow-ok: rc 1 · nothing written (as before)" || no "① rc=$r out=$([ -e "$T/out1" ] && echo yes || echo no)"

# ② flag → block last · hand alias kept · stderr names lead
python3 -I -B "$CFG" rc-merge --rc "$T/rc1" --block "$BLOCK" --out "$T/out2" --alias lead --alias lead-stop --shadow-ok > "$T/o2" 2> "$T/e2"; r=$?
last_lead="$(grep -n "^alias lead=" "$T/out2" | tail -1 | cut -d: -f2-)"
if [ $r -eq 0 ] && [ "$(cat "$T/o2")" = changed ] && grep -q "echo hand-made" "$T/out2" && [ "$(tail -1 "$T/out2")" = "$END_MARK" ] \
   && [ "$last_lead" = "alias lead='slackmod open lead'" ] && [ "$(grep -c 'alias «lead»' "$T/e2")" = 1 ] && ! grep -q 'lead-stop' "$T/e2"; then
  ok "② --shadow-ok: rc 0 · hand alias kept · block last (its lead wins) · one stderr line for «lead» only"
else no "② rc=$r o=$(cat "$T/o2") last=$last_lead"; cat "$T/e2"; fi
grep -q 'hand-made' "$T/e2" && no "② the hand alias value was printed" || ok "② the hand alias value never printed"

# ③ block earlier, hand alias after → block moves to the end · one block
{ printf '# top\n'; cat "$BLOCK"; printf 'alias lead='"'"'echo later'"'"'\n'; } > "$T/rc3"
python3 -I -B "$CFG" rc-merge --rc "$T/rc3" --block "$BLOCK" --out "$T/out3" --alias lead --alias lead-stop --shadow-ok > /dev/null 2>&1; r=$?
[ $r -eq 0 ] && [ "$(grep -c "^$BEGIN_MARK\$" "$T/out3")" = 1 ] && [ "$(tail -1 "$T/out3")" = "$END_MARK" ] \
  && [ "$(grep "^alias lead=" "$T/out3" | tail -1)" = "alias lead='slackmod open lead'" ] \
  && ok "③ block before a later hand alias → moved to the end · still one block" || { no "③ rc=$r"; cat "$T/out3"; }

# ④ twice → same
python3 -I -B "$CFG" rc-merge --rc "$T/out2" --block "$BLOCK" --out "$T/out4" --alias lead --alias lead-stop --shadow-ok > "$T/o4" 2>/dev/null; r=$?
[ $r -eq 0 ] && [ "$(cat "$T/o4")" = same ] && cmp -s "$T/out2" "$T/out4" && ok "④ second --shadow-ok merge = same (바뀜 0)" || no "④ rc=$r o=$(cat "$T/o4")"

# ⑤ install.sh as WSL
B="$T/bundle"; make_bundle "$B" "$P"
H="$T/home"; mkdir -p "$H"; H="$(cd "$H" && pwd -P)"
env SHELL=/bin/bash HOME="$H" "$BASHX" "$B/install.sh" --no-npm > "$T/k1.log" 2>&1
fill_config "$H"
BOT="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["bots"][0]["name"])' "$H/.slackmod/config.json")"
cp "$H/.bashrc" "$T/bashrc.kit" 2>/dev/null || : > "$T/bashrc.kit"
printf '# my settings\nalias %s='"'"'echo hand-made'"'"'\n' "$BOT" > "$H/.bashrc"
cp "$H/.bashrc" "$T/bashrc.hand"
FAKE="$T/fakebin"; mkdir -p "$FAKE"; printf '#!/bin/sh\necho Linux\n' > "$FAKE/uname"; chmod 755 "$FAKE/uname"
printf 'Linux version 5.15.167.4-microsoft-standard-WSL2 (gcc) #1 SMP\n' > "$T/proc-wsl"
WSLRUN() { env PATH="$FAKE:$PATH" MODS_SETUP_PROC_VERSION="$T/proc-wsl" SHELL=/bin/bash HOME="$H" "$BASHX" "$B/install.sh" --no-npm 2>&1; }
out="$(WSLRUN)"; r=$?
res="$(env -i HOME="$H" PATH=/usr/bin:/bin TERM=dumb /bin/bash -ic "alias $BOT" 2>/dev/null | tail -1)"
if [ $r -eq 0 ] && printf '%s' "$out" | grep -q 'WSL 1' && printf '%s' "$out" | grep -q "주의    rc-merge: alias «${BOT}»" \
   && [ "$res" = "alias $BOT='slackmod open $BOT'" ] && grep -q 'echo hand-made' "$H/.bashrc"; then
  ok "⑤ WSL install with a hand-made «alias ${BOT}=»: rc 0 · «주의» line · a new bash runs «slackmod open ${BOT}» · hand line kept"
else no "⑤ rc=$r res=$res"; printf '%s\n' "$out" | grep -E 'WSL|주의|rc-merge|켜기' | head -6; fi
cp "$H/.bashrc" "$T/bashrc.after1"
out2="$(WSLRUN)"; r2=$?
[ $r2 -eq 0 ] && cmp -s "$H/.bashrc" "$T/bashrc.after1" && ok "⑤ second WSL run: rc 0 · ~/.bashrc byte-identical" || no "⑤ second run rc=$r2 same=$(cmp -s "$H/.bashrc" "$T/bashrc.after1" && echo yes || echo no)"

# ⑥ same file on this Mac (not WSL) → refuse as before, file unchanged
if [ "$(uname -s)" = Darwin ]; then
  cp "$T/bashrc.hand" "$H/.bashrc"
  out3="$(env SHELL=/bin/bash HOME="$H" "$BASHX" "$B/install.sh" --no-npm 2>&1)"; r3=$?
  [ $r3 -eq 1 ] && cmp -s "$H/.bashrc" "$T/bashrc.hand" && printf '%s' "$out3" | grep -q 'already defined' \
    && ok "⑥ macOS (not WSL): rc 1 · ~/.bashrc unchanged · the old refusal line (Mac behaviour kept)" || no "⑥ rc=$r3"
else ok "⑥ skipped (not macOS — the not-WSL refusal is ① at the unit level)"; fi
finish
