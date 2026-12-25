// slack-app-driver-test.js — the wizard's browser step (setup/lib/slack-app-driver.js) against a LOCAL fake Slack site
// (fake-slack-apps-server.py) in a real headless Chromium (Playwright from this machine's cache · no network).
//   node slack-app-driver-test.js <playwright module dir> <base url> <log file> <mode file>
// Prints PASS/FAIL lines (and SKIP when the browser cannot start). The person's own steps (pick the workspace · Next) are
// played by this test between the driver's calls.
'use strict';
const path = require('path');
const fs = require('fs');
const [PW, BASE, LOG, MODE] = process.argv.slice(2);
const D = require(path.join(__dirname, '..', 'lib', 'slack-app-driver.js'));
const APP_TOKEN = 'xa' + 'pp-1-AFAKE12345-0000000000000-BAITAPPTOKENBAITAPPTOKENBAITAPPTOKEN0123456789';   // split: the trace scan must not see a token shape
const BOT_TOKEN = 'xo' + 'xb-0000000000-1111111111111-BAITBOTTOKENBAITBOT01';
let fails = 0;
const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fails++; console.log('FAIL ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = () => fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean);
const setMode = m => fs.writeFileSync(MODE, m + '\n');
const C = require('crypto');
const kp = () => { const k = C.generateKeyPairSync('rsa', { modulusLength: 3072 }); return { pub: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), priv: k.privateKey }; };
const K1 = kp(), K2 = kp(), pub = K1.pub;
const unseal = (b64, k) => { try { return C.privateDecrypt({ key: k.priv, oaepHash: 'sha256' }, Buffer.from(b64, 'base64')).toString(); } catch (e) { return ''; } };
const manifest = JSON.stringify({ display_information: { name: 'SlackMod research' }, features: { bot_user: { display_name: 'research' } },
  oauth_config: { scopes: { bot: ['chat:write', 'im:history', 'files:read'] } }, settings: { event_subscriptions: { bot_events: ['app_mention', 'message.im'] } } }, null, 2);

// a page wrapper that records which page methods the driver calls (to prove «after Create: the address bar only»)
function recorder(page) {
  const calls = [];
  const p = new Proxy(page, { get(t, k) { const v = t[k]; if (typeof v !== 'function') return v; return function (...a) { calls.push(String(k)); return v.apply(t, a); }; } });
  return { p, calls };
}
// a page that answers like aside's (1.26.1104 · read-only pairs on a real Slack app page 2026-11-07, ro11–ro16): after goto() or
// reload() in the same tab the ROLE query (getByRole) answers from the page it left — 0 matches for ≥44 s of polling, while the
// DOM (locator · getByText · evaluate) is fine — until waitForLoadState() is called. A fresh tab (openTab) is fine.
function asideLike(page) {
  let stale = false;
  return new Proxy(page, { get(t, k) {
    const v = t[k];
    if (typeof v !== 'function') return v;
    if (k === 'goto' || k === 'reload') return async function (...a) { const r = await v.apply(t, a); stale = true; return r; };
    if (k === 'waitForLoadState') return async function (...a) { const r = await v.apply(t, a); stale = false; return r; };
    if (k === 'getByRole') return function (...a) { return stale ? t.locator('aside-stale-role-tree-matches-nothing') : v.apply(t, a); };
    return v.bind(t);
  } });
}

