#!/usr/bin/env python3
"""slack-app-auto.py — setup wizard: make one bot's Slack app in the user's own browser, stopping before any token.

  python3 -I slack-app-auto.py check                       rc 0 = a browser tool the wizard can drive is here (Aside)
  python3 -I slack-app-auto.py manifest --bot NAME          print the manifest with the bot's names in it
  python3 -I slack-app-auto.py run --bot NAME [--wait SEC] [--keys] [--install-wait SEC] [--root DIR]
                                                            do it (one Aside session · see below)

«run» opens ONE «aside repl» session and feeds it slack-app-driver.js, one statement at a time:
  1. open      https://api.slack.com/apps → Create New App (Create an App) → Paste a manifest → Continue → manifest in the editor → stop
  2. wait      (looks only) until the person has picked the workspace and pressed Next — up to --wait seconds (default 300 ·
               the whole run stays under the wizard's 10-minute tool limit)
  3. create    the review is in the same dialog that held exactly our manifest at the last look (the real review screen
               names no app) → Create → reads only the address bar until the page has gone
  3b. confirm  which app was made: the ids Slack's own create call answered, the workspace picked and the app's Basic
               Information page must all agree → stop («created»); else stop here with no app and no key
  4. keys      (only with --keys) on that new app only: app-level token (connections:write) [one statement] · then the
               Install App page is reloaded with spacing until Slack lights «Install to …» [installWait statements, ≤80 s each,
               up to --install-wait seconds (default 300) and never past ~9.5 min of the whole run] · Install · Allow · bot
               token [one statement]. Slack lights the button once the app status it fetches at each page load says
               «approved» (R2 6th run 11-07: «approved» from 2 s). The R2 3rd–6th runs' «greyed» was aside's role query still
               answering from the page it left after goto() — the driver now waits for each page's load. Every load adds one
               «age=status» word to the result line («diag=…»: seconds since the app was made = the status word the page
               fetched · +flags e=load error d=denied r=request s=no scope a=ask an admin b=the role query saw no install
               control the page has h=a live-looking link whose address is not the consent page t=the load wait gave up)
               — only those words, no values.
               Each token leaves the page only encrypted (RSA-OAEP) with a public key made here for this run. The private key
               stays in the memory of a small node process of ours (see Keys) and is gone when the run ends, so nothing that
               went through aside — it may keep the statements and answers of a session — opens a token. This program checks
               the shape (xoxb- / xapp-) and pipes both straight into «<root>/bin/slackmod set-token <bot>» (stdin · the kit's
               own 0600 save). The values are never printed, logged, written elsewhere or kept.
Then the session ends (Aside closes the tab it opened). Without --keys tokens are never made or opened: the person makes
them on the app page and types them into «slackmod set-token» in a terminal.

Output: one line «SLACKMOD_APP state=<state> [app=<A…>] [reason=<word>]» and one Korean line for the person.
Nothing else from the browser session is printed (its banner and log lines stay inside this process). A driver result is
read only from a line that carries this run's random marker (a page cannot print it: it never sees the statement text).
rc: 0 created (no --keys) / tokens saved (--keys) · 10 sign in to Slack first · 11 nothing created (no Next in time ·
    dialog closed) · 12 the page did not look as expected (use the guide; «app=» tells whether the app was made) ·
    13 no browser tool / it did not start · 14 tokens read but not saved (run «slackmod set-token <bot>») ·
    15 the workspace needs an admin to approve the install · 2 usage.
Tests: SLACKMOD_ASIDE = path of a stand-in «aside» program.
"""
import codecs
import json
import os
import pty
import secrets
import re
import select
import glob
import shutil
import subprocess
import sys
import termios
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
DRIVER = os.path.join(HERE, 'slack-app-driver.js')
MANIFESTS = (os.path.join(REPO, 'slackmod', 'slack-app-manifest.json'), os.path.join(REPO, 'port', 'slack-app-manifest.json'))
BOT_NAME = re.compile(r'^[a-z0-9][a-z0-9-]{0,31}$')
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
PROMPT = re.compile(r'repl > ')
RESULT_TAG = 'SLACKMOD_APP_RESULT_'
DONE = re.compile(r'\[(ok|error) \|')
STATES = {'pick-workspace', 'waiting', 'review', 'made', 'created', 'app-token', 'install-ready', 'install-wait', 'keys', 'login', 'cancelled',
          'approval', 'fallback'}
