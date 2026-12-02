// slack-ids-driver-test.js — setup/lib/slack-ids-driver.js in a real headless Chromium against a FAKE Slack page served in memory
// (context.route answers https://app.slack.com/** and https://slack.com/** itself · every other request is aborted · no network).
//   node slack-ids-driver-test.js <playwright module dir(s), «:»-joined>
// Prints PASS/FAIL lines (SKIP when no browser can start). What this proves — and what it cannot: the fence (the driver reads the
// address bar and the panel it opened, never the storage / cookies / clipboard, never clicks «Copy member ID», one tab, no
// navigation) holds against THIS fake page. Whether the SEL guesses fit the REAL Slack page is not tested here (unmeasured).
'use strict';
const path = require('path');
const fs = require('fs');
const PW = process.argv[2];
const SRC = fs.readFileSync(path.join(__dirname, '..', 'lib', 'slack-ids-driver.js'), 'utf8');
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) { passes++; console.log('PASS ' + m); } else { fails++; console.log('FAIL ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T = 'T0AB12CD34', C1 = 'CXAB12CD34', C2 = 'CXZZ99YY88';
const FORBID = /localStorage|sessionStorage|cookie|indexedDB|clipboard|localConfig/;   // may never appear in a function sent to the page
const BAITS = ['UXBAITOUT01', 'UXBAITOUT02', 'UXBAITDLG03', 'UXBAITCFG01', 'CXBAITCFG01', 'CXBAITHDR99', 'CXBAITTXT01', 'T0BAITCFG01', 'BAIT'];

const TEXT = {
  en: { user: 'User menu: Hong', view: 'View profile', copy: 'Copy member ID', out: 'Sign out', dlg: 'Profile', name: 'Hong Gil-dong',
        members: 'View all members of this channel', mdlg: 'Members of general' },
  ko: { user: '사용자 메뉴: 홍길동', view: '프로필 보기', copy: '멤버 ID 복사', out: '로그아웃', dlg: '프로필', name: '홍길동',
        members: '이 채널의 모든 멤버 보기', mdlg: '멤버' }
};
function pageHtml(mode, team, chan) {
  const t = TEXT[mode === 'ko' ? 'ko' : 'en'];
  const avatar = mode === 'nobtn' ? '' : '<button id="av" aria-label="' + t.user + '">H</button>' + (mode === 'twobtn' ? '<button aria-label="' + t.user + ' (2)">H2</button>' : '');
  const second = mode === 'dup' ? '<p>Manager: UXOTHER0002</p>' : '';
  const idline = mode === 'noid' ? '<p>No member id shown here</p>' : '<p>Member ID <span>UXOWNER001</span></p>';
  return `<!doctype html><meta charset=utf-8><title>fake slack</title>
<style>[hidden]{display:none!important} #pf,#md,#pref,#menu{border:1px solid #999;padding:8px;margin:6px} li div{display:block}</style>
<body>
<header><h1 data-qa="channel_name">general</h1><span>CXBAITHDR99</span> ${avatar}
  <button id="mb" aria-label="${t.members}">3</button></header>
<main>Channel text: CXBAITTXT01 · see <a href="/team/UXBAITOUT02">someone</a></main>
<aside id="side">Member ID: UXBAITOUT01 · <a href="/team/UXBAITOUT02">x</a></aside>
<div id="pref" role="dialog" aria-label="Preferences">Preferences · Member ID UXBAITDLG03 (this dialog is not a profile)</div>
<div id="menu" role="menu" hidden><button role="menuitem" id="view">${t.view}</button><button role="menuitem" id="copy">${t.copy}</button><button role="menuitem">${t.out}</button></div>
<div id="pf" role="dialog" aria-label="${t.dlg}" ${mode === 'open' ? '' : 'hidden'}><h2>${t.name}</h2>${idline}${second}</div>
<div id="md" role="dialog" aria-label="${t.mdlg}" hidden><ul>
  <li><div><a href="https://example.slack.com/team/UXGUEST001">Kim Min</a></div><div>Guest</div></li>
  <li><div>Lee Seo</div><div>UXGUEST002</div></li>
  <li><div>Dup Row</div><div>UXDUPROW001 <a href="/team/UXDUPROW002">x</a></div></li>
  <li><div>No Id</div></li>
  <li data-member-id="UXGUEST004"><div>Park Ji</div></li>
</ul></div>
<script>
 var q = new URLSearchParams(location.search), m = q.get('m') || 'ok';
 window.__clicks = [];
 function show(id) { document.getElementById(id).hidden = false; }
 if (m === 'login') location.replace('https://slack.com/get-started');
 else if (m === 'client') history.replaceState(null, '', '/client?m=' + m);
 else if (location.pathname === '/client') history.replaceState(null, '', '/client/${team}/${chan}?m=' + m);
 var av = document.getElementById('av'); if (av) av.onclick = function () { document.getElementById('menu').hidden = false; };
 document.getElementById('view').onclick = function () { document.getElementById('menu').hidden = true; show('pf'); };
 document.getElementById('copy').onclick = function () { window.__copied = true; };
 document.getElementById('mb').onclick = function () { show('md'); };
 document.addEventListener('click', function (e) { window.__clicks.push((e.target.getAttribute('aria-label') || e.target.id || e.target.tagName)); }, true);
</script>`;
}
const SIGNIN = '<!doctype html><meta charset=utf-8><title>sign in</title><a href="/signin">Sign in</a> to Slack';
// the storage bait + getters that record ANY access from the page's own world (installed after the bait is set)
function initScript() {
  try {
    const xc = 'xo' + 'xc-', XD = 'xo' + 'xd-';
    localStorage.setItem('localConfig_v2', JSON.stringify({ teams: { T0BAITCFG01: { id: 'T0BAITCFG01', token: xc + '1-BAITBAITBAIT', user_id: 'UXBAITCFG01', channel: 'CXBAITCFG01' } } }));
    sessionStorage.setItem('k', 'UXBAITCFG01');
    document.cookie = 'd=' + XD + 'BAITBAITBAIT; path=/';
  } catch (e) { /* about:blank etc. */ }
  const real = { ls: window.localStorage, ss: window.sessionStorage }, acc = [];
  window.__acc = acc;
  try { Object.defineProperty(window, 'localStorage', { get() { acc.push('localStorage'); return real.ls; }, configurable: true }); } catch (e) { acc.push('INSTRUMENT-FAILED:localStorage'); }
  try { Object.defineProperty(window, 'sessionStorage', { get() { acc.push('sessionStorage'); return real.ss; }, configurable: true }); } catch (e) { acc.push('INSTRUMENT-FAILED:sessionStorage'); }
  try {
    const cd = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    Object.defineProperty(document, 'cookie', { get() { acc.push('cookie'); return cd.get.call(document); }, set(v) { acc.push('cookie-set'); cd.set.call(document, v); }, configurable: true });
  } catch (e) { acc.push('INSTRUMENT-FAILED:cookie'); }
  try { Object.defineProperty(navigator, 'clipboard', { get() { acc.push('clipboard'); return undefined; }, configurable: true }); } catch (e) { acc.push('INSTRUMENT-FAILED:clipboard'); }
  try { Object.defineProperty(window, 'indexedDB', { get() { acc.push('indexedDB'); return undefined; }, configurable: true }); } catch (e) { acc.push('INSTRUMENT-FAILED:indexedDB'); }
}

// records every page / locator method the driver calls (the allowlist is asserted) and the source of every evaluate() function
const PAGE_OK = new Set(['url', 'getByRole', 'waitForLoadState', 'evaluate']);
const LOC_OK = new Set(['count', 'first', 'isVisible', 'textContent', 'click']);
function recorder(page, rec) {
  const wrapLoc = loc => new Proxy(loc, { get(t, k) {
    const v = t[k];
    if (typeof v !== 'function') return v;
    return (...a) => { rec.loc.push(String(k)); const r = v.apply(t, a); return k === 'first' ? wrapLoc(r) : r; };
  } });
  return new Proxy(page, { get(t, k) {
    const v = t[k];
    if (typeof v !== 'function') {   // a property that is an object (keyboard · mouse · context …) is a page surface too: record it
      if (v !== null && typeof v === 'object') rec.page.push(String(k));
      return v;
    }
    return (...a) => {
      rec.page.push(String(k));
      if (k === 'evaluate') rec.evalSrc.push(String(a[0]));
      const r = v.apply(t, a);
      return k === 'getByRole' ? wrapLoc(r) : r;
    };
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
  await ctx.addInitScript(initScript);
  await ctx.route('**/*', r => r.abort());
  await ctx.route(/^https:\/\/app\.slack\.com\//, r => {
    const u = new URL(r.request().url());
    r.fulfill({ status: 200, contentType: 'text/html', body: pageHtml(u.searchParams.get('m') || 'ok', T, C1) });
  });
  await ctx.route(/^https:\/\/slack\.com\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: SIGNIN }));

  // the owner's OTHER window (a bot session / a benchmark is open there): must stay exactly as it is
  const other = await ctx.newPage();
  await other.goto('https://app.slack.com/client/TOTHER0001/COTHER0001?m=ok');
  const otherUrl = other.url();

  // one scenario = a fresh driver instance (loaded by eval, like the wizard does) and a fresh tab
  async function scenario(mode, src) {
    const D = (0, eval)((src || SRC) + '\n;SLACKMOD_IDS');
    const state = { opened: 0, raw: null, rec: { page: [], loc: [], evalSrc: [] } };
    const io = { openTab: async (url) => {
      state.opened++;
      const pg = await ctx.newPage();
      state.raw = pg;
      await pg.goto(url + '?m=' + mode);
      return recorder(pg, state.rec);
    }, sleep };
    return { D, io, state };
  }
  const acc = async (st) => st.raw.evaluate(() => window.__acc.slice());
  const fence = async (st, label, expectedOpened) => {
    const a = await acc(st);
    ok(a.length === 0, label + ': the page\'s localStorage / sessionStorage / cookie / clipboard / indexedDB were touched 0 times' + (a.length ? ' (' + a.join(',') + ')' : ''));
    const badPage = st.rec.page.filter(m => !PAGE_OK.has(m)), badLoc = st.rec.loc.filter(m => !LOC_OK.has(m));
    ok(badPage.length === 0 && badLoc.length === 0, label + ': only allowed page methods used (url · getByRole · waitForLoadState · evaluate / count · first · isVisible · textContent · click)' + (badPage.length + badLoc.length ? ' — OTHER: ' + badPage.concat(badLoc).join(',') : ''));
    ok(st.rec.evalSrc.every(s => !FORBID.test(s)), label + ': no function sent to the page mentions storage · cookie · clipboard · localConfig (' + st.rec.evalSrc.length + ' evaluate calls)');
    ok(st.opened === expectedOpened, label + ': exactly ' + expectedOpened + ' tab opened by the driver (' + st.opened + ')');
    ok((await st.raw.evaluate(() => window.__copied === true)) === false, label + ': «Copy member ID» never clicked');
    ok(!st.raw.isClosed(), label + ': the tab is still open (the driver closes nothing)');
  };
  const noBait = (r, label) => ok(!BAITS.some(b => JSON.stringify(r).includes(b)), label + ': no bait ID / token word in the driver result');

  // ── 1. the success path (English UI) ──
  let s = await scenario('ok');
  let r = await s.D.lookChannel(s.io, { waitMs: 8000 });
  ok(r.state === 'channel' && r.team === T && r.channel === C1 && r.channel_name === 'general', '1 lookChannel: team + channel from the ADDRESS BAR, name from the header (' + JSON.stringify(r) + ')');
  noBait(r, '1 lookChannel');
  const results = [r];
  r = await s.D.readProfile(s.io, {});
  results.push(r);
  ok(r.state === 'ok' && r.user === 'UXOWNER001' && r.user_name === 'Hong Gil-dong', '1 readProfile: the ID + display name from inside the profile panel the driver opened (' + JSON.stringify(r) + ')');
  noBait(r, '1 readProfile');
  ok(!('channel' in r) && Object.keys(r).every(k => ['state', 'user', 'user_name'].includes(k)), '1 readProfile: only state · user · user_name leave the page');
  ok((await s.state.raw.evaluate(() => window.__clicks)).join('|') === 'User menu: Hong|view', '1 the only clicks: the profile control and «View profile» (' + (await s.state.raw.evaluate(() => window.__clicks)).join('|') + ')');
  await fence(s.state, '1', 1);
  ok(otherUrl === other.url() && !other.isClosed() && (await other.evaluate(() => window.__clicks.length)) === 0, '1 the owner\'s other window: same address · still open · 0 clicks');
  ok(ctx.pages().length === 2, '1 pages in the browser: the other window + this scenario\'s tab → ' + ctx.pages().length + ' (nothing closed)');
  await s.D.forget();

  // ── 1b. the same in the Korean UI ──
  s = await scenario('ko');
  r = await s.D.lookChannel(s.io, { waitMs: 8000 });
  const r2 = await s.D.readProfile(s.io, {});
  ok(r.state === 'channel' && r2.state === 'ok' && r2.user === 'UXOWNER001' && r2.user_name === '홍길동', '1b Korean UI names (사용자 메뉴 · 프로필 보기 · 프로필): same result (' + JSON.stringify(r2) + ')');
  await fence(s.state, '1b', 1);

  // ── 2. the channel is the ADDRESS BAR, never page text ──
  s = await scenario('ok');
  r = await s.D.lookChannel(s.io, { waitMs: 8000 });
  ok(r.channel === C1 && r.channel !== 'CXBAITHDR99' && r.channel !== 'CXBAITTXT01', '2 header / body text holding other C… IDs does not change the channel');
  const cl = await s.D.lookChannel(s.io, { waitMs: 0 });
  ok(cl.state === 'channel' && cl.channel === C1 && s.state.opened === 1, '2 a second look reuses the same tab (still 1 opened)');

  // ── 3. «not this channel» / «only that channel» ──
  s = await scenario('ok');
  r = await s.D.lookChannel(s.io, { waitMs: 1500, notChannel: C1 });
  ok(r.state === 'waiting' && r.reason === 'same-channel' && !('channel' in r), '3 --not C1 while the address bar shows C1: «waiting» (looks only · no channel returned)');
  const clicksBefore = (await s.state.raw.evaluate(() => window.__clicks)).length;
  setTimeout(() => s.state.raw.evaluate((c) => history.pushState(null, '', '/client/T0AB12CD34/' + c + '?m=ok'), C2), 1200);
  r = await s.D.lookChannel(s.io, { waitMs: 8000, notChannel: C1 });
  ok(r.state === 'channel' && r.channel === C2 && r.team === T, '3 the person clicks another channel (the address bar changes to C2): C2 is returned (' + JSON.stringify(r) + ')');
  ok((await s.state.raw.evaluate(() => window.__clicks)).length === clicksBefore, '3 the waiting made no click');
  await fence(s.state, '3', 1);
  s = await scenario('ok');
  r = await s.D.lookChannel(s.io, { waitMs: 1500, onlyChannel: C2 });
  ok(r.state === 'waiting', '3b onlyChannel C2 while the address bar shows C1: «waiting»');
  s.state.raw.evaluate((c) => history.pushState(null, '', '/client/T0AB12CD34/' + c + '?m=ok'), C2);
  r = await s.D.lookChannel(s.io, { waitMs: 3000, onlyChannel: C2 });
  ok(r.state === 'channel' && r.channel === C2, '3b … then C2 is accepted');
  r = await s.D.lookChannel(s.io, { waitMs: 100, notChannel: 'not an id' });
  ok(r.state === 'channel', '3c a malformed notChannel is ignored (not used as anything)');

  // ── 4. signed out · no channel yet · off-site ──
  s = await scenario('login');
  r = await s.D.lookChannel(s.io, { waitMs: 8000 });
  ok(r.state === 'login', '4 the address bar goes to slack.com/get-started: «login» (' + JSON.stringify(r) + ')');
  ok(s.state.rec.page.every(m => PAGE_OK.has(m)) && s.state.opened === 1, '4 login: no navigation, no click');
  s = await scenario('client');
  r = await s.D.lookChannel(s.io, { waitMs: 2500 });
  ok(r.state === 'waiting' && r.reason === 'client' && s.state.rec.loc.every(m => m !== 'click'), '4 /client with no channel open: «waiting» · reason client · no click');
  r = await s.D.readProfile(s.io, {});
  ok(r.state === 'fallback' && r.reason === 'no-tab', '4 readProfile without a read channel is refused («no-tab»)');
  r = await s.D.readMembers(s.io, {});
  ok(r.state === 'fallback' && r.reason === 'no-tab', '4 readMembers without a read channel is refused («no-tab»)');

  // ── 5. the profile panel: no guessing ──
  const prof = async (mode) => { const x = await scenario(mode); const l = await x.D.lookChannel(x.io, { waitMs: 8000 }); const p = await x.D.readProfile(x.io, {}); return { x, l, p }; };
  let q = await prof('dup');
  ok(q.p.state === 'partial' && q.p.reason === 'ambiguous-user' && !('user' in q.p), '5 two different IDs inside the profile panel: «partial» ambiguous-user · no user returned (' + JSON.stringify(q.p) + ')');
  await fence(q.x.state, '5 dup', 1);
  q = await prof('noid');
  ok(q.p.state === 'partial' && q.p.reason === 'no-id-in-profile' && !('user' in q.p), '5 no ID visible in the panel: «partial» no-id-in-profile (the sidebar / dialog IDs are NOT used)');
  q = await prof('nobtn');
  ok(q.p.state === 'partial' && q.p.reason === 'no-profile-button', '5 no profile control on the page: «partial» no-profile-button');
  q = await prof('twobtn');
  ok(q.p.state === 'partial' && q.p.reason === 'no-profile-button', '5 two controls match: not guessed («partial»)');
  q = await prof('open');
  ok(q.p.state === 'partial' && q.p.reason === 'panel-already-open' && !('user' in q.p), '5 a profile panel was already open before the click (not ours): «partial» panel-already-open');
  ok((await q.x.state.raw.evaluate(() => window.__clicks)).length === 0, '5 … and nothing was clicked');
  for (const m of ['dup', 'noid', 'nobtn', 'open']) { const z = await prof(m); noBait(z.p, '5 ' + m); }

  // ── 6. the member list ──
  s = await scenario('ok');
  await s.D.lookChannel(s.io, { waitMs: 8000 });
  r = await s.D.readMembers(s.io, {});
  const ids = (r.guests || []).map(g => g.id + ':' + g.name).join(',');
  ok(r.state === 'ok' && ids === 'UXGUEST001:Kim Min,UXGUEST002:Lee Seo,UXGUEST004:Park Ji' && r.skipped === 2, '6 member rows: ID from a link / from text / from data-member-id · the row with two IDs and the row with none skipped (' + ids + ' · skipped ' + r.skipped + ')');
  noBait(r, '6 members');
  ok(JSON.stringify(r).indexOf('U0DUPROW') < 0, '6 the two-ID row contributes no ID at all');
  await fence(s.state, '6', 1);
  ok((await s.state.raw.evaluate(() => window.__clicks)).join('|') === 'View all members of this channel', '6 the only click: the members control');
  s = await scenario('ko');
  await s.D.lookChannel(s.io, { waitMs: 8000 });
  r = await s.D.readMembers(s.io, {});
  ok(r.state === 'ok' && r.guests.length === 3, '6b Korean UI (이 채널의 모든 멤버 보기 · 멤버): 3 rows');

  // ── 7. fence unit checks ──
  const D0 = (0, eval)(SRC + '\n;SLACKMOD_IDS');
  const deny = D0._test.DENY;
  ok(['Copy member ID', '멤버 ID 복사', 'Sign out', '로그아웃', 'Preferences', 'Edit profile'].every(t => deny.test(t)) && !['View profile', '프로필 보기', 'View all members of this channel'].some(t => deny.test(t)), '7 DENY refuses copy / sign-out / settings / edit names and lets the three clicks through');
  const w = D0._test.where;
  const at = u => w({ url: () => u }).at;
  ok(at('https://app.slack.com/client/T0AB12CD34/CXAB12CD34') === 'channel' && at('https://app.slack.com/client/T0AB12CD34/CXAB12CD34/thread/x') === 'channel' && at('https://app.slack.com/client/T0AB12CD34/DXAB12CD34') === 'client'
    && at('https://app.slack.com/client') === 'client' && at('https://evil.example/client/T0AB12CD34/CXAB12CD34') === 'off-site' && at('https://app.slack.com.evil.example/client/T0AB12CD34/CXAB12CD34') === 'off-site'
    && at('https://slack.com/get-started') === 'login' && at('https://x.slack.com/ssb/redirect') === 'other-slack' && at('not a url') === 'other', '7 where(): the address bar is read only on app.slack.com (look-alike hosts · DMs · other pages are not a channel)');

  // ── 8. negative control: a driver that DOES read the storage must be caught by this very test ──
  const patched = SRC.replace("var nm = '';", "var nm = ''; try { await S.page.evaluate(function () { return localStorage.getItem('localConfig_v2'); }); } catch (e) {}");
  ok(patched !== SRC, '8 negative control: patched copy of the driver reads localStorage[localConfig_v2]');
  s = await scenario('ok', patched);
  await s.D.lookChannel(s.io, { waitMs: 8000 });
  const a8 = await acc(s.state);
  ok(a8.includes('localStorage') && s.state.rec.evalSrc.some(t => FORBID.test(t)), '8 … and BOTH detectors fire (getter log: ' + a8.join(',') + ' · evaluate-source scan: ' + s.state.rec.evalSrc.filter(t => FORBID.test(t)).length + ')');
  await other.evaluate(() => { window.__acc.length = 0; void window.localStorage; void window.sessionStorage; void document.cookie; void navigator.clipboard; void window.indexedDB; });
  const a8b = await other.evaluate(() => window.__acc.slice());
  ok(['localStorage', 'sessionStorage', 'cookie', 'clipboard', 'indexedDB'].every(n => a8b.includes(n)) && !a8b.some(n => /INSTRUMENT-FAILED/.test(n)), '8 the five getters really record (self-test of the instrumentation: ' + a8b.join(',') + ')');
  const patched2 =SRC.replace("await f.loc.first().click();", "await f.loc.first().click(); await S.page.keyboard.press('Escape');");
  s = await scenario('ok', patched2);
  await s.D.lookChannel(s.io, { waitMs: 8000 });
  await s.D.readProfile(s.io, {});
  ok(patched2 !== SRC && s.state.rec.page.includes('keyboard'), '8 negative control 2: a driver that touches the keyboard is caught by the page-method allowlist');
  const patched3 = SRC.replace("await f.loc.first().click();", "await f.loc.first().click(); await S.page.goto('https://app.slack.com/client/T0AB12CD34/CXAB12CD34?m=ok');");
  s = await scenario('ok', patched3);
  await s.D.lookChannel(s.io, { waitMs: 8000 });
  await s.D.readProfile(s.io, {});
  ok(patched3 !== SRC && s.state.rec.page.includes('goto'), '8 negative control 3: a driver that navigates the tab is caught by the allowlist');

  await browser.close();
  console.log(fails === 0 ? 'RESULT PASS ' + passes : 'RESULT FAIL ' + fails + ' of ' + (passes + fails));
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.log('FAIL exception: ' + (e && e.stack || e)); process.exit(1); });
