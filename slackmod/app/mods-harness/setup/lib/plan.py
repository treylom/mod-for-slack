#!/usr/bin/env python3
"""plan.py — checks the setup wizard's result file (setup.json) before anything is installed from it.

  python3 -I plan.py FILE                     check only            → rc 0 usable · 2 not usable (one «  - <where>: <why>» line each, stdout)
  python3 -I plan.py FILE --normalize         check, then print the file with every default filled in (stdout) → rc 0 / 2
  python3 -I plan.py FILE --out OUT           check, then write the normalized file to OUT (replace in one step · 0644) → rc 0 / 2
  python3 -I plan.py --intro NAME             the fixed three lines shown before a wizard column is asked again on its own
                                              («--section NAME» / «--resume»): what it decides · why · if left alone → rc 0 · unknown NAME → rc 2
  python3 -I plan.py --lecture-skips           the fixed lines a 인프런 수강생 sees: which columns the lecture does later, and where
  python3 -I plan.py --star-line [--repo DIR]   the end screen's GitHub star lines → rc 0. The mod for slack address is read from
                                              the copy the person installed («git remote get-url origin» of DIR, default = this
                                              repo) — a github.com address only, user/password part dropped; else a plain line
  python3 -I plan.py --star-repo [--repo DIR]   «OWNER/REPO» of that same remote (the star question asks about it · 12-12) → rc 0 ·
                                              prints nothing when the copy has no github.com remote (then the wizard does not ask)
  python3 -I plan.py FILE --start-line          the wizard's last line(s): how to start each bot after the install — 주인 12-02 17:57
                                              «새 tmux창 열거나 새 ubuntu창 열어서, lead 입력하기» (LEAD_START · one place) → rc 0 / 2
  python3 -I plan.py FILE --pending [--repo DIR]   the end screen's fixed list: columns left for later (pending · Slack not
                                              connected · no wiki) and columns left at the account default (effort · model),
                                              each with the command that opens it again → rc 0 / 2 (file not usable)
        [--home DIR]                          «~/» and default folders are made absolute under DIR (default: the real home)

The shape = the contract «setup.json» (design doc, section 5): {schema:1, mode, mux, slack:{enabled, channel_id, owner_user_id, guests},
wiki:{path|null}, mcp:[], codex, doctor, browser, memory, children, bots:[{name, role, work_dir, source, persona_dir}], import:{from:[], to}}.
children = «하위 세션 쓰기» (true/false · default true): false = the bots get no child-session tools and the contract without them.
children_open = «여는 말» (one line of 1~80 characters · default «하위 세션이 맡았어요»): the words the bot leaves in a thread it opened a child
session in — the installer puts them into the one line of contract.md that holds the default (contract-solo.md never changes). No line
break / control character, no « or », nothing token-shaped (rc 2); --normalize always writes it, right after «children».
router = «하위 라우터(판정 모델이 고름)» {mode: off | shadow | on, judge: "bundled" | [command words]} (default off): an owner
message that reached the bot while its child sessions work in other threads → a judge program picks the child it belongs to.
shadow = judge and record only · on = the picked child gets it too · shadow/on need a judge · off (or children false) = nothing written.
Optional per bot: slack_bot_user_id · model · effort («생각 깊이»: '' = account default, or low · medium · high · xhigh · max) ·
projects («작업 폴더»: up to 20 absolute folders the bot may work in, not its own work_dir · not «/» or HOME itself · no repeats) —
the installer carries them into the bot's config (effort → launch.sh SM_EFFORT · projects → .claude/settings.json additionalDirectories + a rules file).
A bot's work_dir may not be HOME itself or a folder above it (it would hold ~/.slackmod, where the bots' tokens are).
More columns (all optional · --normalize always writes them, in this order, after «import»):
  history {read: bool}                       read the Claude Code conversation history for counts only (default true)
  interview {when: now | later | skip}       ask about the person's work now, later, or not at all (default later)
  lecture {student: bool}                    «인프런 강의 수강생» (written only when true): the wizard skips the columns the lecture
                                             does later and --pending / --lecture-skips name the lecture part (LECTURE_LATER)
  pending [work|projects|recommend|models|memory|slack|effort|bots]   columns left for later (default []) · «bots» = the person
                                             chose «봇은 나중에»: one lead seat with no name / persona yet (source blank)
  recommend {take: [id], declined: [id]}     recommended add-ons taken / declined (ids: a-z 0-9 @ . _ - · default empty)
  memory_setup {starter: bool, starter_path: abs|null, external_probe: ok | fail | not-run}
                                             starter = make the kit's notes folder (default <home>/SlackModWiki · skipped when
                                             wiki.path is set) · external_probe = the connection test of «memory» hindsight / kumiho:
                                             anything but ok → rc 2 (an outside memory is saved only after its test passed)
There is no secret column: a key named like a token / secret / password, or a value shaped like a token, is refused (rc 2) —
the value itself is never printed. Tokens go in only through «slackmod set-token <bot>» in a terminal.
A file that leaves a column out gets that column's recommended default (--normalize) — so a short answers file works.
Standard library only · python 3.8+.
"""
import json
import os
import re
import sys
import unicodedata

NAME = re.compile(r'^[a-z][a-z0-9-]{0,31}$')
ROLE = re.compile(r'^[a-z][a-z0-9-]{0,31}$')
MCP_NAME = re.compile(r'^[a-z][a-z0-9-]{0,40}$')
CHAN = re.compile(r'^[CG][A-Z0-9]{8,12}$')
USER = re.compile(r'^[UW][A-Z0-9]{8,12}$')
GUEST = re.compile(r'^U[A-Z0-9]{8,}$')
MODEL = re.compile(r'^[A-Za-z0-9._\[\]-]{1,60}$')
RECO_ID = re.compile(r'^[a-z0-9][a-z0-9@._-]{0,80}$')                     # recommend take / declined ids
ITEM = re.compile(r'^[a-z0-9-]{1,30}:[A-Za-z0-9._-]{1,100}$')   # detect.sh item ids: kind:name
BAD_PATH_CHARS = set('\n\r\t\'"$`\\')
SECRET_SHAPE = re.compile(r'(?<![A-Za-z0-9])(xox[abprs]-|xapp-|sk-[A-Za-z0-9_-]{10,}|ghp_|gho_|ghs_|github_pat_|AKIA[0-9A-Z]{8}|AIza[0-9A-Za-z_-]{10})')
SECRET_KEY = re.compile(r'token|secret|passw|credential|api[_-]?key|private[_-]?key|auth', re.I)

