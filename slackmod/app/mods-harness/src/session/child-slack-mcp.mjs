#!/usr/bin/env node
// Send-only Slack server for a child session (registered in the child MCP config under the name «slack-channel», so the
// child's tool is mcp__slack-channel__reply and every existing gate keyed on that name —
// childSlackVerdict in the session lane, the owner lane's promise check and thread tag — applies unchanged).
//
// Why not the bridge's own proxy (channel-server/dist/mcp.js): that proxy sends {type:"register"} on connect, and the
// bridge then counts it as a receiving session (server.ts clients) — inbound Slack messages are broadcast to it, it can
// write delivery receipts and it can stand in for «a session is there» on button approvals. A child must not receive:
// its thread messages come from its parent. This server never registers. It opens the bridge socket per call, sends one
// reply line, waits for the matching ack and closes. The bridge accepts reply from an unregistered socket
// (server.ts handleClientLine). It holds no token: the bridge posts with its own.
// No react (봇 12-02 22:13 ⓔ): a reaction could only be held to the channel, not the thread — a child has no need for it.
// Ack late (ⓔ): once the line is written to the bridge, a missing ack (10 s) or a closed socket means «delivery not
// confirmed» — the bridge may already have posted (server.ts acks after Slack answers) — never «failed», so the child does
// not post the same text twice. The same for a socket error after the write (봇 22:22 (1)). Only a socket that never
// took the line is «failed».
//
// Own check (independent of the plugin hooks): MH_THREAD_ROOT = "<channel>/<thread_ts>" set by the parent at spawn.
// reply = that channel and that thread only · no MH_THREAD_ROOT = every call refused.
// The owner's own machine has none of our other checks, so the tool itself also refuses (reply only, before anything
// is sent): text shaped like a key or token (Slack xox*/xapp- · sk- · GitHub gh*_ · AWS AKIA/ASIA · -----BEGIN … -----)
// and text longer than the limit (MH_CHILD_SLACK_MAX_CHARS · default 4000 characters). The refusal names the reason, never
// the matched value. Also refused the same way: Slack's broadcast and group mentions (<!channel> <!here> <!everyone>, the
// legacy <!group>, a user group <!subteam^ID>, each with or without a «|label») — a child does not ping a whole channel or
// group. Bot and owner mentions (<@U…>) and the plain words here / channel / everyone pass.
// Env: CLAUDE_CHANNEL_SLACK_DIR = the bridge's state folder (socket = <dir>/primary.sock, as the bridge's config.ts) ·
//      MH_CHILD_SLACK_MAX_CHARS = the length limit (a positive whole number; anything else = the default) ·
//      MH_CHILD_SLACK_OWNER = the owner's Slack user id (U…/W…; optional).
// A reply with kind "question" or "blocker" in a CHANNEL thread (C…/G…) gets the owner's mention in front (when
// MH_CHILD_SLACK_OWNER is set and the text does not start with it) and one line asking the owner to name the bot when
// answering — a channel thread reply without the bot's name does not reach the bot. A DM thread (D…) gets neither.
import net from 'node:net'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { realpathSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const SERVER_NAME = 'slack-channel'
export const SEND_ONLY_INSTRUCTIONS = 'Send-only: this session does not receive Slack messages (its parent forwards them). ' +
  'reply posts only in this session\'s own thread (chat_id and thread_ts of that thread).'

export function socketPath(env) {
  const dir = env.CLAUDE_CHANNEL_SLACK_DIR || join(homedir(), '.claude', 'channels', 'slack')
  return join(dir, 'primary.sock')
}

export function threadOf(env) {
  const t = typeof env.MH_THREAD_ROOT === 'string' ? env.MH_THREAD_ROOT : ''
  const at = t.indexOf('/')
  const ch = at > 0 ? t.slice(0, at) : ''
  const ts = at > 0 ? t.slice(at + 1) : ''
  return ch && ts ? { ch, ts } : null
}

export const KINDS = ['progress', 'question', 'blocker', 'result']
export const CHANNEL_REPLY_HINT = '(답하실 때 봇 이름을 붙여 주세요 — 이 스레드에서 봇 이름 없는 답은 봇에게 가지 않아요)'
const OWNER_ID = /^[UW][A-Z0-9]{2,30}$/
// the text that goes out: a question/blocker in a channel thread = owner mention + the hint line · anything else unchanged
export function outgoingText(text, kind, chat, env) {
  if (!(kind === 'question' || kind === 'blocker') || !/^[CG]/.test(String(chat || ''))) return text
  const owner = env && OWNER_ID.test(String(env.MH_CHILD_SLACK_OWNER || '')) ? String(env.MH_CHILD_SLACK_OWNER) : ''
  const tag = owner && !String(text).startsWith(`<@${owner}>`) ? `<@${owner}> ` : ''
  return `${tag}${text}\n${CHANNEL_REPLY_HINT}`
}

export const TOOLS = [
  {
    name: 'reply',
    description: 'Post a message in this session\'s own Slack thread (send-only: no other thread or channel).',
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: { type: 'string', description: 'The channel of this session\'s own thread.' },
        thread_ts: { type: 'string', description: 'The thread_ts of this session\'s own thread.' },
        text: { type: 'string', description: 'What to say.' },
        kind: { type: 'string', enum: KINDS, description: 'progress (default) · question · blocker · result. A question or blocker in a channel thread mentions the owner.' },
      },
      required: ['chat_id', 'thread_ts', 'text'],
    },
  },
]

