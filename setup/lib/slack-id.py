#!/usr/bin/env python3
"""slack-id.py — turn what the user pasted into a Slack channel ID or member ID (setup wizard ② · 12-02).

  python3 -I slack-id.py channel "<pasted>"   → stdout: the channel ID (C… or G…) · rc 0
  python3 -I slack-id.py user "<pasted>"      → stdout: the member ID (U… or W…) · rc 0
  wrong shape → stdout: one Korean line saying what is wrong · rc 2 · bad usage → rc 64

Accepted: the bare ID · a channel link from «오른쪽 클릭 → 링크 복사» (https://<ws>.slack.com/archives/C…, also a message
link …/archives/C…/p…) · a browser address https://app.slack.com/client/T…/C… · a profile link …/team/U… · with spaces,
<angle brackets>, quotes, a ?query or #part around it. Lower-case letters are made upper-case (IDs are upper-case).
Standard library only · reads nothing else · writes nothing.
"""
import re
import sys

SHAPE = {'channel': re.compile(r'[CG][A-Z0-9]{8,12}'), 'user': re.compile(r'[UW][A-Z0-9]{8,12}')}
HOW = {'channel': '왼쪽 채널 목록에서 채널 이름을 오른쪽 클릭 → «링크 복사»(Copy link · 메뉴에 따라 «복사» 안)로 받은 주소를 통째로 붙여 넣으세요',
       'user': '내 프로필 → 점 세 개(⋮) → «멤버 ID 복사»(Copy member ID) 또는 «프로필 링크 복사»로 받은 값을 통째로 붙여 넣으세요'}
OTHER = {'C': '채널', 'G': '비공개 채널', 'D': 'DM(1:1 대화)', 'U': '사용자', 'W': '사용자', 'T': '워크스페이스'}


def pick(kind, raw):
    s = raw.strip().strip('<>"\'` ').strip()
    if not s:
        return None, '비어 있습니다 — ' + HOW[kind]
    if '://' in s or 'slack.com' in s:
        path = re.split(r'[?#]', s, maxsplit=1)[0]
        parts = [p for p in path.split('/') if p]
        if kind == 'channel':
            if 'archives' in parts and parts.index('archives') + 1 < len(parts):
                cand = parts[parts.index('archives') + 1]
            elif 'client' in parts and len(parts) > parts.index('client') + 2:
                cand = parts[parts.index('client') + 2]
            else:
                return None, '이 주소에는 채널 ID 가 없습니다 — ' + HOW[kind]
        else:
            if 'team' in parts and parts.index('team') + 1 < len(parts):
                cand = parts[parts.index('team') + 1]
            else:
                return None, '이 주소에는 사용자 ID 가 없습니다 — ' + HOW[kind]
    else:
        cand = s
    cand = cand.strip().upper()
    if SHAPE[kind].fullmatch(cand):
        return cand, None
    head = cand[:1]
    want = '채널 ID(C 또는 G 로 시작)' if kind == 'channel' else '사용자 ID(U 또는 W 로 시작)'
    if head in OTHER and re.fullmatch(r'[A-Z][A-Z0-9]{8,12}', cand):
        return None, '«%s…» 는 %s ID 입니다 — 여기에는 %s 가 필요합니다. %s' % (cand[:3], OTHER[head], want, HOW[kind])
    return None, '%s 꼴이 아닙니다(영문 대문자·숫자 9~13자). %s' % (want, HOW[kind])


def main(argv):
    if len(argv) != 3 or argv[1] not in SHAPE:
        sys.stderr.write('usage: slack-id.py channel|user "<pasted text>"\n')
        return 64
    got, why = pick(argv[1], argv[2])
    print(got if got else why)
    return 0 if got else 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
