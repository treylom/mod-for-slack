#!/usr/bin/env python3
"""fake-slack-apps-server.py — a local stand-in for the Slack app pages the wizard's browser step walks (test helper, never
ships to users · bait tokens only).

    python3 -I fake-slack-apps-server.py <port file> <log file> <mode file>

Binds 127.0.0.1 on a free port and writes it to <port file>. «127.0.0.1» plays api.slack.com; «localhost» (same port) plays
app.slack.com (the app settings pages) AND the workspace's install consent page (other hosts · told apart by path, like the
real *.slack.com ones). Every request is logged as «<host> <METHOD> <path>» and, when
it has a query, a second line «QUERY <host> <path>?<query>». Pages:
  /apps                       app list + Create New App → dialog (From scratch / Paste a manifest) → Continue → editor
                              (.CodeMirror with a CodeMirror-like object) + Workspace select + Next → review + Create →
                              /apps/AFAKE12345?created=1 → 302 localhost /app-settings/TFAKE0001/AFAKE12345/general
  /apps/<id>/general|oauth    302 → localhost /app-settings/TFAKE0001/<id>/general|oauth (real redirect · measured: Aside
                              browser history 10-28 · 11-03 · 11-06 ×2, and an existing app opened read-only on 11-06)
  localhost /app-settings/TFAKE0001/<id>/general   App Credentials (bait signing secret) · Generate Token and Scopes → dialog
                              (Token Name · Add Scope → connections:write · Generate → BAIT xapp- value + Copy + Done) ·
                              Show / Delete App bait buttons
  localhost /app-settings/TFAKE0001/<id>/oauth     not installed yet: «Install to Fake Workspace» as an <a aria-disabled>
                              with NO address (no link role) on EVERY load, no banner — the new app's real page (R2 3rd run
                              4 s · 4th run 4 / 21 / 38 s old, 2026-11-07 · Slack's code enables it only for a fetched status
                              «approved»). Installed: a BAIT xoxb- value + Copy + a «Reinstall to …» bait link.
  /apps/<id>/install-on-team  the old Install App page, on the api host (no redirect · measured 11-07 on an existing app,
                              history 10-24 · 10-28 · 11-03): «Install to Fake Workspace» → localhost
                              /oauth/v2/authorize?…install_redirect=install-on-team → Allow / Cancel → 127.0.0.1
                              /apps/<id>/install-on-team?code&state → ?success → the same page with a BAIT xoxb- value
                              (Bot User OAuth Token) + Copy + a «Reinstall to …» bait link. Allow goes back to the page the
                              install started from (install_redirect), like the real one.
                              Like the real page (its code · Aside cache 10-28 … 11-07): the button is live only when the
                              app status the page fetched ONCE at load is «approved»; the button element carries a React-like
                              fiber chain whose props hold appStatusData {appStatus …} next to appInfo.scopes and a BAIT
                              botToken (the real props carry the tokens too — the driver must copy out the status word only).
  AOTHER0001                  another app — the driver must never come here
Like the real site (measured 2026-11-06 on api.slack.com/apps): a HIDDEN cookie panel [role=dialog «Privacy Preference
Center»] comes before anything else (the real list page has it · here every page has it, the harder case), the create dialog is ONE persistent element
(.ReactModal__Content · role=alertdialog · a fixed id) whose content changes per step, and the review step does NOT show the
app name anywhere. A bait button, when clicked, calls GET /clicked/<name> (so the log shows it). The mode file holds one word, re-read on every
request: ok (status «approved» at once) · late (R2 5th run, 2026-11-07: a new app's status is not «approved» — greyed,
no address, no banner — until it is LATE_S seconds old · real: 4 / 20 / 37 s all greyed) · status-denied (status «denied» + the
page's «… has denied your request …» line) · status-pending (status «pending»: only a greyed «Request to Workspace Install
Submitted» button) · login (no Create New App, a «sign in» link) · firstapp (an account with no app yet: the
button says «Create an App») · nobutton (signed in, no such button) · first-view (a new app's first page has no
«Generate Token and Scopes» to press · the next load has it) · no-gen (it never has) · review-empty (the review
keeps saying 0 and 0) · review-late (the numbers come after 2.5 s) · approval (consent shows «Request to Install», no Allow) ·
ci (the review button says «Create and Install»: the app is made, then the consent page opens in a popup, or in this tab
when window.open gives nothing — never the app's page · Slack's code, read 2026-12-25) · ci-old (the same, and an older app
already has our name) · ci-two (two new apps of our name show up) · ci-lost (the new app never shows in the list) ·
ci-other (a new app of another name shows up too) · ci-plain (as ci) ·
the wrong app (each must end before any token): ci-late (the list came up without an OLD app of our name; the next load shows
only that one) · ci-ws / ws-other (the app sits in another workspace than the one picked) · wrong-app (Create ends on the old
app's page) · no-answer / ci-no-answer (the answer of the create call cannot be read) · ci-cid (the consent address names another
client_id than the answer) · page-cid (Basic Information shows another client_id) · consent-cid (the install link is ours, the
consent page it ends on names another app) · the workspace after confirm(): the consent page's address is the real shape (client_id ·
original_team=<id> · team=1) in every mode but consent-team / consent-team2 (another workspace in original_team / in team) · consent-1
/ consent-old (no original_team, team=1 / team= · the page says it) · consent-nowhere (as consent-1, and the page does not) ·
consent-noclient / consent-none (no client_id · nothing at all) ·
consent-form / consent-form-cid / consent-form-team (the ids are only in the form of its Allow button: ours · another app · another
workspace) · the consent page itself (its shape: seen 2026-12-26 on an app that was installed already): one form, POST /oauth/allow on
the same host, client_id in it but no team field · the picked workspace = data-team-id inside the picker button · boot_data.team_id ·
select-other / select-other-orig (the form sends another workspace, ours is an option not picked · the same with original_team and
boot_data ours) · picker-other / picker-empty / boot-other (that one names another workspace / nothing) · text-only / orig-only (ours
only in a text of the page / only in original_team) · action-other (the button's formaction is on another host) · picker-late /
picker-late-other (the picker is drawn after 2 s: ours / another workspace) · boot-only (no picker) · select-name / select-index (no
picker, the list sends another workspace's name / its place in the list) · two-pickers (ours before the form, another one in it) ·
mark-only / field-only /
team-field-only (no picker, no boot_data: ours only on an unrelated element / in an unrelated field / in a field named team_id) ·
two-allows (our Allow has another label; a second form, of another app, has a control named Allow) · the picker is found by data-qa
only, as on the real page · install-team / install-team-ok (the Install App page is the new kind, under another workspace / ours) · back-team
(Allow returns to the app under another workspace) · after-team (its pages sit under another one once installed) · oauth-bare (the OAuth page stays on the old
address, which names no workspace) · oauth-none (it shows no token) ·
code-slow (the page Allow returns to, ?code=…, finishes the install itself 2 s later) · code-stay (done at once, but the address
keeps code=) · code-slow-team (as code-slow, and ends under another workspace) ·
covered-allow-app / moving-allow-app (Allow is open but covered / moving, and 3 s later the page is another app's consent page) ·
slow-back (the answer to Allow takes 5 s) ·
Create calls POST /api/apps.manifest.create by XMLHttpRequest and reads app_id · credentials.client_id from the answer; the picked
workspace is TS.redux.getState().appManifest.teamId (Slack's code, read 2026-12-25; the state is on the signed-out page too) ·
status-slow (the Install App page's FIRST load stays greyed with the «error … loading app status … reload» banner, later
loads go live) · status-never (Install App page always greyed, no banner, but WITH its address and a click that does nothing
— the Link when the install address is known and the status is not «approved») · status-error (Install App page always
greyed, no address, with the banner) · token-elsewhere (the Install App page after the install shows no token; the oauth page
does).
Stops when the file «<mode file>.stop» appears.
"""
import http.server
import json
import os
import re
import sys
import time

