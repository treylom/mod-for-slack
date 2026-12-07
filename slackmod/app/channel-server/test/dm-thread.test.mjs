// reply_broadcast routing + unseen DM thread check. Run: npm test (builds dist first).
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveReplyThreading, isRealDmMessage } from '../dist/dm-thread.js';

const TS = '1700000000.000100';
const known = new Set(['1700000100.000200']);
const base = { knownImThreads: known, requestedBroadcast: undefined, dmBroadcastDefault: false };

test('channel thread: broadcast only on an explicit true, never without a thread', () => {
  const ch = { ...base, isImTarget: false, requestedThreadTs: TS };
  assert.deepEqual(resolveReplyThreading({ ...ch, requestedBroadcast: true }), { threadTs: TS, broadcast: true });
  assert.deepEqual(resolveReplyThreading({ ...ch, requestedBroadcast: false }), { threadTs: TS, broadcast: false });
  assert.deepEqual(resolveReplyThreading({ ...ch, requestedBroadcast: undefined }), { threadTs: TS, broadcast: false });
  assert.deepEqual(resolveReplyThreading({ ...ch, requestedBroadcast: undefined, dmBroadcastDefault: true }), { threadTs: TS, broadcast: false }, 'the DM default never reaches a channel');
  assert.deepEqual(resolveReplyThreading({ ...ch, requestedThreadTs: undefined, requestedBroadcast: true }), { threadTs: undefined, broadcast: false });
});

test('DM rules unchanged: default off, on with the bridge setting, an invented thread_ts dropped', () => {
  const dm = { ...base, isImTarget: true, requestedThreadTs: '1700000100.000200' };
  assert.deepEqual(resolveReplyThreading(dm), { threadTs: '1700000100.000200', broadcast: false });
  assert.deepEqual(resolveReplyThreading({ ...dm, requestedBroadcast: true }), { threadTs: '1700000100.000200', broadcast: false }, 'setting off: the session cannot turn it on');
  assert.deepEqual(resolveReplyThreading({ ...dm, dmBroadcastDefault: true }), { threadTs: '1700000100.000200', broadcast: true });
  assert.deepEqual(resolveReplyThreading({ ...dm, dmBroadcastDefault: true, requestedBroadcast: false }), { threadTs: '1700000100.000200', broadcast: false });
  assert.deepEqual(resolveReplyThreading({ ...dm, requestedThreadTs: '1111111111.000001', dmBroadcastDefault: true }), { threadTs: undefined, broadcast: false });
});

test('isRealDmMessage: real ts true, unknown/invented false, bad shape/error/slow false', async () => {
  const calls = [];
  const real = '1700000200.000300';
  const replies = async (a) => { calls.push(a); return a.ts === real ? { ok: true, messages: [{ ts: real }] } : { ok: false, error: 'thread_not_found' }; };
  assert.equal(await isRealDmMessage(replies, 'dm-test', real), true);
  assert.deepEqual(calls[0], { channel: 'dm-test', ts: real, limit: 1 });
  assert.equal(await isRealDmMessage(replies, 'dm-test', '1111111111.000001'), false);
  assert.equal(await isRealDmMessage(async () => ({ ok: true, messages: [{ ts: '1700000201.000001' }] }), 'dm-test', real), false, 'a different message back is not a match');
  assert.equal(await isRealDmMessage(async () => ({ ok: true, messages: [{ ts: real, thread_ts: real }] }), 'dm-test', real), true, 'a thread root');
  assert.equal(await isRealDmMessage(async () => ({ ok: true, messages: [{ ts: '1700000299.000100', thread_ts: real }] }), 'dm-test', '1700000299.000100'), false, 'a reply inside a thread is not a root');
  const n = calls.length;
  assert.equal(await isRealDmMessage(replies, 'dm-test', 'not-a-ts'), false);
  assert.equal(calls.length, n, 'a bad shape never reaches Slack');
  assert.equal(await isRealDmMessage(async () => { throw new Error('boom'); }, 'dm-test', real), false);
  assert.equal(await isRealDmMessage(() => new Promise(() => {}), 'dm-test', real, 20), false);
});
