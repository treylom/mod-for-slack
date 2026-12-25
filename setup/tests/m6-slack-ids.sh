#!/usr/bin/env bash
# m6-slack-ids.sh — the wizard's «read the Slack IDs from the person's own browser» step, WRAPPER side (slack-ids.py) with the
# stand-in «aside» (fake-aside.py · canned driver results · no browser · no network):
#   a success · b sign-in · c nobody opened a channel in time · d «not this channel» (--not) · e two IDs / bad ID shape in the
#   profile · f guests (2 rows · 1 row · owner left out · bad rows) · g profile not found · h bait (secret-shaped names · forged
#   fields · malformed IDs · token words never printed) · i runner / usage.
# What the stand-in cannot show (the real driver reading a page: the address bar, the opened panel, never the storage) is in
# m6-slack-ids-fence.sh.
#   bash setup/tests/m6-slack-ids.sh        rc 0 = all PASS
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/lib.sh"
T="$(mk_tmp m6-ids)"
trap 'rm -rf "$T"' EXIT
IDS="$SETUP_DIR/lib/slack-ids.py"
HERE_T="$SETUP_TESTS_DIR"
mkdir -p "$T/bin"
printf '#!/bin/sh\nexec python3 -I %s "$@"\n' "$HERE_T/fake-aside.py" > "$T/bin/aside"; chmod 755 "$T/bin/aside"
XB="xo""xb-"; XA="xa""pp-"; SK="s""k-"   # split: the trace scan must not see a token shape
BAIT_RE='BAIT|xox[a-z]-|xapp-|sk-|example\.com|sessionDir|account:|localConfig'
HEX="$(printf 'ab12%.0s' 1 2 3 4 5 6 7 8)"   # 32 hex characters (built, not written out)
sc() { printf '%s\n' "$2" > "$T/sc-$1.json"; }
# wr <scenario> <args…> → OUT · RC  (stand-in aside · fresh call log)
wr() { local s="$1"; shift; : > "$T/calls.log"
  OUT="$(SLACKMOD_ASIDE="$T/bin/aside" FAKE_ASIDE_SCENARIO="$T/sc-$s.json" FAKE_ASIDE_LOG="$T/calls.log" python3 -I "$IDS" "$@" 2>&1)"; RC=$?; }
calls() { tr '\n' '|' < "$T/calls.log" | sed 's/|$//'; }
clean_out() { if printf '%s' "$OUT" | grep -Eiq "$BAIT_RE"; then no "$1: output repeats browser text: $(printf '%s' "$OUT" | grep -Ei "$BAIT_RE" | head -1)"; else ok "$1: output has no browser text / token words"; fi; }
line1() { printf '%s\n' "$OUT" | head -1; }
nth() { printf '%s\n' "$OUT" | sed -n "${1}p"; }

TT=T0AB12CD34; CC=CXAB12CD34; UU=UXAB12CD34
LC="{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$CC\",\"channel_name\":\"general\"}"
PR="{\"state\":\"ok\",\"user\":\"$UU\",\"user_name\":\"Hong Gil-dong\"}"

# a. success
sc a "{\"lookChannel\":[$LC],\"readProfile\":[$PR]}"
wr a ids --wait 5
[ "$RC" = 0 ] && [ "$(line1)" = "SLACKMOD_IDS state=ok team=$TT channel=$CC user=$UU channel_name=\"general\" user_name=\"Hong Gil-dong\"" ] && ok "a success: rc 0 · one fixed line with all fields" || no "a success: rc $RC · $(line1)"
[ "$(printf '%s\n' "$OUT" | wc -l | tr -d ' ')" = 2 ] && printf '%s' "$(nth 2)" | grep -q '읽었습니다' && ok "a success: exactly two lines (the fixed line · one Korean line)" || no "a success lines: $OUT"
case "$(calls)" in 'define-ids o={}|lookChannel {waitMs: '*'}|readProfile|exit') ok "a success: calls = define · lookChannel · readProfile · exit (one session)" ;; *) no "a calls: $(calls)" ;; esac
clean_out "a success"