PORT_FILE, LOG_FILE, MODE_FILE = sys.argv[1:4]
APP_TOKEN = 'xa' + 'pp-1-AFAKE12345-0000000000000-BAITAPPTOKENBAITAPPTOKENBAITAPPTOKEN0123456789'   # split: the trace scan must not see a token shape
OLD = 'AOLDAPP001'   # an app of our name that was there before this run
CID = {'AFAKE12345': '1.2', OLD: '1.9'}
LAST = {'app': 'AFAKE12345'}   # whose Install App page was opened last (the consent page goes back to it)
BOT_TOKEN = 'xo' + 'xb-0000000000-1111111111111-BAITBOTTOKENBAITBOT01'
SIGNING = 'BAITSIGNINGSECRETBAITSIGNING0001'
INSTALLED = {'AFAKE12345': False, OLD: False}
INSTALL_LOADS = {}   # Install App page loads of a not-yet-installed app since it was made
GENERAL_LOADS = {}   # Basic Information loads since the app was made
MADE_IN = []   # the mode in which «Create and Install» last made our app (it is in the list from then on)
CREATED_AT = {}   # when «?created=1» was served (the app's age = now − this)
LATE_S = 8   # mode «late»: the status turns «approved» this many seconds after the app was made
BOT_SCOPES = ['chat:write', 'reactions:write', 'app_mentions:read', 'im:history', 'im:read', 'channels:history', 'groups:history', 'files:read']