MODES = ('quick', 'full', 'blank')
MUX = ('auto', 'tmux', 'cmux', 'herdr', 'orca')
BROWSERS = ('playwright', 'aside', 'none')
MEMORIES = ('later', 'hindsight', 'kumiho')
SOURCES = ('import', 'role-default', 'blank')
EFFORTS = ('low', 'medium', 'high', 'xhigh', 'max')   # «생각 깊이» — the same list as slackmod_config.py EFFORTS
INTERVIEW_WHEN = ('now', 'later', 'skip')
PENDING = ('work', 'projects', 'recommend', 'models', 'memory', 'slack', 'effort', 'bots')
PROBES = ('ok', 'fail', 'not-run')
# The wizard's columns that «--section NAME» opens again (install.sh keeps the same list · setup/tests/m6-sections.sh compares them).
# name → (header shown to the person, what it decides, why, what happens when it is left alone). Shown word for word (plan.py --intro).
SECTIONS = (
    ('history', '기록 읽기', 'Claude Code 대화 기록을 읽어 자주 쓰는 도구와 폴더의 횟수만 셀지 정합니다(글 내용은 옮기지 않습니다).',
     '추천 스킬을 내가 실제로 쓰는 것에 맞추려고 씁니다.', '추천이 기본 묶음 기준으로 나옵니다.'),
    ('mux', '창 도구', '봇 창을 띄워 둘 프로그램(tmux 등)을 정합니다.',
     '봇마다 터미널 창 하나가 늘 떠 있어야 Slack 글을 받습니다.', '이 컴퓨터에 깔린 것을 자동으로 씁니다.'),
    ('slack', 'Slack 연결', '봇이 이야기할 Slack 채널 · 주인(나)의 Slack 사용자 ID · 봇마다 쓸 Slack 앱을 정합니다.',
     '봇은 Slack 채널과 DM 으로 일을 받습니다.', '봇은 설치되지만 Slack 에서 부를 수 없습니다.'),
    ('wiki', '위키(노트 앱 폴더)', '봇이 함께 읽을 노트 앱 폴더(위키)를 잇습니다.',
     '봇이 내 노트를 찾아 읽고, 기억할 것을 그 폴더에 둡니다.',
     '봇은 자기 폴더와 기본 기억만 씁니다 — 강의 km 차례에서 위키를 만든 뒤 이 칸을 다시 열면 됩니다.'),
    ('mcp', 'MCP', '봇에 붙일 바깥 도구 연결(MCP)을 기록합니다.',
     '위키 검색 같은 바깥 도구를 봇이 쓰게 하려는 기록입니다(1판은 연결 안내만 드립니다).', '바깥 도구 없이 돕니다.'),
    ('codex', '코덱스', 'OpenAI 의 Codex CLI 를 쓸 계획인지 기록합니다(이 마법사는 코덱스를 설치하지 않습니다).',
     '점검 표가 codex 명령이 이 컴퓨터에 있는지 함께 보여 줍니다.', '봇은 같게 돕니다(1판은 봇과 자동 연결 안 함).'),
    ('doctor', '점검 스킬', '설치 상태를 읽기만 해서 표로 보여 주는 점검 스킬을 봇 폴더에 넣을지 정합니다.',
     '«봇 점검» 이라고 말하면 창 도구 · 로그인 · Slack 토큰 · 채널 상태를 한 번에 봅니다.', '봇 폴더에 점검 스킬이 들어가지 않습니다.'),
    ('browser', '브라우저', '봇이 웹 페이지를 열어 볼 도구(playwright · Aside · 안 씀)를 정합니다.',
     'Aside 를 고르면 Slack 앱 만들기도 브라우저로 대신 할 수 있습니다.', 'playwright(기본)가 들어갑니다.'),
    ('memory', '기억', '봇이 기억을 어디에 둘지(기본 기억 · 노트 앱 폴더 · Hindsight 같은 바깥 기억 프로그램) 정합니다.',
     '봇이 지난 일을 다음 대화에서도 이어 알게 하려고 씁니다.',
     'Claude Code 기본 기억을 쓰고, 노트 앱 폴더도 없으면 빈 노트 폴더 틀(~/SlackModWiki)을 넣습니다 — 바깥 기억은 따로 설치한 뒤 이 칸을 다시 열면 됩니다.'),
    ('children', '하위 세션 쓰기', '봇이 여러 단계 일을 스레드마다 하위 세션에 맡길지(켬 · 끔)와, 하위를 연 스레드에 남길 한 줄(여는 말)을 정합니다.',
     '긴 일을 맡겨도 봇 본 창이 다른 글을 계속 받게 하려고 씁니다.', '켬(기본)으로 둡니다.'),
    ('router', '하위 라우터', '주인이 쓴 글이 다른 스레드에서 일하는 하위 세션의 일이면, 판정 모델이 그 하위를 골라 넘겨 줄지 정합니다.',
     '같은 이야기를 하위 세션에 다시 옮겨 적지 않게 하려고 씁니다.', '주인 글은 늘 봇 본 창이 받습니다.'),
    ('recommend', '추천 스킬', '봇 폴더에 더 넣을 추천 스킬을 고릅니다.',
     '하시는 일에 맞는 스킬을 처음부터 갖춰 두려고 씁니다.', '기본 묶음만 들어갑니다.'),
    ('projects', '작업 폴더 잇기', '봇이 열 수 있는 작업 폴더를 잇습니다. 봇은 자기 폴더 하나만 보고, 이은 폴더 밖은 열지 않습니다.',
     '평소 일하는 폴더(문서 폴더 · 코드 폴더 · 강의 연습 볼트)의 파일을 봇이 읽고 그 안에서 일하게 하려고 씁니다.',
     '봇은 자기 폴더 안에서만 일합니다.'),
    ('effort', '생각 깊이', '봇마다 생각 깊이를 정합니다. 깊을수록 답이 좋아지지만 느리고 사용량이 늘어납니다.',
     '가벼운 일을 맡는 봇과 깊게 따지는 봇을 다르게 두려고 씁니다.', '계정 기본값(Claude Code 에서 정한 값)을 씁니다.'),
    ('models', '쓸 수 있는 모델', '봇마다 쓸 모델을 고릅니다 — 이 계정에서 실제로 불러지는 모델 이름을 먼저 보여 줍니다.',
     '봇마다 모델을 따로 고를 때만 필요합니다.', '계정 기본 모델을 씁니다.'),
    ('work', '업무 묻기', '하시는 일을 다섯 가지 여쭙니다(3분쯤).',
     '봇이 일을 잘 돕도록 봇 규칙 글과 추천에 씁니다.', '봇이 Slack 첫 대화에서 다시 여쭙니다.'),
    ('bots', '봇 만들기', '봇의 수 · 이름 · 역할 · 성격을 정합니다.',
     '봇마다 자기 폴더 · 규칙 글 · Slack 앱이 따로 생깁니다.',
     '«봇은 나중에»로 두면 이름 · 성격 없는 lead 자리 하나로 설치되고, Slack 연결 · 하위 세션 · 하위 라우터는 고른 대로 돕니다 — 이름만 바꾸려면 slackmod rename.'),
)
SECTION_NAMES = tuple(s[0] for s in SECTIONS)
# 수강생 = these columns are not asked at install: the lecture does them later. The places are the lecture plan's own names
# (2026-11-30 plan · 0부·1부 cards = 5th draft · 4부 bot making = 잠정) — change them here only.
# 주인 12-02 17:57 «설치 마법사 마지막에 ‘새 tmux창 열거나 새 ubuntu창 열어서, lead 입력하기’라고 띄워 주세요» — his words
# (spacing only) · the one place: the end screen (--start-line), the 수강생 lines, the summary-table row and doctor.sh say it the same.
# Why a NEW window: the wizard's own window is Claude Code (a bot name there is refused) and the bot-name alias loads in new shells.
LEAD_START = '새 tmux 창을 열거나 새 Ubuntu 창을 열어서, {bot} 입력하기'
START_MAC = '(맥은 Ubuntu 창 대신 새 터미널 창)'
# 주인 12-03 00:40 «뭘 입력해야 하는 지 안나와 있는데요?» — the bot window's first two screens are English and the
# cursor starts on «No, exit» (slackmod/bin/slackmod first_screens · measured 10-25): say it right after the start line.
FIRST_SCREENS = ('처음 켤 때 봇 창에 영어 확인 창이 두 번 뜹니다(«Yes, I trust this folder» · «Yes, I accept») — 아래 화살표로 «Yes» 를'
                 ' 고른 뒤 Enter 를 누르세요. 그냥 Enter 는 «No, exit» 라서 봇이 꺼집니다(처음 한 번만 묻습니다).')
