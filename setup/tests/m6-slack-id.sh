#!/bin/bash
# m6-slack-id: setup/lib/slack-id.py — pasted link / ID → Slack channel or member ID (fake inputs only · writes nothing)
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
S="$HERE/../lib/slack-id.py"
P=0; F=0
t() {  # kind input want_rc want_out_or_prefix
  local out rc
  out="$(python3 -I "$S" "$1" "$2")"; rc=$?
  if [ "$rc" = "$3" ] && case "$out" in "$4"*) true ;; *) false ;; esac; then P=$((P+1)); else F=$((F+1)); echo "FAIL [$1] «$2» → rc $rc «${out}» (want rc $3 «$4…»)"; fi
}
t channel 'https://example.slack.com/archives/CX123ABCD45' 0 CX123ABCD45
t channel '  <https://example.slack.com/archives/CX123ABCD45>  ' 0 CX123ABCD45
t channel 'https://example.slack.com/archives/CX123ABCD45/p1796194078037029?thread_ts=1' 0 CX123ABCD45
t channel 'https://app.slack.com/client/T0AAAA1111/CX123ABCD45' 0 CX123ABCD45
t channel 'https://example.slack.com/archives/GXPRIVATE12' 0 GXPRIVATE12
t channel 'CX123ABCD45' 0 CX123ABCD45
t channel 'cx123abcd45' 0 CX123ABCD45
t channel '"CX123ABCD45"' 0 CX123ABCD45
t channel 'https://example.slack.com/archives/DXDMCHAT123' 2 '«DXD…» 는 DM'
t channel 'UX123ABCD45' 2 '«UX1…» 는 사용자'
t channel 'https://example.slack.com/' 2 '이 주소에는 채널 ID 가 없습니다'
t channel 'C123' 2 '채널 ID(C 또는 G 로 시작) 꼴이 아닙니다'
t channel '#general' 2 '채널 ID(C 또는 G 로 시작) 꼴이 아닙니다'
t channel '' 2 '비어 있습니다'
t user 'UX123ABCD45' 0 UX123ABCD45
t user 'WXENTERPR12' 0 WXENTERPR12
t user 'https://example.slack.com/team/UX123ABCD45' 0 UX123ABCD45
t user 'CX123ABCD45' 2 '«CX1…» 는 채널'
t user 'https://example.slack.com/archives/CX123ABCD45' 2 '이 주소에는 사용자 ID 가 없습니다'
t user '@someone' 2 '사용자 ID(U 또는 W 로 시작) 꼴이 아닙니다'
python3 -I "$S" bogus x >/dev/null 2>&1; [ $? = 64 ] && P=$((P+1)) || { F=$((F+1)); echo "FAIL usage rc"; }
echo "m6-slack-id: PASS $P · FAIL $F"
[ "$F" = 0 ]
