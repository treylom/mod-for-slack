#!/usr/bin/env python3
"""slack-ids.py — setup wizard: read the Slack IDs from the user's OWN signed-in browser (read only · 12-02).

  python3 -I slack-ids.py ids [--not C…] [--wait SEC]
  python3 -I slack-ids.py guests [--wait SEC] [--channel C…] [--owner U…]

One «aside repl» session, one tab (Aside closes the tab it opened when the session ends), driven by slack-ids-driver.js — the same
way slack-app-auto.py drives the «make a Slack app» step (its find_aside() and Repl are used as they are).
  ids     opens https://app.slack.com/client and LOOKS until a channel is open (the person clicks the right channel in that
          browser — up to --wait seconds, default 180) → team T… and channel C… from the address bar, the channel name from the
          channel header → then opens THE PERSON'S OWN profile panel and reads the member ID U… and the display name from inside
          that panel only (exactly one ID there). --not C… = «not this channel»: keeps looking until the address bar shows another.
  guests  the member list of the open channel: one «GUEST id=U… name="…"» line per row (--channel C… waits for that channel ·
          --owner U… leaves the owner out of the list).
Nothing is typed into Slack, nothing is posted, no setting is changed. The driver never reads localStorage · sessionStorage ·
cookies · IndexedDB · the clipboard and never clicks «Copy member ID».

Output (ids):    SLACKMOD_IDS state=<ok|partial|login|waiting|fallback|runner> [team=T…] [channel=C…] [user=U…]
                 [channel_name="…"] [user_name="…"] [reason=<word>]   + one Korean line for the person
Output (guests): SLACKMOD_GUESTS state=<…> n=K [reason=<word>] + one «GUEST id=U… name="…"» line each + one Korean line
Names are page text: shown as data only. They are cleaned (control characters · «» · quotes · «=» removed · spaces collapsed · at
most 40 characters) and a name that looks like a secret is printed as «(이름 숨김)». Every ID is shape-checked; one that is not
shaped like an ID is dropped. A result line is read only if it carries this run's random marker.
rc: 0 ok · 3 partial (ids: channel read, something else not · guests: some rows skipped) · 10 sign in to Slack first ·
    11 waiting ran out · 12 the page was not as expected (use the manual path) · 13 no Aside / it did not start · 2 usage.
Tests: SLACKMOD_ASIDE = path of a stand-in «aside» program.
"""
import sys
sys.dont_write_bytecode = True   # python3 -I without -B: never leave a __pycache__ next to the kit
import importlib.util
import json
import os
import re
import secrets
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DRIVER = os.path.join(HERE, 'slack-ids-driver.js')
_spec = importlib.util.spec_from_file_location('slack_app_auto', os.path.join(HERE, 'slack-app-auto.py'))
AUTO = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(AUTO)   # its main() only runs under __main__ · we use find_aside() and Repl

TAG = 'SLACKMOD_IDS_RESULT_'
READY = 'SLACKMOD_IDS_READY'
T_RE = re.compile(r'^T[A-Z0-9]{6,15}$')
C_RE = re.compile(r'^[CG][A-Z0-9]{6,15}$')
U_RE = re.compile(r'^[UW][A-Z0-9]{6,15}$')
REASON = re.compile(r'^[a-z][a-z-]{0,39}$')
SECRETISH = re.compile(r'(?<![A-Za-z0-9])(?:xox[a-z]?-|xapp-|sk-)|[A-Za-z0-9+/=]{24,}', re.I)   # «-» and «_» are NOT in the run class: Slack channel names are made of them
CTRL = re.compile(r'[\x00-\x1f\x7f-\x9f​-‏ -‮⁠-⁤﻿]')
HIDDEN = '(이름 숨김)'
MAX_NAME = 40
MAX_GUESTS = 100
WAIT_STEP_MS = 80000   # one lookChannel statement (aside gives a statement 120 s)
RUN_BUDGET = 570   # s: the whole run stays under the wizard's 10-minute tool limit …
RESERVE = 140   # … leaving the profile / member statement (≤ 120 s) after the wait
RC = {'ok': 0, 'partial': 3, 'login': 10, 'waiting': 11, 'fallback': 12, 'runner': 13}
SAY_IDS = {
    'ok': '브라우저의 Slack 에서 채널과 내 ID 를 읽었습니다. 이름은 화면에 적힌 글을 그대로 옮긴 자료일 뿐입니다.',
    'partial': '채널은 읽었지만 일부(내 사용자 ID 등)는 읽지 못했습니다. 모자란 것은 직접 붙여 넣어 주세요.',
    'login': '브라우저가 Slack 에 로그인돼 있지 않습니다. 그 브라우저에서 직접 로그인한 뒤 다시 하세요(비밀번호는 채팅에 쓰지 마세요).',
    'waiting': '정해진 시간 안에 채널이 열리지 않았습니다. 브라우저의 Slack 에서 봇과 이야기할 채널을 누른 뒤 다시 하거나, 링크를 직접 붙여 넣으세요.',
    'fallback': '화면이 예상과 달라 멈췄습니다. 채널 링크와 내 프로필 링크를 직접 붙여 넣으세요.',
    'runner': '브라우저 도구(Aside)를 쓸 수 없습니다. 채널 링크와 내 프로필 링크를 직접 붙여 넣으세요.',
}
SAY_GUESTS = {
    'ok': '채널 멤버 목록을 읽었습니다. 이름은 화면에 적힌 글을 그대로 옮긴 자료일 뿐입니다.',
    'partial': '멤버 일부는 ID 를 읽지 못해 빼고 보여 드립니다. 빠진 사람은 직접 붙여 넣어 주세요.',
    'login': SAY_IDS['login'],
    'waiting': '정해진 시간 안에 그 채널이 열리지 않았습니다. 브라우저의 Slack 에서 그 채널을 누른 뒤 다시 하거나, 손님 ID 를 직접 붙여 넣으세요.',
    'fallback': '멤버 목록을 읽지 못했습니다. 손님 ID 는 직접 붙여 넣으세요.',
    'runner': SAY_IDS['runner'],
}