# b. signed out
sc b '{"lookChannel":[{"state":"login","reason":"sign-in"}]}'
wr b ids --wait 5
[ "$RC" = 10 ] && [ "$(line1)" = "SLACKMOD_IDS state=login reason=sign-in" ] && ! calls | grep -q readProfile && ok "b signed out: rc 10 · stops after the look · no profile step" || no "b login: rc $RC · $OUT · $(calls)"

# c. no channel opened in time
sc c '{"lookChannel":[{"state":"waiting","reason":"client"}]}'
t0=$(date +%s); wr c ids --wait 3; t1=$(date +%s)
n=$(grep -c '^lookChannel' "$T/calls.log")
[ "$RC" = 11 ] && [ "$(line1)" = "SLACKMOD_IDS state=waiting reason=client" ] && [ $((t1 - t0)) -ge 3 ] && [ $((t1 - t0)) -le 12 ] && [ "$n" -le 6 ] && ! calls | grep -q readProfile \
  && ok "c nothing opened in --wait 3: rc 11 · waited $((t1 - t0)) s · $n look statements (no spinning) · no profile step" || no "c waiting: rc $RC · $OUT · $((t1 - t0)) s · $n"
wr c ids --wait 0
[ "$RC" = 11 ] && [ "$(grep -c '^lookChannel' "$T/calls.log")" = 1 ] && grep -q '^lookChannel {waitMs: 0}$' "$T/calls.log" && ok "c --wait 0: one look statement with waitMs 0 · rc 11" || no "c wait0: rc $RC · $(calls)"

# d. «not this channel»: --not C1 → the address bar changes to C2 later → C2 is returned
C2=CXZZ99YY88
sc d "{\"lookChannel\":[{\"state\":\"waiting\",\"reason\":\"same-channel\"},{\"state\":\"waiting\",\"reason\":\"same-channel\"},{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$C2\",\"channel_name\":\"project\"}],\"readProfile\":[$PR]}"
wr d ids --not "$CC" --wait 30
[ "$RC" = 0 ] && printf '%s' "$(line1)" | grep -q "channel=$C2 " && ! printf '%s' "$OUT" | grep -q "channel=$CC" && grep -q "^define-ids o={\"notChannel\": \"$CC\"}$" "$T/calls.log" && ok "d --not C1: the driver is told «not C1» · the later C2 is returned · rc 0" || no "d not: rc $RC · $OUT · $(calls)"
sc d2 "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$CC\",\"channel_name\":\"general\"}],\"readProfile\":[$PR]}"
wr d2 ids --not "$CC" --wait 3
[ "$RC" = 11 ] && ! calls | grep -q readProfile && ! printf '%s' "$OUT" | grep -q "channel=$CC" && ok "d the driver answers C1 although told «not C1»: not accepted (rc 11 · no profile step)" || no "d2: rc $RC · $OUT · $(calls)"

# e. profile: two IDs / bad shapes → never ok, never guessed
sc e1 "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"partial\",\"reason\":\"ambiguous-user\"}]}"
wr e1 ids
[ "$RC" = 3 ] && [ "$(line1)" = "SLACKMOD_IDS state=partial team=$TT channel=$CC channel_name=\"general\" reason=ambiguous-user" ] && ok "e two IDs in the profile panel (driver says ambiguous-user): rc 3 · channel kept · no user=" || no "e1: rc $RC · $OUT"
sc e2 "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"ok\",\"user\":[\"UXAAAAAAAA1\",\"UXBBBBBBBB1\"],\"user_name\":\"x\"}]}"
wr e2 ids
[ "$RC" = 3 ] && ! printf '%s' "$OUT" | grep -q 'user=' && printf '%s' "$(line1)" | grep -q 'reason=no-user' && ok "e a driver result that carries a LIST of IDs as «user»: dropped (rc 3 · no guessing)" || no "e2: rc $RC · $OUT"
for bad in '"u0ab12cd34"' '"U1"' '"CXAB12CD34"' '"UXAB12CD34; rm -rf ~"' '123' 'null' '"U0AB 12CD34"'; do
  sc e3 "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"ok\",\"user\":$bad,\"user_name\":\"x\"}]}"
  wr e3 ids
  [ "$RC" = 3 ] && ! printf '%s' "$OUT" | grep -q 'user=' && ok "e user shaped «$(printf '%s' "$bad" | cut -c1-20)»: dropped → rc 3" || no "e3 $bad: rc $RC · $OUT"
