#!/usr/bin/env bash
# m6-slack-ids-fence.sh — the DRIVER side of «read the Slack IDs from the person's own browser»: slack-ids-driver.js in a real
# headless Chromium (Playwright from this machine's npx cache) against a fake Slack page served in memory (no network):
#   the address bar is the only source of team + channel · the member ID and the guest list come only from the panel the driver
#   opened · bait IDs outside it / in localStorage[localConfig_v2] / cookies are never returned · the page's storage, cookie,
#   clipboard and IndexedDB getters are touched 0 times · only an allowlist of page methods is used · one tab · «Copy member ID»
#   never clicked · the person's other window untouched · negative controls (a driver that reads the storage / the keyboard /
#   navigates IS caught). SKIP (said plainly in the last line) when no Playwright + Chromium runs here — never a faked pass.
#   bash setup/tests/m6-slack-ids-fence.sh        rc 0 = all PASS or SKIP (the last line says which)
#   PLAYWRIGHT_DIR=<…/node_modules/playwright> picks the Playwright copy.
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
T="$(mk_tmp m6-fence)"
trap 'rm -rf "$T"' EXIT
PWD_DIR="${PLAYWRIGHT_DIR:-}"
if [ -z "$PWD_DIR" ]; then
  for d in "$HOME"/.npm/_npx/*/node_modules/playwright; do [ -f "$d/package.json" ] && PWD_DIR="${PWD_DIR:+$PWD_DIR:}$d"; done
fi
if [ -z "$PWD_DIR" ] || ! command -v node >/dev/null 2>&1; then
  echo "m6-slack-ids-fence: SKIPPED — no Playwright copy / node here (set PLAYWRIGHT_DIR) · nothing was tested"
  exit 0
fi
node "$SETUP_TESTS_DIR/slack-ids-driver-test.js" "$PWD_DIR" > "$T/out" 2>&1; rc=$?
grep -E '^(PASS|FAIL|SKIP)' "$T/out"
if grep -q '^SKIP' "$T/out"; then
  echo "m6-slack-ids-fence: SKIPPED — $(grep '^SKIP' "$T/out" | head -1) · nothing was tested"
  exit 0
fi
if [ "$rc" = 0 ] && grep -q '^RESULT PASS' "$T/out"; then
  echo "m6-slack-ids-fence: all PASS ($(grep -c '^PASS' "$T/out"))"
  exit 0
fi
tail -5 "$T/out"
echo "m6-slack-ids-fence: FAIL (rc $rc · $(grep -c '^FAIL' "$T/out") failed)"
exit 1