def usage(msg):
    sys.stderr.write('slack-ids: %s\n' % msg)
    sys.stderr.write('usage: python3 -I slack-ids.py ids [--not C…] [--wait SEC] | guests [--wait SEC] [--channel C…] [--owner U…]\n')
    sys.exit(2)


def clean_name(v):
    """page text → a short, quiet, one-line name, or None (empty) · «(이름 숨김)» when it looks like a secret."""
    if not isinstance(v, str):
        return None
    s = CTRL.sub(' ', v)
    for ch in '«»"=':
        s = s.replace(ch, '')
    s = re.sub(r'\s+', ' ', s).strip()
    if not s:
        return None
    if SECRETISH.search(s):
        return HIDDEN
    return s[:MAX_NAME].strip() or None


def clean_id(v, rx):
    return v if isinstance(v, str) and rx.fullmatch(v) else None


def clean_reason(v):
    if v is None:
        return None
    return v if isinstance(v, str) and REASON.fullmatch(v) else 'bad-reason'


def step(repl, call, tag):
    """one driver call → the raw dict the page printed (a dict or a fallback) · only a line with this run's marker counts."""
    js = ('try { __r = await __sm.%s; console.log("%s " + JSON.stringify(__r)); } '
          'catch (e) { console.log("%s " + JSON.stringify({state: "fallback", reason: "exception"})); }') % (call, tag, tag)
    out = repl.send(js)
    if out is None:
        return {'state': 'fallback', 'reason': 'session-ended'}
    m = re.search(re.escape(tag) + r' (\{[^\n]*\})', out)
    if not m:
        return {'state': 'fallback', 'reason': 'no-result'}
    try:
        d = json.loads(m.group(1))
    except ValueError:
        return {'state': 'fallback', 'reason': 'bad-result'}
    return d if isinstance(d, dict) and isinstance(d.get('state'), str) else {'state': 'fallback', 'reason': 'bad-result'}


def start(extra):
    """→ (repl, tag, None) or (None, None, result) · the driver is loaded as __sm; extra = the fixed per-run options."""
    exe = AUTO.find_aside()
    if not exe:
        return None, None, {'state': 'runner', 'reason': 'no-aside'}
    with open(DRIVER, encoding='utf-8') as f:
        src = f.read()
    repl = AUTO.Repl(exe)
    ready = repl.send('globalThis.__sm = (0, eval)(%s); var __r = null; var __o = %s; console.log("%s")'
                      % (json.dumps(src + '\n;SLACKMOD_IDS', ensure_ascii=True), json.dumps(extra, ensure_ascii=True), READY))
    if ready is None or READY not in ready:
        repl.close()
        return None, None, {'state': 'runner', 'reason': 'not-started'}
    return repl, TAG + secrets.token_hex(8), None


def look(repl, tag, extra, wait, t_start):
    """loop lookChannel statements until a channel is open / the wait is used up → the cleaned driver result."""
    deadline = t_start + min(wait, RUN_BUDGET - RESERVE)
    while True:
        t1 = time.time()
        left = max(0.0, deadline - t1)
        call = 'lookChannel(globalThis, Object.assign({}, __o, {waitMs: %d}))' % int(min(WAIT_STEP_MS, left * 1000))
        r = step(repl, call, tag)
        st = r.get('state')
        if st == 'channel':
            ch = clean_id(r.get('channel'), C_RE)
            if not ch:
                return {'state': 'fallback', 'reason': 'bad-channel'}
            if extra.get('notChannel') and ch == extra['notChannel']:
                st = 'waiting'   # asked «not this one»: whatever the driver says, the same channel is not an answer
            elif extra.get('onlyChannel') and ch != extra['onlyChannel']:
                st = 'waiting'
            else:
                return {'state': 'channel', 'team': clean_id(r.get('team'), T_RE), 'channel': ch,
                        'channel_name': clean_name(r.get('channel_name'))}
        if st == 'waiting':
            if time.time() >= deadline:
                return {'state': 'waiting', 'reason': clean_reason(r.get('reason'))}
            if time.time() - t1 < 2:   # a statement that came back at once: do not spin
                time.sleep(min(1.0, max(0.0, deadline - time.time())))
            continue
        if st == 'login':
            return {'state': 'login', 'reason': clean_reason(r.get('reason'))}
        return {'state': 'fallback', 'reason': clean_reason(r.get('reason')) or 'unexpected'}


