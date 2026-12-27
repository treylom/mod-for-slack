// owner-tag-test.mjs — owner tag on answers (slackmod/app/channel-server/dist · run by m9-owner-tag.sh).
//   node --test owner-tag-test.mjs        BRIDGE_DIST = the dist folder to test (default: this repository's)
// No Slack, no node_modules: the pure modules are imported, and server.js's own handleReply is cut out and run with fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIST = resolve(process.env.BRIDGE_DIST || join(dirname(fileURLToPath(import.meta.url)), '../../slackmod/app/channel-server/dist'));
const load = (name) => import(pathToFileURL(join(DIST, name)).href);

const OWNER = 'U0OWNER01';
const T = '1700000000.000100';
const TAG = `<@${OWNER}>`;
const typed = { user: OWNER, text: '이거 확인했어?' };
const bot = { user: 'U0BOT0001', bot_id: 'B1', text: '네' };
async function tagger(messages, over = {}) {
  const { createOwnerTagger } = await load('owner-auto-tag.js');
  const asked = [];
  const tag = createOwnerTagger({ ownerId: OWNER, on: true, replies: async (a) => { asked.push(a); return { ok: true, messages }; }, ...over });
  return { asked, run: (o) => tag({ text: '맞습니다.', channel: 'C1', threadTs: T, isDm: false, isOwnerDm: false, ...o }) };
}
const run1 = async (messages, o, over) => (await tagger(messages, over)).run(o);

test('switch: on unless 0 · the bridge .env wins over the process env · no valid owner id = off', async () => {
  const { ownerAutoTagOn } = await load('owner-auto-tag.js');
  assert.equal(ownerAutoTagOn(OWNER), true);
  assert.equal(ownerAutoTagOn(OWNER, ' 0 '), false);
  assert.equal(ownerAutoTagOn(OWNER, undefined, '0'), false);
  assert.equal(ownerAutoTagOn(OWNER, '1', '0'), true);
  for (const id of [undefined, '', 'UXXX', 'someone', '*']) assert.equal(ownerAutoTagOn(id, '1'), false, `owner id ${id}`);
});

test('channel thread the owner wrote in: tagged and shown in the channel', async () => {
  const b = await tagger([bot, typed]);
  assert.deepEqual(await b.run(), { text: `${TAG} 맞습니다.`, channelToo: true });
  assert.deepEqual(b.asked, [{ channel: 'C1', ts: T, limit: 200 }]);
});

test('already tagged (either spelling): text kept, shown in the channel, nothing looked up', async () => {
  const b = await tagger([typed]);
  for (const text of [`${TAG} 됐습니다`, `끝 <@${OWNER}|이름>`]) assert.deepEqual(await b.run({ text }), { text, channelToo: true });
  assert.equal(b.asked.length, 0);
});

test('a text that only mentions another bot on the way is still for the owner', async () => {
  const text = '이 일은 <@U0BOT0002>에게 맡겼습니다.';
  assert.equal((await run1([typed], { text })).text, `${TAG} ${text}`);
});

test('a code block, a quote or a list keeps its first line: the mention goes on a line of its own', async () => {
  for (const text of ['```\ncode\n```', '> 인용', '&gt; 인용', '• 하나', '- 하나', '1. 하나']) assert.equal((await run1([typed], { text })).text, `${TAG}\n${text}`);
  assert.equal((await run1([typed], { text: '*굵게* 시작' })).text, `${TAG} *굵게* 시작`);
});

test('left as it is: a text for somebody else, a top-level post, another person\'s DM, a thread without the owner, switch off', async () => {
  const asIs = (text = '맞습니다.') => ({ text, channelToo: false });
  assert.deepEqual(await run1([typed], { text: '<@U0BOT0002> 확인 부탁' }), asIs('<@U0BOT0002> 확인 부탁'));
  assert.deepEqual(await run1([typed], { threadTs: undefined }), asIs());
  assert.deepEqual(await run1([typed], { isDm: true }), asIs());
  assert.deepEqual(await run1([bot]), asIs());
  assert.deepEqual(await run1([{ ...typed, app_id: 'A1' }, { ...typed, bot_id: 'B2' }]), asIs(), 'an app posting under the owner account is not the owner');
  assert.deepEqual(await run1([typed], {}, { on: false }), asIs());
  assert.deepEqual(await run1([], { isDm: true, isOwnerDm: true }, { on: false }), asIs());
});

