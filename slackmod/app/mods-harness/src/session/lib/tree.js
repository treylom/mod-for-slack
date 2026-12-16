// lane: session · 12-02 session tree (owner 12-02 20:20–20:26: a 하위 reports to the session right above it · 3+ sessions for one job
// = review grouping them · plan the whole job first, and open long or many-part work as a tree from the start).
// PURE: no `$`, no I/O — index.js reads the registry rows and passes them in.
//
// ① liveChildIds: a 하위 whose own 하위 still run is not closed by an end rule (report · idle · quiet thread). Closing it would leave
//    their reports with no live parent (they would go one level up, or nowhere) — the report must reach the session right above.
// ③ treeReview: when this session already has TREE_REVIEW_AT − 1 live 하위 in one project, the next spawn there gets a review line
//    (never refused — a warning, as the shared rules ask for new checks) and the row keeps the reason given for not grouping.
// ④ TREE_PLAN_TEXT: the plan-first / tree-first words for the spawn tool and the child contract.

export const TREE_REVIEW_AT = 3
// ⓓ (봇 12-02 21:2x · 부모 21:3x): the 3rd child is opened and the reply carries the choice (shared rule 2-10: a new check
// warns, it does not block). 'refuse' = sent back once unless tree_reason or type lead is given — only by the owner's decision.
export const TREE_REVIEW_MODE = 'warn'
export const TREE_SHARED_PROJECT = '공용'   // (다) a worker several projects share — no review for this label

function live(r) { return Boolean(r && r.role === 'child' && (r.status === 'running' || r.status === 'starting')) }

// the live 하위 of session `id` (ids, oldest first as the rows come)
export function liveChildIds(rows, id) {
  if (typeof id !== 'string' || !id) return []
  return (rows || []).filter((r) => live(r) && r.parent_id === id).map((r) => String(r.id))
}

// → null (no review) | { project, ids } — ids = this session's live 하위 already in `project`.
// A spawner that is itself a 하위 (depth ≥ 1) IS the grouping for its job (its children cannot go deeper) — no review.
export function treeReview(rows, meId, project, depth = 0) {
  if (Number(depth) >= 1) return null
  if (typeof project !== 'string' || !project.trim() || project.trim() === TREE_SHARED_PROJECT) return null
  const p = project.trim()
  const ids = (rows || []).filter((r) => live(r) && r.parent_id === meId && typeof r.project === 'string' && r.project.trim() === p).map((r) => String(r.id))
  return ids.length >= TREE_REVIEW_AT - 1 ? { project: p, ids } : null
}

// ① the end-rule verdict for a 하위 whose own 하위 still run (`kidIds` = the live ones) — a close becomes a hold
export function holdForChildren(v, kidIds) {
  if (!v || v.action !== 'close' || !Array.isArray(kidIds) || !kidIds.length) return v
  return { action: 'none', rule: v.rule, held: kidIds.slice(), heldReason: v.reason }
}

export function treeReasonOf(v) {
  return typeof v === 'string' && v.trim() ? v.trim().replace(/\s*\n\s*/g, ' · ').slice(0, 200) : null
}

// the reply line(s) for a spawn that hit the review (started anyway)
export function treeReviewLines(review, reason) {
  if (!review) return []
  const n = review.ids.length + 1
  return [
    `tree review (warning · not refused): this makes ${n} live children of yours in project "${review.project}" (already: ${review.ids.join(', ')}). ` +
      'When one job needs 3+ sessions, review grouping them — one standing lead session for the project ' +
      '(spawn_child with type: "lead", persistent: true); from then on your spawn_child for this project places new children under it ' +
      '(they report to it, it reports to you).',
    '  Children right under you are still right for: (가) a long back-and-forth with the owner · (나) the first session of a project · ' +
      `(다) a worker several projects share (project «${TREE_SHARED_PROJECT}»).`,
    '  Choose now: (1) group — spawn_child type: "lead", persistent: true for this project, then hand this job to it ' +
      '(close_child this one, or let it finish) · (2) keep it as is — say why in one line (tree_reason).',
    reason ? `  why not grouped (recorded on the child's row): ${reason}`
      : '  No tree_reason given — recorded on the child\'s row as «no reason» (no_reason: true); give one line next time.',
  ]
}

// ⓓ 'refuse' mode only (off by default): the spawn is sent back once with the same choice
export function treeReviewRefusal(review) {
  if (TREE_REVIEW_MODE !== 'refuse' || !review) return null
  return `this would be your ${review.ids.length + 1}th live child in project "${review.project}" (already: ${review.ids.join(', ')}) — ` +
    'call again with type: "lead", persistent: true (group them) or with tree_reason (one line why not)'
}

// ④ spawn tool description sentence + the child contract line (a child that may spawn)
export const TREE_PLAN_TEXT = 'Plan the whole job before the first spawn: if it has several parts or will run long, open it as a tree from ' +
  'the start — one standing lead session for the project (type: "lead", persistent: true); while it runs, a spawn_child for that project ' +
  'is placed under it in the thread the job came from (each child reports to the session right above it). The 3rd live child of one project gets a tree review line (warning only; tree_reason = one line why not grouped).'
export const TREE_CHILD_LINE = '- If your task has several parts or will run long, plan it first and open the parts as your own children ' +
  '(spawn_child): they report to you, and you report to your parent. While any of them still runs, no end rule closes you.'

