#!/usr/bin/env python3
"""opencodex.py — the wizard's OpenCodex step: every line it shows, and the one install it may run.

  python3 -I opencodex.py about      the lines shown before «OpenCodex 도 설치할까요?» (general modes)          → rc 0
  python3 -I opencodex.py student    the one line a 인프런 수강생 sees (installed without asking)              → rc 0
  python3 -I opencodex.py later      the hand-install lines (shown for «나중에», answer-file mode, or a refusal) → rc 0
  python3 -I opencodex.py install [--student]   install it once, then print what to do next (--student: «쓰는 법은 강의 1-9»
                                     instead of the «쓰기 시작» steps — the lecture shows them later) →
        rc 0 = installed now, or already there (ocx found)
        rc 3 = not installed on purpose (no npm · Windows npm seen from WSL · npm would write outside the home folder) — the later lines follow
        rc 1 = the npm install failed (its last lines + the later lines)

OpenCodex = lidge-jun's open tool (npm @bitkyc08/opencodex · commands ocx / opencodex · Node 18+): «Universal provider proxy for
OpenAI Codex & Claude Code». The install line is the project's own README line, unchanged:
  npm install -g --allow-scripts=bun @bitkyc08/opencodex      (README «Node 18+; the Bun runtime is bundled automatically»)
and the first run is the README's «ocx start» → dashboard on http://localhost:10100 (providers · accounts are set there by the person).
The wizard never logs in, never asks for keys, never calls sudo, and never writes outside the home folder: if «npm prefix -g» is
outside $HOME the install is left to the person (the later lines). Not part of the install record: «slackmod undo» does not remove it.
"""
import os
import shutil
import subprocess
import sys

PKG = '@bitkyc08/opencodex'
INSTALL_CMD = 'npm install -g --allow-scripts=bun ' + PKG
DASHBOARD = 'http://localhost:10100'
REPO_URL = 'https://github.com/lidge-jun/opencodex'
TIMEOUT_S = 600

ABOUT = (
    'OpenCodex = Codex · Claude Code 가 다른 AI 서비스의 모델도 쓸 수 있게 이어 주는 중계 도구입니다'
    '(lidge-jun 님이 만든 공개 도구 · ' + REPO_URL + ' · 명령 ocx).',
    '위 ⑤ 코덱스(Codex CLI)와는 다른 도구입니다. 설치는 npm 한 줄이고(Node 18 이상), 쓸 AI 서비스를 잇는 일과 로그인은'
    ' 설치 뒤 브라우저 화면(' + DASHBOARD + ')에서 직접 합니다.',
)
STUDENT = ('OpenCodex(Codex · Claude Code 가 다른 AI 서비스의 모델도 쓰게 이어 주는 공개 도구 · lidge-jun 님)는 묻지 않고'
           ' 설치 단계에서 함께 깝니다 — 강의에서 이 도구를 보여 드립니다. 로그인과 AI 서비스 잇기는 설치 뒤 직접 합니다.')
LATER = (
    'OpenCodex 는 나중에 터미널에서 이 한 줄로 깝니다(Node 18 이상 · 윈도우는 Ubuntu 창에서): ' + INSTALL_CMD,
    '까는 중에 «npm warn Unknown cli config "--allow-scripts"» 경고가 뜰 수 있습니다 — 경고일 뿐이고 설치는 그대로 끝납니다.',
    '깐 뒤 ocx start 를 치고 브라우저에서 ' + DASHBOARD + ' 을 엽니다.',
)
# The warning line: measured 12-02 on this Mac (node v25.9.0 · npm 11.12.1 · no bun on PATH): npm printed exactly
# «npm warn Unknown cli config "--allow-scripts". This will stop working in the next major version of npm.» and the
# install finished (rc 0 · 102 packages · ocx --version = opencodex 2.100.12). The README line is kept as the project wrote it.
NEXT = (
    'OpenCodex 쓰기 시작: ① 새 터미널 창(윈도우는 새 Ubuntu 창)에서 ocx start ② 브라우저에서 ' + DASHBOARD + ' 열기'
    ' ③ 그 화면에서 쓸 AI 서비스를 더하고 로그인 — 로그인과 열쇠는 그 화면에서 직접 넣고 이 대화에는 쓰지 마세요.',
    'OpenCodex 를 지우려면 npm uninstall -g ' + PKG + ' (slackmod undo 로는 돌아가지 않습니다).',
)
NEXT_STUDENT = ('OpenCodex 쓰는 법(ocx start · 브라우저 화면 · 로그인)은 강의 1-9 에서 합니다 — 지금은 깔아 두기만 했습니다.',)