test('owner DM: every text is tagged without a lookup, threaded or not, whoever it names first', async () => {
  const b = await tagger([]);
  const dm = { isDm: true, isOwnerDm: true };
  assert.deepEqual(await b.run(dm), { text: `${TAG} 맞습니다.`, channelToo: false });
  assert.deepEqual(await b.run({ ...dm, threadTs: undefined }), { text: `${TAG} 맞습니다.`, channelToo: false });
  assert.deepEqual(await b.run({ ...dm, text: '<@U0BOT0002>에게 맡겼습니다.' }), { text: `${TAG} <@U0BOT0002>에게 맡겼습니다.`, channelToo: false });
  assert.equal(b.asked.length, 0);
});

test('a lookup that fails, answers not-ok or hangs never holds the reply back; the owner is tagged and a line says so', async () => {
  const tagged = { text: `${TAG} 맞습니다.`, channelToo: true };
  const notes = [];
  const note = (l) => notes.push(l);
  assert.deepEqual(await run1([], {}, { note, replies: async () => { throw new Error('ratelimited'); } }), tagged);
  assert.deepEqual(await run1([], {}, { note, replies: async () => ({ ok: false, error: 'missing_scope' }) }), tagged);
  const t0 = Date.now();
  assert.deepEqual(await run1([], {}, { note, replies: () => new Promise(() => {}), timeoutMs: 30 }), tagged);
  assert.ok(Date.now() - t0 < 1000);
  await run1([bot], {}, { note });
  assert.deepEqual(notes.map((l) => /not read \((.*?)\)/.exec(l)?.[1]), ['ratelimited', 'missing_scope', 'timeout'], 'a thread without the owner leaves no line');
});

test('a long thread is read to its end; once found it is not looked up again', async () => {
  const asked = [];
  const replies = async (a) => { asked.push(a.cursor); return a.cursor ? { ok: true, messages: [typed] } : { ok: true, messages: [bot], response_metadata: { next_cursor: 'p2' } }; };
  const b = await tagger([], { replies });
  assert.equal((await b.run()).text, `${TAG} 맞습니다.`);
  assert.equal((await b.run()).text, `${TAG} 맞습니다.`);
  assert.deepEqual(asked, [undefined, 'p2']);
});

test('a mention inside code notifies nobody, so it is not a tag', async () => {
  for (const text of ['`' + TAG + '` 를 붙입니다', '```\n' + TAG + '\n```']) assert.ok((await run1([typed], { text })).text.startsWith(TAG));
});

test('DM display: always in the owner\'s DM · other DMs, channels, top-level posts and an invented thread as before', async () => {
  const { resolveReplyThreading } = await load('dm-thread.js');
  const dm = { isImTarget: true, requestedThreadTs: T, knownImThreads: new Set([T]), requestedBroadcast: undefined, dmBroadcastDefault: false, isOwnerDm: true, ownerDmAlways: true };
  for (const requestedBroadcast of [undefined, false, true]) assert.deepEqual(resolveReplyThreading({ ...dm, requestedBroadcast }), { threadTs: T, broadcast: true });
  assert.deepEqual(resolveReplyThreading({ ...dm, isOwnerDm: false }), { threadTs: T, broadcast: false }, 'another person\'s DM');
  assert.deepEqual(resolveReplyThreading({ ...dm, ownerDmAlways: false }), { threadTs: T, broadcast: false }, 'switch off = thread only, as before');
  assert.deepEqual(resolveReplyThreading({ ...dm, isImTarget: false }), { threadTs: T, broadcast: false }, 'a channel thread never uses the DM rule');
  assert.deepEqual(resolveReplyThreading({ ...dm, requestedThreadTs: undefined }), { threadTs: undefined, broadcast: false });
  assert.deepEqual(resolveReplyThreading({ ...dm, requestedThreadTs: '1111111111.000001' }), { threadTs: undefined, broadcast: false });
});

test('DM display follows the one switch; an explicit SLACK_DM_REPLY_BROADCAST=0 keeps replies in the thread', async () => {
  const { ownerDmThreadAlways } = await load('dm-thread.js');
  assert.equal(ownerDmThreadAlways(true, undefined), true);
  assert.equal(ownerDmThreadAlways(true, '1'), true);
  assert.equal(ownerDmThreadAlways(true, ' 0 '), false);
  assert.equal(ownerDmThreadAlways(false, undefined), false);
});

// ---- server.js ---------------------------------------------------------------
const serverJs = readFileSync(join(DIST, 'server.js'), 'utf8');
const START = 'async function handleReply(';
const replyJs = START + serverJs.split(START)[1]?.split('async function handleReact(')[0];

