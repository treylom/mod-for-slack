// tools/web-board/approvals.mjs — 11-10 «승인 카드» 칸: 승인 등록부 폴더를 «읽기만» 해서 열린 카드 목록을 만든다(쓰기 0 · 바깥 호출 0)
//
// 열린 카드 판정 = slack-auto/slack_auto.py approvals_open 과 같은 규칙:
//   <등록부>/requests/<이름>.json 가운데 같은 이름 파일이 claims(눌려서 쓰인 카드) · revoked(거둔 카드) · events(눌린 카드)
//   어디에도 없고 record.expires_at 이 아직 안 지난 것 · record.created_at 오름차순(오래된 것부터).
//   시각 칸이 없거나 꼴이 틀리거나 시간대가 안 적힌 기록 = 건너뜀(본보기는 그런 기록에서 예외로 건너뜀).
// 화면에 싣는 것 = 제목 · 요청한 봇 · 올린 때 · 기한뿐 — 명령 본문 · 해시 · 실행 폴더 · 카드 id 는 읽어도 내보내지 않는다.
import fs from 'node:fs'
import path from 'node:path'
import { taskLine } from './lib.mjs'
import { scrub, hideMore, kstIso, displayNameOf } from './jobs.mjs'

const NAME_RX = /^[A-Za-z0-9_-]{1,80}\.json$/
const GONE = ['claims', 'revoked', 'events']
const MAX_BYTES = 262144 // 카드 한 장 기록 상한(실측 수 KB) — 넘으면 건너뜀
const TZ_RX = /(?:Z|[+-]\d{2}:?\d{2})$/

// ISO 글 → ms · 시간대가 안 적힌 글 = null(본보기 = 시간대 있는 «지금»과 못 견줘 건너뜀)
export function isoMs(s) {
  if (typeof s !== 'string' || !TZ_RX.test(s.trim())) return null
  const t = Date.parse(s.trim())
  return Number.isFinite(t) ? t : null
}

// 요청 파일 몸통(JSON 글) → { createdMs, expiresMs, title, bot } | null(꼴 틀림)
export function recordOf(text) {
  let j = null
  try { j = JSON.parse(text) } catch { return null }
  const r = j && typeof j === 'object' && j.record && typeof j.record === 'object' ? j.record : null
  if (!r) return null
  const createdMs = isoMs(r.created_at), expiresMs = isoMs(r.expires_at)
  if (createdMs === null || expiresMs === null) return null
  const who = [r.requested_by, r.button_bot_id].find((x) => typeof x === 'string' && x.trim())
  return { createdMs, expiresMs, title: typeof r.title === 'string' ? r.title : '', bot: who ? who.trim() : '' }
}

function namesIn(dir) {
  try { return new Set(fs.readdirSync(dir)) } catch { return new Set() } // 폴더 없음 = 그 종류 기록 0(본보기 exists 와 같음)
}

// 등록부 폴더 → 아직 안 눌리고 안 거둔 카드 기록 배열(기한 판정은 approvalsOpen 이 «지금»으로) · requests 폴더가 없거나 못 읽으면 던짐(= 화면 «모름»)
// cache = 파일 이름 → { key, val } (요청 파일은 한 번 쓰이면 안 바뀜 — 바뀐 파일만 다시 읽음) · 링크·큰 파일·이름 꼴 밖 = 건너뜀
export function readApprovals(dir, cache = new Map()) {
  const reqDir = path.join(dir, 'requests')
  const names = fs.readdirSync(reqDir).filter((n) => NAME_RX.test(n)) // 못 읽으면 던짐
  const gone = GONE.map((d) => namesIn(path.join(dir, d)))
  const out = [], seen = new Set()
  for (const n of names) {
    if (gone.some((g) => g.has(n))) continue
    let st = null
    try { st = fs.lstatSync(path.join(reqDir, n)) } catch { continue }
    if (!st.isFile() || st.size > MAX_BYTES) continue
    seen.add(n)
    const key = st.mtimeMs + ':' + st.size
    let c = cache.get(n)
    if (!c || c.key !== key) {
      let val = null
      try { val = recordOf(fs.readFileSync(path.join(reqDir, n), 'utf8')) } catch { val = null }
      c = { key, val }
      cache.set(n, c)
    }
    if (c.val) out.push(c.val)
  }
  for (const k of [...cache.keys()]) if (!seen.has(k)) cache.delete(k)
  return out
}

// 기한이 아직 안 지난 것만 · 올린 때 오름차순(같으면 제목 순 — 읽는 순서에 안 흔들리게)
export function approvalsOpen(records, now) {
  return (Array.isArray(records) ? records : [])
    .filter((r) => r && Number.isFinite(r.createdMs) && Number.isFinite(r.expiresMs) && r.expiresMs > now)
    .sort((a, b) => a.createdMs - b.createdMs || String(a.title).localeCompare(String(b.title)))
}

// 화면 칸 모양: jobs.html approvalsRow 가 받는 { state, at, title } + 요청한 봇 by · 기한 due (시각 = KST ISO)
//   제목 = 첫 줄 80자 · 파일 이름·해시·메시지 번호 지움(jobs.mjs scrub) · 팀 번호·가림 낱말 지움(hideMore) · 다 지워지면 «제목 없음»
export function approvalsModel(open, { roster = null, names = {}, hide = [] } = {}) {
  return (Array.isArray(open) ? open : []).map((r) => ({
    state: 'open',
    at: kstIso(r.createdMs),
    due: kstIso(r.expiresMs),
    by: r.bot ? hideMore(displayNameOf(r.bot, null, roster, names) || r.bot, hide) || null : null,
    title: hideMore(scrub(taskLine(r.title, 80)), hide) || '제목 없음',
  }))
}