// 12-02 tree: the «one live child per thread» refusal is for a top session only — a 하위 runs its parts in its one thread
// (2+ of them there = ambiguous → that thread's messages stay with the 하위 · core dispatchPlan)
export function busyForSpawn(busy, isChild) { return isChild ? null : (busy || null) }

// ── B (설계 2-F · 12-02 21:0x): where a new child sits vs where it talks ─────────────────────────────────────────────
// The tree place comes from the project (its lead session), the thread from where the job came in. A top session's spawn
// for project X, while X has a live lead session of its own (type «lead»), puts the new child UNDER THE LEAD (parent =
// the lead · reports go to it) in the caller's thread; the caller only passes that thread's messages on (`placed_by`).
// Kept under the caller: a lead itself · a given tree_reason (the exceptions (가)(나)(다)) · a 하위 spawner.
// ⓒ (봇 12-02): the owner's handed-off thread goes under the lead too — its thread duties stay with the caller (threadDutyOf).
export const LEAD_TYPE = 'lead'
export function isLead(r) { return Boolean(r && r.role === 'child' && typeof r.type === 'string' && r.type.trim() === LEAD_TYPE) }

// the live lead session of `project` that is `meId`'s own child (send_to_child · close_child stay with its real parent)
export function findLead(rows, meId, project) {
  if (typeof project !== 'string' || !project.trim() || project.trim() === TREE_SHARED_PROJECT) return null
  const p = project.trim()
  return (rows || []).find((r) => live(r) && isLead(r) && r.parent_id === meId && typeof r.project === 'string' && r.project.trim() === p) || null
}

// → { lead } (place the new child under it) | null (as before: under the caller)
export function placeFor({ rows, me, project, type, isChild, treeReason, maxDepth }) {
  if (isChild || treeReason) return null
  if (typeof type === 'string' && type.trim() === LEAD_TYPE) return null
  const lead = findLead(rows, me && me.id, project)
  if (!lead) return null
  if (!(Number(lead.depth) + 1 <= Number(maxDepth))) return null
  return { lead }
}

// a row the session `id` passes thread messages to: its own child, or a child it placed under one of its leads
export function viaMe(r, id) { return Boolean(r && (r.parent_id === id || r.placed_by === id)) }

// threads a 하위 may start its own children in: its launch thread + the threads of children placed under it (2-F · core :631)
export function placedThreads(rows, meId) {
  const out = []
  for (const r of rows || []) {
    if (live(r) && r.parent_id === meId && r.placed_by && r.thread && r.thread.channel && r.thread.ts) {   // ⓑ live only
      const k = `${r.thread.channel}/${r.thread.ts}`
      if (!out.includes(k)) out.push(k)
    }
  }
  return out
}

// ⓒ who keeps a row's THREAD duties (owner's quiet clock · «back» · the hand-back line · closing it for those): the session the
// thread's messages come through. A handed-off row placed under a lead → the caller that took the job (placed_by); else its parent.
export function threadDutyOf(r) { return r && r.handoff && typeof r.handoff === 'object' && r.placed_by ? r.placed_by : (r ? r.parent_id : null) }
// the live rows `meId`'s end-rule sweep looks at: its own children, minus handed-off rows placed under it by its parent (their
// clock is the caller's thread record — a sweep here would close them on the transcript alone and post the line twice), plus
// the handed-off rows it placed under a lead
export function sweepsRow(r, meId) { return live(r) && typeof meId === 'string' && meId !== '' && threadDutyOf(r) === meId }
// merge 12-02 (2-F B ⓒ + 11-01 heir): the live rows `meId` sweeps = sweepsRow, plus an ended 하위's live 손주 (ownerId = ownerOf
// names `meId` while the row's parent_id is the ended one) — but never a placed handed-off row: its clock stays with the caller
// that placed it (threadDutyOf), so a lead that ended does not hand it to the lead's parent as well (one sweeper per row)
export function sweepTarget(r, meId, ownerId) {
  if (sweepsRow(r, meId)) return true
  return live(r) && typeof meId === 'string' && meId !== '' && ownerId === meId && ownerId !== r.parent_id && threadDutyOf(r) === r.parent_id
}

// the one line the lead gets (as its parent's message) and the caller's reply line
export function placedLeadLine(callerId, child, project, channel, ts) {
  return `[parent message from ${callerId}]\nNew child ${child} for project "${project}" was placed under you (thread ${channel}/${ts} — the job came in there). ` +
    'Its report comes to you; it is yours to send_to_child and close_child. That thread\'s messages reach it directly. Add it to your plan file now.'
}
export function placedReplyLine(lead, project) {
  return `placed under lead ${lead.id} (project "${project}"): its report goes to ${lead.id}, not to you · this thread's messages still reach it through you · ` +
    'to keep a child under you instead, give tree_reason (one line: a long back-and-forth with the owner · the project\'s first session · a shared worker)'
}
export const LEAD_CONTRACT_LINE = '- You are the lead session of your project: a new spawn_child for this project from your parent is placed under you ' +
  '(it works in the thread where the job came in and reports to you). First write one plan file (jobs · which child · what moves next) and keep it current; ' +
  'when you are told a child was placed under you, write it into that plan file.'
export function placedContractLine(callerId, leadId) {
  return `- You were placed here by ${callerId} (it took this job in your thread); your parent is the project's lead session ${leadId}: report to it.`
}