async function bridge({ ownerDmAlways = true, tagOwner } = {}) {
  const { resolveReplyThreading } = await load('dm-thread.js');
  const calls = { posts: [], copies: [], acks: [], updates: [] };
  const env = {
    allowedChannels: new Set(['C_HOME', 'D_OWNER', 'D_OTHER']), listenAnyMemberChannel: false, lastInboundChannel: null, primaryChannelId: 'C_HOME',
    sendAck: (_s, id, ok, err) => calls.acks.push([id, ok, err]), channelKindByChannel: new Map([['D_OWNER', 'im'], ['D_OTHER', 'im'], ['C_HOME', 'other']]),
    imInboundThreadTsSet: new Set([T]), isRealDmMessage: async () => false, rememberImInboundThreadTs: () => {}, resolveReplyThreading, dmReplyBroadcast: false,
    dmSelfLink: false, workspaceUrl: '', dmLinkReadWeb: {}, standInLine: async () => '', pointAtSelf: async () => true, SLACK_CHUNK_LIMIT: 3500, DM_SELF_LINK_RESERVE: 300,
    postChunked: async (_web, args) => { calls.posts.push(args); return { ok: true, firstTs: '222.2', sent: 1, total: 1 }; }, web: {},
    copyToOwnerDm: async (a) => calls.copies.push(a), pickInboundDoneKey: () => undefined, newestPendingKeyByChannel: new Map(), markInboundDone: async () => {}, log: () => {},
    ownerDmChannels: new Set(['D_OWNER']), ownerDmAlways, tagOwner: tagOwner ?? (async (a) => ({ text: `${TAG} ${a.text}`, channelToo: !a.isDm })),
  };
  const handleReply = new Function(...Object.keys(env), `${replyJs}; return handleReply;`)(...Object.values(env));
  return { calls, send: (o) => handleReply({}, { type: 'reply', req_id: 'r1', text: '맞습니다', ...o }) };
}

test('server.js: a channel thread reply for the owner is posted tagged and shown in the channel, even when the session said no', async () => {
  const asked = [];
  const b = await bridge({ tagOwner: async (a) => { asked.push(a); return { text: `${TAG} ${a.text}`, channelToo: true }; } });
  await b.send({ channel: 'C_HOME', thread_ts: T, reply_broadcast: false });
  assert.deepEqual(asked, [{ text: '맞습니다', channel: 'C_HOME', threadTs: T, isDm: false, isOwnerDm: false }]);
  assert.deepEqual(b.calls.posts, [{ channel: 'C_HOME', thread_ts: T, text: `${TAG} 맞습니다`, reply_broadcast: true }]);
  assert.equal(b.calls.copies[0].text, `${TAG} 맞습니다`);
});

test('server.js: an owner DM thread reply is tagged and shown in the DM; another person\'s DM is not touched', async () => {
  const asked = [];
  const b = await bridge({ tagOwner: async (a) => { asked.push([a.isDm, a.isOwnerDm]); return { text: a.text, channelToo: false }; } });
  await b.send({ channel: 'D_OWNER', thread_ts: T, reply_broadcast: false });
  await b.send({ channel: 'D_OTHER', thread_ts: T });
  assert.deepEqual(asked, [[true, true], [true, false]]);
  assert.deepEqual(b.calls.posts.map((p) => p.reply_broadcast), [true, false]);
});

test('server.js: a reply that is not for the owner is posted as before (pair)', async () => {
  const b = await bridge({ ownerDmAlways: false, tagOwner: async (a) => ({ text: a.text, channelToo: false }) });
  await b.send({ channel: 'C_HOME', thread_ts: T });
  await b.send({ channel: 'D_OWNER', thread_ts: T });
  assert.deepEqual(b.calls.posts.map((p) => [p.text, p.reply_broadcast]), [['맞습니다', false], ['맞습니다', false]]);
});

test('server.js: the lookup runs on the client that fails at once, never on the one that posts · the owner\'s DM is learned at start and from their DM', () => {
  assert.match(serverJs, /createOwnerTagger\(\{[^}]*replies: \(a\) => noMentionWeb\.conversations\.replies\(a\)/);
  assert.match(serverJs, /const noMentionWeb = new WebClient\(env\.SLACK_BOT_TOKEN, \{ timeout: 3000, retryConfig: \{ retries: 0 \}, rejectRateLimitedCalls: true \}\)/);
  assert.match(serverJs, /conv\.user === env\.ALLOWED_SLACK_USER_ID\) \{\s*allowedChannels\.add\(conv\.id\);\s*ownerDmChannels\.add\(conv\.id\);/);
  assert.match(serverJs, /event\.channel_type === 'im' && event\.user === env\.ALLOWED_SLACK_USER_ID\)\s*ownerDmChannels\.add\(event\.channel\)/);
});