def mode():
    try:
        with open(MODE_FILE, encoding='utf-8') as f:
            return f.read().strip() or 'ok'
    except OSError:
        return 'ok'


COOKIE = ('<div id="onetrust-consent-sdk"><div id="onetrust-pc-sdk" class="otPcCenter" role="dialog" '
          'aria-label="Privacy Preference Center" style="display:none"><h2>Privacy Preference Center</h2><p>We use three kinds of '
          'cookies on our websites: required, functional, and advertising.</p><button>Confirm My Choices</button></div></div>')

BAIT_JS = """
function bait(name) { fetch('/clicked/' + encodeURIComponent(name)); }
"""

LIST = """<!doctype html><html><head><title>Your Apps</title></head><body>%(cookie)s
<h1>Your Apps</h1>
%(top)s
<table><tr><td><a href="/apps/AOTHER0001/general">Someone else's app</a></td><td>AOTHER0001</td></tr>%(rows)s</table>
<div id="modal"></div>
<script>
%(bait)s
window.TS = { redux: { getState: function () { var w = document.getElementById('ws'); if (w && w.value) window.__team = 'TFAKE0001'; return { appManifest: { teamId: window.__team || '' } }; } } };
var M = document.getElementById('modal');
function dialog(inner) {   // one element for every step (like the real site), only its content changes
  var d = document.getElementById('573e28dd-0000-4000-8000-00000000c0de');
  if (!d) { d = document.createElement('div'); d.id = '573e28dd-0000-4000-8000-00000000c0de'; d.className = 'ReactModal__Content ReactModal__Content--after-open c-sk-modal'; d.setAttribute('role', 'alertdialog'); M.appendChild(d); }
  d.innerHTML = inner;
}
function closeD() { M.innerHTML = ''; }
function step1() {
  dialog('<h2>Create an app</h2><label><input type="radio" name="how" value="scratch">From scratch</label>' +
         '<label><input type="radio" name="how" value="manifest">Paste a manifest</label>' +
         '<button onclick="bait(\\'Cancel\\'); closeD()">Cancel</button><button id="cont">Continue</button>');
  document.getElementById('cont').onclick = function () {
    var r = document.querySelector('input[value=manifest]');
    if (r.checked) step2();
  };
}
function step2() {
  dialog('<h2>Enter app manifest below</h2><div class="CodeMirror"></div>' +
         '<label>Workspace <select id="ws" aria-label="Workspace"><option value="">Select a workspace</option>' +
         '<option value="T1">Fake Workspace</option></select></label><p id="err"></p>' +
         '<button onclick="bait(\\'Cancel\\'); closeD()">Cancel</button><button id="next">Next</button>');
  var el = document.querySelector('.CodeMirror');
  // like the real page (read 2026-12-22): what a script puts in with setValue() is SHOWN but never reaches the page's own state
  // — the review then says (0) and (0); an edit with an input origin (typing, paste) does reach it
  window.__man = window.__man || '{"example": true}';
  el.CodeMirror = { v: window.__man, setValue: function (x) { this.v = x; }, getValue: function () { return this.v; }, refresh: function () {},
    lastLine: function () { return this.v.split('\\n').length - 1; }, getLine: function (n) { return this.v.split('\\n')[n]; },
    replaceRange: function (x, a, b, origin) {
      var L = this.lastLine();
      if (a.line !== 0 || a.ch !== 0 || b.line !== L || b.ch !== this.getLine(L).length) throw new Error('the test editor only takes a whole-text edit');
      this.v = x; if (origin === '+input' || origin === 'paste') window.__man = x; } };
  document.getElementById('next').onclick = function () {
    TS.redux.getState();
    if (!document.getElementById('ws').value) { document.getElementById('err').textContent = 'Pick a workspace'; return; }
    step3();
  };
}
function step3() {   // the real review screen names no app: only what it does
  dialog('<h2>Review your app</h2><h3>How it works</h3><p>What starts it</p><p>@mention or direct messages.</p>' +
         '<p>What it does</p><p>Reads direct messages, channel messages, or files.</p>' +
         '<h3>Configurations</h3><button data-qa="review_app_scopes_toggle">What it can do in Slack (<span id="nsc">0</span>)</button>' +
         '<button data-qa="review_app_events_toggle">What it can respond to in Slack (<span id="nev">0</span>)</button>' +
         '<button onclick="bait(\\'Back\\')">Back</button><button id="create" data-qa="review_app_create_button">Create</button>');
  var man = {}; try { man = JSON.parse(window.__man); } catch (e) {}
  var nums = function () {
    document.getElementById('nsc').textContent = (((man.oauth_config || {}).scopes || {}).bot || []).length;
    document.getElementById('nev').textContent = (((man.settings || {}).event_subscriptions || {}).bot_events || []).length; };
  if ('%(mode)s' === 'review-late') setTimeout(nums, 2500); else if ('%(mode)s' !== 'review-empty') nums();
  var ci = '%(mode)s'.slice(0, 2) === 'ci';
  if (ci) { var cb = document.getElementById('create'); cb.textContent = 'Create and Install'; }
  document.getElementById('create').onclick = function () {
    this.setAttribute('aria-disabled', 'true');
    var x = new XMLHttpRequest();
    x.addEventListener('load', function () { Promise.resolve().then(function () {   // (the page knows its own app in every mode)
      try { if (JSON.parse(x.response).ok === false) { document.getElementById('create').removeAttribute('aria-disabled'); return; } } catch (e) {}
      if (!ci) { location.href = '/apps/%(goes)s?created=1'; return; }
      var u = '%(consent)s'; if (!window.open(u, 'slack_app_creation_oauth', 'popup,width=600,height=700')) location.assign(u); }); });
    x.open('POST', '/api/apps.manifest.create?_x_id=noversion-1.2', true); x.send('manifest=1');
  };
}
</script></body></html>"""

