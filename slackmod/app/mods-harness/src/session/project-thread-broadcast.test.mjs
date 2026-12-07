// node --test src/session/project-thread-broadcast.test.mjs
// A reply in a thread bound to a project is also shown in the conversation (reply_broadcast: true); an unbound thread is as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bridgeLine, threadBound } from './child-slack-mcp.mjs'
import { postLine } from './index.js'

const CH = 'dm-test'
const TS = '1700000200.000300'
const row = (o) => JSON.stringify({ v: 1, kind: 'thread', channel: CH, ts: TS, at: 'x', by: 'k', how: 'spawn', ...o })

function envWith(lines) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-ptb-'))
  const f = path.join(d, 'b.jsonl')
  fs.writeFileSync(f, lines.join('\n') + '\n')
  return { MH_THREAD_ROOT: `${CH}/${TS}`, MH_BINDING_FILE: f }
}
const reply = (env) => bridgeLine('reply', { chat_id: CH, thread_ts: TS, text: 'hi' }, env)

test('child bridge: bound thread -> reply_broadcast true on the bridge line', () => {
  const r = reply(envWith([row({ project: 'demo' })]))
  assert.equal(r.line.reply_broadcast, true)
  assert.equal(r.line.thread_ts, TS)
})

test('child bridge: unbound / unbound by the last line / other thread / missing file -> no reply_broadcast', () => {
  assert.equal('reply_broadcast' in reply(envWith([row({ project: 'p' }), row({ project: null })])).line, false, 'last line null')
  assert.equal('reply_broadcast' in reply(envWith([row({ ts: '1700000999.000001', project: 'p' })])).line, false, 'other thread')
  assert.equal('reply_broadcast' in reply(envWith([row({ channel: 'channel-other', project: 'p' })])).line, false, 'same ts, other channel')
  assert.equal('reply_broadcast' in reply({ MH_THREAD_ROOT: `${CH}/${TS}`, MH_BINDING_FILE: '/nonexistent/mh-ptb.jsonl' }).line, false, 'missing file')
  assert.equal('reply_broadcast' in reply(envWith([row({ project: 'bad\u0001label' })])).line, false, 'bad label skipped')
})

test('child bridge: rebound after unbind, torn line read from the record after it', () => {
  assert.equal(reply(envWith([row({ project: null }), row({ project: 'again' })])).line.reply_broadcast, true)
  const torn = '{"v":1,"kind":"thread","chan' + row({ project: 'torn' })
  assert.equal(reply(envWith([torn])).line.reply_broadcast, true)
})

test('child bridge: threadBound read error = false', () => {
  assert.equal(threadBound({}, CH, TS, () => { throw new Error('EACCES') }), false)
})

// postLine: the parent's own line in a thread, through a fake $ (records the tool call, serves a binding file)
function fake(file, text) {
  const calls = []
  const $ = {
    mcp: { call: async (server, tool, args) => { calls.push({ server, tool, args }); return { content: [{ type: 'text', text: 'ok' }] } } },
    fs: {
      exists: async (p) => p === file && text != null,
      read: async (p) => { if (p !== file || text == null) throw new Error('ENOENT'); return text },
    },
  }
  return { $, calls }
}
const H = { post: { server: 'slack-channel', tool: 'reply' } }

test('postLine: a thread bound to a project -> reply_broadcast true', async () => {
  const { $, calls } = fake('/b.jsonl', row({ project: 'demo' }) + '\n')
  const r = await postLine($, H, CH, TS, 'line', { binding_file: '/b.jsonl' })
  assert.equal(r.ok, true)
  assert.deepEqual(calls[0].args, { chat_id: CH, thread_ts: TS, text: 'line', reply_broadcast: true })
})

test('postLine: unbound thread / no cfg / no binding file / missing log -> no reply_broadcast, as before', async () => {
  const cfg = { binding_file: '/b.jsonl' }
  for (const [label, text, c] of [
    ['last line unbinds', row({ project: 'p' }) + '\n' + row({ project: null }) + '\n', cfg],
    ['other thread', row({ ts: '1700000999.000001', project: 'p' }) + '\n', cfg],
    ['no cfg', row({ project: 'p' }) + '\n', undefined],
    ['cfg without binding_file', row({ project: 'p' }) + '\n', {}],
    ['missing log', null, cfg],
  ]) {
    const { $, calls } = fake('/b.jsonl', text)
    const r = await postLine($, H, CH, TS, 'line', c)
    assert.equal(r.ok, true, label)
    assert.deepEqual(calls[0].args, { chat_id: CH, thread_ts: TS, text: 'line' }, label)
  }
})

test('postLine: direct posting off stays off', async () => {
  const { $, calls } = fake('/b.jsonl', row({ project: 'p' }) + '\n')
  const r = await postLine($, { post: null }, CH, TS, 'line', { binding_file: '/b.jsonl' })
  assert.equal(r.ok, false)
  assert.equal(calls.length, 0)
})