def _run(argv, timeout=60):
    try:
        p = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout or '') + (p.stderr or '')
    except subprocess.TimeoutExpired:
        return 124, '시간 초과(%d초)' % timeout
    except OSError as exc:
        return 127, type(exc).__name__


def _version(ocx):
    for args in (['--version'], ['version']):
        rc, out = _run([ocx] + args)
        lines = [x.strip() for x in out.splitlines() if x.strip()]
        if rc == 0 and lines:
            return lines[0][:80]
    return '판 확인 못 함'


def _inside(path, home):
    path, home = os.path.realpath(path), os.path.realpath(home)
    return path == home or path.startswith(home.rstrip(os.sep) + os.sep)


def _refuse(why):
    print('OpenCodex: 깔지 않음 — ' + why)
    print('\n'.join(LATER))
    return 3


def install(student=False):
    nxt = NEXT_STUDENT if student else NEXT
    home = os.path.expanduser('~')
    ocx = shutil.which('ocx')
    if ocx:
        print('OpenCodex: 이미 있어 그대로 둠(%s)' % _version(ocx))
        print('\n'.join(nxt))
        return 0
    npm = shutil.which('npm')
    if not npm:
        return _refuse('npm(Node)이 이 창에서 보이지 않습니다. Node 18 이상을 깐 뒤 아래 줄을 직접 치세요.')
    if os.path.realpath(npm).startswith('/mnt/') or npm.startswith('/mnt/'):
        return _refuse('윈도우 쪽 npm(%s)이 잡혀 있습니다. Ubuntu 안에 Node 를 깐 뒤 Ubuntu 창에서 아래 줄을 치세요.' % npm)
    rc, out = _run([npm, 'prefix', '-g'])
    prefix = out.strip().splitlines()[-1].strip() if (rc == 0 and out.strip()) else ''
    if not prefix:
        return _refuse('npm 이 전역 설치 자리를 알려 주지 않습니다(npm prefix -g 끝 코드 %d).' % rc)
    if not _inside(prefix, home):
        return _refuse('npm 이 홈 폴더 밖(%s)에 깔게 되어 있어 마법사가 대신 깔지 않습니다(이 마법사는 홈 밖에 쓰지 않음).'
                       ' 아래 줄을 직접 치세요.' % prefix)
    print('OpenCodex: 까는 중 — ' + INSTALL_CMD)
    sys.stdout.flush()
    rc, out = _run([npm, 'install', '-g', '--allow-scripts=bun', PKG], timeout=TIMEOUT_S)
    if rc != 0:
        print('OpenCodex: 설치 실패(끝 코드 %d) — 마지막 줄:' % rc)
        for x in [x for x in out.splitlines() if x.strip()][-5:]:
            print('  ' + x[:200])
        print('\n'.join(LATER))
        return 1
    ocx = shutil.which('ocx') or os.path.join(prefix, 'bin', 'ocx')
    print('OpenCodex: 설치함(%s)' % _version(ocx))
    print('\n'.join(nxt))
    return 0


def main(argv):
    cmd = argv[0] if argv else ''
    if cmd == 'about':
        print('\n'.join(ABOUT))
    elif cmd == 'student':
        print(STUDENT)
    elif cmd == 'later':
        print('\n'.join(LATER))
    elif cmd == 'install' and argv[1:] in ([], ['--student']):
        return install(student=argv[1:] == ['--student'])
    elif cmd in ('-h', '--help'):
        print(__doc__.strip())
    else:
        print('opencodex.py: about · student · later · install 가운데 하나를 주세요', file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