done

# f. guests
G2="{\"state\":\"ok\",\"guests\":[{\"id\":\"UXGUEST001\",\"name\":\"Kim Min\"},{\"id\":\"UXGUEST002\",\"name\":\"Lee Seo\"}],\"skipped\":0}"
sc f2 "{\"lookChannel\":[$LC],\"readMembers\":[$G2]}"
wr f2 guests --wait 5
[ "$RC" = 0 ] && [ "$(nth 1)" = "SLACKMOD_GUESTS state=ok n=2" ] && [ "$(nth 2)" = 'GUEST id=UXGUEST001 name="Kim Min"' ] && [ "$(nth 3)" = 'GUEST id=UXGUEST002 name="Lee Seo"' ] && ok "f guests, 2 rows: rc 0 · n=2 · one GUEST line each" || no "f2: rc $RC · $OUT"
case "$(calls)" in 'define-ids o={}|lookChannel {waitMs: '*'}|readMembers|exit') ok "f guests: calls = define · lookChannel · readMembers · exit" ;; *) no "f calls: $(calls)" ;; esac
sc f1 "{\"lookChannel\":[$LC],\"readMembers\":[{\"state\":\"ok\",\"guests\":[{\"id\":\"UXGUEST001\",\"name\":\"Kim Min\"}],\"skipped\":0}]}"
wr f1 guests
[ "$RC" = 0 ] && [ "$(nth 1)" = "SLACKMOD_GUESTS state=ok n=1" ] && [ "$(nth 2)" = 'GUEST id=UXGUEST001 name="Kim Min"' ] && ok "f guests, 1 row: rc 0 · n=1" || no "f1: rc $RC · $OUT"
wr f2 guests --owner UXGUEST001 --channel "$CC"
[ "$RC" = 0 ] && [ "$(nth 1)" = "SLACKMOD_GUESTS state=ok n=1" ] && ! printf '%s' "$OUT" | grep -q 'UXGUEST001' && grep -q "^define-ids o={\"onlyChannel\": \"$CC\"}$" "$T/calls.log" && ok "f --owner leaves the owner out · --channel is passed to the driver" || no "f owner: rc $RC · $OUT · $(calls)"
sc f3 "{\"lookChannel\":[$LC],\"readMembers\":[{\"state\":\"ok\",\"guests\":[{\"id\":\"UXGUEST001\",\"name\":\"A\"},{\"id\":\"UXGUEST001\",\"name\":\"A again\"},{\"id\":\"bad id\",\"name\":\"B\"},{\"id\":\"CXCHANNEL01\",\"name\":\"C\"},\"junk\",{\"id\":\"UXGUEST003\"}],\"skipped\":1}]}"
wr f3 guests
[ "$RC" = 3 ] && [ "$(nth 1)" = "SLACKMOD_GUESTS state=partial n=2 reason=rows-skipped" ] && [ "$(nth 2)" = 'GUEST id=UXGUEST001 name="A"' ] && [ "$(nth 3)" = 'GUEST id=UXGUEST003' ] && ok "f rows with bad IDs / duplicates / skipped rows: kept the 2 good ones once · rc 3 · partial" || no "f3: rc $RC · $OUT"
sc f4 "{\"lookChannel\":[$LC],\"readMembers\":[{\"state\":\"fallback\",\"reason\":\"no-members-button\"}]}"
wr f4 guests
[ "$RC" = 12 ] && [ "$(nth 1)" = "SLACKMOD_GUESTS state=fallback n=0 reason=no-members-button" ] && ok "f list not opened: rc 12 · n=0" || no "f4: rc $RC · $OUT"
sc f5 '{"lookChannel":[{"state":"login","reason":"sign-in"}]}'
wr f5 guests
[ "$RC" = 10 ] && [ "$(nth 1)" = "SLACKMOD_GUESTS state=login n=0 reason=sign-in" ] && ok "f guests signed out: rc 10" || no "f5: rc $RC · $OUT"
sc f6 "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$CC\"}]}"
wr f6 guests --channel "$C2" --wait 2
[ "$RC" = 11 ] && ! calls | grep -q readMembers && ok "f the driver shows another channel than --channel: not accepted (rc 11 · member list not opened)" || no "f6: rc $RC · $OUT · $(calls)"
clean_out "f guests"

