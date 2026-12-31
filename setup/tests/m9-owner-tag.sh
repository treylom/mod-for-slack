#!/usr/bin/env bash
# m9-owner-tag.sh — tags on answers (12-28): the bridge tags whoever asked (channel threads: the owner or a listed guest, and the owner
# wherever they wrote · the owner's DM) and shows a threaded answer in the channel / DM too · one switch = config «owner_tag» (default on).
#   ① config: owner_tag false → SLACK_OWNER_AUTO_TAG=0 in the bridge .env (and no tag in the harness) · true → the line is taken away ·
#      absent → the .env is not touched · a value that is not true/false is refused
#   ② the .env file itself: off, then on again — the token lines stay
#   ③ the shipped dist: owner-tag-test.mjs (no Slack, no node_modules) — BRIDGE_DIST = another dist folder to test
#   bash setup/tests/m9-owner-tag.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
P="$PORT_DIR"; [ -d "$P" ] || P="$REPO_ROOT/slackmod"
CFGPY="$P/lib/slackmod_config.py"
T="$(mk_tmp m9-tag)"; trap 'rm -rf "$T"' EXIT

out="$(python3 -I -B - "$CFGPY" <<'PY'
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('c', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
def cfg(**k):
    return dict({'schema': 1, 'slack': {'channel_id': 'CTESTCHAN01', 'owner_user_id': 'UTESTUSER01'},
                 'bots': [{'name': 'lead', 'work_dir': '/w/lead', 'slack_bot_user_id': 'UTESTBOT001', 'model': ''}],
                 'aliases': {'all': 'allbots', 'all_stop': 'allbots-stop'}, 'permission': 'skip',
                 'child': {'model': 'sonnet', 'effort': 'medium', 'min_disk_free_gb': 20, 'min_free_mem_pct': 15}}, **k)
def row(label, good, got): print(('PASS ' if good else 'FAIL ') + label + ('' if good else ' (got %s)' % (got,)))
def plan(c):
    p = m.plan(c, '/r', '/py', '/node', '/claude', '/bin/sh', '0' * 64)
    h = [json.loads(f['content']) for f in p['files'] if f['path'].endswith('/harness.json')][0]
    return p['env']['lead'], p['env_drop'].get('lead', []), 'owner' in h
K = 'SLACK_OWNER_AUTO_TAG'
e, d, h = plan(cfg()); row('①a owner_tag absent → .env key not written, not removed · harness tag on', K not in e and K not in d and h, (e, d, h))
e, d, h = plan(cfg(owner_tag=False)); row('①b owner_tag false → %s=0 · harness tag off' % K, e.get(K) == '0' and K not in d and not h, (e, d, h))
e, d, h = plan(cfg(owner_tag=True)); row('①c owner_tag true → the line is taken away (the bridge default is on)', K not in e and K in d and h, (e, d, h))
for v in ('no', 0, None): row('①d owner_tag %r is refused' % (v,), any('owner_tag' in x for x in m.problems(cfg(owner_tag=v))), m.problems(cfg(owner_tag=v)))
row('①e owner_tag true/false: no problem at all', m.problems(cfg(owner_tag=True)) == m.problems(cfg(owner_tag=False)) == [], m.problems(cfg(owner_tag=True)))
PY
)" || no "① config part stopped"
printf '%s\n' "$out"
printf '%s\n' "$out" | grep -q '^FAIL' && FAIL=1
[ "$(printf '%s\n' "$out" | grep -c '^PASS')" = 7 ] || no "① expected 7 PASS lines"

ENVF="$T/.env"; printf 'SLACK_BOT_TOKEN=aaa\nSLACK_APP_TOKEN=bbb\n#SLACK_OWNER_AUTO_TAG=1\n' > "$ENVF"; chmod 600 "$ENVF"
python3 -I -B "$CFGPY" env-upsert --file "$ENVF" --set SLACK_OWNER_AUTO_TAG=0 > /dev/null
[ "$(grep -c '^SLACK_OWNER_AUTO_TAG=0$' "$ENVF")" = 1 ] && ok "② off: one SLACK_OWNER_AUTO_TAG=0 line" || no "② off: $(grep -n OWNER "$ENVF")"
python3 -I -B "$CFGPY" env-upsert --file "$ENVF" --drop SLACK_OWNER_AUTO_TAG > /dev/null
! grep -q 'SLACK_OWNER_AUTO_TAG' "$ENVF" && grep -q '^SLACK_BOT_TOKEN=aaa$' "$ENVF" && grep -q '^SLACK_APP_TOKEN=bbb$' "$ENVF" && ok "② on again: the line is gone · token lines kept" || no "② on again"

command -v node >/dev/null 2>&1 || { echo "SKIP ③ node 없음"; exit $FAIL; }
DIST="${BRIDGE_DIST:-$P/app/channel-server/dist}"
[ -d "$DIST" ] || DIST="$REPO_ROOT/slackmod/app/channel-server/dist"
[ -d "$DIST" ] || { echo "SKIP ③ 지은 Slack 연결 프로그램(dist)이 여기 없음"; exit $FAIL; }
BRIDGE_DIST="$DIST" node --test --test-reporter=tap "$SETUP_TESTS_DIR/owner-tag-test.mjs" > "$T/tap.txt" 2>&1; rc=$?
sed -n -e 's/^ok [0-9]* - /PASS ③ /p' -e 's/^not ok [0-9]* - /FAIL ③ /p' "$T/tap.txt"
[ $rc -eq 0 ] && [ "$(grep -c '^ok ' "$T/tap.txt")" -ge 16 ] || { no "③ dist tests rc=$rc"; }
exit $FAIL