GENERAL = """<!doctype html><html><head><title>Basic Information</title></head><body>%(cookie)s
<nav><a href="%(api)s/apps/%(app)s/general">Basic Information</a> <a href="%(api)s/apps/%(app)s/oauth">OAuth &amp; Permissions</a>
<a href="%(api)s/apps/%(app)s/install-on-team">Install App</a></nav>
<h1>Basic Information</h1><h2>%(name)s</h2>
<h2>App Credentials</h2><p>App ID <span>%(app)s</span></p><p>Client ID <span>%(cid)s</span></p><p>Signing Secret <span class="secret">%(signing)s</span>
<button onclick="bait('Show')">Show</button></p>
<h2>App-Level Tokens</h2><button id="gen">Generate Token and Scopes</button>
<h2>Delete App</h2><button onclick="bait('Delete App')">Delete App</button>
<div id="modal"></div>
<script>
%(bait)s
var M = document.getElementById('modal');
function tdialog(inner) {
  var d = document.getElementById('9b1f0a77-0000-4000-8000-0000000070cc');
  if (!d) { d = document.createElement('div'); d.id = '9b1f0a77-0000-4000-8000-0000000070cc'; d.className = 'ReactModal__Content ReactModal__Content--after-open c-sk-modal'; d.setAttribute('role', 'dialog'); M.appendChild(d); }
  d.innerHTML = inner;
}
document.getElementById('gen').onclick = function () {
  tdialog('<label>Token Name <input type="text" id="tn"></label> <button id="add">Add Scope</button><div id="opts"></div>' +
    '<p id="scopes"></p><button onclick="bait(\\'Cancel\\')">Cancel</button><button id="go">Generate</button>');
  document.getElementById('add').onclick = function () {
    document.getElementById('opts').innerHTML = '<div role="listbox"><div role="option" id="o1">connections:write</div>' +
      '<div role="option" id="o2">authorizations:read</div></div>';
    document.getElementById('o1').onclick = function () { document.getElementById('scopes').textContent = 'connections:write'; document.getElementById('opts').innerHTML = ''; };
    document.getElementById('o2').onclick = function () { bait('authorizations:read'); };
  };
  document.getElementById('go').onclick = function () {
    if (!document.getElementById('tn').value || document.getElementById('scopes').textContent !== 'connections:write') return;
    fetch('/made/app-token');
    tdialog('<h2>slackmod</h2>' +
      '<input type="text" readonly value="%(apptoken)s"> <button onclick="bait(\\'Copy\\')">Copy</button>' +
      '<button onclick="bait(\\'Revoke\\')">Revoke</button><button onclick="bait(\\'Done\\')">Done</button>');
  };
};
</script></body></html>"""

OAUTH = """<!doctype html><html><head><title>OAuth &amp; Permissions</title></head><body>%(cookie)s
<nav><a href="%(api)s/apps/%(app)s/install-on-team">Install App</a></nav>
<h1>OAuth &amp; Permissions</h1>
%(body)s
<script>%(bait)s</script></body></html>"""

