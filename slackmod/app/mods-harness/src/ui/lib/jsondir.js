// lane: ui · 11-01 (내부 작업 기록 · bot-NNNNNN): the registry and live folders are read every SESSIONS_MS
// (5 s) by every session's ui lane. Before this, each tick read and parsed every file (registry ~1,200 + live ~250 =
// ~1,450 reads a tick in every window) although at most a few change between ticks (measured 11-01: live 25 changed in
// 60 s, registry 0). `$.fs.list` already gives each entry's own `size` and `mtimeMs` (engine types: «Lists a directory by
// name: { name, kind, size, mtimeMs, isLink } per entry»), so a file whose pair is the one seen at its last good read is
// not read again — one list per folder per tick, a read only for a new or changed file. Both writers replace a file by
// rename (session writeAtomic · ui writeLive: temp → mv), so a new content always comes with a new mtime.
// Pure: the caller (index.js readJsonDir) does the reads; this only says which.

// one entry's change mark, or null when the entry gives none (a string entry, a non-regular kind, a 0 mtime) — null
// means «read it every tick» (the behaviour before 11-01, never a skipped file)
export function entryMark(x) {
  if (!x || typeof x !== 'object') return null
  const { size, mtimeMs } = x
  if (!Number.isFinite(size) || !Number.isFinite(mtimeMs) || mtimeMs <= 0) return null
  return `${size}:${mtimeMs}`
}

// list → { names: every *.json name (what the cache keeps), read: [{ name, key, mark }] — the ones to read now }.
// `marks` = Map key → mark of the last GOOD read (key = dir + '/' + name, so a folder change never reuses a mark).
export function planJsonDir(dir, list, marks) {
  const names = []
  const read = []
  for (const x of Array.isArray(list) ? list : []) {
    const name = typeof x === 'string' ? x : x && x.name
    if (typeof name !== 'string' || !name.endsWith('.json')) continue
    names.push(name)
    const key = dir + '/' + name
    const mark = entryMark(x)
    if (mark === null || !marks || marks.get(key) !== mark) read.push({ name, key, mark })
  }
  return { names, read }
}

// the marks of names no longer listed go with them (the cache drops those names the same way)
export function dropGoneMarks(dir, names, marks) {
  if (!marks) return
  const keep = new Set(names.map((n) => dir + '/' + n))
  for (const k of [...marks.keys()]) if (k.startsWith(dir + '/') && !keep.has(k)) marks.delete(k)
}