export const DEFAULT_MAX_CHARS = 4000
export function maxChars(env) {
  const raw = env && env.MH_CHILD_SLACK_MAX_CHARS
  const n = Number(raw)
  return raw != null && /^[0-9]+$/.test(String(raw).trim()) && Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_MAX_CHARS
}

// [what it looks like, shape] — a left edge that is not a letter/digit keeps words like «desk-…» or «task-…» out
const EDGE = '(?:^|[^A-Za-z0-9])'
export const SECRET_SHAPES = [
  ['a Slack token (xox…-)', new RegExp(EDGE + 'xox[abposr]-[A-Za-z0-9-]{8,}')],
  ['a Slack app token (xapp-)', new RegExp(EDGE + 'xapp-[0-9]-[A-Za-z0-9-]{8,}')],
  ['an API key (sk-…)', new RegExp(EDGE + 'sk-[A-Za-z0-9_-]{16,}')],
  ['a GitHub token', new RegExp(EDGE + '(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})')],
  ['an AWS access key', new RegExp(EDGE + '(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Z])')],
  ['a key or certificate block (-----BEGIN …-----)', /-----BEGIN [A-Z0-9 ]{2,60}-----/],
]
export function secretShape(text) {
  for (const [what, rx] of SECRET_SHAPES) if (rx.test(String(text))) return what
  return null
}

// [what it is, shape] — Slack's message-text forms for a broadcast or a user-group mention, with or without a «|label».
// Case is ignored: Slack's formatting guide shows them in lower case only and says nothing of case, so any case is refused.
// The bridge posts plain `text` without link_names, so a bare «@here» stays plain words (Slack: disabled by default).
export const BROADCAST_SHAPES = [
  ['a channel-wide mention (<!channel> · <!here> · <!everyone>)', /<!(?:channel|here|everyone|group)(?:\|[^>]*)?>/i],
  ['a user-group mention (<!subteam^…>)', /<!subteam\^[^>|]*(?:\|[^>]*)?>/i],
]
export function broadcastShape(text) {
  for (const [what, rx] of BROADCAST_SHAPES) if (rx.test(String(text))) return what
  return null
}

// Is this session's thread bound to a project? Same rule as core.js foldBindings (last line per thread, project not null).
// File = MH_BINDING_FILE, else the default binding log. Unreadable = not bound (= as before). The parent writes the line at spawn.
export function threadBound(env, ch, ts, read = (f) => readFileSync(f, 'utf8')) {
  const file = (env && env.MH_BINDING_FILE) || join(homedir(), '.mods-harness/project-bindings.jsonl')   // one segment: the bundle keeps this data folder name as is
  let text = ''
  try { text = String(read(file) || '') } catch (err) { return false }
  let last = null
  for (const l of text.split('\n')) {
    if (!l.trim() || l.indexOf(ts) < 0) continue
    let r = null
    try { r = JSON.parse(l) } catch (err) { const at = l.lastIndexOf('{"v":1,'); try { r = at > 0 ? JSON.parse(l.slice(at)) : null } catch (err2) { r = null } }
    if (!r || r.v !== 1 || r.kind !== 'thread' || r.channel !== ch || r.ts !== ts) continue
    if (!(r.project === null || (typeof r.project === 'string' && r.project.trim().length > 0 && r.project.length <= 64 && !/[\u0000-\u001f\u007f]/.test(r.project)))) continue
    last = r
  }
  return Boolean(last && last.project)
}