# 수강생: the next lecture step (plugins) runs in this same window after the wizard's Claude Code is closed
LECTURE_NEXT = '다음 강의(플러그인 설치)는 이 마법사 창에서 /exit 를 쳐서 닫은 뒤, 같은 창에서 claude 를 쳐서 엽니다.'
# WSL (주인 12-12 강의): the root install.sh opened this wizard as a child (MODS_SETUP_SAME_WINDOW=1) and, after /exit, opens a fresh
# shell in the same window that reads the shell settings file — so the bot name works there too. LEAD_START stays as it is.
SAME_WINDOW = '이 마법사 창에서 /exit 를 쳐서 닫은 뒤, 같은 창에서 바로 {bot} 입력해도 됩니다(설치기가 셸 설정을 다시 읽은 새 셸을 이 창에 엽니다).'
LECTURE_LATER = (
    ('slack', '강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 Slack 앱을 만들고 잇습니다 — 그때까지는 ' + LEAD_START.format(bot='lead') + '(Slack 없이 켜짐)'),
    ('children', '강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 Slack 과 함께 정합니다'),
    ('router', '강의 4부 «4-9 실습: 총괄 봇을 Slack 에 잇기»에서 Slack 과 함께 정합니다'),
    ('wiki', '강의 2부 «2-12 km 설치와 첫 설정»에서 노트 앱 폴더(위키)를 만들고 잇습니다'),
    ('memory', '강의 2부 «2-4 메모리 도구»에서 바깥 기억을 다루고 그때 잇습니다 — 지금은 Claude Code 기본 기억만 씁니다'),
    ('projects', '뒤 강의에서 작업 폴더를 잇습니다 — 지금은 봇이 자기 폴더 안에서만 일합니다'),
    ('effort', '강의 1부 «1-4» 에서 추론 정도(생각 깊이)를 다룹니다 — 지금은 계정 기본값을 씁니다'),
    ('models', '강의 1부 «1-4» 에서 모델 고르기를 다룹니다 — 지금은 계정 기본 모델을 씁니다'),
    ('bots', '강의 4부 봇 만들기(ThisCode / ThisCodex)에서 봇 이름 · 성격을 정합니다 — 지금은 lead 하나로 시작합니다'),
    ('work', '강의 4부 봇 만들기에서 하시는 일을 여쭙니다'),
)
LECTURE_PENDING = ('slack', 'bots', 'work', 'projects', 'memory')   # the wizard writes these into «pending» for a 수강생
# 주인 12-02 23:23 «star추천 링크도 주고» — the end screen (general and 수강생) shows these just before the start line.
# mod for slack = the remote of the copy the person cloned (measured at run time · the public tree names no owner account);
# OpenCodex = the npm «repository» of @bitkyc08/opencodex (measured 12-02).
STAR_HEAD = '도움이 되셨다면 GitHub 에서 별(Star)을 눌러 응원해 주세요:'
STAR_OPENCODEX = '  - OpenCodex(lidge-jun 님): https://github.com/lidge-jun/opencodex'
STAR_NO_REMOTE = '  - mod for slack: 이 마법사를 받아 온 GitHub 저장소'
_GH = re.compile(r'^(?:https://(?:[^@/\s]+@)?github\.com/|ssh://git@github\.com/|git@github\.com:)([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$')


