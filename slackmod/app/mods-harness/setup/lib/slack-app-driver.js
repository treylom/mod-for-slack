// slack-app-driver.js — setup wizard helper: make ONE Slack app from the SlackMod manifest in the user's own browser and,
// when asked, also make its two tokens and hand them over SEALED (never as plain text). Composed and run by
// slack-app-auto.py inside «aside repl» (Playwright-style page API); the tests load it with a fake page and a local fake site.
//
//   open()       https://api.slack.com/apps · Create New App · Paste a manifest · Continue · manifest into the editor → STOP
//                («pick-workspace»): the person picks the workspace and presses Next.
//   waitReview() looks only (no clicks): has the person reached the review screen yet?
//   create()     the review sits in the SAME dialog that held exactly our manifest at the last look (the real review screen
//                names no app · measured 2026-11-06) → Create → reads only the address bar until the page has gone → «made».
//                The button may say «Create and Install» (Slack's code, read 2026-12-25): that one makes the app and opens the
//                consent page in a popup, or in this tab when there is no popup; the app's page never comes. So: no popup, leave
//                the consent page unanswered.
//   confirm()    WHICH app was made — never told by its name or by the app list (an older app of ours may have the name). The
//                page's own create call (POST /api/apps.manifest.create · XMLHttpRequest) answers with app_id and
//                credentials.client_id; the consent address it opens carries client_id and team; the workspace the person picked
//                is TS.redux appManifest.teamId (all three: Slack's code, read 2026-12-25). arm() keeps only those ids. Then that
//                app's Basic Information page must be at /app-settings/<picked team>/<app_id>/ and show the same App ID, Client ID
//                and our name. All agree → «created»; anything missing or different → «fallback» with no app, before any key.
//                Unless the run asked for keys ({keys: true}) the tab is forgotten right there.
//   keysApp()    (only when the wizard asks for keys) on OUR new app only: Generate Token and Scopes · name ·
//                connections:write · Generate → the xapp- value, sealed inside the page → «app-token».
//   installWait() (only when the wizard asks for keys · looks and reloads, never clicks) OUR app's Install App page, loaded
//                again every ~installWait until «Install to …» is live («install-ready») or this statement's time is up
//                («install-wait» · the wizard calls it again up to its own budget). Both Slack install pages draw «Install
//                to …» greyed unless the app status the page fetched ONCE at load is «approved» (their code · Aside cache
//                10-28 … 11-07), so only a new load can light it. On 9-10 new apps were «approved» at 5-45 s old; in 11 not
//                one of 7 loads under ~55 s was (R2 3rd·4th·5th run) and both 11 installs began at 146 s / 231 s (history).
//                Each load leaves one «age=status» word pair in the run's diagnosis (S.diag): the status word the page
//                fetched, copied out of the page's own React props (only that word — the same props hold the tokens).
//                Stops early only on a visible decision: status «denied» → «install-denied» · «pending» → «approval».
//   keysBot()    Install App page (api.slack.com/apps/<A>/install-on-team) · Install to … (only once it is live · up to 3
//                page loads) · Allow (consent page) → back on our app → its OAuth & Permissions page → the xoxb- value, sealed inside the page → «keys».
//                Not the new OAuth & Permissions page (same status rule; its token field is the second place to read).
//                (two calls because aside gives one statement 120 s · keys() = both, for tests) Sealed = RSA-OAEP with this run's
//                PUBLIC key (o.pub); the private key never leaves the wizard's side, so what went through aside (statements and
//                answers) cannot open it. The plain value never leaves the page, is never printed, never screenshotted.
// Fences:
//   - every click is one row of CLICKS, and only on the screen that row names («list» = the app list · «app-general» /
//     «app-oauth» / «app-install» = OUR new app's pages · «consent» = Slack's install consent page). DENY names are never
//     clicked. The screen, the app and the workspace (consent: client_id) are looked at again right before every press.
//   - goes only to https://api.slack.com/apps and to OUR new app's general / oauth / install-on-team pages (no other app, no
//     other site).
//     Slack itself redirects an app's pages (and Create) to https://app.slack.com/app-settings/<team>/<app>/<page>
//     (measured 2026-11-06: R2 retry · Aside browser history 10-28 · 11-03 · 11-06 · an existing app opened read-only);
//     where() reads both forms as the same app page.
//   - reads only yes/no answers and counts, the create dialog's element id, the address bar, the ids arm() keeps (app · client ·
//     team: the create answer also holds secrets, those stay in the page unread), the two sealed values and the
//     Install App page's ONE status word (lower-case letters/_ only, else «other»); nothing else leaves the browser.
//   - «the dialog» = the one VISIBLE .ReactModal__Content (the real app list page keeps a hidden cookie panel [role=dialog]
//     ahead of the real dialog — a first-match «[role=dialog]» selector finds the cookie panel · measured 2026-11-06).
//   - after «created» (no keys) or «keys» the tab is forgotten: every later call answers «no-tab».
var SLACKMOD_APP = (function () {
  'use strict';
  var BASE = 'https://api.slack.com';
  var LIST_PATH = /^\/apps\/?$/;
  var APP_PATH = /^\/apps\/(A[A-Z0-9]{6,20})(?:\/([a-z-]+))?\/?$/;
  var APP_ORIGIN = 'https://app.slack.com';
  var SETTINGS_PATH = /^\/app-settings\/(T[A-Z0-9]{6,20})\/(A[A-Z0-9]{6,20})(?:\/([a-z-]+))?\/?$/;
  var MODAL = '.ReactModal__Content';
  var INSTALL_LOADS = 3;   // × o.installWait (15 s) ≈ 50 s · keysBot stays inside aside's 120 s per statement
  var INSTALL_STEP = 80000;   // ms: one installWait statement at most (+ one last load ≤ ~35 s · inside aside's 120 s)
  var INSTALL_BUDGET = 300000;   // ms: keys() (tests) waits this long at most — the wizard keeps its own budget
  var LOAD_WAIT = 10000;   // ms: after goto, wait for the page's load at most this long (see go())
  var TOKEN_FALLBACK_BY = 80000;   // ms since keysBot began: later than this, no second load for the bot token (+ ≈20 s)
                                   // (o.tokenFallbackBy may only lower it · tests)
  var CLICKS = {
    // an account with no app yet shows «Create an App» instead (the same data-qa «create_new_app_button» · read 2026-12-22)
    create_new_app: { at: 'list', role: 'button', name: /^Create (New|an) App$/, exact: false },
    from_manifest: { at: 'list', role: 'radio', name: /paste a manifest/i, exact: false },
    continue: { at: 'list', role: 'button', name: 'Continue', exact: true },
    create: { at: 'list', role: 'button', name: /^Create( and Install)?$/, exact: false },
    gen_token: { at: 'app-general', role: 'button', name: 'Generate Token and Scopes', exact: true },
    add_scope: { at: 'app-general', role: 'button', name: 'Add Scope', exact: true },
    scope_cw: { at: 'app-general', role: 'option', name: /^connections:write/, exact: false },
    generate: { at: 'app-general', role: 'button', name: 'Generate', exact: true },
    install_btn: { at: 'app-install', role: 'button', name: /^Install to /, exact: false },
    install_link: { at: 'app-install', role: 'link', name: /^Install to /, exact: false },
    allow: { at: 'consent', role: 'button', name: /^(Allow|허용)$/, exact: false }
  };
  var FILLS = { token_name: { at: 'app-general', role: 'textbox', name: /Token Name/, value: 'slackmod' } };
  // never clicked, whatever the table above says (second fence · checked on the table name AND on the control's own text)
  var DENY = /show|copy|revoke|regenerate|reinstall|delete|remove|request|credential|secret|cancel|삭제|복사|요청|취소|재설치/i;
  // (an app token names its app: xapp-<n>-<app id>-…)
  var TOKEN = { app: function (app) { return '^xapp-[0-9]+-' + app + '-[0-9A-Za-z-]{8,220}$'; }, bot: '^xoxb-[0-9A-Za-z-]{20,250}$' };
  var KEEP = 'slackmod_made';   // the page's own note of what its create call answered (sessionStorage: it outlives the page change)
  var S = { page: null, app: null, client: null, team: null, addr: null, by: null, seen: null, made: 0, diag: [], loadErr: false };   // app · client · team = confirm()ed ids · addr = the app in the
                                    // address bar after Create · seen = {id, ours}: the manifest dialog
                                    // at the last look · made = when our app page came up · diag = «age=status» · loadErr: see go()

  function drop() { S.page = null; S.app = null; S.client = null; S.team = null; S.by = null; }   // the run is over: nothing of it stays
  function res(state, extra) {
    var r = { state: state };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] != null) r[k] = extra[k];
    return r;
  }
  function parse(url) {
    try { var u = new URL(url); return { origin: u.origin, host: u.hostname, path: u.pathname, client: one(u, 'client_id'), team: one(u, 'team'), orig: one(u, 'original_team') }; } catch (e) { return null; }
  }
  function one(u, k) { var a = u.searchParams.getAll(k); return a.some(function (x) { return x !== a[0]; }) ? 'several' : a[0] || null; }
  // a team value that is no id names no workspace (the real consent page says «team=1», older ones «team=»); one that is must be the
  // confirmed one
  function otherTeam(t) { return t === 'several' || (/^[TE][A-Z0-9]{6,20}$/.test(t || '') && t !== S.team); }
  function opts(o) {
    o = o || {};
    var base = String(o.base || BASE).replace(/\/+$/, '');
    var b = parse(base), a = parse(String(o.appOrigin || APP_ORIGIN));
    return { base: base, origin: b ? b.origin : '', appOrigin: a ? a.origin : '', consentHost: String(o.consentHost || 'slack.com'),
      manifest: String(o.manifest || ''), appName: String(o.appName || ''),
      pub: String(o.pub || ''), keys: o.keys === true,
      genWait: Math.max(500, Math.min(15000, Number(o.genWait) || 15000)),
      installWait: Math.max(500, Math.min(20000, Number(o.installWait) || 15000)),
      installBudget: Math.max(0, Math.min(INSTALL_BUDGET, Number(o.installBudget) || INSTALL_BUDGET)),
      tokenFallbackBy: o.tokenFallbackBy == null ? TOKEN_FALLBACK_BY : Math.max(0, Math.min(TOKEN_FALLBACK_BY, Number(o.tokenFallbackBy) || 0)) };
  }
  var PAGES = { general: 'app-general', oauth: 'app-oauth', 'install-on-team': 'app-install' };
  function pageAt(p) { return Object.prototype.hasOwnProperty.call(PAGES, p || '') ? PAGES[p] : 'app-other'; }
  // (team: only when the address names it)
  // where(page, o) → {at: 'list' | 'app-general' | 'app-oauth' | 'app-install' | 'app-other' | 'consent' | 'other', app}
  function where(page, o) {
    var u = parse(page.url());
    if (!u) return { at: 'other' };
    if (u.origin === o.origin) {
      if (LIST_PATH.test(u.path)) return { at: 'list' };
      var m = APP_PATH.exec(u.path);
      if (m) return { at: pageAt(m[2]), app: m[1] };
      return { at: 'other' };
    }
    if (u.origin === o.appOrigin) {   // the same app pages after Slack's redirect (falls through for any other path)
      var s = SETTINGS_PATH.exec(u.path);
      if (s) return { at: pageAt(s[3]), app: s[2], team: s[1] };
    }
    var ch = o.consentHost;
    if ((u.host === ch || u.host.slice(-(ch.length + 1)) === '.' + ch) && /^\/oauth(\/|$)/.test(u.path)) return { at: 'consent', client: u.client, team: u.team, orig: u.orig };
    return { at: 'other' };
  }
  function label(spec) { return typeof spec.name === 'string' ? spec.name : String(spec.name.source); }
  function specOk(table, key) {
    if (!Object.prototype.hasOwnProperty.call(table, key)) return null;
    var spec = table[key];
    return DENY.test(label(spec)) ? null : spec;
  }
  // a page of the app AND the workspace confirm() agreed on? The old Install App page (api.slack.com/apps/<A>/…) names no team in
  // its address: there the app id is what we have (confirm() saw Slack put that app under this team), and nothing is read there.
  // Basic Information always names it.
  function mine(w) { return !!S.app && w.app === S.app && (w.team ? w.team === S.team : w.at !== 'app-general'); }
  async function atOk(page, o, spec) {
    var w = where(page, o);
    if (w.at !== spec.at) return false;
    if (spec.at === 'app-general' || spec.at === 'app-oauth' || spec.at === 'app-install') return mine(w);
    return spec.at === 'consent' ? await consentOk(page, o).catch(function () { return false; }) : true;
  }
  // is this consent page for OUR app in OUR workspace? Told by ids only, all read in one step, from what a press would really send.
  // The real page (seen 2026-12-26, an app that was installed already): <workspace>.slack.com/oauth?client_id=…&original_team=<team
  // id>&team=1 · one form, POST /oauth/allow on the same host, client_id in it, no team field · the picked workspace is data-team-id
  // inside the picker button · window.boot_data.team_id is the workspace of the host. So:
  // · one Allow button, nothing over it, standing still, in a form that goes to this host
  // · client_id: in what the form sends, and ours there and in the address
  // · another workspace anywhere (address, a team / workspace / enterprise field, the picker, boot_data) = no · a picker that shows
  //   no id = no
  // · and «ours» must be said by the picked workspace or boot_data. Not by a sent field (the real form has no team field, so no name
  //   is known to mean it), not by the address, not by an id somewhere in the page, not by the names on it (two apps, two
  //   workspaces may share one): all these can only stop
  async function consentOk(page, o) {
    if (where(page, o).at !== 'consent' || !S.client || !S.team) return false;
    var d = await page.evaluate(async function (a) {
      var all = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
      // one control anywhere that text, value or label calls Allow: the one looked at is the one that will be pressed
      var b = all('button, input:not([type="hidden"]), [role="button"]').filter(function (x) {
        return [x.textContent, x.value, x.getAttribute('aria-label')].some(function (t) { return new RegExp(a.re).test(String(t || '').trim()); }); });
      if (b.length !== 1 || b[0].tagName !== 'BUTTON' || !b[0].form || b[0].type !== 'submit') return null;
      // covered or moving: a press would wait inside the tool, and the page may be another one by then
      var spot = function () { var r = b[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, p, q;
      b[0].scrollIntoView({ block: 'center', behavior: 'instant' }); p = spot(); await new Promise(function (y) { setTimeout(y, 100); }); q = spot();
      if (p[0] !== q[0] || p[1] !== q[1] || !b[0].contains(document.elementFromPoint(q[0], q[1])) || !b[0].form) return null;
      // (attributes, not form.action: a field named «action» would stand in its place)
      var f = b[0].form, by = b[0].hasAttribute('formaction') ? b[0] : f, to = new URL(by.getAttribute(by === f ? 'action' : 'formaction') || location.href, document.baseURI);
      var sent = Array.from(new FormData(f, b[0])).concat(Array.from(to.searchParams)), id = /\b[TE][A-Z0-9]{6,20}\b/;
      var BTN = '[data-qa="oauth-team-picker-button"], #oauth-team-picker-button', BOX = BTN + ', [data-qa="oauth-team-picker"], [data-qa="team_picker"], #oauth-team-picker, #team_picker';
      var pick = all(BTN), box = all(BOX).length > 0;
      // the picker is one, in this form, and drawn (no trace of it: it may still come, so not in the page's first 3 s) · any other
      // choice in the form (a list not set to our workspace's id, a radio, a tick) is a question this driver does not know: a person answers it
      if (box ? pick.length !== 1 || !f.contains(pick[0]) : performance.now() < 3000) return null;
      if ([].some.call(f.elements, function (e) { return !e.closest(BOX) && (/^select/.test(e.type) ? e.value !== a.team : /^(radio|checkbox)$/.test(e.type)); })) return null;
      var boot = String((window.boot_data || {}).team_id || '');
      return { url: location.href, here: to.origin === location.origin,
        client: sent.filter(function (e) { return e[0] === 'client_id' && e[1]; }).map(function (e) { return String(e[1]); }),
        // (a team field may say nothing: «», «1» · anything else in it, and a workspace id in any field, must be ours)
        team: sent.filter(function (e) { return /^[TE][A-Z0-9]{6,20}$/.test(e[1]) || (/team|workspace|enterprise/i.test(e[0]) && e[1] && !/^(\d|true|false)$/.test(e[1])); }).map(function (e) { return String(e[1]).slice(0, 40); }),
        app: sent.filter(function (e) { return /^A[A-Z0-9]{6,20}$/.test(e[1]); }).map(function (e) { return String(e[1]); }),
        pick: box ? all('[data-team-id]', pick[0]).map(function (e) { return e.getAttribute('data-team-id'); }) : null,
        other: box ? [] : all('[data-team-id]').map(function (e) { return e.getAttribute('data-team-id'); }),   // no known picker: any mark of another workspace stops (ours says nothing)
        boot: id.test(boot) ? boot : '' };
    }, { re: CLICKS.allow.name.source, team: S.team });
    if (!d || !d.here) return false;
    var w = where({ url: function () { return d.url; } }, o), cs = d.client.concat(w.client || []), says = d.team.concat(d.pick || [], d.other, d.boot || []);
    if (w.at !== 'consent' || !d.client.length || cs.some(function (c) { return c !== S.client; }) || d.app.some(function (x) { return x !== S.app; })) return false;
    if (otherTeam(w.team) || otherTeam(w.orig) || (d.pick && !d.pick.length)) return false;
    return says.every(function (t) { return t === S.team; }) && (d.pick || []).concat(d.boot || []).indexOf(S.team) >= 0;
  }
  // could a person press it NOW: visible · enabled · not aria-disabled. A press on a locked control waits inside the tool until it
  // opens, and the page may be another one by then — so a locked one is never pressed, the driver waits for it itself
  async function ready(f) { return (await f.isVisible()) && (await f.isEnabled()) && (await f.getAttribute('aria-disabled')) !== 'true'; }
  async function can(page, key) {
    var spec = specOk(CLICKS, key), loc = spec && page.getByRole(spec.role, { name: spec.name, exact: spec.exact });
    return !!loc && (await loc.count()) === 1 && (await ready(loc.first()));
  }
  async function click(page, o, key) {
    var spec = specOk(CLICKS, key);
    if (!spec) throw new Error('refused: ' + String(key).slice(0, 40));
    if (!(await atOk(page, o, spec))) throw new Error('refused: wrong screen for ' + key);
    var loc = page.getByRole(spec.role, { name: spec.name, exact: spec.exact });
    if ((await loc.count()) !== 1 || !(await ready(loc.first()))) return false;
    var text = String((await loc.first().textContent()) || '');
    if (DENY.test(text)) throw new Error('refused: ' + key);
    if (key === 'install_link' && !consentHref(await loc.first().getAttribute('href'), o)) throw new Error('refused: other link');
    if (!(await atOk(page, o, spec))) throw new Error('refused: the screen changed before ' + key);   // the last thing before the press
    await loc.first().click();
    return true;
  }
  // wait (at most 10 s) until it is open, then click(); a refusal is a plain «not pressed» (so the caller can say so)
  async function press(io, page, o, key) {
    if (!(await poll(io, function () { return can(page, key); }, 10000))) return false;
    return click(page, o, key).catch(function (e) { if (/^refused/.test(String(e && e.message))) return false; throw e; });
  }
  async function fill(page, o, key) {
    var spec = specOk(FILLS, key);
    if (!spec || !(await atOk(page, o, spec))) throw new Error('refused: ' + String(key).slice(0, 40));
    var loc = page.getByRole(spec.role, { name: spec.name });
    if ((await loc.count()) !== 1 || !(await ready(loc.first())) || !(await atOk(page, o, spec))) return false;
    await loc.first().fill(spec.value);
    return true;
  }
  // only four places, and the three app pages only for the app this run made
  var GO = { general: 'general', oauth: 'oauth', install: 'install-on-team' };
  // aside (1.26.1104 · read-only pairs on a real Slack app page 2026-11-07): after page.goto() in the same tab the ROLE query
  // (getByRole) keeps answering from the page it left — 0 links in 10/10 trials of up to ~44 s of polling while the DOM holds
  // all of them (once it came back after other page calls, trigger unknown) — while with page.waitForLoadState() after the
  // goto the page was there in ~2 s, 11/11 (install · oauth · general). The R2 6th run (and, by inference, 3rd–5th) stopped on
  // this («install» · «install-greyed» with status «approved» on all 19 loads). So every navigation (all go through here)
  // waits for the load, at most loadMs (default LOAD_WAIT), never throws for it (S.loadErr = it gave up · diagnosis «t»),
  // and returns when goto() came back, so a caller can keep its own watch window.
  async function go(page, o, which, loadMs) {
    var path = which === 'list' ? '/apps' : (S.app && Object.prototype.hasOwnProperty.call(GO, which)) ? '/apps/' + S.app + '/' + GO[which] : null;
    if (!path) throw new Error('refused: go ' + String(which).slice(0, 20));
    await page.goto(o.base + path);
    var t = Date.now();
    S.loadErr = false;
    if (typeof page.waitForLoadState === 'function') {
      var ms = Math.max(1, Math.min(LOAD_WAIT, loadMs == null ? LOAD_WAIT : Number(loadMs) || 1));
      try { await page.waitForLoadState('load', { timeout: ms }); } catch (e) { S.loadErr = true; }
    }
    return t;
  }
  function consentHref(h, o) {   // the address is tested, never read out
    var u = parse(String(h || '')), ch = o.consentHost;
    return !!u && (u.host === ch || u.host.slice(-(ch.length + 1)) === '.' + ch) && /^\/oauth\/v2\/authorize\/?$/.test(u.path)
      && (!S.client || (u.client === S.client && !otherTeam(u.team) && !otherTeam(u.orig)));   // and it installs THIS run's app here
  }
  // an install control the person could press NOW: visible · enabled · not aria-disabled · a link only when it points at
  // Slack's consent page
  async function live(page, o, role, name) {
    var loc = page.getByRole(role, { name: name, exact: false });
    if ((await loc.count()) < 1) return false;
    var f = loc.first();
    if (!(await ready(f))) return false;
    if (role !== 'link') return true;
    return consentHref(await f.getAttribute('href'), o);
  }
  // after a load that was not live, on a page whose install control is a link with an address or a button (lk.roleable):
  // «b» = the role query sees no install control at all (the tool, not Slack) · «h» = it sees a pressable link whose
  // address is not the consent page · else nothing
  async function roleWhy(page, o) {
    var re = /^((Re)?[Ii]nstall to |Request to (Workspace |Org )?Install)/;   // the same controls installLook finds
    var ln = page.getByRole('link', { name: re, exact: false });
    var nl = await ln.count(), nb = await page.getByRole('button', { name: re, exact: false }).count();
    if (nl + nb < 1) return 'b';
    if (nl < 1) return '';
    var f = ln.first();
    if (!(await f.isVisible()) || (await f.getAttribute('aria-disabled')) === 'true') return '';
    return consentHref(await f.getAttribute('href'), o) ? '' : 'h';
  }
  async function seen(page, role, name, exact) {
    var loc = page.getByRole(role, { name: name, exact: !!exact });
    var n = await loc.count();
    return n >= 1 && (await loc.first().isVisible());
  }
  async function poll(io, fn, ms, step) {
    var end = Date.now() + ms;
    for (;;) {
      var v = await fn();
      if (v) return v;
      if (Date.now() >= end) return null;
      await io.sleep(step || 500);
    }
  }
  // the one visible dialog: count · element id · has our editor · holds EXACTLY our manifest · Create buttons in it
  function look(page, o) {
    return page.evaluate(function (a) {
      var ms = [].filter.call(document.querySelectorAll(a.m), function (e) {
        var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      });
      var out = { n: ms.length, id: '', editor: false, ours: false, creates: 0, busy: false };
      if (ms.length !== 1) return out;
      var cm = ms[0].querySelector('.CodeMirror');
      out.id = String(ms[0].id || '');
      out.editor = !!(cm && cm.CodeMirror);
      out.ours = out.editor && cm.CodeMirror.getValue() === a.v;
      out.creates = [].filter.call(ms[0].querySelectorAll('button'), function (b) { return /^Create( and Install)?$/.test((b.textContent || '').trim()); }).length;
      // Create was pressed already (by the person): the button is locked, or the page says that try did not finish
      out.busy = !!ms[0].querySelector('[data-qa="review_app_error"], [data-qa="review_app_create_button"][aria-disabled="true"]');
      return out;
    }, { m: MODAL, v: o.manifest });
  }
  // may Create be pressed? the review is in the same dialog that held exactly our manifest at the last look, and only it
  async function reviewOk(page, o) {
    var l = await look(page, o);
    return !!(S.seen && S.seen.ours && S.seen.id && l.n === 1 && l.id === S.seen.id && !l.editor && l.creates === 1 && !l.busy);
  }
  // does the review say what our manifest asks for? the two numbers on it (permissions · events) against the manifest's own
  // (true only when both are on the page and both are equal: the page may still be filling them in, so the caller polls)
  function countsOk(page, o) {
    var b, e;
    try {
      var m = JSON.parse(o.manifest), sc = (m.oauth_config || {}).scopes || {}, ev = (m.settings || {}).event_subscriptions || {};
      b = (sc.bot || []).length + (sc.user || []).length; e = (ev.bot_events || []).length + (ev.user_events || []).length;
    } catch (x) { return false; }
    return page.evaluate(function (a) {
      var ms = [].filter.call(document.querySelectorAll(a.m), function (x) { var r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      if (ms.length !== 1) return false;
      return [['review_app_scopes_toggle', a.b], ['review_app_events_toggle', a.e]].every(function (w) {
        var t = ms[0].querySelectorAll('[data-qa="' + w[0] + '"]'), n = t.length === 1 && /\((\d+)\)\s*$/.exec(t[0].textContent || '');
        return !!n && Number(n[1]) === w[1];
      });
    }, { m: MODAL, b: b, e: e });
  }
  async function editorReady(page) {
    return await page.evaluate(function () { var el = document.querySelector('.CodeMirror'); return !!(el && el.CodeMirror); });
  }
  // runs INSIDE the page: find the ONE value of the token shape (fields and text) and return it encrypted with the run's
  // public key (RSA-OAEP · SHA-256 · base64) — or null. The plain value is never returned.
  // at = the address (origin + path) this must be read on: looked at in the same step as the value, so nothing can change between
  function sealIn(page, inModal, re, pub, at) {
    return page.evaluate(async function (a) {
      if (a.at && location.origin + location.pathname !== a.at) return null;
      var rx = new RegExp(a.re), root = document.body;
      if (a.m) {   // only inside the one visible dialog
        var ms = [].filter.call(document.querySelectorAll(a.m), function (e) {
          var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
          return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
        });
        root = ms.length === 1 ? ms[0] : null;
      }
      if (!root) return null;
      var found = [], i, put = function (v) { v = String(v || '').trim(); if (rx.test(v) && found.indexOf(v) < 0) found.push(v); };
      var fields = root.querySelectorAll('input, textarea');
      for (i = 0; i < fields.length; i++) put(fields[i].value);
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) put(w.currentNode.nodeValue);
      if (found.length !== 1) return null;   // none, or several: we do not guess
      var der = Uint8Array.from(atob(a.pub), function (c) { return c.charCodeAt(0); });
      var key = await crypto.subtle.importKey('spki', der, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
      var out = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(found[0]));
      found = null;
      return btoa(String.fromCharCode.apply(null, new Uint8Array(out)));
    }, { m: inModal ? MODAL : '', re: re, pub: pub, at: at || '' });
  }

  async function open(io, o0) {
    var o = opts(o0);
    if (!o.manifest || !o.appName) return res('fallback', { reason: 'no-manifest' });
    drop(); S.addr = null; S.seen = null;
    var page = await io.openTab(o.base + '/apps');
    await io.sleep(1500);
    if (where(page, o).at !== 'list') return res('login', { reason: 'not-app-list' });
    var btn = await poll(io, function () { return seen(page, 'button', CLICKS.create_new_app.name, false); }, 15000);
    if (!btn) {
      var si = /sign in(?! to another)/i;   // «Sign in to another workspace» is on the signed-in page too
      var signin = (await page.getByRole('link', { name: si }).count()) + (await page.getByRole('button', { name: si }).count());
      return res(signin > 0 ? 'login' : 'fallback', { reason: signin > 0 ? 'sign-in' : 'no-create-button' });
    }
    if (!(await press(io, page, o, 'create_new_app'))) return res('fallback', { reason: 'create-new-app' });
    var radio = await poll(io, function () { return seen(page, 'radio', CLICKS.from_manifest.name, false); }, 10000);
    if (!radio || !(await press(io, page, o, 'from_manifest'))) return res('fallback', { reason: 'from-manifest' });
    if (!(await press(io, page, o, 'continue'))) return res('fallback', { reason: 'continue' });
    if (!(await poll(io, function () { return editorReady(page); }, 10000))) return res('fallback', { reason: 'editor' });
    var put = await page.evaluate(function (m) {
      // as an input edit, not setValue(): the page shows what setValue() puts in but does not take it — the review
      // then said (0) and (0) and Create made no app (read 2026-12-22 · with «+input» the same page said (8) and (2))
      var cm = document.querySelector('.CodeMirror').CodeMirror, e = cm.lastLine();
      cm.replaceRange(m, { line: 0, ch: 0 }, { line: e, ch: cm.getLine(e).length }, '+input'); cm.refresh();
      return cm.getValue() === m;
    }, o.manifest);
    if (!put) return res('fallback', { reason: 'editor-value' });
    var l = await look(page, o);
    if (!l.ours || !l.id) return res('fallback', { reason: 'editor-dialog' });
    S.seen = { id: l.id, ours: true };
    await arm(page);
    S.page = page;
    return res('pick-workspace');
  }

  // looks only: 'review' (the person pressed Next) · 'waiting' · 'made' (the person pressed Create) · 'cancelled' · …
  async function waitReview(io, o0, ms) {
    var o = opts(o0), page = S.page, shut = 0, gone = 0, busy = 0;
    if (!page) return res('fallback', { reason: 'no-tab' });
    var step = async function () {
      var w;
      try { w = where(page, o); } catch (e) { S.page = null; return res('fallback', { reason: 'tab-closed' }); }
      if (w.app && w.at !== 'list') return made('person', w.app);   // they pressed Create, or went somewhere else: confirm() tells
      if (w.at !== 'list') { S.page = null; return res('fallback', { reason: 'moved' }); }
      if ((await kept(page)).n) {   // their Create was answered, the page is about to go (or a consent popup is open)
        gone = gone || Date.now();
        return Date.now() - gone < 5000 ? null : made('person', null);
      }
      var l = await look(page, o);
      if (l.editor) S.seen = { id: l.id, ours: l.ours };   // still the manifest step: which dialog · exactly our manifest?
      busy = l.busy ? busy || Date.now() : 0;
      if (busy && Date.now() - busy < 20000) return null;   // they pressed Create: wait for its answer (none: create() refuses)
      if (await seen(page, 'button', CLICKS.create.name, true)) return res('review');
      shut = l.n > 0 ? 0 : shut + 1;   // no visible dialog twice in a row (a dialog redrawing between steps is not a cancel)
      if (shut >= 2) {
        if ((await kept(page)).sent) return res('fallback', { reason: 'pressed' });
        S.page = null; return res('cancelled');
      }
      return null;
    };
    var r = await poll(io, step, Math.max(0, ms || 0), 1000);
    if (r || !(await pressed(page, o))) return r || res('waiting');
    // out of time right after they pressed Create: give its answer a moment · none = we do not know, so never «waiting»
    r = await poll(io, function () { return step().catch(function () { return null; }); }, 15000, 1000);   // (the page may change under a look)
    return r || ((await kept(page).catch(function () { return {}; })).n ? made('person', null) : res('fallback', { reason: 'pressed' }));
  }
  // may a Create have been pressed? (a page change under us = perhaps)
  async function pressed(page, o) {
    try { return where(page, o).at !== 'list' || !!(await kept(page)).sent || (await look(page, o)).busy; } catch (e) { return true; }
  }

  // the page's own create call and the consent address it opens: keep the ids, let everything else through untouched
  function arm(page) {
    return page.evaluate(function (k) {
      try { sessionStorage.removeItem(k); } catch (e) { /* kept() then says 0 */ }
      if (window[k]) return;
      window[k] = { hold: false };   // hold = no consent popup (create() sets it)
      var X = XMLHttpRequest.prototype, open = X.open, send = X.send, wopen = window.open;
      var id = function (v, rx) { return rx.test(String(v || '')) ? String(v) : ''; };
      var note = function (f) {
        try { var v = JSON.parse(sessionStorage.getItem(k) || '{"n":0}'); f(v); sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* same */ }
      };
      X.open = function (m, u) { this[k] = /\/api\/apps\.manifest\.create(\?|$)/.test(String(u)); return open.apply(this, arguments); };
      X.send = function () {
        if (this[k] && !this[k + 'sent']) { this[k + 'sent'] = true; note(function (v) { v.sent = (v.sent || 0) + 1; }); }
        if (this[k] && !this[k + 'on']) {
          var team = '';
          this[k + 'on'] = true;
          try { team = window.TS.redux.getState().appManifest.teamId; } catch (e) { team = ''; }
          this.addEventListener('readystatechange', function () {
            if (this.readyState !== 4) return;
            var r = null;
            try { r = typeof this.response === 'string' ? JSON.parse(this.response) : this.response; } catch (e) { r = null; }
            if (r && r.ok === false && this[k + 'sent']) { this[k + 'sent'] = false; note(function (v) { v.sent--; }); }   // refused: it made no app
            if (r && r.ok) note(function (v) {
              v.n++; v.app = id(r.app_id, /^A[A-Z0-9]{6,20}$/); v.team = id(team, /^T[A-Z0-9]{6,20}$/);
              v.client = id((r.credentials || {}).client_id, /^[0-9]{1,20}\.[0-9]{1,20}$/);
            });
          });
        }
        return send.apply(this, arguments);
      };
      window.open = function (u) {
        try {
          var q = new URL(String(u), location.href);
          if (/^\/oauth\/v2\/authorize\/?$/.test(q.pathname)) note(function (v) { v.consent = { client: q.searchParams.get('client_id'), team: q.searchParams.get('team') }; });
        } catch (e) { /* not an address */ }
        return window[k].hold ? null : wopen.apply(window, arguments);
      };
    }, KEEP);
  }
  // → {sent: create calls not refused, n: answers that made an app, app, client, team, consent}
  function kept(page) {
    return page.evaluate(function (k) { try { return JSON.parse(sessionStorage.getItem(k) || '{"n":0}'); } catch (e) { return { n: 0 }; } }, KEEP);
  }
  function made(by, addr) {
    S.addr = addr; S.by = by; S.made = Date.now(); S.diag = [];
    return res('made', { by: by });
  }
  async function create(io, o0) {
    var o = opts(o0), page = S.page;
    if (!page) return res('fallback', { reason: 'no-tab' });
    if (where(page, o).at !== 'list') return res('fallback', { reason: 'moved' });
    if (!(await reviewOk(page, o))) return res('fallback', { reason: 'review-modal' });
    if (!(await poll(io, function () { return countsOk(page, o); }, 10000))) return res('fallback', { reason: 'review-counts' });
    if (!(await poll(io, function () { return can(page, 'create'); }, 10000))) return res('fallback', { reason: 'create' });
    if (!(await reviewOk(page, o))) return res('fallback', { reason: 'review-modal' });
    await page.evaluate(function (k) { window[k].hold = true; }, KEEP);   // no consent popup: Slack then uses this tab
    if (!(await click(page, o, 'create'))) return res('fallback', { reason: 'create' });
    // from here on: the address bar only
    var w = await poll(io, function () { var x = where(page, o); return x.at !== 'list' ? x : null; }, 30000);
    if (!w) { S.page = null; return res('fallback', { reason: 'no-app-page' }); }
    return made('wizard', w.app || null);
  }

  // does the app's own Basic Information page show all three? (yes/no only · whole words, so no id matches inside a longer one)
  function shows(page, words) {
    return page.evaluate(function (ws) {
      var got = [].map.call(document.querySelectorAll('input'), function (e) { return e.type === 'password' ? '' : e.value; });
      var t = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (t.nextNode()) got.push(t.currentNode.nodeValue);
      return ws.every(function (w) {
        return got.some(function (g) {
          g = String(g || '').trim();
          return g === w.v || (!w.whole && g.split(/[^A-Za-z0-9.]+/).indexOf(w.v) >= 0);
        });
      });
    }, words);
  }
  async function confirm(io, o0) {
    var o = opts(o0), page = S.page, by = S.by, addr = S.addr, t0 = Date.now(), v, n;
    if (!page || !by) return res('fallback', { reason: 'no-tab' });
    var stop = function (why) { drop(); return res('fallback', { reason: why }); };
    try {
      if (page.waitForLoadState) { try { await page.waitForLoadState('load', { timeout: LOAD_WAIT }); } catch (e) { /* go() waits again */ } }
      await go(page, o, 'list');   // the note is kept per site: read it on the site that wrote it
      v = await kept(page);
    } catch (e) { return stop('no-answer'); }
    if (v.n !== 1 || !v.app || !v.client || !v.team) return stop('no-answer');
    if (addr && addr !== v.app) return stop('other-app');
    if (v.consent && (v.consent.client !== v.client || v.consent.team !== v.team)) return stop('other-app');
    S.app = v.app;
    for (n = 0; n < 2 && Date.now() - t0 < 45000; n++) {   // (a new app's first page may come up incomplete · see keysApp)
      try {
        await go(page, o, 'general');
        if (await poll(io, async function () {
          var w = where(page, o);
          return w.at === 'app-general' && w.app === v.app && w.team === v.team
            && await shows(page, [{ v: v.app }, { v: v.client }, { v: o.appName, whole: true }]);
        }, Math.min(8000, o.genWait))) {
          S.client = v.client; S.team = v.team; S.by = null;
          if (!o.keys) drop();   // no keys asked: forget the tab right here
          return res('created', { app: v.app, by: by });
        }
      } catch (e) { /* a page change under us: look again */ }
    }
    return stop('other-app');
  }

  function keysReady(o) {
    if (!S.page || !S.app || !S.client || !S.team || !o.keys) return res('fallback', { reason: 'no-tab' });
    if (!/^[A-Za-z0-9+/]{500,800}={0,2}$/.test(o.pub)) {
      var app = S.app; drop();
      return res('fallback', { reason: 'no-key', app: app });
    }
    return null;
  }
  function stopper(app) {
    return function (reason, state) {
      var d = diagStr(); drop();
      return res(state || 'fallback', { reason: reason, app: app, diag: d || null });
    };
  }
  // the run's diagnosis: one «age=status[+flags]» word per Install App page load (age = seconds from our app page coming up to
  // this load's start)
  var DIAG_MAX = 24;
  function diagStr() {
    var d = S.diag || [];
    return (d.length > DIAG_MAX ? 'more' + (d.length - DIAG_MAX) + ',' : '') + d.slice(-DIAG_MAX).join(',');
  }
  function note(lk, at) {   // at = when the page was opened (its status is fetched then), not when it was read
    var age = S.made ? String(Math.max(0, Math.round(((at || Date.now()) - S.made) / 1000))) : 'x';
    var fl = (lk.loaderr ? 'e' : '') + (lk.denied ? 'd' : '') + (lk.request ? 'r' : '') + (lk.noscope ? 's' : '') + (lk.admin ? 'a' : '')
      + (lk.why === 'b' || lk.why === 'h' ? lk.why : '') + (lk.loadErr ? 't' : '');
    S.diag.push(age + '=' + lk.st + (fl ? '+' + fl : ''));
  }
  // READ ONLY · runs inside the page: the Install App page's state, as ONE status word + five yes/no (four lines of the page's
  // own text · «request» = a control that says «Request to … Install»). The word is the app status the page fetched at load (Slack's InstallToTeamButton props appStatusData.appStatus),
  // found on the install control's React fiber chain. Those props also hold the tokens: only the word is copied out —
  // lower-case letters/_ (≤24), «empty» for "", else «other»; «no-button» / «no-fiber» / «no-data» when it is not there.
  function installLook(page) {
    return page.evaluate(function () {
      var word = function (s) { return typeof s === 'string' ? (s === '' ? 'empty' : (/^[a-z_]{1,24}$/.test(s) ? s : 'other')) : (s === undefined ? 'none' : 'other'); };
      var body = document.body ? String(document.body.innerText || document.body.textContent || '') : '';
      var ctls = document.querySelectorAll('a, button');
      var out = { st: 'no-button', loaderr: /error occurred while loading/i.test(body), denied: /has denied your request/i.test(body),
        request: [].some.call(ctls, function (e) { return /^Request to (Workspace |Org )?Install/.test((e.textContent || '').trim()); }),
        noscope: /Add at least one permission scope/i.test(body), admin: /contact an administrator/i.test(body) };
      var els = [].filter.call(ctls, function (e) {
        return /^((Re)?[Ii]nstall to |Request to (Workspace |Org )?Install)/.test((e.textContent || '').trim());
      });
      if (!els.length) return out;
      var el = els[0], fk = null;
      out.roleable = el.tagName === 'BUTTON' || el.hasAttribute('href');   // has a role the driver's role query can see
      for (var k in el) if (k.indexOf('__reactFiber$') === 0) { fk = k; break; }
      out.st = fk ? 'no-data' : 'no-fiber';
      for (var f = fk ? el[fk] : null, i = 0; f && i < 60; i++, f = f.return) {
        var p = f.memoizedProps;
        if (p && typeof p === 'object' && p.appStatusData && typeof p.appStatusData === 'object') { out.st = word(p.appStatusData.appStatus); break; }
      }
      return out;
    });
  }
  // a visible decision that waiting will not change: someone denied it · a request is pending / must be sent
  function decided(lk) {
    if (lk.st === 'denied' || lk.denied) return ['install-denied', null];
    if (lk.st === 'pending') return ['install-pending', 'approval'];
    if (lk.request && lk.st !== 'approved') return ['install-request', 'approval'];
    return null;
  }
  async function greyWhy(page) {   // which of three (counts only) — the receipt says it
    if ((await page.getByText(/error occurred while loading/i).count()) > 0) return 'install-status-error';
    return (await page.getByText(/^Install to /).count()) > 0 ? 'install-greyed' : 'install';
  }
  // one load of OUR app's Install App page: a live install control within o.installWait, or not · then what the page says
  // (a load that throws — a navigation race, a goto time-out — is noted «goto-error» and counts as not live: the run's
  // diagnosis must survive it, it is what the next receipt is for)
  async function installLoad(io, page, o) {
    var how = null, lk = { st: 'off-page' }, at = Date.now(), loadErr = false;
    try {
      var tg = await go(page, o, 'install', o.installWait);   // the load wait counts inside the watch window
      loadErr = S.loadErr;
      how = await poll(io, async function () {
        if (!mine(where(page, o))) return null;
        if (await live(page, o, 'button', CLICKS.install_btn.name)) return 'install_btn';
        if (await live(page, o, 'link', CLICKS.install_link.name)) return 'install_link';
        return null;
      }, Math.max(0, o.installWait - (Date.now() - tg)));
    } catch (e) {
      note({ st: 'goto-error' }, at);
      return { how: null, look: { st: 'goto-error' } };
    }
    var w = where(page, o);
    if (w.at !== 'app-install' || !mine(w)) how = null;
    else {
      try { lk = await installLook(page); } catch (e) { lk = { st: 'look-error' }; }
      if (!how && lk.roleable) { try { lk.why = await roleWhy(page, o); } catch (e) { lk.why = ''; } }
    }
    lk.loadErr = loadErr;
    note(lk, at);
    return { how: how, look: lk };
  }
  // back on our app after the consent page: its install page or its oauth page, nothing else
  function home(page, o) { var w = where(page, o); return (w.at === 'app-install' || w.at === 'app-oauth') && mine(w); }
  // a token is read only while the tab is on the page that should show it (that page · its address names our app AND our workspace)
  function sealOn(page, o, at, inModal, re) {
    var url = page.url(), w = where({ url: function () { return url; } }, o), u = parse(url);
    if (w.at !== at || !w.team || !mine(w)) return Promise.resolve(null);
    return sealIn(page, inModal, re, o.pub, u.origin + u.path);
  }

  async function keysApp(io, o0) {
    var o = opts(o0), bad = keysReady(o);
    if (bad) return bad;
    var page = S.page, app = S.app, stop = stopper(app);
    // 1. app-level token (Basic Information)
    // the first page of a just-made app did not give the button for 15 s in a real run (2026-12-22 · why was not seen), every
    // later load of the same page did: so look there, then on up to two fresh loads (no new one after 45 s: aside's 120 s)
    var t0 = Date.now(), gen = null, look1 = function () { return can(page, 'gen_token'); };
    if (where(page, o).at === 'app-general') gen = await poll(io, look1, Math.min(8000, o.genWait));
    for (var n = 0; !gen && n < 2 && Date.now() - t0 < 45000; n++) {
      try { await go(page, o, 'general'); } catch (e) { continue; }
      gen = await poll(io, look1, o.genWait);
    }
    if (!gen) return stop('gen-token');
    if (!(await press(io, page, o, 'gen_token'))) return stop('gen-token');
    if (!(await poll(io, function () { return seen(page, 'textbox', FILLS.token_name.name, false); }, 10000))) return stop('token-name');
    if (!(await poll(io, function () { return ready(page.getByRole('textbox', { name: FILLS.token_name.name }).first()); }, 10000))) return stop('token-name');
    if (!mine(where(page, o)) || !(await fill(page, o, 'token_name'))) return stop('token-name');
    if (!(await press(io, page, o, 'add_scope'))) return stop('add-scope');
    if (!(await poll(io, function () { return seen(page, 'option', CLICKS.scope_cw.name, false); }, 10000))) return stop('scope');
    if (!(await press(io, page, o, 'scope_cw'))) return stop('scope');
    if (!(await press(io, page, o, 'generate'))) return stop('generate');
    var sealedApp = await poll(io, function () { return sealOn(page, o, 'app-general', true, TOKEN.app(app)); }, 15000);
    if (!sealedApp) return stop('app-token');
    return res('app-token', { app: app, app_sealed: sealedApp });
  }

  async function keysBot(io, o0) {
    var o = opts(o0), bad = keysReady(o);
    if (bad) return bad;
    var page = S.page, app = S.app, stop = stopper(app), t0 = Date.now();
    // 2. install (Install App page → consent → back) · up to INSTALL_LOADS loads (after installWait said «install-ready» the
    // first one is live) · only a LIVE control · a visible decision (denied / pending) stops at once
    var how = null;
    for (var n = 0; n < INSTALL_LOADS && !how; n++) {
      var l = await installLoad(io, page, o);
      how = l.how;
      var dec = how ? null : decided(l.look);
      if (dec) return stop(dec[0], dec[1]);
    }
    if (!how) return stop(await greyWhy(page));
    if (!(await press(io, page, o, how))) return stop('install-click');
    var at = await poll(io, function () { return where(page, o).at === 'consent' ? 'consent' : null; }, 30000);
    if (at === 'consent') {
      var cw = where(page, o);   // the consent page of another app or workspace is never answered (consentOk() asks more, below)
      if ((cw.client && cw.client !== S.client) || otherTeam(cw.team) || otherTeam(cw.orig)) return stop('consent');
      // came by a click, not go(): a click-led page change kept the role query working in the real runs (Create → the app's
      // settings page, R2 3rd–6th), but this page is never seen before a run — re-sync it the same way (cheap, inside the 15 s)
      var tc = Date.now();
      if (page.waitForLoadState) { try { await page.waitForLoadState('load', { timeout: 10000 }); } catch (e) { /* the poll below says */ } }
      var allow = await poll(io, function () { return live(page, o, 'button', CLICKS.allow.name); }, Math.max(0, 15000 - (Date.now() - tc)));
      if (!allow) {
        var req = await page.getByRole('button', { name: /request|요청/i }).count();
        return stop(req > 0 ? 'admin-approval' : 'consent', req > 0 ? 'approval' : null);
      }
      if (!(await poll(io, function () { return consentOk(page, o).catch(function () { return false; }); }, 10000))) return stop('consent');
      if (!(await press(io, page, o, 'allow'))) return stop('allow');
      // from here on the app may be installed: every stop below is named «after-…» or «bot-token» (slack-app-auto.py words it so)
      var back = await poll(io, function () { return home(page, o) ? 'ours' : where(page, o).app ? 'other' : null; }, 30000);
      // a page of ours that still has ?code=… may be finishing the install itself: do not leave it before that is gone from its
      // address (at most 10 s, never past TOKEN_FALLBACK_BY) · then look again whose page it is
      if (back === 'ours') await poll(io, function () { return /[?&]code=/.test(page.url()) ? null : true; }, Math.max(0, Math.min(10000, TOKEN_FALLBACK_BY - (Date.now() - t0))));
      if (back === 'ours' && where(page, o).app && !mine(where(page, o))) back = 'other';
      if (back !== 'ours') return stop('after-allow');
    } else if (!home(page, o)) {
      return stop('consent');   // no consent page in 30 s: only fine if we are back on our app's install / oauth page already
    }
    // Slack returns to the page the install started from (install-on-team?success · history 09-24 … 11-03). The bot token names neither
    // its app nor its workspace, and that page's address does not name the workspace either: so the token is read only on the OAuth &
    // Permissions page (app-settings/<team>/<app>/oauth · the page docs/slack-app.md sends people to for it), address and value in one
    // step. A second load only while this statement still has time (aside gives one statement 120 s)
    var sealedBot = null;
    for (var k = 0; k < 2 && !sealedBot && (k === 0 || Date.now() - t0 < o.tokenFallbackBy); k++) {
      var tg = await go(page, o, 'oauth', 15000);   // the load wait counts inside the 15 s
      sealedBot = await poll(io, function () { return sealOn(page, o, 'app-oauth', false, TOKEN.bot); }, Math.max(0, 15000 - (Date.now() - tg)));
    }
    if (!sealedBot) return stop('bot-token');
    var dg = diagStr();
    drop();
    return res('keys', { app: app, bot_sealed: sealedBot, diag: dg || null });
  }

  // looks and reloads only (no click): OUR app's Install App page until «Install to …» is live («install-ready») or about ms
  // have gone («install-wait» + the reason it would stop with now) · at least one load · ms ≤ INSTALL_STEP
  async function installWait(io, o0, ms) {
    var o = opts(o0), bad = keysReady(o);
    if (bad) return bad;
    var page = S.page, app = S.app, stop = stopper(app), t0 = Date.now();
    var step = Math.max(0, Math.min(INSTALL_STEP, Number(ms) || 0));
    for (;;) {
      var l = await installLoad(io, page, o);
      if (l.how) return res('install-ready', { app: app, diag: diagStr() });
      var dec = decided(l.look);
      if (dec) return stop(dec[0], dec[1]);
      if (Date.now() - t0 + o.installWait + 2000 > step) break;
    }
    return res('install-wait', { app: app, reason: await greyWhy(page), diag: diagStr() });
  }

  async function keys(io, o0) {   // all in one call (tests · the wizard calls keysApp · installWait … · keysBot itself)
    var a = await keysApp(io, o0);
    if (a.state !== 'app-token') return a;
    var o = opts(o0), t0 = Date.now(), w;
    do { w = await installWait(io, o0, Math.min(INSTALL_STEP, Math.max(0, o.installBudget - (Date.now() - t0)))); }
    while (w.state === 'install-wait' && Date.now() - t0 < o.installBudget);
    if (w.state === 'install-wait') return stopper(w.app)(w.reason || 'install-greyed');
    if (w.state !== 'install-ready') return w;
    var b = await keysBot(io, o0);
    if (b.state !== 'keys') return b;
    return res('keys', { app: b.app, app_sealed: a.app_sealed, bot_sealed: b.bot_sealed, diag: b.diag });
  }

  function forget() { drop(); S.seen = null; return res('forgotten'); }

  return { open: open, waitReview: waitReview, create: create, confirm: confirm, keysApp: keysApp, installWait: installWait, keysBot: keysBot, keys: keys, forget: forget,
    _test: { CLICKS: CLICKS, FILLS: FILLS, DENY: DENY, TOKEN: TOKEN, where: where, click: click, fill: fill, go: go, live: live, sealIn: sealIn, roleWhy: roleWhy, specOk: specOk, opts: opts, S: S, home: home,
      installLook: installLook, installLoad: installLoad, decided: decided, diagStr: diagStr,
      reviewOk: function (o0) { return S.page ? reviewOk(S.page, opts(o0)) : Promise.resolve(false); } } };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SLACKMOD_APP;