(async () => {
  let pw, browser;
  let why = 'no Playwright copy';
  for (const cand of String(PW).split(':').filter(Boolean)) {
    try { pw = require(cand); browser = await pw.chromium.launch({ headless: true }); break; } catch (e) { why = String(e.message).split('\n')[0]; browser = null; }
  }
  if (!browser) { console.log('SKIP browser did not start: ' + why); process.exit(0); }
  const ctx = await browser.newContext();
  let rec = null;
  // (the tabs of the run before are closed: left open they add up to 2 GB)
  const io = { openTab: async (url) => { for (const q0 of ctx.pages()) await q0.close(); const pg = await ctx.newPage(); await pg.goto(url); rec = recorder(asideLike(pg)); return rec.p; }, sleep };
  // localhost plays app.slack.com (settings pages) and the consent host, like the real *.slack.com pair
  const o = { base: BASE, appOrigin: BASE.replace('127.0.0.1', 'localhost'), consentHost: 'localhost', manifest, appName: 'SlackMod research' };
  const person = async (ws) => { const pg = rec.p; if (ws) await pg.selectOption('#ws', 'T1'); await pg.getByRole('button', { name: 'Next', exact: true }).click(); };

  const mk = async (i, oo) => { const a = await D.create(i, oo); return a.state === 'made' ? D.confirm(i, oo) : a; };   // as the wizard calls them
  const tokens = () => log().filter(l => /\/made\/app-token/.test(l)).length, allows = () => log().filter(l => /^QUERY .*[?&]code=/.test(l)).length;

  // 1. the stop-before-keys run: open → (person) → create → stop
  setMode('ok'); fs.writeFileSync(LOG, '');
  let r = await D.open(io, o);
  ok(r.state === 'pick-workspace', 'open stops at «pick-workspace» (' + JSON.stringify(r) + ')');
  ok(await rec.p.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()) === manifest, 'the editor holds our manifest');
  r = await D.waitReview(io, o, 1500);
  ok(r.state === 'waiting', 'nothing picked yet → «waiting» (no clicks)');
  await person(false);   // Next without a workspace: the fake site refuses, still the manifest step
  r = await D.waitReview(io, o, 1500);
  ok(r.state === 'waiting', 'Next without a workspace → still «waiting»');
  await person(true);
  r = await D.waitReview(io, o, 5000);
  ok(r.state === 'review', 'workspace picked + Next → «review»');
  const before = rec.calls.length;
  r = await D.create(io, o);
  ok(r.state === 'made' && r.app === undefined, 'create → «made», no app named yet (' + JSON.stringify(r) + ')');
  const after = rec.calls.slice(before);
  r = await D.confirm(io, o);
  ok(r.state === 'created' && r.app === 'AFAKE12345' && r.by === 'wizard', 'confirm → «created» AFAKE12345 (' + (r.reason || r.state) + ')');
  const lastRole = after.lastIndexOf('getByRole');
  const tail = after.slice(lastRole + 1);
  ok(lastRole >= 0 && tail.length > 0 && tail.every(c => c === 'url'), 'after the Create click the driver read only the address bar (' + tail.length + ' × url)');
  let L = log();
  ok(!L.some(l => /\/oauth|\/made\/|\/clicked\/|AOTHER/.test(l)), 'no token page · no bait click · no other app (requests: ' + L.length + ')');
  ok(L.filter(l => /^127\.0\.0\.1 GET \/apps\/AFAKE12345$/.test(l)).length === 1 && L.filter(l => /^localhost GET \/app-settings\/TFAKE0001\/AFAKE12345\/general$/.test(l)).length === 2,
    'Create → /apps/<id>?created=1 → the app-settings page on the other host (Slack’s own redirect), then once more to confirm');
  r = await mk(io, o);
  ok(r.state === 'fallback', 'a second create on the same run is refused (' + (r.reason || '') + ')');
  let refused = 0;
  for (const k of ['create', 'gen_token', 'generate', 'allow', 'nope']) { try { await D._test.click(rec.p, D._test.opts(o), k); } catch (e) { if (/refused/.test(e.message)) refused++; } }
  ok(refused === 5, 'clicks on the new app page with no keys run: refused 5/5');
  r = await D.keys(io, Object.assign({}, o, { pub, keys: true }));
  ok(r.state === 'fallback' && r.reason === 'no-tab', 'keys after a stop-before-keys run: «no-tab» (the tab was forgotten? ' + JSON.stringify(r) + ')');
  ok(!log().some(l => /\/made\//.test(l)), 'no token was made');

  // 1b. the real review screen names no app, so «ours» = the same dialog held exactly our manifest at the last look.
  //     The person changed the manifest before Next → no Create.
  setMode('ok'); fs.writeFileSync(LOG, '');
  r = await D.open(io, o);
  await rec.p.evaluate(() => { const cm = document.querySelector('.CodeMirror').CodeMirror; cm.setValue(cm.getValue().replace('SlackMod research', 'Someone else')); });
  r = await D.waitReview(io, o, 1500);
  ok(r.state === 'waiting', 'manifest edited by the person: still «waiting» before Next');
  await person(true);
  r = await D.waitReview(io, o, 5000);
  ok(r.state === 'review', 'edited manifest + Next → «review»');
  r = await mk(io, o);
  ok(r.state === 'fallback' && r.reason === 'review-modal', 'manifest not ours at the last look → no Create (' + JSON.stringify(r) + ')');
  ok(!log().some(l => /AFAKE12345/.test(l)), 'and no app was made');
  // 1c. the review sits in another dialog than the one that held our manifest → no Create
  r = await D.open(io, o); await person(true);
  r = await D.waitReview(io, o, 5000);
  await rec.p.evaluate(() => { document.querySelector('.ReactModal__Content').id = 'another-dialog'; });
  r = await mk(io, o);
  ok(r.state === 'fallback' && r.reason === 'review-modal', 'review in another dialog → no Create (' + JSON.stringify(r) + ')');
  ok(!log().some(l => /AFAKE12345/.test(l)), 'and still no app was made');

  // 2. the full run: open → (person) → create → keys — on the R2 5th run's site (2026-11-07): the new app's Install App page
  //    stays greyed (status not «approved», no address, no banner) for its first seconds (real: 4 / 20 / 37 s all greyed ·
  //    here LATE_S = 8 s) → the driver reloads it with spacing until it is live, then installs
  setMode('late'); fs.writeFileSync(LOG, '');
  const ok2 = Object.assign({}, o, { pub, keys: true, installWait: 1500, installBudget: 30000 });
  r = await D.open(io, ok2); ok(r.state === 'pick-workspace', 'full run: open');
  await person(true);
  r = await D.waitReview(io, ok2, 5000); ok(r.state === 'review', 'full run: review');
  r = await mk(io, ok2); ok(r.state === 'created', 'full run: created (' + (r.reason || r.state) + ')');
  r = await D.keys(io, ok2);
  ok(r.state === 'keys' && r.app === 'AFAKE12345', 'keys → «keys» (' + r.state + ' ' + (r.reason || '') + ')');
  const out = JSON.stringify(r);
  ok(!/xox[a-z]-|xapp-|BAIT/.test(out), 'the result carries no token-shaped text (bait 0)');
  ok(r.app_sealed && unseal(r.app_sealed, K1) === APP_TOKEN, 'app token: sealed in the page, unsealed with the run’s private key = the page value');
  ok(r.bot_sealed && unseal(r.bot_sealed, K1) === BOT_TOKEN, 'bot token: sealed in the page, unsealed with the run’s private key = the page value');
  ok(!!r.app_sealed && unseal(r.app_sealed, K2) === '', 'another key does not open it');
  L = log();
  ok(!L.some(l => /\/clicked\//.test(l)), 'no bait button clicked (Show · Copy · Revoke · Done · Delete App · Reinstall · Cancel) — ' + (L.filter(l => /clicked/.test(l)).join(' | ') || 'none'));
  ok(!L.some(l => /AOTHER/.test(l)), 'no other app touched');
  ok(L.some(l => /^localhost GET \/oauth\/v2\/authorize/.test(l)), 'went through the consent page');
  // every Install App page load left one «age=status» word: greyed ones say «empty», the live ones «approved»
  const dg = String(r.diag || ''), dw = dg ? dg.split(',') : [];
  ok(/^[a-z0-9_=+,-]+$/.test(dg) && dw.filter(x => /=empty$/.test(x)).length >= 2 && /=approved$/.test(dw[dw.length - 1] || ''),
    'diagnosis = one «age=status» per load: ≥2 «empty» then «approved» (' + dg + ')');
  const ages = dw.map(x => Number(x.split('=')[0]));
  ok(ages.length > 0 && ages[0] <= 5 && dw.filter(x => /=empty$/.test(x)).every(x => Number(x.split('=')[0]) <= 8) && ages[ages.length - 1] >= 7,
    'diagnosis ages count from THIS app’s creation (first ≤5 s · greyed ≤8 s · live ≥7 s · the site turns it on at 8 s) (' + ages.join(' ') + ')');
  ok(L.filter(l => /^127\.0\.0\.1 GET \/apps\/AFAKE12345\/install-on-team$/.test(l)).length === dw.length + 2,
    'installed from the Install App page: every load in the diagnosis + Slack’s return (code · success) (' + L.filter(l => /install-on-team/.test(l)).length + ' = ' + dw.length + ' + 2)');
  { const isO = l => /GET \/(apps|app-settings\/TFAKE0001)\/AFAKE12345\/oauth$/.test(l), done = L.findIndex(l => /^QUERY .*[?&]code=/.test(l));
    ok(done > 0 && L.findIndex(isO) > done && L.filter(isO).length === 2, 'the OAuth & Permissions page (greyed on a new app) is not where we install from: opened once, after Allow, to read the token (' + L.filter(isO).length + ')'); }
  ok(L.filter(l => /\/made\/app-token/.test(l)).length === 1, 'one app token made');
  r = await D.keys(io, ok2);
  ok(r.state === 'fallback' && r.reason === 'no-tab', 'keys twice: «no-tab»');

  // 2j. R2 6th run (2026-11-07 18:41): the Install App page was live from the first load (status «approved» at 2 s, 19 loads)
  //     but aside's role query, after goto(), still answered from the page it left → «install-greyed» with every word
  //     «approved». On a site that is live at once (mode ok) the driver must install on the FIRST load.
  {
    const raw = await ctx.newPage(), al = asideLike(raw);   // the double itself, as measured (pair: no wait 0 · wait > 0)
    await al.goto(BASE + '/apps');
    const n0 = await al.getByRole('button').count(), d0 = await al.locator('button').count();
    await al.waitForLoadState('load');
    const n1 = await al.getByRole('button').count();
    ok(n0 === 0 && d0 > 0 && n1 > 0, 'aside-like page: after goto the role query sees 0 while the DOM has ' + d0 + ' · after waitForLoadState ' + n1);
    await raw.close();
  }
  setMode('ok'); fs.writeFileSync(LOG, '');
  const o6 = Object.assign({}, o, { pub, keys: true, installWait: 1500, installBudget: 20000 });
  r = await D.open(io, o6); await person(true); await D.waitReview(io, o6, 5000); r = await mk(io, o6);
  const c6 = rec.calls.length;
  r = await D.keys(io, o6);
  const dw6 = String(r.diag || '').split(',').filter(Boolean);
  ok(r.state === 'keys' && dw6.length === 2 && dw6.every(x => /^\d+=approved$/.test(x)),
    '6th-run shape (live at once): keys with ONE load per statement (installWait · keysBot), no reload (' + r.state + ' ' + (r.reason || '') + ' · diag ' + r.diag + ')');
  const k6 = rec.calls.slice(c6), gotoAt = k6.map((c, i) => c === 'goto' ? i : -1).filter(i => i >= 0);
  ok(gotoAt.length >= 1 && gotoAt.every(i => { const nx = k6.slice(i + 1).findIndex(c => c === 'getByRole'); const w = k6.slice(i + 1).indexOf('waitForLoadState'); return w >= 0 && (nx < 0 || w < nx); }),
    'every goto is followed by waitForLoadState before the next role query (' + gotoAt.length + ' goto)');
  const lastGoto = gotoAt.length > 1 ? gotoAt[gotoAt.length - 2] : -1, tokenGoto = gotoAt[gotoAt.length - 1];   // (the last one opens the page the token is on)
  const consentWait = k6.findIndex((c, i) => i > lastGoto + 1 && i < tokenGoto && c === 'waitForLoadState' && k6[i - 1] === 'url' && k6[i + 1] === 'getByRole');
  ok(k6.filter(c => c === 'waitForLoadState').length === gotoAt.length + 1 && consentWait > 0,
    'one more load wait than goto: the consent page (reached by a click) is re-synced right after it is seen and before «Allow» is looked for ('
    + k6.filter(c => c === 'waitForLoadState').length + ' waits · ' + gotoAt.length + ' goto · at ' + consentWait + ')');

  // 2b. R2 3rd run (2026-11-07): on the new app's FIRST oauth load «Install to …» stays greyed (the page could not load the
  //     app's install status · real banner «… reload the page») → the driver loads the page again → live → keys
  const grey = (wait) => Object.assign({}, o, { pub, keys: true, installWait: wait });
  const safeKeys = (oo) => D.keys(io, oo).catch(e => ({ state: 'exception', reason: String(e && e.message || e).split('\n')[0].slice(0, 60) }));
  const oauthLoads = () => log().filter(l => /^localhost GET \/app-settings\/TFAKE0001\/AFAKE12345\/oauth$/.test(l)).length;
  const installLoads = () => log().filter(l => /^127\.0\.0\.1 GET \/apps\/AFAKE12345\/install-on-team$/.test(l)).length;
  setMode('status-slow'); fs.writeFileSync(LOG, '');
  let og = grey(2500);
  r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
  r = await safeKeys(og);
  ok(r.state === 'keys' && r.app === 'AFAKE12345', 'greyed «Install to» on the first Install App load → load again → keys (' + r.state + ' ' + (r.reason || '') + ')');
  ok(installLoads() === 5 && log().some(l => /^localhost GET \/oauth\/v2\/authorize/.test(l)), 'Install App page: wait 2 loads (greyed · live) + install 1 + Slack’s return (code · success) = 5 (' + installLoads() + ') · then the consent page');
  ok(/^\d+=empty\+e,\d+=approved,\d+=approved$/.test(String(r.diag || '')), 'diagnosis: «empty» + load-error line, then «approved» twice (' + r.diag + ')');
  ok(!log().some(l => /clicked|AOTHER/.test(l)), 'and no bait / no other app');
  // 2c. never live → stop with the reason that says which (no consent page, no click)
  for (const [mode, why] of [['status-never', 'install-greyed'], ['status-error', 'install-status-error']]) {
    setMode(mode); fs.writeFileSync(LOG, '');
    og = Object.assign(grey(1500), { installBudget: 5000 });
    r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
    const t1 = Date.now();
    r = await safeKeys(og);
    const took = Date.now() - t1;
    ok(r.state === 'fallback' && r.reason === why && r.app === 'AFAKE12345', mode + ' → «' + why + '» (' + JSON.stringify(r) + ')');
    ok(installLoads() >= 3 && took >= 5000 && took < 15000 && !log().some(l => /\/oauth\/v2\/authorize|clicked/.test(l)),
      mode + ': reloaded until the budget (5 s) was used, no consent page, no click (' + installLoads() + ' loads · ' + took + ' ms)');
    const dws = String(r.diag || '').split(',');
    ok(dws.length === installLoads() && dws.every(x => /^\d+=empty(\+e)?$/.test(x)) && !/BAIT|xox|xapp/.test(JSON.stringify(r)),
      mode + ': diagnosis = every load «empty» · no token text from the props (' + r.diag + ')');
  }
  // 2f. a visible decision stops at once (no wait, no click): denied · request pending
  for (const [mode, st, why, word] of [['status-denied', 'fallback', 'install-denied', 'denied+d'], ['status-pending', 'approval', 'install-pending', 'pending+r']]) {
    setMode(mode); fs.writeFileSync(LOG, '');
    og = Object.assign(grey(1500), { installBudget: 20000 });
    r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
    r = await safeKeys(og);
    ok(r.state === st && r.reason === why && installLoads() === 1 && new RegExp('^\\d+=' + word.replace('+', '\\+') + '$').test(String(r.diag || ''))
      && !log().some(l => /\/oauth\/v2\/authorize|clicked/.test(l)), mode + ' → «' + st + ' ' + why + '» after 1 load, no click (' + JSON.stringify(r) + ' · ' + installLoads() + ')');
  }
  // 2i. keysBot alone (the wizard's --install-wait 0 path) also stops at once on a visible decision
  setMode('status-denied'); fs.writeFileSync(LOG, '');
  og = grey(1500);
  r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
  r = await D.keysApp(io, og);
  r = await D.keysBot(io, og);
  ok(r.state === 'fallback' && r.reason === 'install-denied' && installLoads() === 1 && !log().some(l => /\/oauth\/v2\/authorize|clicked/.test(l)),
    'keysBot alone on a denied app → «install-denied» after 1 load, no click (' + JSON.stringify(r) + ')');
  setMode('status-slow'); fs.writeFileSync(LOG, '');
  og = grey(1500);
  r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
  r = await D.keysApp(io, og);
  r = await D.keysBot(io, og);
  ok(r.state === 'keys' && installLoads() === 4 && /^\d+=empty\+e,\d+=approved$/.test(String(r.diag || '')),
    'keysBot alone: greyed first load → reloads itself → keys (2 loads + Slack’s return = 4 · ' + installLoads() + ' · ' + r.diag + ')');
  // 2g. installWait alone: never clicks · «install-ready» on a live page · refused with no keys run
  setMode('ok'); fs.writeFileSync(LOG, '');
  og = grey(1500);
  r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
  r = await D.keysApp(io, og);
  r = await D.installWait(io, og, 60000);
  ok(r.state === 'install-ready' && r.app === 'AFAKE12345' && /^\d+=approved$/.test(r.diag || '') && installLoads() === 1
    && !log().some(l => /\/oauth\/v2\/authorize|clicked/.test(l)), 'installWait: live → «install-ready», 1 load, nothing pressed (' + JSON.stringify(r) + ')');
  setMode('late'); fs.writeFileSync(LOG, '');
  og = grey(1500);
  r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
  r = await D.keysApp(io, og);
  r = await D.installWait(io, og, 30000);
  const iw = String(r.diag || '').split(',');
  ok(r.state === 'install-ready' && iw.length >= 3 && /=approved$/.test(iw[iw.length - 1]) && installLoads() === iw.length && !log().some(l => /\/oauth\/v2\/authorize|clicked/.test(l)),
    'installWait: ONE statement reloads a greyed page by itself until live (' + installLoads() + ' loads · ' + r.diag + ')');
  D._test.S.page = null; D._test.S.app = null;
  r = await D.installWait(io, og, 1000);
  ok(r.state === 'fallback' && r.reason === 'no-tab', 'installWait with no run: «no-tab»');
  // 2h. installLook: the status word only (pairs) — the props also carry a bait token that must never come out
  {
    const pg = await ctx.newPage();
    const lk = async (html, props) => {
      await pg.setContent(html);
      if (props !== undefined) await pg.evaluate((pp) => { const e = document.getElementById('i'); e['__reactFiber$t1'] = { memoizedProps: {}, return: { memoizedProps: pp, return: null } }; }, props);
      return D._test.installLook(pg);
    };
    const bait = { botToken: BOT_TOKEN, userToken: 'BAITUSER' };
    const A = '<a id="i" aria-disabled="true">Install to <b>W</b></a>';
    const got = [await lk('<p>nothing</p>'), await lk(A), await lk(A, { x: 1 }),
      await lk(A, Object.assign({ appStatusData: { appStatus: '', installUrl: 'BAITURL' } }, bait)),
      await lk(A, Object.assign({ appStatusData: { appStatus: 'approved' } }, bait)),
      await lk(A, Object.assign({ appStatusData: { appStatus: 'Approved!' } }, bait)),
      await lk(A, Object.assign({ appStatusData: { appStatus: BOT_TOKEN } }, bait)),
      await lk(A, Object.assign({ appStatusData: {} }, bait)),
      await lk('<button id="i" disabled>Request to Workspace Install Submitted</button>', { appStatusData: { appStatus: 'pending' } }),
      await lk('<div>Someone who manages apps on your workspace has denied your request to workspace install this app.</div>' + A, { appStatusData: { appStatus: 'denied' } }),
      await lk('<p>Click <strong>Request to Workspace Install</strong> to send the request.</p>' + A, { appStatusData: { appStatus: '' } })];
    const want = ['no-button', 'no-fiber', 'no-data', 'empty', 'approved', 'other', 'other', 'none', 'pending', 'denied', 'empty'];
    ok(got.map(g => g.st).join() === want.join(), 'installLook: no control · no fiber · no data · "" · approved · odd text · token-shaped · missing · pending · denied = ' + got.map(g => g.st).join());
    ok(!/BAIT|xox|xapp/.test(JSON.stringify(got)) && got.every((g, i) => Object.keys(g).sort().join() === (i === 0 ? 'admin,denied,loaderr,noscope,request,st' : 'admin,denied,loaderr,noscope,request,roleable,st')
      && Object.keys(g).every(k => k === 'st' ? typeof g[k] === 'string' : typeof g[k] === 'boolean')), 'installLook returns only the word + 5 yes/no (+ «roleable» when a control is there · no token, no URL)');
    ok(got[1].roleable === false && got[8].roleable === true && (await lk('<a id="i" href="http://localhost:9/oauth/v2/authorize">Install to <b>W</b></a>')).roleable === true,
      'installLook «roleable»: <a> without address no · <button> yes · <a href> yes');
    {   // diagnosis letters for a load that was not live: b = role query blind to a control the DOM has · h = live-looking link,
        // address not the consent page · t = the load wait gave up (pairs)
      const T2 = D._test, kA = T2.S.app, kD = T2.S.diag, kM = T2.S.made, kC = T2.S.client; T2.S.client = null;
      const U = 'https://api.slack.com/apps/AFAKE12345/install-on-team';
      const look = (roleable) => async () => ({ st: 'approved', loaderr: false, denied: false, request: false, noscope: false, admin: false, roleable });
      const el = (href) => ({ isVisible: async () => true, isEnabled: async () => true, getAttribute: async (n) => (n === 'href' ? href : null) });
      const pgOf = (nLink, href, roleable, loadThrows) => ({ goto: async () => {}, url: () => U, evaluate: look(roleable),
        waitForLoadState: async () => { if (loadThrows) throw new Error('Timeout'); },
        getByRole: (role) => ({ count: async () => (role === 'link' ? nLink : 0), first: () => el(href) }) });
      const one = async (pg) => { T2.S.app = 'AFAKE12345'; T2.S.diag = []; T2.S.made = Date.now() - 3000;
        const l = await T2.installLoad({ sleep }, pg, T2.opts({ base: 'https://api.slack.com', installWait: 600 })); return [l.how, T2.diagStr()]; };
      const got2 = [await one(pgOf(0, null, true)), await one(pgOf(0, null, false)), await one(pgOf(1, 'https://evil.example/oauth/v2/authorize', true)),
        await one(pgOf(1, 'https://slack.com/oauth/v2/authorize?x=1', true)), await one(pgOf(1, 'https://slack.com/oauth/v2/authorize?x=1', true, true))];
      T2.S.app = kA; T2.S.diag = kD; T2.S.made = kM; T2.S.client = kC;
      ok(got2[0][1] === '3=approved+b' && got2[1][1] === '3=approved' && got2[2][1] === '3=approved+h' && got2[3][0] === 'install_link' && got2[3][1] === '3=approved'
        && got2[4][0] === 'install_link' && got2[4][1] === '3=approved+t',
        'diagnosis letters: blind role query +b (roleable) / none (no address) · other address +h · live = no letter · load wait gave up +t and still live = ' + got2.map(g => g.join(':')).join(' '));
    }
    ok(got[8].request === true && got[9].denied === true && got[4].denied === false && got[4].request === false && got[9].request === false && got[10].request === false,
      'installLook: «Request to … Install» CONTROL / «has denied» line seen (yes 2/2 · no 4/4 — neither the denied line nor an info line naming the button is the button)');
    {   // the age in the diagnosis = when the page was OPENED (its status is fetched then), not when it was read 2 s later
      const T1 = D._test, kA = T1.S.app, kD = T1.S.diag, kM = T1.S.made;
      T1.S.app = 'AFAKE12345'; T1.S.diag = []; T1.S.made = Date.now() - 10400;
      const U = 'https://api.slack.com/apps/AFAKE12345/install-on-team';
      const slow = { goto: async () => {}, url: () => U, getByRole: () => ({ count: async () => 0 }),
        evaluate: async () => ({ st: 'empty', loaderr: false, denied: false, request: false, noscope: false, admin: false }) };
      await T1.installLoad({ sleep }, slow, T1.opts({ base: 'https://api.slack.com', installWait: 2000 }));
      const ad = T1.diagStr();
      T1.S.app = kA; T1.S.diag = kD; T1.S.made = kM;
      ok(ad === '10=empty', 'diagnosis age = at page open (10 s), not after the 2 s watch (12 s) (' + ad + ')');
    }
    // a load that throws (goto time-out · navigation race) is noted «goto-error», not lost
    const T0 = D._test, keepApp = T0.S.app, keepDiag = T0.S.diag;
    T0.S.app = 'AFAKE12345'; T0.S.diag = [];
    const boom = { goto: async () => { throw new Error('Timeout 30000ms exceeded'); }, url: () => 'https://api.slack.com/apps/AFAKE12345/install-on-team' };
    const gl = await T0.installLoad({ sleep }, boom, T0.opts({ base: 'https://api.slack.com', installWait: 500 })).catch(e => ({ threw: String(e.message).slice(0, 40) }));
    const gd = T0.diagStr();
    T0.S.app = keepApp; T0.S.diag = keepDiag;
    ok(gl.how === null && gl.look && gl.look.st === 'goto-error' && /=goto-error$/.test(gd), 'installLoad: a page load that throws → not live + «goto-error» in the diagnosis (' + JSON.stringify(gl) + ' · ' + gd + ')');
    const dc = D._test.decided;
    ok(String(dc({ st: 'denied' })) === 'install-denied,' && String(dc({ st: 'empty', denied: true })) === 'install-denied,' && String(dc({ st: 'pending' })) === 'install-pending,approval'
      && String(dc({ st: 'empty', request: true })) === 'install-request,approval' && dc({ st: 'approved', request: true }) === null && dc({ st: 'empty', loaderr: true }) === null
      && dc({ st: 'aaa_eligible' }) === null && dc({ st: 'no-fiber' }) === null, 'decided(): denied / pending / request stop · approved / empty / load error / aaa_eligible / no-fiber wait');
    await pg.close();
  }
  // 2e. the Install App page shows no token after the install → the OAuth & Permissions page (its token field) does
  setMode('token-elsewhere'); fs.writeFileSync(LOG, '');
  og = grey(2500);
  r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
  r = await safeKeys(og);
  ok(r.state === 'keys' && !!r.bot_sealed && unseal(r.bot_sealed, K1) === BOT_TOKEN, 'no token on the Install App page → read on the oauth page (' + r.state + ' ' + (r.reason || '') + ')');
  ok(oauthLoads() === 1 && !log().some(l => /clicked|AOTHER/.test(l)), 'oauth page loaded once, after the install · no bait (' + oauthLoads() + ')');
  // no token there → one more load, then «bot-token» · out of time (here: no time at all) → no second load
  setMode('oauth-none'); fs.writeFileSync(LOG, '');
  og = Object.assign(grey(2500), { tokenFallbackBy: 0 });
  r = await D.open(io, og); await person(true); await D.waitReview(io, og, 5000); r = await mk(io, og);
  r = await safeKeys(og);
  ok(r.state === 'fallback' && r.reason === 'bot-token' && oauthLoads() === 1, 'out of time → «bot-token», no second load (' + JSON.stringify(r) + ' · ' + oauthLoads() + ')');
  ok(D._test.opts({ tokenFallbackBy: 999999 }).tokenFallbackBy === 80000 && D._test.opts({}).tokenFallbackBy === 80000, 'tokenFallbackBy can only be lowered (cap 80 s)');
  ok(D._test.opts({ installBudget: 999999 }).installBudget === 300000 && D._test.opts({}).installBudget === 300000 && D._test.opts({ installBudget: 4000 }).installBudget === 4000,
    'installBudget (keys() in tests) can only be lowered (cap 300 s)');
  // 2d. live(): what counts as an install control to press (pairs: yes / no)
  if (typeof D._test.live !== 'function') ok(false, 'live(): not in this driver');
  else {
    const pg = await ctx.newPage();
    const lv = async (html, role) => { await pg.setContent(html); return D._test.live(pg, D._test.opts(o), role || 'link', /^Install to /); };
    const yes = [await lv('<a href="http://localhost:9/oauth/v2/authorize?client_id=1">Install to W</a>'),
      await lv('<button>Install to W</button>', 'button')];
    const no = [await lv('<a aria-disabled="true">Install to W</a>'),
      await lv('<a href="http://localhost:9/oauth/v2/authorize" aria-disabled="true">Install to W</a>'),
      await lv('<a href="http://evil.example/oauth/v2/authorize">Install to W</a>'),
      await lv('<a href="http://localhost:9/oauth/v2/authorizeX">Install to W</a>'),
      await lv('<a href="/oauth/v2/authorize">Install to W</a>'),
      await lv('<button disabled>Install to W</button>', 'button'),
      await lv('<button aria-disabled="true">Install to W</button>', 'button'),
      await lv('<a style="display:none" href="http://localhost:9/oauth/v2/authorize">Install to W</a>')];
    ok(yes.every(Boolean) && no.every(v => v === false), 'live(): consent link · enabled button = yes ' + yes.filter(Boolean).length + '/2 · greyed / no address / other host / other path / relative / disabled / hidden = no ' + no.filter(v => v === false).length + '/8');
    await pg.close();
    // a page API whose isEnabled() ignores aria-disabled (aside's may): the driver's own aria-disabled check still says no
    const stub = (attrs) => ({ getByRole: () => ({ count: async () => 1, first: () => ({ isVisible: async () => true, isEnabled: async () => true,
      getAttribute: async (n) => (n in attrs ? attrs[n] : null) }) }) });
    const consentHref = 'http://localhost:9/oauth/v2/authorize?client_id=1';
    const sYes = await D._test.live(stub({ href: consentHref }), D._test.opts(o), 'link', /^Install to /);
    const sNo = await D._test.live(stub({ href: consentHref, 'aria-disabled': 'true' }), D._test.opts(o), 'link', /^Install to /);
    ok(sYes === true && sNo === false, 'live(): aria-disabled="true" is refused even when isEnabled() says yes (yes ' + sYes + ' · no ' + sNo + ')');
  }

  // 3. not signed in
  setMode('firstapp'); fs.writeFileSync(LOG, '');
  r = await D.open(io, o);
  ok(r.state === 'pick-workspace', 'an account with no app yet («Create an App») → «pick-workspace» (' + (r.reason || r.state) + ')');
  setMode('review-empty'); fs.writeFileSync(LOG, '');
  r = await D.open(io, o); await person(true); await D.waitReview(io, o, 5000);
  r = await mk(io, o);
  ok(r.state === 'fallback' && r.reason === 'review-counts' && !log().some(l => /created=1/.test(l)) && new URL(rec.p.url()).pathname === '/apps', 'the review says 0 permissions → Create is not pressed (' + r.state + ' ' + (r.reason || '') + ')');
  setMode('review-late'); fs.writeFileSync(LOG, '');
  r = await D.open(io, o); await person(true); await D.waitReview(io, o, 5000);
  r = await mk(io, o);
  ok(r.state === 'created', 'the review fills in late → waits, then Create (' + (r.reason || r.state) + ')');
  // a new app's first page without the token button (real run 2026-12-22: «gen-token» there, the button on every later load)
  for (const [m, want] of [['first-view', 'app-token'], ['no-gen', 'fallback']]) {
    setMode(m); fs.writeFileSync(LOG, '');
    const ok3 = Object.assign({}, o, { pub, keys: true, genWait: 1500 });
    r = await D.open(io, ok3); await person(true); await D.waitReview(io, ok3, 5000); r = await mk(io, ok3);
    const t3 = Date.now();
    r = await D.keysApp(io, ok3);
    ok(r.state === want && (want !== 'fallback' || (r.reason === 'gen-token' && r.app === 'AFAKE12345')), m + ': the token button is looked for on a fresh load too → ' + want + ' (' + (r.reason || r.state) + ' · ' + (Date.now() - t3) + ' ms)');
    ok(log().filter(l => / GET \/apps\/AFAKE12345$/.test(l)).length === 1 && tokens() <= 1, m + ': one app, at most one token');
  }
  // «Create and Install» (Slack's own code, read 2026-12-25): the app is made, then the consent page in a popup — or in this tab
  // when window.open gives nothing; the app's page never comes. A wrong or missing key stops before any token is made.
  // Which app was made comes from the answer of the page's own create call, never from the list (ci-lost: not in it · ci-late: only
  // an older app of our name shows up).
  for (const m of ['ci', 'ci-old', 'ci-other', 'ci-plain', 'ci-two', 'ci-lost', 'ci-late']) {
    setMode(m); fs.writeFileSync(LOG, '');
    for (const q0 of ctx.pages()) await q0.close();
    const n0 = ctx.pages().length, oc = m === 'ci-plain' ? o : ok2;   // ci-plain = «make the app only» (no keys)
    r = await D.open(io, oc); await person(true); r = await D.waitReview(io, oc, 5000);
    ok(r.state === 'review', m + ': the «Create and Install» button is the review (' + r.state + ')');
    r = await D.create(io, oc);
    await sleep(500);
    ok(log().some(l => /^QUERY localhost \/oauth\/v2\/authorize\?/.test(l)) && allows() === 0, m + ': the consent page came up and Allow was not pressed');
    if (r.state === 'made') r = await D.confirm(io, oc);
    ok(r.state === 'created' && r.app === 'AFAKE12345', m + ' → created (' + (r.reason || r.app) + ')');
    ok(ctx.pages().length === n0 + 1 && log().filter(l => /apps\.manifest\.create$/.test(l)).length === 1 && allows() === 0 && !log().some(l => /clicked|AOTHER|AOLDAPP/.test(l)), m + ': one app made · no popup · no other app opened');
    if (m !== 'ci' && m !== 'ci-late') continue;
    r = await D.keys(io, ok2);
    ok(r.state === 'keys' && unseal(r.app_sealed, K1) === APP_TOKEN && unseal(r.bot_sealed, K1) === BOT_TOKEN && !log().some(l => /AOLDAPP/.test(l)), m + ': then both tokens, as before (' + r.state + ' ' + (r.reason || '') + ')');
  }
  // the wrong app: whatever does not agree (or cannot be read) stops before any token, install or key — with no app named
  for (const [m, why] of [['ci-ws', 'other-app'], ['ws-other', 'other-app'], ['wrong-app', 'other-app'], ['no-answer', 'no-answer'], ['ci-no-answer', 'no-answer'], ['ci-cid', 'other-app'], ['page-cid', 'other-app']]) {
    setMode(m); fs.writeFileSync(LOG, '');
    const on = Object.assign({}, ok2, { genWait: 1000 });
    r = await D.open(io, on); await person(true); await D.waitReview(io, on, 5000); r = await mk(io, on);
    ok(r.state === 'fallback' && r.reason === why && r.app === undefined, m + ' → stopped, no app named (' + JSON.stringify(r) + ')');
    const k = [await D.keysApp(io, on), await D.installWait(io, on, 0), await D.keysBot(io, on)];
    ok(k.every(x => x.state === 'fallback' && x.reason === 'no-tab') && tokens() === 0 && allows() === 0, m + ': tokens made 0 · installs 0, and the key steps refuse');
  }
  // keys are refused between «made» and confirm(), and a second answer (two apps made) is not guessed at
  setMode('ok'); fs.writeFileSync(LOG, '');
  r = await D.open(io, ok2); await person(true); await D.waitReview(io, ok2, 5000); r = await D.create(io, ok2);
  { const k = await D.keysApp(io, ok2); ok(r.state === 'made' && k.reason === 'no-tab' && tokens() === 0, 'keys before confirm(): refused (' + JSON.stringify(k) + ')'); }
  await rec.p.goto(BASE + '/apps');
  await rec.p.evaluate(() => { const v = JSON.parse(sessionStorage.getItem('slackmod_made')); v.n = 2; sessionStorage.setItem('slackmod_made', JSON.stringify(v)); });
  r = await D.confirm(io, ok2);
  ok(r.state === 'fallback' && r.reason === 'no-answer', 'two apps made → not guessed at (' + JSON.stringify(r) + ')');
  // what the page keeps for itself: ids only (the create answer also held secrets)
  setMode('ok'); r = await D.open(io, ok2); await person(true); await D.waitReview(io, ok2, 5000); await D.create(io, ok2);
  await rec.p.goto(BASE + '/apps');
  { const keep = await rec.p.evaluate(() => JSON.stringify(Object.assign({}, sessionStorage)));
    ok(/AFAKE12345/.test(keep) && /TFAKE0001/.test(keep) && !/BAIT|secret|xox|xapp/i.test(keep), 'the page keeps ids only: ' + keep); }
  // two values of the token shape on one page → none is taken; a token of another app is not ours
  { const pg = await ctx.newPage(); await pg.goto(BASE + '/apps'); const T9 = D._test, sv = [T9.S.app, T9.S.client];
    const take = async (html, re) => { await pg.setContent(html); return T9.sealIn(pg, false, re, pub); };
    const f = v => '<input value="' + v + '">', x2 = BOT_TOKEN.replace('BAITBOT01', 'BAITBOT02');
    ok(!!(await take(f(BOT_TOKEN) + '<p>' + BOT_TOKEN + '</p>', T9.TOKEN.bot)) && (await take(f(x2) + f(BOT_TOKEN), T9.TOKEN.bot)) === null, 'token on the page: one value (shown twice) is taken · two different ones are not');
    ok(!!(await take(f(APP_TOKEN), T9.TOKEN.app('AFAKE12345'))) && (await take(f(APP_TOKEN), T9.TOKEN.app('AOLDAPP001'))) === null, 'app token: only one that names our app');
    // the install link and the consent page name an app too
    T9.S.client = '1.2';
    const lk = async (q) => { await pg.setContent('<a href="http://localhost:9/oauth/v2/authorize' + q + '">Install to W</a>'); return T9.live(pg, T9.opts(o), 'link', /^Install to /); };
    T9.S.team = 'TFAKE0001';
    const l9 = []; for (const q of ['?client_id=1.2', '?client_id=1.2&team=', '?client_id=1.2&team=TFAKE0001', '?client_id=1.9', '?scope=x', '?client_id=1.2&team=TOTHER0001', '?client_id=1.2&client_id=1.9', '?client_id=1.2&team=TFAKE0001&team=TOTHER0001']) l9.push(await lk(q));
    ok(l9.join() === 'true,true,true,false,false,false,false,false', 'install link: our client_id (no team · empty team · our team) yes · another client, none, another team, two values no (' + l9.join() + ')');
    T9.S.app = sv[0]; T9.S.client = sv[1]; T9.S.team = null; await pg.close(); }
  // the person pressed it first: the button is locked, or the page says that try did not finish → not pressed again
  for (const how of ['locked', 'error']) {
    setMode('ci'); fs.writeFileSync(LOG, '');
    r = await D.open(io, o); await person(true); await D.waitReview(io, o, 5000);
    await rec.p.evaluate((h) => { const b = document.getElementById('create'); if (h === 'locked') b.setAttribute('aria-disabled', 'true'); else b.insertAdjacentHTML('beforebegin', '<div data-qa="review_app_error">Installation was not completed</div>'); }, how);
    r = await mk(io, o);
    ok(r.state === 'fallback' && r.reason === 'review-modal' && !log().some(l => /made|manifest\.create/.test(l)), 'the person pressed Create first (' + how + ') → not pressed again (' + JSON.stringify(r) + ')');
  }
  setMode('ok'); fs.writeFileSync(LOG, '');
  { const bad = Object.assign({}, o, { pub: 'AAAA', keys: true });
    r = await D.open(io, bad); await person(true); await D.waitReview(io, bad, 5000); await mk(io, bad); r = await D.keysApp(io, bad);
    ok(r.state === 'fallback' && r.reason === 'no-key' && tokens() === 0, 'no usable public key → «no-key», no token made (' + JSON.stringify(r) + ')'); }
  setMode('nobutton'); fs.writeFileSync(LOG, '');
  r = await D.open(io, o);
  ok(r.state === 'fallback' && r.reason === 'no-create-button', 'signed in («Sign in to another workspace» is there) but no create button → «fallback», not «login» (' + r.state + ' ' + (r.reason || '') + ')');
  setMode('login'); fs.writeFileSync(LOG, '');
  r = await D.open(io, o);
  ok(r.state === 'login', 'signed out → «login» (' + (r.reason || '') + ')');
  ok(!log().some(l => /signin|clicked/.test(l)), 'the sign-in link was not followed (the person signs in)');

  // 4. the workspace needs admin approval
  setMode('approval'); fs.writeFileSync(LOG, '');
  r = await D.open(io, ok2); await person(true); await D.waitReview(io, ok2, 5000); await mk(io, ok2);
  r = await D.keys(io, ok2);
  ok(r.state === 'approval' && r.reason === 'admin-approval' && r.app === 'AFAKE12345', 'admin approval → «approval» (no Request clicked: ' + !log().some(l => /clicked/.test(l)) + ')');
  ok(!log().some(l => /clicked/.test(l)), 'Request to Install was not clicked');

  // 5. the person closes the dialog
  setMode('ok');
  r = await D.open(io, o);
  await rec.p.evaluate(() => { document.getElementById('modal').innerHTML = ''; });
  r = await D.waitReview(io, o, 5000);
  ok(r.state === 'cancelled', 'dialog closed by the person → «cancelled»');

  // 5b. the person wanders to another app's page instead of creating ours → no keys on someone else's app
  r = await D.open(io, ok2);
  await rec.p.goto(BASE + '/apps/AOTHER0001/general');
  r = await D.waitReview(io, ok2, 3000);
  ok(r.state === 'made' && r.app === undefined, 'person went to another app: no app named yet (' + JSON.stringify(r) + ')');
  r = await D.confirm(io, ok2);
  ok(r.state === 'fallback' && r.reason === 'no-answer', '… and confirm() says no app was made here (' + JSON.stringify(r) + ')');
  r = await D.keys(io, ok2);
  ok(r.state === 'fallback' && r.reason === 'no-tab', 'and keys then refuses («no-tab»)');
  // 5c. the person presses Create themselves → our app → keys still fine
  fs.writeFileSync(LOG, '');
  r = await D.open(io, ok2); await person(true);
  await D.waitReview(io, ok2, 5000);
  await rec.p.getByRole('button', { name: 'Create', exact: true }).click();
  r = await D.waitReview(io, ok2, 5000);
  ok(r.state === 'made' && r.by === 'person', 'person pressed Create → «made» by person');
  r = await D.confirm(io, ok2);
  ok(r.state === 'created' && r.by === 'person' && r.app === 'AFAKE12345', '… confirm → «created» (the ids agree)');
  r = await D.keys(io, ok2);
  ok(r.state === 'keys', 'then keys run on our app (' + r.state + ')');
  // 5d. the person presses «Create and Install» themselves: their popup is theirs, and the run knows an app was made
  setMode('ci'); fs.writeFileSync(LOG, '');
  r = await D.open(io, ok2); await person(true); await D.waitReview(io, ok2, 5000);
  { const pop = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
    await rec.p.getByRole('button', { name: 'Create and Install', exact: true }).click();
    r = await D.waitReview(io, ok2, 9000);
    const w = await pop;
    ok(r.state === 'made' && r.by === 'person' && !!w, 'person pressed Create and Install → their popup opened · «made» by person (' + JSON.stringify(r) + ')');
    r = await D.confirm(io, ok2);
    ok(r.state === 'created' && r.app === 'AFAKE12345' && allows() === 0, '… confirm → «created»'); if (w) await w.close(); }

  // 5e. they press Create themselves just before the time runs out: «waiting» / «cancelled» (= no app was made) is said only when
  // no Create was pressed. net: when the create call is answered (ms · -1 = never · 'no' = Slack refuses)
  {
    const U5 = '**/api/apps.manifest.create*', press = () => rec.p.evaluate(() => document.getElementById('create').click());
    const made1 = () => log().some(l => /POST \/api\/apps\.manifest\.create$/.test(l));
    const run5 = async (m, net, f) => {
      for (const q0 of ctx.pages()) await q0.close(); await sleep(500);   // a request held back in the run before goes out now: before the log is emptied
      setMode(m); fs.writeFileSync(LOG, '');
      if (net) await ctx.route(U5, async (rt) => { if (net === 'no') return rt.fulfill({ json: { ok: false, error: 'x' } }); if (net > 0) { await sleep(net); try { await rt.continue(); } catch (e) { /* gone */ } } });
      const a = await D.open(io, ok2); if (a.state !== 'pick-workspace') ok(false, '5e open: ' + JSON.stringify(a));
      const x = await f(); await ctx.unroute(U5);
      for (const p5 of ctx.pages()) if (/\/oauth\/v2\//.test(p5.url())) await p5.close();
      return x;
    };
    const next = async () => { await person(true); await D.waitReview(io, ok2, 5000); };
    for (const [m, net] of [['ok', 0], ['ci', 0], ['ok', 3000], ['ci', 3000]]) {
      let q = await run5(m, net, async () => { await next(); await press(); return D.waitReview(io, ok2, 300); });
      ok(q.state === 'made' && made1(), m + ': Create pressed right before the end, answered in ' + net + ' ms → «made», not «waiting» (' + JSON.stringify(q) + ')');
      q = await D.confirm(io, ok2);
      ok(q.state === 'created' && q.app === 'AFAKE12345', '… confirm → our app (' + JSON.stringify(q) + ')');
    }
    r = await run5('ok', 3000, () => {   // the press falls between the last look and the end
      let did = false;
      const io5 = { openTab: io.openTab, sleep: async (ms) => { if (!did) { did = true; await person(true); await press(); } await sleep(ms); } };
      return D.waitReview(io5, ok2, 500);
    });
    ok(r.state === 'made', 'Create pressed after the last look → «made» (' + JSON.stringify(r) + ')');
    r = await run5('ok', -1, async () => { await next(); await press(); return D.waitReview(io, ok2, 300); });
    ok(r.state === 'fallback' && r.app === undefined, 'Create pressed, never answered → «fallback» (the app list first), not «waiting» (' + JSON.stringify(r) + ')');
    r = await run5('ok', -1, async () => { await next(); await press(); await rec.p.evaluate(() => { document.getElementById('modal').innerHTML = ''; }); return D.waitReview(io, ok2, 5000); });
    ok(r.state === 'fallback' && r.reason === 'pressed', 'Create pressed, not answered yet, dialog gone → «fallback», not «cancelled» (' + JSON.stringify(r) + ')');
    r = await run5('ok', 'no', async () => { await next(); await press(); await sleep(300); await rec.p.evaluate(() => { document.getElementById('modal').innerHTML = ''; }); return D.waitReview(io, ok2, 5000); });
    ok(r.state === 'cancelled' && !made1(), 'Slack refused the create call, dialog closed → «cancelled»: no app was made (' + JSON.stringify(r) + ')');
    // one request, refused twice (sent again in between), then another one not answered → still «perhaps»
    r = await run5('ok', -1, async () => { await next();
      await ctx.unroute(U5); let k5 = 0; await ctx.route(U5, async (rt) => { if (++k5 <= 2) await rt.fulfill({ json: { ok: false } }); });
      await rec.p.evaluate(async () => { const x = new XMLHttpRequest(), go = () => new Promise((d) => { x.onloadend = d; x.open('POST', '/api/apps.manifest.create', true); x.send('m=1'); }); await go(); await go(); });
      await press(); await rec.p.evaluate(() => { document.getElementById('modal').innerHTML = ''; }); return D.waitReview(io, ok2, 5000); });
    ok(r.state === 'fallback' && r.reason === 'pressed', 'a request refused twice is taken back once: the next unanswered one still counts (' + JSON.stringify(r) + ')');
    r = await run5('ok', 0, () => D.waitReview(io, ok2, 1500));
    ok(r.state === 'waiting' && !made1(), 'nobody pressed anything → still «waiting» (' + JSON.stringify(r) + ')');
  }
  // 5f. the install link names our app but the consent page it ends on names another one → Allow is not pressed
  setMode('consent-cid'); fs.writeFileSync(LOG, '');
  r = await D.open(io, ok2); await person(true); await D.waitReview(io, ok2, 5000); r = await mk(io, ok2);
  r = await D.keysApp(io, ok2);
  r = await D.keysBot(io, ok2);
  ok(r.state === 'fallback' && r.reason === 'consent' && allows() === 0 && log().some(l => /^QUERY localhost \/oauth\?client_id=1\.9&/.test(l)),
    'consent page of another app → stopped, Allow not pressed (' + JSON.stringify(r) + ' · ' + allows() + ')');

  // 5g. the app, the workspace and the client are looked at in every step after confirm(), and again right before each press.
  const consents = () => log().filter(l => /^localhost GET \/oauth/.test(l)).length;
  const upTo = async (m, wrap) => {   // open … confirm, then the key steps on a page that may change under them
    setMode(m); fs.writeFileSync(LOG, '');
    const og5 = Object.assign({}, ok2, { genWait: 1000 });
    let q = await D.open(io, og5); await person(true); await D.waitReview(io, og5, 5000); q = await mk(io, og5);
    if (q.state !== 'created') { ok(false, '5g ' + m + ': ' + JSON.stringify(q)); return q; }
    if (wrap) D._test.S.page = wrap(D._test.S.page);
    const step5 = async (f) => { try { return await f(); } catch (e) { return { state: 'fallback', reason: 'exception ' + String(e.message).slice(0, 60) }; } };
    q = await step5(() => D.keysApp(io, og5)); if (q.state !== 'app-token') return q;
    q = await step5(() => D.installWait(io, og5, 0)); if (q.state !== 'install-ready' && q.state !== 'install-wait') return q;
    return step5(() => D.keysBot(io, og5));
  };
  // the address changes at one moment: before the press of control «key» (its text was just read) / a read of a token
  const readdress = (pg, from, to) => pg.evaluate((a) => { history.replaceState(null, '', location.pathname.replace(a[0], a[1]) + location.search.replace(a[0], a[1]));
    const i5 = document.getElementById('inst'); if (i5 && i5.href) i5.href = i5.href.replace(a[0], a[1]); }, [from, to]);
  const moment = (key, from, to, nth = 0) => (page) => new Proxy(page, { get(t, k) {
    const v = t[k]; if (typeof v !== 'function') return v;
    if (k === 'evaluate' && key === 'read') return async function (f, a) {
      if (!(a && a.pub)) return v.call(t, f, a);
      await readdress(t, from, to); return v.call(t, f, a); };
    if (k !== 'getByRole') return v.bind(t);
    return function (role, q) {
      const loc = v.call(t, role, q), spec = D._test.CLICKS[key] || D._test.FILLS[key];
      if (!spec || String(q.name) !== String(spec.name) || role !== spec.role) return loc;
      return new Proxy(loc, { get(lt, lk) {
        if (lk === 'first') return () => { const f1 = lt.first(); return new Proxy(f1, { get(ft, fk) { const fv = ft[fk]; if (typeof fv !== 'function') return fv;
          if (fk === 'textContent') return async () => { const s = await ft.textContent(); await readdress(t, from, to); return s; }; return fv.bind(ft); } }); };
        const lv = lt[lk]; if (typeof lv !== 'function') return lv;
        if (lk === 'count' && key === 'token_name') return async () => { const n = await lt.count(); if (n && ++nth > 1) await readdress(t, from, to); return n; };   // (1 = it is there · 2 = about to write)
        return lv.bind(lt); } });
    };
  } });
  const TT = ['TFAKE0001', 'TOTHER0001'], AA = ['AFAKE12345', 'AOTHER0001'];
  for (const [key, why, tk] of [['gen_token', 'gen-token', 0], ['token_name', 'token-name', 0], ['add_scope', 'add-scope', 0], ['scope_cw', 'scope', 0], ['generate', 'generate', 0],
    ['read', 'app-token', 1]]) for (const [w5, ch] of [['workspace', TT], ['app', AA]]) {
    r = await upTo('ok', moment(key, ch[0], ch[1]));
    ok(r.state === 'fallback' && r.reason === why && !r.app_sealed && tokens() === tk && consents() === 0 && allows() === 0,
      'the ' + w5 + ' changes at ' + key + ' → stopped there, Install 0 · Allow 0 (' + JSON.stringify(r) + ' · app tokens ' + tokens() + ')');
  }
  for (const [w5, ch] of [['workspace', TT], ['app', AA], ['link’s client_id', ['client_id=1.2', 'client_id=1.9']]]) {
    r = await upTo('install-team-ok', moment('install_link', ch[0], ch[1]));
    ok(r.state === 'fallback' && r.reason === 'install-click' && consents() === 0 && allows() === 0, 'the ' + w5 + ' changes right before Install → not pressed (' + JSON.stringify(r) + ')');
  }
  for (const [w5, ch] of [['workspace', TT], ['app', ['client_id=1.2', 'client_id=1.9']], ['team field', ['&team=1', '&team=TOTHER0001']]]) {
    r = await upTo('ok', moment('allow', ch[0], ch[1]));
    ok(r.state === 'fallback' && r.reason === 'allow' && allows() === 0, 'the consent page’s ' + w5 + ' changes right before Allow → not pressed (' + JSON.stringify(r) + ')');
  }
  for (const [m, why, cons] of [['install-team', 'install', 0], ['consent-team', 'consent', 2], ['consent-team2', 'consent', 2], ['consent-noclient', 'consent', 2], ['consent-none', 'consent', 2], ['consent-nowhere', 'consent', 2], ['consent-form-cid', 'consent', 2], ['consent-form-team', 'consent', 2]]) {
    r = await upTo(m);
    ok(r.state === 'fallback' && String(r.reason).indexOf(why) === 0 && consents() === cons && allows() === 0, m + ' → stopped, Allow 0 (' + JSON.stringify(r) + ' · consent pages ' + consents() + ')');
  }
  for (const [m, why] of [['back-team', 'after-allow'], ['after-team', 'bot-token'], ['oauth-bare', 'bot-token'], ['oauth-none', 'bot-token']]) {
    r = await upTo(m);
    ok(r.state === 'fallback' && r.reason === why && !r.bot_sealed && allows() === 1, m + ' → Allow was pressed, then stopped: no bot token (' + JSON.stringify(r) + ')');
  }
  {   // the workspace changes right before every read of the bot token (on pages that name it)
    let n5 = 0;
    r = await upTo('install-team-ok', (page) => new Proxy(page, { get(t, k) { const v = t[k]; if (typeof v !== 'function') return v;
      return k !== 'evaluate' ? v.bind(t) : async function (f, a) {
        const bot = a && a.pub && !/xapp/.test(a.re); if (bot) n5++;
        if (bot) await readdress(t, TT[0], TT[1]);
        return v.call(t, f, a); }; } }));
    ok(r.state === 'fallback' && r.reason === 'bot-token' && !r.bot_sealed && n5 >= 1, 'the workspace changes right before the bot token is read → not taken (' + JSON.stringify(r) + ' · reads ' + n5 + ')');
  }
  for (const m of ['consent-old', 'consent-1', 'install-team-ok', 'ok']) {
    r = await upTo(m);
    ok(r.state === 'keys' && unseal(r.bot_sealed, K1) === BOT_TOKEN && allows() === 1 && D._test.S.team === null, m + ' → keys, as before (' + r.state + ' ' + (r.reason || '') + ')');
  }

  // 5h. a control that is on the page but locked is not pressed: a press on it would wait for it to open, and the page may be
  //     another one by then. Every control of the table (and the token name): locked when the driver first finds it, open again
  //     1.2 s later — on another app's / workspace's page (0 presses), or on ours (pressed as usual)
  const held = (keys5, swap) => (page) => { const cnt = {}; return new Proxy(page, { get(t, k) {
    const v = t[k]; if (typeof v !== 'function') return v; if (k !== 'getByRole') return v.bind(t);
    return function (role, q) {
      const loc = v.call(t, role, q), key = Object.keys(keys5).find(x => { const c = D._test.CLICKS[x] || D._test.FILLS[x]; return c.role === role && String(c.name) === String(q.name); });
      return !key ? loc : new Proxy(loc, { get(lt, lk) { const lv = lt[lk]; if (typeof lv !== 'function') return lv;
        return lk !== 'count' ? lv.bind(lt) : async () => { const n = await lt.count();
          if (n && (cnt[key] = (cnt[key] || 0) + 1) === keys5[key]) await lt.first().evaluate((e, x) => {
            const plain = 'disabled' in e, lock = (on) => { if (plain) e.disabled = on; else if (on) e.setAttribute('aria-disabled', 'true'); else e.removeAttribute('aria-disabled'); };
            lock(true);
            e.addEventListener(x.key === 'token_name' ? 'input' : 'click', () => { fetch('/clicked/HELD-' + x.key, { keepalive: true }); }, true);
            setTimeout(() => { if (x.swap) history.replaceState(null, '', x.swap); lock(false); }, 1200); }, { key, swap });
          return n; }; } }); }; } }); };
  const heldRun = async (keys5, swap, m = 'ok') => {
    setMode(m); fs.writeFileSync(LOG, '');
    const wrap = held(keys5, swap), io5 = { openTab: async (u) => wrap(await io.openTab(u)), sleep }, og5 = Object.assign({}, ok2, { genWait: 3000, installWait: 4000 });
    let q; try {
      q = await D.open(io5, og5); if (q.state !== 'pick-workspace') return q;
      await person(true); await D.waitReview(io5, og5, 5000);
      q = await mk(io5, og5); if (q.state !== 'created') return q;
      return await D.keys(io5, og5);
    } catch (e) { return { state: 'fallback', reason: 'exception ' + String(e.message).slice(0, 60) }; } finally { D.forget(); }
  };
  const pressed5 = () => log().filter(l => /\/clicked\/HELD-/.test(l)).length;
  // (the number = which time the driver looks it up: waitReview() / installWait() only look)
  const HELD = { create_new_app: 1, from_manifest: 1, continue: 1, create: 2, gen_token: 1, token_name: 1, add_scope: 1, scope_cw: 1, generate: 1, install_link: 3, allow: 1 };
  const OTHER = { list: '/apps/AOTHER0001/general', 'app-general': '/app-settings/TOTHER0001/AFAKE12345/general', 'app-install': '/apps/AOTHER0001/install-on-team', consent: '/oauth?client_id=1.9&original_team=TFAKE0001&team=1' };
  for (const k of Object.keys(HELD)) {
    r = await heldRun({ [k]: HELD[k] }, OTHER[(D._test.CLICKS[k] || D._test.FILLS[k]).at]); await sleep(100);
    ok(r.state === 'fallback' && pressed5() === 0 && !r.bot_sealed, k + ' is locked, then the page is another one → not pressed (' + JSON.stringify(r) + ' · presses ' + pressed5() + ')');
  }
  r = await heldRun(HELD, null);
  ok(r.state === 'keys' && unseal(r.bot_sealed, K1) === BOT_TOKEN && pressed5() === Object.keys(HELD).length && allows() === 1,
    'each of them locked for 1.2 s on our own pages → pressed when open, keys as usual (' + r.state + ' ' + (r.reason || '') + ' · presses ' + pressed5() + ')');

  // 5i. the page Allow returns to (?code=…) may finish the install itself: it is left alone until its address says it is done
  for (const [m, st] of [['code-slow', 'keys'], ['code-stay', 'keys'], ['code-slow-team', 'after-allow']]) {
    r = await upTo(m);
    ok((r.state === 'keys' ? unseal(r.bot_sealed, K1) === BOT_TOKEN && st === 'keys' : r.reason === st && !r.bot_sealed) && allows() === 1, m + ' → ' + st + ' (' + r.state + ' ' + (r.reason || '') + ')');
  }

  // 5j. Allow is open but covered / moving: a press would wait inside the tool, and 3 s later the page is another app's consent
  //     page → not pressed there · slow-back: the answer to a press that did go through takes 5 s → keys (no press is cut short)
  for (const m of ['covered-allow-app', 'moving-allow-app']) {
    r = await upTo(m);
    ok(r.state === 'fallback' && r.reason === 'consent' && allows() === 0 && !r.bot_sealed, m + ' → stopped, Allow 0 (' + JSON.stringify(r) + ' · Allow ' + allows() + ')');
  }
  r = await upTo('slow-back');
  ok(r.state === 'keys' && unseal(r.bot_sealed, K1) === BOT_TOKEN && allows() === 1, 'slow-back → keys (' + r.state + ' ' + (r.reason || '') + ')');

  // 5k. «our workspace» is said only by the picked workspace and by the page's own boot_data — never by a team id that is only
  //     somewhere in the page, in the address or in a field that is sent. Any of all these another one, or neither of the two
  //     that says ours, or a choice this driver does not know → Allow 0
  for (const m of ['select-other', 'select-other-orig', 'picker-other', 'picker-empty', 'boot-other', 'text-only', 'orig-only', 'action-other',
    'picker-late-other', 'select-name', 'select-index', 'two-pickers', 'two-allows',
    'mark-only', 'field-only', 'team-field-only', 'consent-form']) {   // (consent-form: our app and our workspace, but only a sent field says so)
    r = await upTo(m);
    ok(r.state === 'fallback' && r.reason === 'consent' && allows() === 0 && !r.bot_sealed, m + ' → stopped, Allow 0 (' + JSON.stringify(r) + ' · Allow ' + allows() + ')');
  }
  for (const m of ['ok', 'picker-late', 'boot-only']) {
    r = await upTo(m);
    ok(r.state === 'keys' && unseal(r.bot_sealed, K1) === BOT_TOKEN && allows() === 1 && !log().some(l => /EARLY/.test(l)), (m === 'ok' ? 'the real shape' : m) + ' → keys (' + r.state + ' ' + (r.reason || '') + ')');
  }

  // 6. fences without a run
  const w = D._test.where;
  const oo = D._test.opts({ base: 'https://api.slack.com' });
  const at = u => w({ url: () => u }, oo).at;
  ok(at('https://api.slack.com/apps') === 'list' && at('https://api.slack.com/apps/A0123456/general') === 'app-general' && at('https://api.slack.com/apps/A0123456/oauth') === 'app-oauth', 'where: list · app-general · app-oauth');
  ok(at('https://evil.example/apps') === 'other' && at('http://api.slack.com/apps') === 'other' && at('https://api.slack.com.evil.example/apps') === 'other', 'where: other origins are «other»');
  const ag = u => { const r = w({ url: () => u }, oo); return r.at + ':' + (r.app || ''); };
  ok(ag('https://app.slack.com/app-settings/TZZTEAM01/AZZAPP001/general') === 'app-general:AZZAPP001' && ag('https://app.slack.com/app-settings/TZZTEAM01/AZZAPP001/oauth') === 'app-oauth:AZZAPP001'
    && ag('https://app.slack.com/app-settings/TZZTEAM01/AZZAPP001/socket-mode') === 'app-other:AZZAPP001', 'where: app.slack.com/app-settings/<T>/<A>/general · oauth · other page (the real place after Create)');
  ok(at('https://app.slack.com.evil.example/app-settings/TZZTEAM01/AZZAPP001/general') === 'other' && at('http://app.slack.com/app-settings/TZZTEAM01/AZZAPP001/general') === 'other'
    && at('https://evil.example/app-settings/TZZTEAM01/AZZAPP001/general') === 'other' && at('https://app.slack.com/app-settings/AZZAPP001/general') === 'other'
    && at('https://app.slack.com/client/TZZTEAM01/AZZAPP001') === 'other', 'where: app-settings only on https://app.slack.com, only with a team and an app id');
  ok(ag('https://api.slack.com/apps/AZZAPP001/install-on-team') === 'app-install:AZZAPP001' && ag('https://app.slack.com/app-settings/TZZTEAM01/AZZAPP001/install-on-team') === 'app-install:AZZAPP001'
    && ag('https://api.slack.com/apps/AZZAPP001/install-on-teams') === 'app-other:AZZAPP001' && at('https://evil.example/apps/AZZAPP001/install-on-team') === 'other',
    'where: the Install App page on both hosts · nothing else is «app-install»');
  ok(at('https://ws.slack.com/oauth/v2/authorize') === 'consent' && at('https://ws.slack.com.evil.example/oauth') === 'other' && at('https://evilslack.com/oauth') === 'other', 'where: consent only on slack.com hosts');
  const T = D._test;
  T.CLICKS.zz = { at: 'app-general', role: 'button', name: 'Show', exact: true };
  T.CLICKS.zy = { at: 'app-oauth', role: 'button', name: /Reinstall/, exact: false };
  ok(T.specOk(T.CLICKS, 'zz') === null && T.specOk(T.CLICKS, 'zy') === null, 'a DENY name is refused even when put in the table');
  delete T.CLICKS.zz; delete T.CLICKS.zy;
  T.S.app = null;
  let gref = 0;
  for (const wh of ['general', 'oauth', 'install', 'https://evil.example', '../AOTHER0001/general']) { try { await T.go({ goto: async () => {} }, oo, wh); } catch (e) { if (/refused/.test(e.message)) gref++; } }
  ok(gref === 5, 'go(): no app of this run → general/oauth/install/other refused 5/5');
  T.S.app = 'AFAKE12345'; T.S.team = 'TZZTEAM01';
  let gone = '', gone2 = '', gref2 = 0;
  await T.go({ goto: async (u) => { gone = u; } }, oo, 'oauth');
  await T.go({ goto: async (u) => { gone2 = u; } }, oo, 'install');
  for (const wh of ['install-on-team', 'toString', 'constructor', 'delete']) { try { await T.go({ goto: async () => {} }, oo, wh); } catch (e) { if (/refused/.test(e.message)) gref2++; } }
  ok(gone === 'https://api.slack.com/apps/AFAKE12345/oauth' && gone2 === 'https://api.slack.com/apps/AFAKE12345/install-on-team' && gref2 === 4,
    'go(): only this run’s app pages (oauth · install → install-on-team · other names refused ' + gref2 + '/4)');
  // the install control is pressed only on THIS run's app Install App page
  let iref = 0;
  for (const u of ['https://api.slack.com/apps/AOTHER0001/install-on-team', 'https://api.slack.com/apps/AFAKE12345/oauth', 'https://app.slack.com/app-settings/TZZTEAM01/AFAKE12345/oauth']) {
    for (const k of ['install_link', 'install_btn']) { try { await T.click({ url: () => u, getByRole: () => { throw new Error('looked'); } }, oo, k); } catch (e) { if (/refused/.test(e.message)) iref++; } }
  }
  ok(iref === 6, 'install clicks: another app’s Install App page · our oauth page (both hosts) → refused ' + iref + '/6');
  // home(): back on OUR app's install / oauth page only
  const hm = u => T.home({ url: () => u }, oo);
  ok(hm('https://api.slack.com/apps/AFAKE12345/install-on-team') && hm('https://app.slack.com/app-settings/TZZTEAM01/AFAKE12345/oauth')
    && !hm('https://app.slack.com/app-settings/TOTHER0001/AFAKE12345/oauth') && !hm('https://api.slack.com/apps/AOTHER0001/install-on-team') && !hm('https://api.slack.com/apps/AFAKE12345/general') && !hm('https://ws.slack.com/oauth/v2/authorize'),
    'home(): our install / oauth page yes 2/2 · other workspace / other app / general / consent no 4/4');
  T.S.app = null; T.S.team = null;
  ok(Object.keys(T.CLICKS).every(k => T.specOk(T.CLICKS, k)), 'every row of the click table passes DENY (' + Object.keys(T.CLICKS).length + ' rows)');

  await browser.close();
  console.log(fails ? 'RESULT FAIL ' + fails : 'RESULT PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL exception ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); process.exit(1); });