def star_repo(repo=None):
    """«OWNER/REPO» of the installed copy's github.com origin remote, or '' (no remote · not github · git missing)."""
    import subprocess
    root = repo or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    url = ''
    try:
        p = subprocess.run(['git', '-C', root, 'remote', 'get-url', 'origin'], capture_output=True, text=True, timeout=10)
        url = p.stdout.strip() if p.returncode == 0 else ''
    except (OSError, subprocess.SubprocessError):
        url = ''
    m = _GH.match(url)
    return '%s/%s' % (m.group(1), m.group(2)) if m else ''


def star_lines(repo=None):
    slug = star_repo(repo)
    mine = '  - mod for slack: https://github.com/%s' % slug if slug else STAR_NO_REMOTE
    return [STAR_HEAD, mine, STAR_OPENCODEX]


def lecture_skip_lines():
    heads = dict((s[0], s[1]) for s in SECTIONS)
    out = ['인프런 강의 수강생이라 아래 칸은 지금 묻지 않습니다(강의에서 그 차례에 합니다):']
    for key, where in LECTURE_LATER:
        out.append('  - %s: 이 부분은 %s.' % (heads[key], where))
    out.append('봇은 lead 하나로 만듭니다(설치 뒤 ' + LEAD_START.format(bot='lead') + ' — Slack 에 잇기 전에는 Slack 없이 켜짐) — 이름은 나중에 «slackmod rename lead <새 이름>», 성격은 봇 작업 폴더의 persona.md 와 CLAUDE.md 에서 바꿉니다.')
    return out


def start_lines(st):
    """The wizard's last line(s): how to start each bot (normalized st · no bots = nothing)."""
    out = []
    for b in st.get('bots', []):
        line = '봇 켜기: ' + LEAD_START.format(bot=b['name']) + ' ' + START_MAC
        if not st['slack']['enabled']:
            line += ' — Slack 없이 켜집니다'
        else:
            line += ' — Slack 토큰을 넣은 뒤에 켜집니다'
        out.append(line)
    if out and os.environ.get('MODS_SETUP_SAME_WINDOW') == '1':
        out.append(SAME_WINDOW.format(bot=' · '.join(b['name'] for b in st.get('bots', []))))
    if out:
        out.append(FIRST_SCREENS)
    if (st.get('lecture') or {}).get('student') is True:
        out.append(LECTURE_NEXT)
    return out


def section_intro(name):
    """The fixed three lines for «--section NAME» (None = unknown name)."""
    for key, head, what, why, skip in SECTIONS:
        if key == name:
            return ['[%s] %s' % (head, what), '왜: ' + why, '안 하면: ' + skip]
    return None


def pending_lines(st, repo=None):
    """The end screen's list: columns left for later, then columns left at the account default (normalized st)."""
    heads = dict((s[0], s[1]) for s in SECTIONS)
    where = 'cd "%s" && ' % repo.replace('"', '\\"') if repo else ''
    later = [p for p in st.get('pending', [])]
    if not st['slack']['enabled'] and 'slack' not in later:
        later.append('slack')
    if not st['wiki'].get('path') and st['mode'] != 'blank':
        later.append('wiki')
    defaults = []
    bots = st.get('bots', [])
    if bots and 'effort' not in later and not any(b.get('effort') for b in bots):
        defaults.append('effort')
    if bots and 'models' not in later and not any(b.get('model') for b in bots):
        defaults.append('models')
    student = isinstance(st.get('lecture'), dict) and st['lecture'].get('student') is True
    where_l = dict(LECTURE_LATER) if student else {}
    if student:
        later += [k for k in ('children', 'router') if k not in later]
    out = ['나중에로 넘긴 것 %d개%s' % (len(later), ' — 다시 열려면 터미널에서:' if later else '')]
    for p in later:
        if p in where_l:
            out.append('  - %s: 이 부분은 %s · 다시 열기: %sbash install.sh --section %s' % (heads[p], where_l[p], where, p))
            if p == 'bots':
                out.append('    (이름만 바꾸려면 slackmod rename lead <새 이름> · 성격 = 봇 작업 폴더의 persona.md · CLAUDE.md)')
        elif p == 'bots':
            out.append('  - 봇 만들기(이름 · 성격): 강의에서는 5장에서 ThisCode / ThisCodex 로 만듭니다 · 이 설치기로 정하려면 %sbash install.sh --section bots' % where)
        else:
            out.append('  - %s: %sbash install.sh --section %s' % (heads[p], where, p))
    if defaults:
        out.append('계정 기본값으로 둔 것 %d개 — 바꾸려면:' % len(defaults))
        for p in defaults:
            if p in where_l:
                out.append('  - %s: 이 부분은 %s · 다시 열기: %sbash install.sh --section %s' % (heads[p], where_l[p], where, p))
            else:
                out.append('  - %s: %sbash install.sh --section %s' % (heads[p], where, p))
    if st.get('pending'):
        out.append('미룬 칸(%s)을 한 번에 이어 하려면: %sbash install.sh --resume' % (' · '.join(heads[p] for p in st['pending']), where))
    if not repo:
        out.append('(설치 킷 폴더 — install.sh 가 있는 폴더 — 에서 칩니다)')
    return out