# «age=status[+flags]» per Install App page load (driver's diagStr) — a strict grammar, so nothing else can ride along
DIAG_WORD = r'(?:[0-9]{1,5}|x)=[a-z_-]{1,24}(?:\+[edrsabht]{1,8})?'
DIAG = re.compile(r'^(?:more[0-9]{1,4},)?' + DIAG_WORD + r'(?:,' + DIAG_WORD + r'){0,23}$')
SEALED = re.compile(r'^[A-Za-z0-9+/]{512}$')   # base64 of one RSA-3072 block (384 bytes)
PUBKEY = re.compile(r'^[A-Za-z0-9+/]{500,800}={0,2}$')
TOKEN_SHAPE = {'bot': re.compile(r'^xoxb-[0-9A-Za-z-]{20,250}$'), 'app': re.compile(r'^xapp-[0-9A-Za-z-]{20,250}$')}
APP_ID = re.compile(r'^A[A-Z0-9]{6,20}$')
REASON = re.compile(r'^[a-z][a-z-]{0,39}$')
STEP_TIMEOUT = 140   # aside repl gives each statement 120 s
WAIT_STEP_MS = 90000
INSTALL_STEP_MS = 80000   # one installWait statement (+ its last load) stays inside aside's 120 s
RUN_BUDGET = 570   # s: the whole run stays under the wizard's 10-minute tool limit …
KEYS_RESERVE = 130   # … leaving one keysBot statement (≤120 s) after the install wait …
LOAD_SLACK = 47   # … and the one page load a wait statement may run past its time (goto ≤30 s + 15 s watch + look)
RC = {'created': 0, 'saved': 0, 'login': 10, 'waiting': 11, 'cancelled': 11, 'fallback': 12, 'runner': 13, 'not-saved': 14,
      'approval': 15}
# keysBot's stops before «허용» was pressed; any other end of it (after-… · bot-token · no answer) = perhaps pressed
BEFORE_ALLOW = {'no-tab', 'no-key', 'install', 'install-greyed', 'install-status-error', 'install-denied', 'install-click', 'consent', 'allow'}
SAY = {
    'created': '앱을 만들었습니다. 여기서 멈춥니다 — 열쇠 두 개는 직접 만들고 복사해 터미널에 넣으세요.',
    'saved': '앱을 만들고 워크스페이스에 설치한 뒤 열쇠 두 개를 봇에 저장했습니다(값은 이 대화와 출력에 나오지 않았습니다).',
    'not-saved': '앱과 열쇠는 만들었지만 봇에 저장하지 못했습니다 — 터미널에서 slackmod set-token 으로 넣으세요(앱 화면에서 복사).',
    'approval': '이 워크스페이스는 앱 설치에 관리자 승인이 필요합니다. 승인이 나면 안내서 3·5절대로 이어 가세요.',
    'login': '브라우저가 Slack 에 로그인돼 있지 않습니다. 그 브라우저에서 직접 로그인한 뒤 다시 하세요(비밀번호는 채팅에 쓰지 마세요).',
    'waiting': '워크스페이스 고르기와 Next 를 기다리다 시간이 다 됐습니다. 앱은 만들지 않았습니다.',
    'cancelled': '만들기 창이 닫혔습니다. 앱은 만들지 않았습니다.',
    'fallback': '화면이 예상과 달라 멈췄습니다. 안내서(docs/slack-app.md)대로 직접 이어 가세요.',
    'runner': '브라우저 도구(Aside)를 쓸 수 없습니다. 안내서(docs/slack-app.md)대로 직접 만드세요.',
    'maybe-made': '화면이 예상과 달라 멈췄습니다. 앱이 이미 만들어졌을 수 있으니, 새로 만들기 전에 앱 목록(https://api.slack.com/apps)을 먼저 확인해 보세요. '
                  '목록에 «mod-for-slack %s»가 있으면 안내서 2절부터, 없으면 1절부터 진행하시면 됩니다. '
                  '둘이면 어느 것인지 확인한 뒤 이어 가고, 모르면 둘 다 두고 멈추세요.',
    # with keys, once the app is known: was «허용» pressed?
    'not-installed': '앱은 만들었습니다. 워크스페이스에 설치하는 «허용»은 마법사가 누르지 않고 멈췄습니다. 앱 화면에서 안내서(docs/slack-app.md) 2절부터 이어 가세요.',
    'maybe-installed': '앱은 만들었습니다. 설치하는 도중에 멈춰, 워크스페이스에 이미 설치됐을 수 있습니다. 봇에는 저장하지 않았습니다. '
                       '앱 화면에서 안내서(docs/slack-app.md) 2절부터 이어 가되, 이미 설치돼 있으면 3절에서는 봇 토큰만 복사하세요.',
    'no-node': 'node 를 켜지 못해 열쇠를 안전하게 옮길 수 없습니다(아무것도 만들지 않음). 안내서(docs/slack-app.md)대로 직접 만드세요.',
}