# g. channel read, profile not found
sc g "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"partial\",\"reason\":\"no-profile-button\"}]}"
wr g ids
[ "$RC" = 3 ] && [ "$(line1)" = "SLACKMOD_IDS state=partial team=$TT channel=$CC channel_name=\"general\" reason=no-profile-button" ] && printf '%s' "$(nth 2)" | grep -q '직접 붙여 넣어' && ok "g profile not found: rc 3 · channel kept · «paste it yourself» line" || no "g: rc $RC · $OUT"

# h. bait
sc h1 "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$CC\",\"channel_name\":\"${XB}1234567890-abcdefghij\"}],\"readProfile\":[{\"state\":\"ok\",\"user\":\"$UU\",\"user_name\":\"${SK}proj-abcdefghijklmnop\"}]}"
wr h1 ids
[ "$RC" = 0 ] && [ "$(line1)" = "SLACKMOD_IDS state=ok team=$TT channel=$CC user=$UU channel_name=\"(이름 숨김)\" user_name=\"(이름 숨김)\"" ] && ok "h secret-shaped names (xoxb- · sk-): «(이름 숨김)»" || no "h1: rc $RC · $OUT"
clean_out "h1"
for nm in "${XA}1-A2B3C4D5E6" "$HEX" "QUJDREVGR0hJSktMTU5PUFFSU1RVVldY" "Bearer ${XB}000-111"; do
  sc h2 "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"ok\",\"user\":\"$UU\",\"user_name\":\"$nm\"}]}"
  wr h2 ids
  [ "$RC" = 0 ] && printf '%s' "$(line1)" | grep -q 'user_name="(이름 숨김)"' && ! printf '%s' "$OUT" | grep -q "$nm" && ok "h name «$(printf '%s' "$nm" | cut -c1-8)…» (token / hex / base64 shape): hidden" || no "h2 $nm: rc $RC · $OUT"
done
sc h3 "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"ok\",\"user\":\"$UU\",\"user_name\":\"Mallory user=UEVIL000001 state=ok reason=x\"}]}"
wr h3 ids
[ "$RC" = 0 ] && [ "$(printf '%s' "$(line1)" | grep -o ' user=' | wc -l | tr -d ' ')" = 1 ] && [ "$(printf '%s' "$(line1)" | grep -o 'state=' | wc -l | tr -d ' ')" = 1 ] && ! printf '%s' "$OUT" | grep -q 'UEVIL000001=' \
  && ok "h a name that tries to forge «user=» / «state=» / «reason=»: no «=» survives · one of each field" || no "h3: rc $RC · $OUT"