EXTERNAL_MEMORIES = ('hindsight', 'kumiho')       # outside memory services: saved only after the connection test passed
MAX_PROJECTS = 20
ROLE_DEFAULTS = ('lead', 'watch', 'research')   # 총괄 · 감시/일정 · 조사
RESERVED_NAMES = ('slackmod', 'allbots', 'allbots-stop')
ROUTER_MODES = ('off', 'shadow', 'on')           # 끔 · 기록만 · 켬 (the harness's own words — any other word would read as off)
BUNDLED_JUDGE = 'bundled'                        # the example judge the kit installs (it reads its key from the bot's .env)
CHILDREN_OPEN_DEFAULT = '하위 세션이 맡았어요'      # the text inside «» on port/templates/main-contract.md line 9
CHILDREN_OPEN_MAX = 80
KEYS = {'': ('schema', 'mode', 'mux', 'slack', 'wiki', 'mcp', 'codex', 'doctor', 'browser', 'memory', 'children', 'children_open', 'router', 'bots', 'import',
             'history', 'interview', 'pending', 'recommend', 'memory_setup', 'lecture'),
        'slack': ('enabled', 'channel_id', 'owner_user_id', 'guests'),
        'wiki': ('path',), 'import': ('from', 'to'), 'router': ('mode', 'judge'),
        'history': ('read',), 'interview': ('when',), 'recommend': ('take', 'declined'),
        'memory_setup': ('starter', 'starter_path', 'external_probe'), 'lecture': ('student',),
        'bot': ('name', 'role', 'work_dir', 'source', 'persona_dir', 'slack_bot_user_id', 'model', 'effort', 'projects')}


def safe_key(k):
    # a key name is echoed in messages — never one that is itself token-shaped
    k = str(k)
    return '<token-shaped name>' if SECRET_SHAPE.search(k) else k


def secret_findings(node, where='setup'):
    out = []
    if isinstance(node, dict):
        for k, v in node.items():
            k = safe_key(k)
            if SECRET_KEY.search(k):
                out.append('%s.%s: 비밀값 칸은 없습니다 — 토큰은 터미널의 «slackmod set-token» 으로만 넣습니다' % (where, k))
            elif k == '<token-shaped name>':
                out.append('%s: 칸 이름이 토큰·키 꼴로 보입니다(looks like a secret)' % where)
            out.extend(secret_findings(v, '%s.%s' % (where, k)))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            out.extend(secret_findings(v, '%s[%d]' % (where, i)))
    elif isinstance(node, str) and SECRET_SHAPE.search(node):
        out.append('%s: 토큰·키 꼴로 보이는 값입니다(looks like a secret) — 여기에 적지 마세요' % where)
    return out


def expand(p, home):
    if isinstance(p, str) and p.startswith('~/'):
        return home + p[1:]
    return p


def holds(folder, p):
    """folder is p or a folder above p (normalized absolute paths)."""
    return p == folder or p.startswith(folder.rstrip('/') + '/')


def abs_ok(p):
    return isinstance(p, str) and p.startswith('/') and not any(c in BAD_PATH_CHARS for c in p) and '..' not in p.split('/')


def unknown_keys(d, allowed, where):
    return ['%s.%s: 모르는 칸입니다(없애거나 이름을 확인하세요)' % (where, safe_key(k)) for k in d if k not in allowed]


def judge_words_ok(j):
    # a judge command = 1~16 words, each one line of 1~300 characters, the first not an option (the harness runs it without a shell)
    return (isinstance(j, list) and 1 <= len(j) <= 16 and all(isinstance(x, str) and 0 < len(x) <= 300 and not any(c in x for c in '\n\r\t\0') for x in j)
            and not j[0].startswith('-'))


def children_open_problems(v, where):
    # one line, 1~80 characters, not only spaces · no control character (line break · tab · NUL …) · no «» (they mark the spot in contract.md)
    # · a token-shaped value is already refused by secret_findings() above (one message, never the value) — nothing more to say here
    if not isinstance(v, str):
        return [where + ': 문자열이어야 합니다 — 스레드에 남길 여는 말 한 줄(1~%d자)' % CHILDREN_OPEN_MAX]
    if SECRET_SHAPE.search(v):
        return []
    if not 1 <= len(v) <= CHILDREN_OPEN_MAX or not v.strip():
        return [where + ': 1~%d자여야 합니다(공백만은 안 됨)' % CHILDREN_OPEN_MAX]
    if any(unicodedata.category(c) in ('Cc', 'Zl', 'Zp') for c in v):
        return [where + ': 한 줄이어야 합니다 — 줄바꿈 · 탭 같은 제어 문자는 넣을 수 없습니다']
    if '«' in v or '»' in v:
        return [where + ': « » 는 넣을 수 없습니다(규칙 글에서 이 글의 자리를 표시하는 괄호입니다)']
    return []


def router_problems(rt, where):
    if not isinstance(rt, dict):
        return [where + ': 객체여야 합니다 — {"mode": "off"} 꼴']
    out = unknown_keys(rt, KEYS['router'], where)
    mode = rt.get('mode', 'off')
    if mode not in ROUTER_MODES:
        out.append(where + '.mode: off · shadow · on 중 하나(끔 · 기록만 · 켬)')
    j = rt.get('judge')
    if j is not None and j != BUNDLED_JUDGE and not judge_words_ok(j):
        out.append(where + '.judge: "bundled"(동봉 판정기) 또는 판정 명령 낱말 목록(1~16개 · 한 줄씩 · 첫 낱말은 프로그램)')
    elif j is None and mode in ('shadow', 'on'):
        out.append(where + '.judge: 기록만·켬 은 판정기가 있어야 합니다 — "bundled"(동봉 판정기) 또는 판정 명령 낱말 목록')
    return out