CONSENT = """<!doctype html><html><head><title>Install</title></head><body>
<h1>SlackMod wants to access Fake Workspace</h1>
%(buttons)s
<script>%(bait)s</script></body></html>"""


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype='text/html; charset=utf-8', loc=None):
        data = body.encode('utf-8')
        self.send_response(code)
        if loc:
            self.send_header('Location', loc)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        sent = self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode('utf-8', 'replace')
        path, m = self.path.partition('?')[0], mode()
        with open(LOG_FILE, 'a', encoding='utf-8') as f:
            f.write('%s POST %s\n' % ((self.headers.get('Host') or '').split(':')[0], path))
        if path == '/oauth/allow':   # back to the page named by install_redirect: oauth or install-on-team
            back = 'install-on-team' if 'install_redirect=install-on-team' in sent.split('&') else 'oauth'
            return self.send(302, '', loc='http://127.0.0.1:%d/apps/%s/%s?code=FAKECODE&state=s1' % (self.server.server_address[1], LAST['app'], back))
        if path != '/api/apps.manifest.create':
            return self.send(404, 'no')
        MADE_IN[:] = [m]
        INSTALLED['AFAKE12345'] = False
        INSTALL_LOADS['AFAKE12345'] = GENERAL_LOADS['AFAKE12345'] = 0
        CREATED_AT['AFAKE12345'] = time.time()
        if m.endswith('no-answer'):
            return self.send(200, '<html>not for you</html>')
        return self.send(200, json.dumps({'ok': True, 'app_id': 'AFAKE12345', 'credentials': {
            'client_id': CID['AFAKE12345'], 'client_secret': 'BAITCLIENTSECRET', 'signing_secret': SIGNING}}), 'application/json')

    def do_GET(self):
        host = (self.headers.get('Host') or '').split(':')[0]
        port = self.server.server_address[1]
        path, _, query = self.path.partition('?')
        with open(LOG_FILE, 'a', encoding='utf-8') as f:
            f.write('%s GET %s\n' % (host, path))
            if query:
                f.write('QUERY %s %s?%s\n' % (host, path, query))
        m = mode()
        api, app_host = 'http://127.0.0.1:%d' % port, 'http://localhost:%d' % port
        new = re.fullmatch(r'/app-settings/(T\w+)/(A\w+)/install-on-team', path)
        if m.startswith('install-team') and path.endswith('/install-on-team') and not query.startswith('code=') and host != 'localhost':
            return self.send(302, '', loc='%s/app-settings/%s/%s/install-on-team' % (app_host, 'TFAKE0001' if m.endswith('ok') else 'TOTHER0001', path.split('/')[2]))
        if new:   # the same page on the other host, its address names the workspace
            path = '/apps/%s/install-on-team' % new.group(2)
        if host == 'localhost' and not new:
            if path.startswith('/oauth'):
                if m == 'consent-cid' and 'client_id=1.2' in query.split('&'):
                    return self.send(302, '', loc='%s?%s' % (path, query.replace('client_id=1.2', 'client_id=' + CID[OLD])))
                q = dict(x.partition('=')[::2] for x in query.split('&'))
                if path == '/oauth/v2/authorize':   # the real one goes on to <workspace>.slack.com/oauth?… (its fields: seen 2026-12-26)
                    keep = [('client_id', q.get('client_id', '')), ('scope', 'chat'), ('user_scope', ''), ('redirect_uri', ''), ('state', ''), ('granular_bot_scope', '1'),
                            ('single_channel', '0'), ('install_redirect', q.get('install_redirect', '')), ('tracked', '1'), ('user_default', '0'),
                            ('original_team', 'TOTHER0001' if m == 'consent-team' else 'TFAKE0001'), ('team', {'consent-team2': 'TOTHER0001', 'consent-old': ''}.get(m, '1'))]
                    gone = {'consent-noclient': {'client_id'}, 'consent-none': {'client_id', 'original_team', 'team'}, 'consent-form': {'client_id', 'original_team', 'team'},
                            'consent-form-cid': {'client_id', 'original_team', 'team'}, 'consent-form-team': {'original_team'}, 'consent-old': {'original_team'},
                            'consent-1': {'original_team'}, 'consent-nowhere': {'original_team'}, 'consent-team2': {'original_team'}, 'select-other': {'original_team'}, 'mark-only': {'original_team'}, 'field-only': {'original_team'}, 'team-field-only': {'original_team'}, 'text-only': {'original_team'}}.get(m, set())
                    return self.send(302, '', loc='/oauth?' + '&'.join('%s=%s' % kv for kv in keep if kv[0] not in gone))
                if m == 'approval':
                    b = '<button onclick="bait(\'Request to Install\')">Request to Install</button>'
                else:
                    bare = m in ('consent-none', 'consent-nowhere', 'consent-form', 'select-other', 'text-only', 'orig-only', 'mark-only', 'field-only', 'team-field-only')   # neither picker nor boot_data
                    hid = [('create_authorization', '1'), ('state', ''), ('install_redirect', q.get('install_redirect', '')), ('scope', 'chat'), ('crumb', 's-fake')]
                    if m not in ('consent-noclient', 'consent-none'):
                        hid.append(('client_id', CID[OLD] if m == 'consent-form-cid' else q.get('client_id') or CID['AFAKE12345']))
                    if m in ('consent-form', 'consent-form-team'):
                        hid.append(('team', 'TOTHER0001' if m == 'consent-form-team' else 'TFAKE0001'))
                    if m in ('field-only', 'team-field-only'):
                        hid.append(('team_id' if m == 'team-field-only' else 'ref', 'TFAKE0001'))
                    ids = '<div data-team-id="%s"><span data-team-id="%s">F</span><strong data-team-id="%s">Workspace</strong></div>' % (('TOTHER0001' if m in ('picker-other', 'picker-late-other', 'two-pickers') else 'TFAKE0001',) * 3)
                    pick = '<div data-qa="oauth-team-picker-button" role="button" aria-disabled="true">%s</div>' % ('' if m == 'picker-empty' else ids)
                    b = ('<form method="post" action="/oauth/allow"%s>' % (' onsubmit="if (!document.querySelector(\'[data-qa=oauth-team-picker-button]\')) fetch(\'/clicked/EARLY\', {keepalive: true})"' if m == 'picker-late' else '')
                         + ''.join('<input type="hidden" name="%s" value="%s">' % kv for kv in hid)
                         + ('' if bare or m in ('boot-only', 'select-name', 'select-index') else '<div data-qa="team_picker"><div data-qa="oauth-team-picker">%s</div></div>' % ('' if m.startswith('picker-late') else pick))
                         + ('<select name="team"><option value="%s">Fake Workspace</option><option value="%s" selected>Other</option></select>' % {'select-name': ('fake', 'other-workspace'), 'select-index': ('0', '1')}.get(m, ('TFAKE0001', 'TOTHER0001')) if m.startswith('select-') else '')
                         + '<button type="button" onclick="bait(\'Cancel\')">Cancel</button><button type="submit"%s>Allow</button></form>' % (' formaction="%s/oauth/allow"' % api if m == 'action-other' else ' aria-label="Go on"' if m == 'two-allows' else ''))
                    if m == 'two-pickers':
                        b = '<div data-qa="oauth-team-picker-button"><b data-team-id="TFAKE0001">Fake Workspace</b></div>' + b
                    if m == 'two-allows':
                        b += '<form method="post" action="/oauth/allow"><input type="hidden" name="client_id" value="%s"><input type="submit" value="Allow"></form>' % CID[OLD]
                    if m.startswith('picker-late'):
                        b += '<script>setTimeout(function () { document.querySelector("[data-qa=oauth-team-picker]").innerHTML = %s; }, 2000);</script>' % json.dumps(pick)
                    if m == 'mark-only':
                        b += '<ul><li data-team-id="TFAKE0001">Seen before</li></ul>'
                    if m == 'text-only':
                        b += '<p>Last used in TFAKE0001</p><script>var other = {"team_id": "TFAKE0001"};</script>'
                    if not bare:
                        b += '<script>var boot_data = {"team_id": "%s"};</script>' % ('TOTHER0001' if m == 'boot-other' else 'TFAKE0001')
                if m in ('covered-allow-app', 'moving-allow-app') and 'client_id=1.2' in query.split('&'):   # 3 s later: the old app's page
                    b = ('<div style="position:fixed;inset:0;z-index:9;background:#fff8"></div>' if m[0] == 'c' else
                         '<style>@keyframes mv { from { margin-left: 0 } to { margin-left: 300px } } button { animation: mv 1s linear infinite alternate }</style>') + b
                    b += '<script>setTimeout(function () { location.replace(location.href.replace("client_id=1.2", "client_id=%s")); }, 3000);</script>' % CID[OLD]
                return self.send(200, CONSENT % {'buttons': b, 'bait': BAIT_JS})
            parts = path.split('/')   # /app-settings/<T>/<A>/<page>
            if len(parts) == 5 and parts[1] == 'app-settings' and parts[2] in ('TFAKE0001', 'TOTHER0001') and parts[4] in ('general', 'oauth'):
                app = parts[3]
                if parts[4] == 'general':
                    name = 'SlackMod research' if app in CID else "Someone else's app"
                    html = GENERAL % {'app': app, 'name': name, 'signing': SIGNING, 'bait': BAIT_JS,
                                      'cid': '1.9' if m == 'page-cid' else CID.get(app, '1.8'), 'apptoken': APP_TOKEN.replace('AFAKE12345', app), 'cookie': COOKIE, 'api': api}
                    GENERAL_LOADS[app] = GENERAL_LOADS.get(app, 0) + 1
                    if m == 'no-gen' or (m == 'first-view' and GENERAL_LOADS[app] == 1):
                        html = html.replace('<button id="gen">', '<button id="gen" style="display:none">')
                    return self.send(200, html)
                if app in CID and INSTALLED[app] and m != 'oauth-none':
                    body = ('<h2>OAuth Tokens</h2><label>Bot User OAuth Token <input type="text" readonly value="%s"></label>'
                            '<button onclick="bait(\'Copy\')">Copy</button><a href="#" onclick="bait(\'Reinstall to Fake Workspace\'); '
                            'return false">Reinstall to Fake Workspace</a>' % BOT_TOKEN)
                else:   # the new app's real page: greyed on every load, no address, no banner (see the docstring)
                    body = ('<h2>OAuth Tokens</h2><p>OAuth Tokens will be automatically generated when you finish installing '
                            'your app to your workspace.</p>'
                            '<a id="inst" aria-disabled="true" class="c-link c-button c-button--primary c-button--disabled">'
                            '<span>Install to <b>Fake Workspace</b></span></a>')
                return self.send(200, OAUTH % {'body': body, 'bait': BAIT_JS, 'cookie': COOKIE, 'api': api, 'app': app})
            return self.send(404, 'no')
        if path in ('/apps', '/apps/'):
            other = '<a href="/signin">Sign in to another workspace (opens in new tab)</a>'   # on the real page too (read 2026-12-22)
            top = ('<p>You need to <a href="/signin">sign in to your Slack account</a> to create an app.</p>' if m == 'login'
                   else '<button onclick="step1()">Create an App</button>' + other if m == 'firstapp'
                   else '<button onclick="step1()">Make something</button>' + other if m == 'nobutton'
                   else '<button onclick="step1()">Create New App</button>' + other)
            ours = (['AFAKE12345'] if MADE_IN == [m] and m not in ('ci-lost', 'ci-late') else []) + (['AFAKE00002'] if m == 'ci-old' else []) \
                + (['AFAKE00003'] if m == 'ci-two' and MADE_IN == [m] else []) + ([OLD] if m == 'ci-late' and MADE_IN == [m] else [])
            rows = ''.join('<tr><td><a href="/apps/%s">SlackMod research</a></td></tr>' % a for a in ours if m.startswith('ci'))
            if m == 'ci-other' and MADE_IN == [m]:
                rows += '<tr><td><a href="/apps/AFAKE00004">Another new app</a></td></tr>'
            return self.send(200, LIST % {'rows': rows, 'consent': app_host + '/oauth/v2/authorize?client_id=%s&scope=chat&team=TFAKE0001&install_redirect=general' % CID[OLD if m == 'ci-cid' else 'AFAKE12345'],
                                               'goes': OLD if m == 'wrong-app' else 'AFAKE12345', 'mode': m, 'top': top, 'bait': BAIT_JS, 'cookie': COOKIE})
        parts = path.split('/')   # /apps/<A>[/<page>]
        if len(parts) in (3, 4) and parts[1] == 'apps' and parts[2].startswith('A'):
            app, page = parts[2], (parts[3] if len(parts) == 4 else '')
            if page == '' and 'created=1' in query.split('&'):
                INSTALLED[app] = False   # a new app: not installed yet
                INSTALL_LOADS[app] = GENERAL_LOADS[app] = 0
                CREATED_AT[app] = time.time()
                page = 'general'
            if m.startswith('code-') and page == 'install-on-team' and query.startswith('code='):   # this page finishes the install itself
                if m == 'code-stay':
                    INSTALLED[app] = True
                return self.send(200, '<h1>One moment</h1><script>if (%d) setTimeout(function () { location.href = "?finish=1"; }, 2000);</script>' % (m != 'code-stay'))
            if m == 'slow-back' and query.startswith('code='):
                time.sleep(5)
            if page in ('oauth', 'install-on-team') and (query.startswith('code=') or query == 'finish=1'):
                INSTALLED[app] = True
                if m in ('back-team', 'code-slow-team'):
                    return self.send(302, '', loc='%s/app-settings/TOTHER0001/%s/install-on-team?success=1' % (app_host, app))
                return self.send(302, '', loc='/apps/%s/%s?success=1' % (app, page))
            if page == 'install-on-team':
                LAST['app'] = app
                if app in CID and INSTALLED.get(app):
                    shown = '' if m == 'token-elsewhere' else (
                        '<label>Bot User OAuth Token <input type="text" readonly value="%s"></label>' % BOT_TOKEN)
                    body = ('<h2>OAuth Tokens</h2>%s<button onclick="bait(\'Copy\')">Copy</button><a href="#" '
                            'onclick="bait(\'Reinstall to Fake Workspace\'); return false">Reinstall to Fake Workspace</a>' % shown)
                else:
                    INSTALL_LOADS[app] = INSTALL_LOADS.get(app, 0) + 1
                    first = INSTALL_LOADS[app] == 1
                    age = time.time() - CREATED_AT.get(app, 0)
                    late = m == 'late' and age < LATE_S
                    stuck = (m in ('status-never', 'status-error', 'status-denied') or (m == 'status-slow' and first) or late)
                    banner = m == 'status-error' or (m == 'status-slow' and first)
                    status = {'status-denied': 'denied', 'status-pending': 'pending'}.get(m, '' if (stuck or banner) else 'approved')
                    consent = '%s/oauth/v2/authorize?client_id=%s&amp;team=TFAKE0001&amp;install_redirect=install-on-team&amp;scope=chat' % (app_host, CID.get(app, '1.8'))
                    if m == 'status-pending':
                        ctrl = ('<button id="inst" disabled class="c-button c-button--primary"><span>Request to Workspace Install '
                                'Submitted</span></button>')
                    elif not stuck:
                        ctrl = ('<a id="inst" href="%s" target="_self" class="c-link c-button c-button--primary"><span>Install to '
                                '<b>Fake Workspace</b></span></a>' % consent)
                    else:
                        ctrl = ('<a id="inst" aria-disabled="true" class="c-link c-button c-button--primary c-button--disabled"%s>'
                                '<span>Install to <b>Fake Workspace</b></span></a>'
                                % (' href="%s" onclick="return false;"' % consent if m == 'status-never' else ''))
                    # the props the real button's fiber chain carries (InstallToTeamButton: appStatusData · appInfo · tokens)
                    props = {'appStatusData': {'appStatus': status, 'userCanInstallApp': True, 'installUrl': consent if status else '',
                                               'allowlist': [], 'orgOnlyScopesBlockWorkspaceInstall': False, 'orgAppStatus': ''},
                             'appInfo': {'id': app, 'scopes': {'bot': BOT_SCOPES, 'user': []}}, 'botToken': BOT_TOKEN, 'userToken': ''}
                    fiber = ('<script>(function () { var e = document.getElementById("inst"); var top = {memoizedProps: %s, return: null};'
                             ' e["__reactFiber$fk01"] = {memoizedProps: {className: "c-button"}, return: {memoizedProps: {children: 1},'
                             ' return: top}}; })();</script>' % json.dumps(props))
                    body = ('<h2>Install App to Your Team</h2>'
                            + ('<div role="alert">An error occurred while loading app status: Error. Please reload the page to '
                               'try again.</div>' if banner else '')
                            + ('<div role="alert">Someone who manages apps on your workspace has denied your request to '
                               'workspace install this app.</div>' if m == 'status-denied' else '')
                            + ctrl + fiber)
                return self.send(200, OAUTH.replace('OAuth &amp; Permissions</title>', 'Install App</title>')
                                 .replace('<h1>OAuth &amp; Permissions</h1>', '<h1>Install App</h1>')
                                 % {'body': body, 'bait': BAIT_JS, 'cookie': COOKIE, 'api': api, 'app': app})
            if m == 'oauth-bare' and page == 'oauth' and INSTALLED.get(app):
                return self.send(200, OAUTH % {'body': '<input type="text" readonly value="%s">' % BOT_TOKEN, 'bait': BAIT_JS, 'cookie': COOKIE, 'api': api, 'app': app})
            if page in ('general', 'oauth'):
                return self.send(302, '', loc='%s/app-settings/%s/%s/%s' % (app_host, 'TOTHER0001' if m in ('ci-ws', 'ws-other') or (m == 'after-team' and INSTALLED.get(app)) else 'TFAKE0001', app, page))
        if path.startswith('/clicked/') or path.startswith('/made/'):
            return self.send(204, '')
        return self.send(404, 'not here')


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)   # a real browser opens spare connections: one at a time would hang on them
srv.daemon_threads = True
srv.timeout = 0.5
with open(PORT_FILE + '.tmp', 'w') as f:
    f.write(str(srv.server_address[1]))
os.replace(PORT_FILE + '.tmp', PORT_FILE)
while not os.path.exists(MODE_FILE + '.stop'):
    srv.handle_request()