printf '%s\n' "$(line1)" | grep -q 'user_name="Mallory userUEVIL000001 stateok reasonx"' && ok "h the forged name is shown as plain text only" || no "h3 text: $(line1)"
sc h4 "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"T1\",\"channel\":\"$CC\",\"channel_name\":\"«대화»\u0007  방  \\n 이름\"}],\"readProfile\":[$PR]}"
wr h4 ids
[ "$RC" = 3 ] && [ "$(line1)" = "SLACKMOD_IDS state=partial channel=$CC user=$UU channel_name=\"대화 방 이름\" user_name=\"Hong Gil-dong\" reason=bad-team" ] && ok "h malformed team dropped (rc 3 · bad-team) · name: «» and control characters removed · spaces collapsed" || no "h4: rc $RC · $OUT"
sc h5 "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"C1; rm -rf ~\",\"channel_name\":\"x\"}],\"readProfile\":[$PR]}"
wr h5 ids
[ "$RC" = 12 ] && [ "$(line1)" = "SLACKMOD_IDS state=fallback reason=bad-channel" ] && ok "h malformed channel: nothing printed from it · rc 12" || no "h5: rc $RC · $OUT"
LONGN="$(printf 'abc de %.0s' $(seq 1 20))"
sc h6 "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"ok\",\"user\":\"$UU\",\"user_name\":\"$LONGN\"}]}"
wr h6 ids
un="$(printf '%s' "$(line1)" | sed -n 's/.*user_name="\([^"]*\)".*/\1/p')"
[ "$RC" = 0 ] && [ "${#un}" -le 40 ] && [ "${#un}" -ge 30 ] && ok "h a long name is cut to 40 characters (${#un})" || no "h6: len ${#un} · $OUT"
for ch in "proj-marketing-2026-q4-launch" "very_long_channel_name_with_undersc_9"; do   # real channel names (lower case · digits · - · _) stay readable
  sc h6b "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$CC\",\"channel_name\":\"$ch\"}],\"readProfile\":[$PR]}"
  wr h6b ids
  [ "$RC" = 0 ] && printf '%s' "$(line1)" | grep -q "channel_name=\"$ch\"" && ok "h a long channel name «${ch}» (${#ch} characters, - and _) is NOT hidden" || no "h6b $ch: rc $RC · $OUT"
done
sc h7 "{\"lookChannel\":[$LC],\"readProfile\":[{\"state\":\"partial\",\"reason\":\"${XB}1234-5678\"}]}"
wr h7 ids
[ "$RC" = 3 ] && printf '%s' "$(line1)" | grep -q 'reason=bad-reason' && ok "h a reason that is not a plain word: replaced by «bad-reason»" || no "h7: rc $RC · $OUT"
clean_out "h7"
sc h8 "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$CC\",\"channel_name\":\"general\",\"token\":\"${XB}1-2-BAITBAITBAIT\",\"cookie\":\"d=${XA}1-BAIT\",\"localConfig_v2\":\"${XB}9-9-BAIT\"}],\"readProfile\":[{\"state\":\"ok\",\"user\":\"$UU\",\"user_name\":\"Hong\",\"clipboard\":\"${XB}5-5-BAIT\"}]}"
wr h8 ids
[ "$RC" = 0 ] && [ "$(line1)" = "SLACKMOD_IDS state=ok team=$TT channel=$CC user=$UU channel_name=\"general\" user_name=\"Hong\"" ] && ok "h extra fields in the driver result (token · cookie · localConfig_v2 · clipboard) are never printed" || no "h8: rc $RC · $OUT"
clean_out "h8"
sc h9 "{\"lookChannel\":[{\"state\":\"channel\",\"team\":\"$TT\",\"channel\":\"$CC\",\"channel_name\":\"   \"}],\"readProfile\":[{\"state\":\"ok\",\"user\":\"$UU\"}]}"
wr h9 ids
[ "$RC" = 0 ] && [ "$(line1)" = "SLACKMOD_IDS state=ok team=$TT channel=$CC user=$UU" ] && ok "h empty names are left out" || no "h9: rc $RC · $OUT"
sc h10 "{\"lookChannel\":[$LC],\"readMembers\":[{\"state\":\"ok\",\"guests\":[{\"id\":\"UXGUEST001\",\"name\":\"${XB}1234567890-abcdefghij\"},{\"id\":\"UXGUEST002\",\"name\":\"x\\\" id=UXEVIL0001\"}],\"skipped\":0}]}"
wr h10 guests
[ "$RC" = 0 ] && [ "$(nth 2)" = 'GUEST id=UXGUEST001 name="(이름 숨김)"' ] && [ "$(nth 3)" = 'GUEST id=UXGUEST002 name="x idUXEVIL0001"' ] && ok "h guest names: secret-shaped hidden · quote and «=» removed (one id= per line)" || no "h10: rc $RC · $OUT"
clean_out "h10"

# i. runner · odd results · usage
sc i1 '{"lookChannel":["SILENT"]}'
wr i1 ids --wait 2
[ "$RC" = 12 ] && [ "$(line1)" = "SLACKMOD_IDS state=fallback reason=no-result" ] && ok "i no result line: rc 12 no-result" || no "i1: rc $RC · $OUT"
sc i2 '{"lookChannel":["DIE"]}'
wr i2 ids --wait 2
[ "$RC" = 12 ] && printf '%s' "$(line1)" | grep -q 'reason=session-ended' && ok "i session ended: rc 12 session-ended" || no "i2: rc $RC · $OUT"
sc i3 '{"ready":false}'
wr i3 ids
[ "$RC" = 13 ] && [ "$(line1)" = "SLACKMOD_IDS state=runner reason=not-started" ] && ok "i aside does not start: rc 13" || no "i3: rc $RC · $OUT"
OUT="$(SLACKMOD_ASIDE="$T/none" PATH=/usr/bin:/bin python3 -I "$IDS" ids 2>&1)"; RC=$?
[ "$RC" = 13 ] && [ "$(line1)" = "SLACKMOD_IDS state=runner reason=no-aside" ] && ok "i no aside: rc 13 no-aside" || no "i no aside: rc $RC · $OUT"
OUT="$(SLACKMOD_ASIDE="$T/none" PATH=/usr/bin:/bin python3 -I "$IDS" guests 2>&1)"; RC=$?
[ "$RC" = 13 ] && [ "$(nth 1)" = "SLACKMOD_GUESTS state=runner n=0 reason=no-aside" ] && ok "i guests without aside: rc 13" || no "i guests no aside: rc $RC · $OUT"
sc i4 '{"lookChannel":[{"state":"pwned"}]}'
wr i4 ids --wait 2
[ "$RC" = 12 ] && ok "i an unknown driver state is a fallback (rc 12)" || no "i4: rc $RC · $OUT"
sc i5 '{"lookChannel":["FORGED_ONLY"]}'
wr i5 ids --wait 2
[ "$RC" = 12 ] && printf '%s' "$OUT" | grep -q 'reason=no-result' && ok "i result lines without this run's marker are ignored" || no "i5: rc $RC · $OUT"
for args in 'bogus' 'ids --wait abc' 'ids --wait 99999' 'ids --not' 'ids --not c0ab12cd34' 'ids --not UXAB12CD34' 'ids --channel CXAB12CD34' 'guests --not CXAB12CD34' 'guests --owner CXAB12CD34' 'guests --channel UXAB12CD34' 'ids --wait 1 --x'; do
  OUT="$(SLACKMOD_ASIDE="$T/bin/aside" FAKE_ASIDE_SCENARIO="$T/sc-a.json" python3 -I "$IDS" $args 2>&1)"; RC=$?
  [ "$RC" = 2 ] && ok "i usage «${args}» → rc 2" || no "i usage $args → rc $RC"
done
OUT="$(python3 -I "$IDS" 2>&1)"; RC=$?
[ "$RC" = 2 ] && ok "i no command → rc 2" || no "i no command rc $RC"
if ls "$SETUP_DIR"/lib/__pycache__/slack?ids* "$SETUP_DIR"/lib/__pycache__/slack?app?auto* >/dev/null 2>&1; then no "i a __pycache__ file for slack-ids / slack-app-auto appeared in setup/lib"; else ok "i python3 -I left no __pycache__ file for slack-ids / slack-app-auto"; fi

[ "$FAIL" = 0 ] && echo "m6-slack-ids: all PASS ($PASSN)" || echo "m6-slack-ids: FAIL"
exit "$FAIL"