def new_column_problems(st, home):
    """history · interview · pending · recommend · memory_setup (+ the outside-memory rule) → problem lines."""
    out = []
    for key, sub, word in (('history', 'read', None), ('interview', 'when', INTERVIEW_WHEN), ('lecture', 'student', None)):
        if key not in st:
            continue
        v = st[key]
        if not isinstance(v, dict):
            out.append('setup.%s: 객체여야 합니다' % key)
            continue
        out += unknown_keys(v, KEYS[key], 'setup.' + key)
        if sub in v:
            if word is None and not isinstance(v[sub], bool):
                out.append('setup.%s.%s: true 또는 false' % (key, sub))
            elif word is not None and v[sub] not in word:
                out.append('setup.%s.%s: %s 중 하나' % (key, sub, ' · '.join(word)))
    pend = st.get('pending', [])
    if not isinstance(pend, list) or any(x not in PENDING for x in pend) or len(set(map(str, pend))) != len(pend):
        out.append('setup.pending: 나중에 할 칸 이름 목록(%s 중 · 중복 없음)' % ' · '.join(PENDING))
    rc = st.get('recommend', {})
    if not isinstance(rc, dict):
        out.append('setup.recommend: 객체여야 합니다 — {"take": [], "declined": []} 꼴')
    else:
        out += unknown_keys(rc, KEYS['recommend'], 'setup.recommend')
        for k in ('take', 'declined'):
            v = rc.get(k, [])
            if (not isinstance(v, list) or len(v) > 200 or len(set(map(str, v))) != len(v)
                    or any(not isinstance(x, str) or not RECO_ID.fullmatch(x) or SECRET_SHAPE.search(x) for x in v)):
                out.append('setup.recommend.%s: 추천 항목 id 목록(소문자·숫자·@ . _ - · 중복 없음)' % k)
    ms = st.get('memory_setup', {})
    probe = 'not-run'
    if not isinstance(ms, dict):
        out.append('setup.memory_setup: 객체여야 합니다 — {"starter": false, "starter_path": null, "external_probe": "not-run"} 꼴')
    else:
        out += unknown_keys(ms, KEYS['memory_setup'], 'setup.memory_setup')
        if 'starter' in ms and not isinstance(ms['starter'], bool):
            out.append('setup.memory_setup.starter: true 또는 false (기본 노트 폴더 만들기)')
        sp = ms.get('starter_path')
        if sp is not None and not abs_ok(expand(sp, home)):
            out.append('setup.memory_setup.starter_path: 노트 폴더의 절대 경로, 또는 null(기본 <홈>/SlackModWiki)')
        probe = ms.get('external_probe', 'not-run')
        if probe not in PROBES:
            out.append('setup.memory_setup.external_probe: ok · fail · not-run 중 하나')
    if st.get('memory') in EXTERNAL_MEMORIES and probe != 'ok':
        out.append('setup.memory: 연결 시험이 통과하지 않아 저장하지 않습니다 — 나중에로 두세요 (memory «later» · '
                   '연결 시험 통과 = memory_setup.external_probe «ok»)')
    return out