def usage(msg):
    sys.stderr.write('slack-app-auto: %s\n' % msg)
    sys.stderr.write('usage: python3 -I slack-app-auto.py check | manifest --bot NAME | run --bot NAME [--wait SEC] [--keys] '
                     '[--install-wait SEC] [--root DIR]\n')
    sys.exit(2)


def is_wsl():
    if os.environ.get('WSL_DISTRO_NAME'):
        return True
    try:
        with open('/proc/version', encoding='utf-8', errors='replace') as f:
            return 'microsoft' in f.read(4096).lower()
    except OSError:
        return False


def windows_aside():
    """WSL only (12-02 · not yet measured on a Windows PC): the Aside installed on the Windows side — aside.exe on the Windows
    PATH that WSL appends to PATH, else the first «.exe» line of «cmd.exe /c where aside», turned into a /mnt/… path by wslpath.
    It is run the same way as on Linux («aside.exe repl» over stdin/stdout · WSL runs Windows programs from Linux).
    The CLI comes first: a Windows PC has the app «…\\Aside\\Application\\Aside.exe» AND the CLI «…\\Aside\\CLI\\current\\aside.exe»,
    and both the WSL PATH lookup (NTFS ignores case) and «where» list the app first (measured 12-02 18:35 on the owner's PC) —
    the app was never shown to take «repl», so a path with «\\CLI\\» wins and the first one found is only the fallback."""
    cands = []
    p = shutil.which('aside.exe')
    if p:
        cands.append(p)
    cmd = shutil.which('cmd.exe') or '/mnt/c/Windows/System32/cmd.exe'
    if not (p and '/cli/' in p.lower()) and os.path.isfile(cmd):
        try:
            r = subprocess.run([cmd, '/c', 'where', 'aside'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               cwd='/mnt/c' if os.path.isdir('/mnt/c') else None, timeout=10)
            out = r.stdout.decode('utf-8', 'replace')
        except (OSError, subprocess.TimeoutExpired):
            out = ''
        for line in out.splitlines():
            w = line.strip()
            if not w.lower().endswith('.exe'):
                continue
            try:
                u = subprocess.run(['wslpath', '-u', w], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5).stdout.decode('utf-8', 'replace').strip()
            except (OSError, subprocess.TimeoutExpired):
                continue
            if u and os.path.isfile(u) and u not in cands:
                cands.append(u)
    cli = [c for c in cands if '/cli/' in c.lower()]
    return (cli or cands or [None])[0]


def find_aside():
    p = os.environ.get('SLACKMOD_ASIDE') or shutil.which('aside') or (windows_aside() if is_wsl() else None)
    return p if p and os.path.isfile(p) and os.access(p, os.X_OK) else None


def manifest_for(bot, path=None):
    src = path or next((m for m in MANIFESTS if os.path.isfile(m)), None)
    if not src:
        usage('slack-app-manifest.json not found next to the setup folder')
    with open(src, encoding='utf-8') as f:
        man = json.load(f)
    man['display_information']['name'] = 'mod-for-slack ' + bot
    man['features']['bot_user']['display_name'] = bot
    return man


def clean(raw):
    """raw driver result → only the fields we know, in the shapes we expect (anything else = «bad-result»)."""
    try:
        d = json.loads(raw)
    except ValueError:
        return {'state': 'fallback', 'reason': 'bad-result'}
    if not isinstance(d, dict) or d.get('state') not in STATES:
        return {'state': 'fallback', 'reason': 'bad-result'}
    out = {'state': d['state']}
    app, reason, by, diag = d.get('app'), d.get('reason'), d.get('by'), d.get('diag')
    for k in ('app_sealed', 'bot_sealed'):
        v = d.get(k)
        if v is not None:
            if not (isinstance(v, str) and SEALED.fullmatch(v)):
                return {'state': 'fallback', 'reason': 'bad-result'}
            out[k] = v
    if app is not None:
        if not (isinstance(app, str) and APP_ID.fullmatch(app)):
            return {'state': 'fallback', 'reason': 'bad-result'}
        out['app'] = app
    if reason is not None:
        if not (isinstance(reason, str) and REASON.fullmatch(reason)):
            return {'state': 'fallback', 'reason': 'bad-result'}
        out['reason'] = reason
    if by in ('person', 'wizard'):
        out['by'] = by
    if diag is not None:
        if not (isinstance(diag, str) and DIAG.fullmatch(diag)):
            return {'state': 'fallback', 'reason': 'bad-result'}
        out['diag'] = diag
    if out['state'] in ('created', 'app-token', 'install-ready', 'install-wait', 'keys') and 'app' not in out:
        return {'state': 'fallback', 'reason': 'bad-result'}
    want = {'app-token': {'app_sealed'}, 'keys': {'bot_sealed'}}.get(out['state'], set())
    if {k for k in ('app_sealed', 'bot_sealed') if k in out} != want:
        return {'state': 'fallback', 'reason': 'bad-result'}
    return out


class Repl:
    """one «aside repl» session on a terminal of its own (pty): send a one-line statement, read until its «[ok |» / «[error |» line.
    A terminal, not a pipe: since Aside CLI 2.26 (measured 2026-12-22) piped input runs as ONE script once it is closed, so a
    statement sent down a pipe is never answered. On a terminal the session shows its prompt and types each statement back; what
    a statement printed starts after a mark the statement itself prints first (the mark is not spelled out in the typed text)."""

    def __init__(self, exe):
        env = dict(os.environ, NO_COLOR='1')
        self.fd, tty = pty.openpty()
        mode = termios.tcgetattr(tty)
        mode[3] &= ~(termios.ECHO | termios.ICANON)   # no echo of our own · no 1,024-character limit on a line
        termios.tcsetattr(tty, termios.TCSANOW, mode)
        self.p = subprocess.Popen([exe, 'repl'], stdin=tty, stdout=tty, stderr=tty, env=env, start_new_session=True)
        os.close(tty)
        os.set_blocking(self.fd, False)
        self.buf = ''
        self.text = codecs.getincrementaldecoder('utf-8')('replace')
        self.n = 0
        self.key = secrets.token_hex(6)

    def _read(self, wait):   # → False when the session ended
        if select.select([self.fd], [], [], wait)[0]:
            try:
                d = os.read(self.fd, 65536)
            except BlockingIOError:
                return True
            except OSError:
                return False
            if not d:
                return False
            self.buf = ANSI.sub('', self.buf + self.text.decode(d)).replace('\r', '')
            return True
        return self.p.poll() is None

    def send(self, line, timeout=STEP_TIMEOUT):
        end = time.time() + timeout
        if self.n == 0:   # typed before the prompt is there, a long line could be cut
            while not PROMPT.search(self.buf):
                if not self._read(0.5) or time.time() >= end:
                    return None
        self.n += 1
        mark = '%s_%d' % (self.key, self.n)
        left = ('console.log("SM_" + "BEGIN_%s"); %s\n' % (mark, line)).encode('utf-8')
        while left:   # the session types it back while we write: read as we go, or both sides stand still
            if time.time() >= end:
                return None
            try:
                if select.select([], [self.fd], [], 0.5)[1]:
                    left = left[os.write(self.fd, left[:1000]):]
            except BlockingIOError:
                pass
            except OSError:
                return None
            if not self._read(0):
                return None
        while True:
            at = self.buf.find('SM_BEGIN_' + mark)
            m = DONE.search(self.buf, max(at, 0))
            if m:
                out, self.buf = self.buf[max(at, 0):m.end()], self.buf[m.end():]
                return out if at >= 0 else ''   # no mark: the statement did not run (a syntax error) — nothing it «printed» counts
            if not self._read(0.5) or time.time() >= end:
                return None

    def close(self):
        try:
            if self.p.poll() is None:   # a session that already ended gets no «exit»
                os.write(self.fd, b'exit\n')
        except OSError:
            pass
        end = time.time() + 20
        while self.p.poll() is None and time.time() < end and self._read(0.5):
            pass
        try:
            self.p.wait(timeout=max(1, end - time.time()))
        except subprocess.TimeoutExpired:
            self.p.kill()
            self.p.wait()
        os.close(self.fd)


def step(repl, call, tag):
    js = ('try { __r = await __sm.%s; console.log("%s " + JSON.stringify(__r)); } '
          'catch (e) { console.log("%s " + JSON.stringify({state: "fallback", reason: "exception"})); }') % (call, tag, tag)
    out = repl.send(js)
    if out is None:
        return {'state': 'fallback', 'reason': 'session-ended'}
    m = re.search(re.escape(tag) + r' (\{[^\n]*\})', out)
    return clean(m.group(1)) if m else {'state': 'fallback', 'reason': 'no-result'}


def find_node():   # the same places as install.sh (the kit needs node 20+ anyway)
    vs = glob.glob(os.path.join(os.path.expanduser('~'), '.nvm', 'versions', 'node', 'v*', 'bin', 'node'))
    return shutil.which('node') or max(vs, key=lambda p: [int(n) for n in re.findall(r'[0-9]+', p.split(os.sep)[-3])], default=None)


class Keys:
    """this run's RSA-3072 key pair, in a node process of ours (Python has no RSA of its own · node is already required by the kit,
    on WSL too). It prints the public key, then answers each sealed line with the plain value, over pipes only. The private key is
    never written, printed or sent; it ends with the process."""
    JS = '''const c = require("crypto"), k = c.generateKeyPairSync("rsa", { modulusLength: 3072 });
console.log(k.publicKey.export({ type: "spki", format: "der" }).toString("base64"));
require("readline").createInterface({ input: process.stdin }).on("line", (l) => { let v = "";
  try { v = c.privateDecrypt({ key: k.privateKey, oaepHash: "sha256" }, Buffer.from(l, "base64")).toString(); } catch (e) {}
  console.log(JSON.stringify(v)); });'''

    def __init__(self):
        self.p, self.pub = None, ''
        try:
            self.p = subprocess.Popen([find_node() or 'node', '-e', self.JS], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=subprocess.DEVNULL, start_new_session=True)
            pub = self.p.stdout.readline().decode('ascii', 'replace').strip()
            self.pub = pub if PUBKEY.fullmatch(pub) else ''   # looked at before any app is made
        except OSError:
            pass

    def unseal(self, b64):   # → '' when it was not sealed with this run's key
        try:
            self.p.stdin.write(b64.encode('ascii') + b'\n')
            self.p.stdin.flush()
            return json.loads(self.p.stdout.readline())
        except (OSError, ValueError):
            return ''

    def close(self):
        if self.p:
            self.p.kill()
            self.p.wait()
            for f in (self.p.stdin, self.p.stdout):
                try:   # node died with a line still unsent: close() would send it again and throw over the run's answer
                    f.close()
                except OSError:
                    pass


def save_tokens(bot, root, bot_token, app_token):
    """pipe both values into the kit's own «slackmod set-token <bot>» (stdin) → True when it says it saved them."""
    exe = os.path.join(root, 'bin', 'slackmod')
    if not (os.path.isfile(exe) and os.access(exe, os.X_OK)):
        return False
    env = dict(os.environ, SLACKMOD_ROOT=root)
    try:
        p = subprocess.run([exe, 'set-token', bot], input=(bot_token + '\n' + app_token + '\n').encode('ascii'),
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return p.returncode == 0 and b'saved (values not shown)' in p.stdout


def run(bot, wait, manifest_path, keys=False, root=None, install_wait=300):
    t_start = time.time()
    exe = find_aside()
    if not exe:
        return {'state': 'runner', 'reason': 'no-aside'}
    man = manifest_for(bot, manifest_path)
    with open(DRIVER, encoding='utf-8') as f:
        src = f.read()
    o = {'manifest': json.dumps(man, indent=2, ensure_ascii=True), 'appName': man['display_information']['name']}
    box = None
    if keys:
        box = Keys()
        if not box.pub:
            box.close()
            return {'state': 'runner', 'reason': 'no-node'}
        o['pub'], o['keys'] = box.pub, True
    tag = RESULT_TAG + secrets.token_hex(8)
    repl = None
    try:
        repl = Repl(exe)
        ready = repl.send('globalThis.__sm = (0, eval)(%s); var __r = null; var __o = %s; console.log("SLACKMOD_APP_READY")'
                          % (json.dumps(src + '\n;SLACKMOD_APP', ensure_ascii=True), json.dumps(o, ensure_ascii=True)))
        if ready is None or 'SLACKMOD_APP_READY' not in ready:
            return {'state': 'runner', 'reason': 'not-started'}
        r = step(repl, 'open(globalThis, __o)', tag)
        if r['state'] != 'pick-workspace':
            return r
        end = time.time() + wait
        while True:
            left = int(max(0, min(WAIT_STEP_MS, (end - time.time()) * 1000)))
            r = step(repl, 'waitReview(globalThis, __o, %d)' % left, tag)
            if r['state'] == 'review':
                r = step(repl, 'create(globalThis, __o)', tag)
                break
            if r['state'] in ('made', 'fallback'):   # the person pressed Create themselves (fallback: perhaps)
                break
            if r['state'] != 'waiting' or time.time() >= end:
                return r
        if r['state'] == 'made':   # (only confirm's «created» counts as one)
            r = step(repl, 'confirm(globalThis, __o)', tag)
        elif r['state'] == 'created':
            r = {'state': 'fallback', 'reason': 'bad-result'}
        if r['state'] == 'fallback' and 'app' not in r:   # past Next: Create may have been pressed, by us or by the person
            r['maybe'] = True
        if r['state'] != 'created' or not keys:
            return r
        app = r['app']
        a = step(repl, 'keysApp(globalThis, __o)', tag)
        if a['state'] == 'app-token' and a['app'] != app:
            a = {'state': 'fallback', 'reason': 'bad-result'}
        if a['state'] != 'app-token':
            a.update(app=app, say='not-installed')
            return a
        if install_wait > 0:   # reload the Install App page with spacing until «Install to …» is live (never clicks)
            inst_end = min(time.time() + install_wait, t_start + RUN_BUDGET - KEYS_RESERVE - LOAD_SLACK)
            w = None
            while True:
                t1 = time.time()
                if t1 >= inst_end:
                    if w is None:
                        break   # no time left to wait at all (a slow person): keysBot's own three loads only
                    return {'state': 'fallback', 'app': app, 'say': 'not-installed', 'reason': w.get('reason', 'install-greyed'), 'diag': w.get('diag')}
                left = int(min(INSTALL_STEP_MS, (inst_end - t1) * 1000))
                w = step(repl, 'installWait(globalThis, __o, %d)' % left, tag)
                if w['state'] == 'install-ready':
                    break
                if w['state'] != 'install-wait':
                    w.update(app=app, say='not-installed')
                    return w
                if time.time() - t1 < 5:   # a statement that came back at once: do not spin
                    time.sleep(min(5, max(0, inst_end - time.time())))
        r = step(repl, 'keysBot(globalThis, __o)', tag)
        if r['state'] == 'keys' and r['app'] != app:
            r = {'state': 'fallback', 'reason': 'bad-result'}
        if r['state'] != 'keys':
            r.update(app=app, say='not-installed' if r.get('reason') in BEFORE_ALLOW else 'maybe-installed')
            return r
        diag = r.get('diag')
        bt, at = box.unseal(r.pop('bot_sealed')), box.unseal(a.pop('app_sealed'))
        try:
            if not (TOKEN_SHAPE['bot'].fullmatch(bt) and TOKEN_SHAPE['app'].fullmatch(at) and '-%s-' % app in at):
                return {'state': 'not-saved', 'app': app, 'reason': 'token-shape', 'diag': diag}
            ok = save_tokens(bot, root, bt, at)
        finally:
            bt = at = None
        return {'state': 'saved' if ok else 'not-saved', 'app': app, 'diag': diag}
    finally:
        try:
            if box:
                box.close()
        finally:
            if repl:
                repl.close()


def main(argv):
    if not argv:
        usage('command missing')
    cmd, rest = argv[0], argv[1:]
    a = {'bot': None, 'wait': '300', 'install-wait': '300', 'manifest': None, 'root': os.path.join(os.path.expanduser('~'), '.slackmod'),
         'keys': False}
    i = 0
    while i < len(rest):
        k = rest[i]
        if k == '--keys':
            a['keys'] = True
            i += 1
        elif k in ('--bot', '--wait', '--install-wait', '--manifest', '--root') and i + 1 < len(rest):
            a[k[2:]] = rest[i + 1]
            i += 2
        else:
            usage('unknown argument: ' + k)
    if cmd == 'check':
        exe = find_aside()
        print('browser tool: ' + ('aside' if exe else 'none'))
        return 0 if exe else 1
    if cmd not in ('manifest', 'run'):
        usage('unknown command: ' + cmd)
    if not a['bot'] or not BOT_NAME.fullmatch(a['bot']):
        usage('--bot: lower-case letters, digits and «-», 1-32 characters')
    if cmd == 'manifest':
        print(json.dumps(manifest_for(a['bot'], a['manifest']), indent=2, ensure_ascii=False))
        return 0
    if not re.fullmatch(r'[0-9]{1,4}', a['wait']):
        usage('--wait: seconds (0-9999)')
    if not re.fullmatch(r'[0-9]{1,4}', a['install-wait']):
        usage('--install-wait: seconds (0-9999 · 0 = no wait, three page loads only)')
    if a['keys'] and not os.path.isfile(os.path.join(a['root'], 'bin', 'slackmod')):
        usage('--keys: the kit is not installed under ' + a['root'] + ' (no bin/slackmod) — install first')
    r = run(a['bot'], int(a['wait']), a['manifest'], a['keys'], a['root'], int(a['install-wait']))
    st = r['state'] if r['state'] in RC else 'fallback'
    line = 'SLACKMOD_APP state=' + r['state']
    if r.get('app'):
        line += ' app=' + r['app']
    if r.get('reason'):
        line += ' reason=' + r['reason']
    if r.get('diag') and DIAG.fullmatch(r['diag']):
        line += ' diag=' + r['diag']
    print(line)
    print(SAY[r['say']] if st == 'fallback' and 'say' in r else SAY['no-node'] if r.get('reason') == 'no-node' else SAY['maybe-made'] % a['bot'] if r.get('maybe') else SAY.get(st, SAY['fallback']))
    return RC[st]


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