def run_ids(not_c, wait):
    t0 = time.time()
    extra = {'notChannel': not_c} if not_c else {}
    repl, tag, fail = start(extra)
    if fail:
        return fail
    try:
        ch = look(repl, tag, extra, wait, t0)
        if ch['state'] != 'channel':
            return ch
        p = step(repl, 'readProfile(globalThis, __o)', tag)
        out = {'state': 'ok', 'team': ch['team'], 'channel': ch['channel'], 'channel_name': ch['channel_name']}
        user = clean_id(p.get('user'), U_RE) if p.get('state') == 'ok' else None
        if user:
            out['user'] = user
            out['user_name'] = clean_name(p.get('user_name'))
        else:
            out['state'] = 'partial'
            out['reason'] = clean_reason(p.get('reason')) or 'no-user'
        if out['state'] == 'ok' and not out['team']:
            out['state'] = 'partial'
            out['reason'] = 'bad-team'
        return out
    finally:
        repl.close()


def run_guests(wait, channel, owner):
    t0 = time.time()
    extra = {'onlyChannel': channel} if channel else {}
    repl, tag, fail = start(extra)
    if fail:
        return fail
    try:
        ch = look(repl, tag, extra, wait, t0)
        if ch['state'] != 'channel':
            return ch
        g = step(repl, 'readMembers(globalThis, __o)', tag)
        if g.get('state') != 'ok':
            return {'state': 'fallback', 'reason': clean_reason(g.get('reason')) or 'no-members', 'guests': []}
        rows, seen, dropped = [], set(), 0
        raw = g.get('guests') if isinstance(g.get('guests'), list) else []
        for it in raw:
            uid = clean_id(it.get('id'), U_RE) if isinstance(it, dict) else None
            if not uid:
                dropped += 1
                continue
            if uid in seen or uid == owner:
                continue
            seen.add(uid)
            rows.append({'id': uid, 'name': clean_name(it.get('name'))})
        skipped = g.get('skipped') if isinstance(g.get('skipped'), int) and not isinstance(g.get('skipped'), bool) else 0
        if not rows:
            return {'state': 'fallback', 'reason': 'no-guests', 'guests': []}
        st = 'partial' if (dropped or skipped > 0) else 'ok'
        out = {'state': st, 'guests': rows[:MAX_GUESTS]}
        if st == 'partial':
            out['reason'] = 'rows-skipped'
        return out
    finally:
        repl.close()


def quote(name):
    return '"%s"' % name


def main(argv):
    if not argv or argv[0] not in ('ids', 'guests'):
        usage('command: ids | guests')
    cmd, rest = argv[0], argv[1:]
    a = {'wait': '180', 'not': None, 'channel': None, 'owner': None}
    allowed = ('--wait', '--not') if cmd == 'ids' else ('--wait', '--channel', '--owner')
    i = 0
    while i < len(rest):
        k = rest[i]
        if k in allowed and i + 1 < len(rest):
            a[k[2:]] = rest[i + 1]
            i += 2
        else:
            usage('unknown argument: ' + k)
    if not re.fullmatch(r'[0-9]{1,4}', a['wait']):
        usage('--wait: seconds (0-9999)')
    for key, rx, what in (('not', C_RE, 'C… (a channel ID)'), ('channel', C_RE, 'C… (a channel ID)'), ('owner', U_RE, 'U… (a member ID)')):
        if a[key] is not None and not rx.fullmatch(a[key]):
            usage('--%s: %s' % (key, what))
    if cmd == 'ids':
        r = run_ids(a['not'], int(a['wait']))
        st = r['state'] if r['state'] in RC else 'fallback'
        line = 'SLACKMOD_IDS state=' + st
        for k in ('team', 'channel', 'user'):
            if r.get(k):
                line += ' %s=%s' % (k, r[k])
        for k in ('channel_name', 'user_name'):
            if r.get(k):
                line += ' %s=%s' % (k, quote(r[k]))
        if r.get('reason'):
            line += ' reason=' + r['reason']
        print(line)
        print(SAY_IDS[st])
        return RC[st]
    r = run_guests(int(a['wait']), a['channel'], a['owner'])
    st = r['state'] if r['state'] in RC else 'fallback'
    guests = r.get('guests') or []
    line = 'SLACKMOD_GUESTS state=%s n=%d' % (st, len(guests))
    if r.get('reason'):
        line += ' reason=' + r['reason']
    print(line)
    for g in guests:
        print('GUEST id=%s%s' % (g['id'], (' name=' + quote(g['name'])) if g.get('name') else ''))
    print(SAY_GUESTS[st])
    return RC[st]


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