def check(st, home):
    """→ list of problem lines (empty = usable). `st` is the loaded JSON value."""
    if not isinstance(st, dict):
        return ['setup: 최상위가 JSON 객체여야 합니다']
    out = secret_findings(st)
    if st.get('schema') != 1:
        out.append('setup.schema: 1 이어야 합니다')
    out += unknown_keys(st, KEYS[''], 'setup')
    mode = st.get('mode', 'quick')
    if mode not in MODES:
        out.append('setup.mode: quick · full · blank 중 하나')
    if st.get('mux', 'auto') not in MUX:
        out.append('setup.mux: ' + ' · '.join(MUX) + ' 중 하나')
    if st.get('browser', 'playwright') not in BROWSERS:
        out.append('setup.browser: ' + ' · '.join(BROWSERS) + ' 중 하나')
    if st.get('memory', 'later') not in MEMORIES:
        out.append('setup.memory: ' + ' · '.join(MEMORIES) + ' 중 하나')
    for k in ('codex', 'doctor', 'children'):
        if k in st and not isinstance(st[k], bool):
            out.append('setup.%s: true 또는 false' % k)
    if 'children_open' in st:
        out += children_open_problems(st['children_open'], 'setup.children_open')
    if 'router' in st:
        out += router_problems(st['router'], 'setup.router')
    out += new_column_problems(st, home)
    mcp = st.get('mcp', [])
    if not isinstance(mcp, list) or len(mcp) > 8 or any(not isinstance(x, str) or not MCP_NAME.fullmatch(x) for x in mcp):
        out.append('setup.mcp: 이름 목록(소문자·숫자·-, 최대 8개)')
    # wiki
    wiki = st.get('wiki', {})
    if not isinstance(wiki, dict):
        out.append('setup.wiki: 객체여야 합니다')
    else:
        out += unknown_keys(wiki, KEYS['wiki'], 'setup.wiki')
        wp = wiki.get('path')
        if wp is not None and not abs_ok(expand(wp, home)):
            out.append('setup.wiki.path: 위키 폴더의 절대 경로, 또는 null(위키 없음)')
    # slack
    sl = st.get('slack', {})
    owner = ''
    if not isinstance(sl, dict):
        out.append('setup.slack: 객체여야 합니다')
    else:
        out += unknown_keys(sl, KEYS['slack'], 'setup.slack')
        enabled = sl.get('enabled', bool(sl.get('channel_id') or sl.get('owner_user_id')))
        if not isinstance(enabled, bool):
            out.append('setup.slack.enabled: true 또는 false')
            enabled = True
        ch, owner = sl.get('channel_id'), sl.get('owner_user_id')
        for key, val, rx, hint in (('channel_id', ch, CHAN, '채널 ID(C 로 시작)'), ('owner_user_id', owner, USER, '봇에게 말할 사람의 Slack 사용자 ID(U 로 시작)')):
            if enabled or val not in ('', None):
                if not isinstance(val, str) or not rx.fullmatch(val):
                    out.append('setup.slack.%s: %s — Slack 연결을 건너뛰려면 enabled 를 false 로' % (key, hint))
        owner = owner if isinstance(owner, str) else ''
        g = sl.get('guests', [])
        if not isinstance(g, list) or len(g) > 50 or any(not isinstance(x, str) or not GUEST.fullmatch(x) for x in g) or len(set(map(str, g))) != len(g):
            out.append('setup.slack.guests: Slack 사용자 ID 목록(U 로 시작 · 중복 없음 · 빈 목록 = 손님 없음)')
        elif owner and owner in g:
            out.append('setup.slack.guests: 주인(owner_user_id) 은 손님 목록에 넣지 않습니다')
    # import
    imp = st.get('import', {})
    if not isinstance(imp, dict):
        out.append('setup.import: 객체여야 합니다')
    else:
        out += unknown_keys(imp, KEYS['import'], 'setup.import')
        fr = imp.get('from', [])
        if not isinstance(fr, list) or len(fr) > 200 or any(not isinstance(x, str) or not ITEM.fullmatch(x) for x in fr):
            out.append('setup.import.from: 가져올 항목 이름 목록(kind:name 꼴 — detect.sh 가 알려 준 것)')
        to = imp.get('to')
        if to is not None and not abs_ok(expand(to, home)):
            out.append('setup.import.to: 사본을 둘 폴더의 절대 경로 또는 null')
    # bots
    bots = st.get('bots')
    if bots is None:
        bots = []   # a missing column — normalize() fills the role defaults (quick / full)
    if not isinstance(bots, list):
        out.append('setup.bots: 목록이어야 합니다')
        bots = []
    if mode == 'blank' and bots:
        out.append('setup.bots: 빈 판(blank)은 봇이 0 이어야 합니다')
    if len(bots) > 4:
        out.append('setup.bots: 봇은 최대 4개')
    if 'bots' in st and mode != 'blank' and isinstance(st['bots'], list) and len(st['bots']) == 0:
        out.append('setup.bots: 빈 판이 아니면 봇이 1~4개 필요합니다(없으면 칸을 아예 빼면 역할 기본값 셋)')
    names, wds = [], []
    for i, b in enumerate(bots):
        where = 'setup.bots[%d]' % i
        if not isinstance(b, dict):
            out.append(where + ': 객체여야 합니다')
            continue
        out += unknown_keys(b, KEYS['bot'], where)
        n = b.get('name')
        if not isinstance(n, str) or not NAME.fullmatch(n):
            out.append(where + '.name: 소문자 영문으로 시작, 소문자·숫자·- 만, 1~32자')
        elif n in RESERVED_NAMES:
            out.append(where + '.name: «%s» 는 예약된 이름입니다' % n)
        elif n in names:
            out.append(where + '.name: 같은 이름이 두 번 있습니다')
        else:
            names.append(n)
        if 'role' in b and (not isinstance(b['role'], str) or not ROLE.fullmatch(b['role'])):
            out.append(where + '.role: 소문자·숫자·- (예: lead · watch · research)')
        if b.get('source', 'blank') not in SOURCES:
            out.append(where + '.source: import · role-default · blank 중 하나')
        for key in ('work_dir', 'persona_dir'):
            if key in b and not abs_ok(expand(b[key], home)):
                out.append(where + '.' + key + ': 절대 경로(따옴표·$·공백 제어문자 없이)')
        wd = expand(b.get('work_dir'), home) if isinstance(b.get('work_dir'), str) else (home + '/bots/' + n if isinstance(n, str) else None)
        if wd is not None:
            if wd in wds:
                out.append(where + '.work_dir: 다른 봇과 같은 폴더입니다')
            wds.append(wd)
            # HOME itself, or a folder above it, would hold ~/.slackmod (the bots' tokens) inside the bot's own folder
            if abs_ok(wd) and holds(os.path.normpath(wd), os.path.join(home, '.slackmod')):
                out.append(where + '.work_dir: 봇 작업 폴더를 홈 폴더 전체로 둘 수 없습니다 — 그 안의 폴더 하나를 고르세요')
        sid = b.get('slack_bot_user_id', '')
        if sid not in ('', None) and (not isinstance(sid, str) or not USER.fullmatch(sid)):
            out.append(where + '.slack_bot_user_id: 비우거나 봇의 Slack 사용자 ID(U 로 시작)')
        if owner and sid == owner:
            out.append(where + '.slack_bot_user_id: 사람(owner_user_id)의 ID 와 같습니다')
        m = b.get('model', '')
        if m not in ('', None) and (not isinstance(m, str) or not MODEL.fullmatch(m)):
            out.append(where + '.model: 비우거나 sonnet · opus 같은 모델 이름')
        e = b.get('effort', '')
        if e not in ('', None) and e not in EFFORTS:
            out.append(where + '.effort: 비우거나(계정 기본) ' + ' · '.join(EFFORTS) + ' 중 하나')
        if 'projects' in b:
            pj = b['projects']
            exp = [expand(x, home) if isinstance(x, str) else x for x in pj] if isinstance(pj, list) else None
            if (exp is None or len(exp) > MAX_PROJECTS or any(not abs_ok(x) for x in exp)
                    or len(set(os.path.normpath(x) for x in exp)) != len(exp)):
                out.append(where + '.projects: 작업 폴더 절대 경로 목록(최대 %d개 · 중복 없음 · 따옴표·$ 없이)' % MAX_PROJECTS)
            elif wd is not None and os.path.normpath(wd) in [os.path.normpath(x) for x in exp]:
                out.append(where + '.projects: 봇 자신의 폴더(work_dir)는 작업 폴더 목록에 넣지 않습니다')
            elif any(os.path.normpath(x) in ('/', home) for x in exp):
                out.append(where + '.projects: «/» 나 홈 폴더 전체는 작업 폴더로 둘 수 없습니다 — 그 안의 폴더 하나를 고르세요')
    for n in names:
        if n + '-stop' in names:
            out.append('setup.bots: «%s» 와 «%s» 는 꺼짐 이름(…-stop)이 겹칩니다' % (n, n + '-stop'))
    return out


