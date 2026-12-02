// slack-ids-driver.js — setup wizard helper: read the Slack IDs (workspace · channel · my member ID · channel members) from the
// user's OWN signed-in browser, so a beginner does not dig them out by hand. Composed and run by slack-ids.py inside
// «aside repl» (Playwright-style page API); the tests load it into a real headless Chromium against a LOCAL fake Slack page.
//
//   lookChannel() opens ONE tab at https://app.slack.com/client (io.openTab) and LOOKS (no clicks) until the address bar shows
//                 https://app.slack.com/client/T…/C… — up to o.waitMs. o.notChannel = «not this one»: keeps looking until the
//                 address bar shows a different channel · o.onlyChannel = keeps looking until it shows exactly that one.
//                 → «channel» {team, channel, channel_name} · «waiting» · «login» · «fallback».
//   readProfile() the person's OWN profile: click the profile control (SEL.profileButton) → (menu item SEL.profileItem) → the
//                 profile panel THIS driver opened (none was open before the click · exactly one visible after) → read the member
//                 ID and the display name from inside that panel only. Exactly one distinct ID there, else «partial».
//   readMembers() the member list of the open channel: click SEL.membersButton → the list panel THIS driver opened → read each
//                 row (ID + display name) from inside that panel only. A row with no ID or two IDs is skipped («skipped»).
// Hard rules (the owner's corrections, 12-02):
//   - NEVER reads localConfig_v2 · localStorage · sessionStorage · cookies · IndexedDB · the clipboard (the first holds the login
//     token). Never clicks «Copy member ID» (DENY). The only things read: the address bar (team · channel), the one channel-header
//     element (a name, never an ID), and the text / link addresses inside the one panel this driver opened.
//   - Read only: no sign-in, no settings change, no typing, no posting. The only clicks are the rows of SEL that say «click».
//   - ONE tab (io.openTab once). Nothing is ever closed here — Aside closes the tab it opened when the session ends. Other tabs
//     and windows are never touched.
//   - Page methods used: url · getByRole · count · first · isVisible · textContent · click · waitForLoadState · evaluate — the same
//     ones slack-app-driver.js already runs on a real Aside. (evaluate runs a function that reads the DOM only.)
// Everything about the real Slack web client in SEL is UNMEASURED: nobody has looked at it yet (Korean and English UI names both
// are guesses). A wrong guess ends in «partial» / «fallback» with a reason word — never in a wrong ID.
var SLACKMOD_IDS = (function () {
  'use strict';
  var START = 'https://app.slack.com/client';
  var ORIGIN = 'https://app.slack.com';

  // ── every selector and role name in ONE table ──
  var SEL = {
    // channel name: a visible element in the channel header (exactly one match, else no name · never read for IDs)
    channelName: ['[data-qa="channel_name"]', '[data-qa="channel_header_name"]'],   // unmeasured
    // click: my profile control (ko + en) — first row with exactly one visible match wins
    profileButton: [   // unmeasured
      { role: 'button', name: /(user menu|사용자 메뉴|your profile|내 프로필)/i },   // unmeasured
      { role: 'button', name: /^(you|나)$/i }   // unmeasured
    ],
    // click: the menu item that opens my profile (only if the profile panel did not open at once)
    profileItem: [   // unmeasured
      { role: 'menuitem', name: /^(view profile|profile|프로필 보기|프로필)$/i },   // unmeasured
      { role: 'button', name: /^(view profile|profile|프로필 보기|프로필)$/i }   // unmeasured
    ],
    // the profile panel: elements matching css whose own label (aria-label · aria-labelledby · data-qa · first heading) matches
    profilePanel: { css: '[role="dialog"], [role="complementary"], [data-qa="profile_panel"], [data-qa="user_profile_modal"]',   // unmeasured
      label: /(profile|프로필)/i },   // unmeasured
    profileName: 'h1, h2, h3, [role="heading"]',   // unmeasured · display name = first non-empty heading inside the panel
    // click: the people / member list of the open channel
    membersButton: [   // unmeasured
      { role: 'button', name: /(view all members|show all members|members of this channel|모든 멤버|멤버 보기|채널 멤버|^[0-9,]+ ?(members?|명|멤버))/i }   // unmeasured
    ],
    membersPanel: { css: '[role="dialog"], [role="complementary"]', label: /(members|멤버|people|사람)/i },   // unmeasured
    memberRow: '[role="listitem"], [role="option"], [role="row"], [data-qa="member_item"], li',   // unmeasured · one row of the list
    memberIdAttrs: ['data-member-id', 'data-user-id'],   // unmeasured · attributes inside a row that may hold the ID
    // address bar of a sign-in page (slack.com host)
    signinPath: /^\/(signin|sign-in|workspace-signin|get-started|check-cookie|enterprise_signin|sso|login)(\/|$)/,   // unmeasured
    // a visible «sign in» control (looked for only when no channel came up in time)
    signinControl: [   // unmeasured
      { role: 'link', name: /(sign in|log in|로그인)/i },   // unmeasured
      { role: 'button', name: /(sign in|log in|로그인)/i }   // unmeasured
    ]
  };
  var CLIENT_PATH = /^\/client\/(T[A-Z0-9]{6,15})\/([CG][A-Z0-9]{6,15})(?:\/.*)?$/;
  var ID_SHAPE = '^[CG][A-Z0-9]{6,15}$';
  var LOAD_WAIT = 10000;   // ms: wait for the page's load at most this long (see loaded())
  var MAX_ROWS = 300;
  // never clicked, whatever SEL says (checked on the row's name AND on the control's own text)
  var DENY = /copy|복사|sign.?out|log.?out|로그아웃|settings|preferences|설정|환경|delete|삭제|remove|제거|leave|나가기|invite|초대|edit|편집/i;
  var S = { page: null, team: null, channel: null };

  function res(state, extra) {
    var r = { state: state };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] != null) r[k] = extra[k];
    return r;
  }
  function parse(url) {
    try { var u = new URL(url); return { origin: u.origin, host: u.hostname, path: u.pathname }; } catch (e) { return null; }
  }
  function opts(o) {
    o = o || {};
    var idRx = new RegExp(ID_SHAPE);
    return { waitMs: Math.max(0, Math.min(80000, Number(o.waitMs) || 0)),
      notChannel: idRx.test(String(o.notChannel || '')) ? String(o.notChannel) : '',
      onlyChannel: idRx.test(String(o.onlyChannel || '')) ? String(o.onlyChannel) : '' };
  }
  // where(page) → {at: 'channel' (team · channel) | 'client' (some other /client page) | 'login' | 'other-slack' | 'off-site' | 'other'}
  // reads the ADDRESS BAR only
  function where(page) {
    var u = parse(page.url());
    if (!u) return { at: 'other' };
    if (u.origin === ORIGIN) {
      var m = CLIENT_PATH.exec(u.path);
      if (m) return { at: 'channel', team: m[1], channel: m[2] };
      return { at: /^\/client(\/|$)/.test(u.path) ? 'client' : 'other' };
    }
    if (u.host === 'slack.com' || u.host.slice(-10) === '.slack.com') return { at: SEL.signinPath.test(u.path) ? 'login' : 'other-slack' };
    return { at: 'off-site' };
  }
  async function poll(io, fn, ms, step) {
    var end = Date.now() + ms;
    for (;;) {
      var v = await fn();
      if (v) return v;
      if (Date.now() >= end) return null;
      await io.sleep(step || 400);
    }
  }
  // aside (see slack-app-driver.js go()): a role query can answer from the page it left until the load is waited for
  async function loaded(page) {
    if (typeof page.waitForLoadState !== 'function') return;
    try { await page.waitForLoadState('load', { timeout: LOAD_WAIT }); } catch (e) { /* keep going: the role queries tell */ }
  }
  // the first row of a SEL list with exactly one visible match → its locator · else null (0 or several = we do not guess)
  async function oneOf(page, list) {
    for (var i = 0; i < list.length; i++) {
      var loc = page.getByRole(list[i].role, { name: list[i].name, exact: false });
      if ((await loc.count()) !== 1) continue;
      if (!(await loc.first().isVisible())) continue;
      return { loc: loc, spec: list[i] };
    }
    return null;
  }
  async function press(page, list) {   // → 'clicked' | 'none' | 'denied'
    var f = await oneOf(page, list);
    if (!f) return 'none';
    if (DENY.test(String(f.spec.name.source))) return 'denied';
    if (DENY.test(String((await f.loc.first().textContent()) || ''))) return 'denied';
    await f.loc.first().click();
    return 'clicked';
  }
  // runs INSIDE the page: DOM reads only. mode 'count' → how many visible panels match · 'panel' → the ONE matching panel's text ·
  // 'rows' → each row of the ONE matching panel · 'name' → the one header element's text. Returns only ids (shape-checked) and names.
  function inPage(page, a) {
    return page.evaluate(function (a) {
      function vis(e) {
        var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      }
      function labelOf(e) {
        var s = [e.getAttribute('aria-label') || '', e.getAttribute('data-qa') || ''];
        var lb = e.getAttribute('aria-labelledby');
        if (lb) lb.split(/\s+/).forEach(function (id) { var x = document.getElementById(id); if (x) s.push(x.textContent || ''); });
        var h = e.querySelector('h1,h2,h3,[role="heading"]');
        if (h) s.push(h.textContent || '');
        return s.join(' ');
      }
      var idrx = /(?:^|[^A-Za-z0-9])([UW][A-Z0-9]{8,12})(?![A-Za-z0-9])/g;
      function idsIn(text, into) {
        var m;
        idrx.lastIndex = 0;
        while ((m = idrx.exec(text)) !== null) { if (/[0-9]/.test(m[1]) && into.indexOf(m[1]) < 0 && into.length < 4) into.push(m[1]); }
      }
      function firstLine(text) {
        var ls = String(text || '').split(/\n+/);
        for (var i = 0; i < ls.length; i++) { var t = ls[i].replace(/\s+/g, ' ').trim(); if (t && !/^[UW][A-Z0-9]{8,12}$/.test(t)) return t.slice(0, 200); }
        return '';
      }
      if (a.mode === 'name') {
        for (var c = 0; c < a.css.length; c++) {
          var hs = [].filter.call(document.querySelectorAll(a.css[c]), vis);
          if (hs.length === 1) return { name: firstLine(hs[0].innerText).slice(0, 200) };
        }
        return { name: '' };
      }
      var rx = new RegExp(a.label.source, a.label.flags);
      var ps = [].filter.call(document.querySelectorAll(a.css), function (e) { return vis(e) && rx.test(labelOf(e)); });
      if (a.mode === 'count' || ps.length !== 1) return { n: ps.length };
      var p = ps[0];
      if (a.mode === 'panel') {
        var ids = [], hd = [].filter.call(p.querySelectorAll(a.nameCss), vis), nm = '';
        idsIn(p.innerText || '', ids);
        for (var i = 0; i < hd.length && !nm; i++) nm = firstLine(hd[i].innerText);
        return { n: 1, ids: ids, name: nm };
      }
      var rows = [].filter.call(p.querySelectorAll(a.rowCss), vis).slice(0, a.max), out = [];
      rows.forEach(function (r) {
        var rid = [], j;
        idsIn(r.innerText || '', rid);
        [].forEach.call(r.querySelectorAll('a[href]'), function (x) { idsIn('/' + String(x.getAttribute('href') || '') + '/', rid); });
        for (j = 0; j < a.attrs.length; j++) { var v = r.getAttribute(a.attrs[j]); if (v) idsIn('/' + v + '/', rid); }
        out.push({ ids: rid, name: firstLine(r.innerText) });
      });
      return { n: 1, rows: out, total: rows.length };
    }, a);
  }
  function rxParts(r) { return { source: r.source, flags: r.flags }; }
  function panelArg(mode, spec, extra) {
    var a = { mode: mode, css: spec.css, label: rxParts(spec.label) };
    for (var k in extra || {}) a[k] = extra[k];
    return a;
  }

  async function readChannel(io, w) {
    await loaded(S.page);
    var nm = '';
    try { nm = String(((await inPage(S.page, { mode: 'name', css: SEL.channelName })) || {}).name || ''); } catch (e) { nm = ''; }
    var w2 = where(S.page);   // still the same channel after the page settled?
    if (w2.at !== 'channel' || w2.channel !== w.channel) return null;
    S.team = w.team; S.channel = w.channel;
    return res('channel', { team: w.team, channel: w.channel, channel_name: nm });
  }

  async function lookChannel(io, o0) {
    var o = opts(o0);
    if (!S.page) {
      S.page = await io.openTab(START);
      await io.sleep(1500);
    }
    var page = S.page, end = Date.now() + o.waitMs, loginLooks = 0, offLooks = 0, last = { at: 'other' };
    for (;;) {
      var w = where(page);
      last = w;
      loginLooks = w.at === 'login' ? loginLooks + 1 : 0;
      offLooks = w.at === 'off-site' ? offLooks + 1 : 0;
      if (loginLooks >= 2) return res('login', { reason: 'sign-in' });
      if (offLooks >= 3) return res('fallback', { reason: 'off-site' });
      if (w.at === 'channel' && w.channel !== o.notChannel && (!o.onlyChannel || w.channel === o.onlyChannel)) {
        var r = await readChannel(io, w);
        if (r) return r;
      }
      if (Date.now() >= end) break;
      await io.sleep(Math.max(1, Math.min(1000, end - Date.now())));
    }
    if (last.at !== 'channel') {
      var si = await oneOf(page, SEL.signinControl);
      if (si) return res('login', { reason: 'sign-in-control' });
    }
    return res('waiting', { reason: last.at === 'channel' ? 'same-channel' : last.at });
  }

  async function readProfile(io, o0) {
    var page = S.page;
    if (!page || !S.channel) return res('fallback', { reason: 'no-tab' });
    if (where(page).at !== 'channel') return res('partial', { reason: 'left-page' });
    var pp = SEL.profilePanel;
    var before = await inPage(page, panelArg('count', pp));
    if (!before || before.n !== 0) return res('partial', { reason: 'panel-already-open' });
    var b = await press(page, SEL.profileButton);
    if (b !== 'clicked') return res('partial', { reason: b === 'denied' ? 'control-refused' : 'no-profile-button' });
    var seen = await poll(io, async function () {
      if ((await inPage(page, panelArg('count', pp))).n >= 1) return 'panel';
      return (await oneOf(page, SEL.profileItem)) ? 'item' : null;
    }, 4000);
    if (seen === 'item') {
      var c = await press(page, SEL.profileItem);
      if (c !== 'clicked') return res('partial', { reason: c === 'denied' ? 'control-refused' : 'no-profile-item' });
      seen = await poll(io, async function () { return (await inPage(page, panelArg('count', pp))).n >= 1 ? 'panel' : null; }, 6000);
    }
    if (seen !== 'panel') return res('partial', { reason: 'no-profile-panel' });
    var got = await inPage(page, panelArg('panel', pp, { nameCss: SEL.profileName }));
    if (!got || got.n !== 1) return res('partial', { reason: 'panel-not-single' });
    if (!got.ids || got.ids.length === 0) return res('partial', { reason: 'no-id-in-profile' });
    if (got.ids.length > 1) return res('partial', { reason: 'ambiguous-user' });
    return res('ok', { user: got.ids[0], user_name: got.name || null });
  }

  async function readMembers(io, o0) {
    var page = S.page;
    if (!page || !S.channel) return res('fallback', { reason: 'no-tab' });
    if (where(page).at !== 'channel') return res('partial', { reason: 'left-page' });
    var mp = SEL.membersPanel;
    var before = await inPage(page, panelArg('count', mp));
    if (!before || before.n !== 0) return res('partial', { reason: 'panel-already-open' });
    var b = await press(page, SEL.membersButton);
    if (b !== 'clicked') return res('partial', { reason: b === 'denied' ? 'control-refused' : 'no-members-button' });
    var seen = await poll(io, async function () { return (await inPage(page, panelArg('count', mp))).n >= 1 ? 'panel' : null; }, 6000);
    if (seen !== 'panel') return res('partial', { reason: 'no-members-panel' });
    await io.sleep(800);   // the rows draw a moment after the panel
    var got = await inPage(page, panelArg('rows', mp, { rowCss: SEL.memberRow, attrs: SEL.memberIdAttrs, max: MAX_ROWS }));
    if (!got || got.n !== 1) return res('partial', { reason: 'panel-not-single' });
    var guests = [], seenIds = {}, skipped = 0;
    (got.rows || []).forEach(function (r) {
      if (!r.ids || r.ids.length !== 1) { skipped++; return; }   // no ID or two IDs in one row: we do not guess
      if (seenIds[r.ids[0]]) return;   // a nested row repeats the same person
      seenIds[r.ids[0]] = 1;
      guests.push({ id: r.ids[0], name: r.name || '' });
    });
    if (guests.length === 0) return res('fallback', { reason: got.total ? 'no-ids-in-rows' : 'no-rows' });
    return res('ok', { guests: guests, skipped: skipped });
  }

  function forget() { S.page = null; S.team = null; S.channel = null; return res('forgotten'); }

  return { lookChannel: lookChannel, readProfile: readProfile, readMembers: readMembers, forget: forget,
    _test: { SEL: SEL, DENY: DENY, where: where, S: S, opts: opts } };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SLACKMOD_IDS;