// tool call → { line } (what goes to the bridge) | { refuse } — pure, tested on its own
export function bridgeLine(name, args, env) {
  const a = args && typeof args === 'object' ? args : {}
  const t = threadOf(env)
  if (!t) return { refuse: 'refused: this session has no thread of its own (MH_THREAD_ROOT unset) — report to your parent instead' }
  if (name === 'reply') {
    if (typeof a.text !== 'string' || !a.text) return { refuse: 'refused: reply needs a non-empty text' }
    if (a.chat_id !== t.ch || a.thread_ts !== t.ts) {
      return { refuse: `refused: send-only reply goes to this session's own thread ${t.ch}/${t.ts} only (this call: ${a.chat_id || '?'}/${a.thread_ts || 'no thread'})` }
    }
    const secret = secretShape(a.text)
    if (secret) return { refuse: `refused: the text looks like it contains ${secret} — take it out (nothing was sent; never post keys or tokens)` }
    const broadcast = broadcastShape(a.text)
    if (broadcast) return { refuse: `refused: the text contains ${broadcast} — take it out (nothing was sent; a child session does not notify a whole channel or group — ask your parent if that is needed)` }
    const n = [...a.text].length
    const max = maxChars(env)
    if (n > max) return { refuse: `refused: the text is ${n} characters, over the limit of ${max} (MH_CHILD_SLACK_MAX_CHARS) — shorten it and point to your result file for the rest (nothing was sent)` }
    if (a.kind != null && !KINDS.includes(a.kind)) return { refuse: `refused: kind must be one of ${KINDS.join(' · ')}` }
    const line = { type: 'reply', req_id: randomUUID(), channel: t.ch, thread_ts: t.ts, text: outgoingText(a.text, a.kind, t.ch, env) }
    if (threadBound(env, t.ch, t.ts)) line.reply_broadcast = true   // project thread: also shown in the conversation
    return { line }
  }
  return { refuse: `refused: unknown tool ${String(name).slice(0, 60)}` }
}

export const ACK_MS = 10000
export const UNCONFIRMED_TEXT = 'delivery not confirmed: the Slack bridge took the message but did not answer in time — it may ' +
  'already be posted. Do NOT send it again; say "delivery not confirmed" in your report.'
// one line to the bridge, one ack back (never a register line) → { ok } | { ok: false, error } (not sent) |
// { ok: false, unconfirmed: true } (written, then no ack within timeoutMs or the socket closed: maybe posted)
export function sendToBridge(path, line, timeoutMs = ACK_MS) {
  return new Promise((resolve) => {
    let done = false
    let written = false
    let buf = ''
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { sock.destroy() } catch (err) { /* closed */ } resolve(r) }
    const lost = (error) => finish(written ? { ok: false, unconfirmed: true, error } : { ok: false, error })
    const sock = net.createConnection(path)
    const timer = setTimeout(() => lost('timed out waiting for the Slack bridge to ack'), timeoutMs)
    sock.on('connect', () => sock.write(JSON.stringify(line) + '\n', () => { written = true }))
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const raw = buf.slice(0, i); buf = buf.slice(i + 1)
        let m = null
        try { m = JSON.parse(raw) } catch (err) { m = null }
        if (m && m.type === 'ack' && m.req_id === line.req_id) finish({ ok: m.ok === true, error: typeof m.error === 'string' ? m.error : undefined })
      }
    })
    sock.on('error', (err) => lost(written ? `the Slack bridge connection broke after the message was handed over (${err.code || err.message})`
      : `not connected to the Slack bridge (${err.code || err.message})`))
    sock.on('close', () => lost('the Slack bridge closed the connection before it answered'))
  })
}

export async function callTool(name, args, env, timeoutMs = ACK_MS) {
  const b = bridgeLine(name, args, env)
  if (b.refuse) return { content: [{ type: 'text', text: b.refuse }], isError: true }
  const r = await sendToBridge(socketPath(env), b.line, timeoutMs)
  if (r.unconfirmed) return { content: [{ type: 'text', text: UNCONFIRMED_TEXT }], isError: false }
  return { content: [{ type: 'text', text: r.ok ? 'sent' : `failed: ${r.error || 'unknown error'}` }], isError: !r.ok }
}

// JSON-RPC (MCP stdio: one JSON message per line) → the answer object, or null for a notification
export async function handle(msg, env) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return null
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id')
  if (!hasId) return null                                    // notifications (initialized, cancelled …): nothing to answer
  const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result })
  const p = msg.params && typeof msg.params === 'object' ? msg.params : {}
  if (msg.method === 'initialize') {
    return ok({
      protocolVersion: typeof p.protocolVersion === 'string' ? p.protocolVersion : '2025-06-18',
      capabilities: { tools: {} },                           // no claude/channel capability: nothing is ever pushed to the session
      serverInfo: { name: SERVER_NAME, version: '0.1.0-send-only' },
      instructions: SEND_ONLY_INSTRUCTIONS,
    })
  }
  if (msg.method === 'ping') return ok({})
  if (msg.method === 'tools/list') return ok({ tools: TOOLS })
  if (msg.method === 'tools/call') return ok(await callTool(p.name, p.arguments, env))
  return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `method not found: ${String(msg.method).slice(0, 60)}` } }
}

export function main(env = process.env, input = process.stdin, output = process.stdout) {
  let buf = ''
  input.setEncoding('utf8')
  input.on('data', (chunk) => {
    buf += chunk
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const raw = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
      if (!raw) continue
      let msg = null
      try { msg = JSON.parse(raw) } catch (err) {
        output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n')
        continue
      }
      handle(msg, env).then((ans) => { if (ans) output.write(JSON.stringify(ans) + '\n') })
    }
  })
  input.on('end', () => process.exit(0))
}

function isMain() { try { return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href } catch (err) { return false } }
if (isMain()) main()