def normalize(st, home):
    """Fill every defaulted column (call only after check() is empty). Order is fixed so the same input prints the same bytes."""
    mode = st.get('mode', 'quick')
    sl = st.get('slack', {}) if isinstance(st.get('slack'), dict) else {}
    enabled = sl.get('enabled', bool(sl.get('channel_id') or sl.get('owner_user_id')))
    wiki = st.get('wiki', {}) if isinstance(st.get('wiki'), dict) else {}
    imp = st.get('import', {}) if isinstance(st.get('import'), dict) else {}
    rt = st.get('router', {}) if isinstance(st.get('router'), dict) else {}
    hist = st.get('history', {}) if isinstance(st.get('history'), dict) else {}
    iv = st.get('interview', {}) if isinstance(st.get('interview'), dict) else {}
    rc = st.get('recommend', {}) if isinstance(st.get('recommend'), dict) else {}
    ms = st.get('memory_setup', {}) if isinstance(st.get('memory_setup'), dict) else {}
    starter = ms.get('starter', False)
    sp = expand(ms.get('starter_path'), home) if ms.get('starter_path') else None
    if starter and sp is None:
        sp = home + '/SlackModWiki'   # the kit's notes folder (port/templates/starter-wiki) — skipped by the installer when wiki.path is set
    wp = wiki.get('path')
    bots_in = st.get('bots')
    if bots_in is None:
        bots_in = [] if mode == 'blank' else [{'name': r, 'role': r, 'source': 'role-default'} for r in ROLE_DEFAULTS]
    bots = []
    for b in bots_in:
        n = b['name']
        wd = expand(b.get('work_dir') or home + '/bots/' + n, home)
        row = {'name': n, 'role': b.get('role', 'custom'), 'work_dir': wd, 'source': b.get('source', 'blank'),
               'persona_dir': expand(b.get('persona_dir') or wd, home)}
        for opt in ('slack_bot_user_id', 'model'):
            if b.get(opt):
                row[opt] = b[opt]
        row['effort'] = b.get('effort') or ''
        row['projects'] = [expand(x, home) for x in b.get('projects') or []]
        bots.append(row)
    return {
        'schema': 1, 'mode': mode, 'mux': st.get('mux', 'auto'),
        'slack': {'enabled': enabled, 'channel_id': sl.get('channel_id') or '', 'owner_user_id': sl.get('owner_user_id') or '',
                  'guests': sl.get('guests', [])},
        'wiki': {'path': expand(wp, home) if wp else None},
        'mcp': st.get('mcp', []), 'codex': st.get('codex', False), 'doctor': st.get('doctor', True),
        'browser': st.get('browser', 'playwright'), 'memory': st.get('memory', 'later'), 'children': st.get('children', True),
        'children_open': st.get('children_open', CHILDREN_OPEN_DEFAULT),
        'router': {'mode': rt.get('mode', 'off'), 'judge': rt.get('judge')},
        'bots': bots,
        'import': {'from': imp.get('from', []), 'to': expand(imp.get('to'), home) if imp.get('to') else None},
        'history': {'read': hist.get('read', True)},
        'interview': {'when': iv.get('when', 'later')},
        'pending': list(st.get('pending', [])),
        'recommend': {'take': list(rc.get('take', [])), 'declined': list(rc.get('declined', []))},
        'memory_setup': {'starter': starter, 'starter_path': sp, 'external_probe': ms.get('external_probe', 'not-run')},
        **({'lecture': {'student': True}} if isinstance(st.get('lecture'), dict) and st['lecture'].get('student') is True else {}),
    }


def main(argv):
    path, home, out_path, do_norm, do_pending, repo = None, os.path.normpath(os.path.expanduser('~')), None, False, False, None
    do_start = do_star = False
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--normalize':
            do_norm = True
        elif a == '--out' and i + 1 < len(argv):
            out_path = argv[i + 1]; i += 1
        elif a == '--home' and i + 1 < len(argv):
            home = os.path.normpath(argv[i + 1]); i += 1
        elif a == '--intro' and i + 1 < len(argv):
            lines = section_intro(argv[i + 1])
            if lines is None:
                print('plan.py: 모르는 칸 이름 %s — 쓸 수 있는 이름: %s' % (argv[i + 1], ' · '.join(SECTION_NAMES)), file=sys.stderr)
                return 2
            print('\n'.join(lines))
            return 0
        elif a == '--lecture-skips':
            print('\n'.join(lecture_skip_lines()))
            return 0
        elif a == '--star-line':
            do_star = True
        elif a == '--star-repo':
            do_star = 'repo'
        elif a == '--pending':
            do_pending = True
        elif a == '--start-line':
            do_start = True
        elif a == '--repo' and i + 1 < len(argv):
            repo = argv[i + 1]; i += 1
        elif a in ('-h', '--help'):
            print(__doc__.strip())
            return 0
        elif path is None and not a.startswith('--'):
            path = a
        else:
            print('plan.py: 모르는 옵션 ' + a, file=sys.stderr)
            return 2
        i += 1
    if do_star == 'repo':
        slug = star_repo(repo)
        if slug:
            print(slug)
        return 0
    if do_star:
        print('\n'.join(star_lines(repo)))
        return 0
    if not path:
        print('plan.py: setup.json 경로를 주세요', file=sys.stderr)
        return 2
    try:
        with open(path, encoding='utf-8') as f:
            st = json.load(f)
    except FileNotFoundError:
        print('  - %s: 파일이 없습니다' % path)
        return 2
    except ValueError as exc:
        print('  - %s: JSON 이 아닙니다(%s · %s 째 줄)' % (path, type(exc).__name__, getattr(exc, 'lineno', '?')))
        return 2
    probs = check(st, home)
    if probs:
        for p in probs:
            print('  - ' + p)
        return 2
    norm = normalize(st, home)
    text = json.dumps(norm, indent=2, ensure_ascii=False) + '\n'
    if do_pending:
        print('\n'.join(pending_lines(norm, repo)))
        return 0
    if do_start:
        lines = start_lines(norm)
        if lines:
            print('\n'.join(lines))
        return 0
    if out_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        tmp = out_path + '.tmp-%d' % os.getpid()
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(text)
        os.chmod(tmp, 0o644)
        os.replace(tmp, out_path)
        print('OK %s (모드 %s · 봇 %d · Slack %s)' % (out_path, norm['mode'], len(norm['bots']), '연결' if norm['slack']['enabled'] else '나중에'))
    elif do_norm:
        sys.stdout.write(text)
    else:
        print('OK (모드 %s · 봇 %d · Slack %s)' % (norm['mode'], len(norm['bots']), '연결' if norm['slack']['enabled'] else '나중에'))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
