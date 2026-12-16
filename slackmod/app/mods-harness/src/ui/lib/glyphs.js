// 11-13 계획 «프로젝트 전체 그래프 3번» 일 8: 그래프 기호 두 벌 — 기본(◆ ◐ ◇ ■ ◉ ★ ▲ ◷) · 글자 판(# > - X ! * ^).
// 설정 ui.graph_glyphs = "ascii" 일 때만 글자 판(settings.js uiSettings → graphGlyphs · index.js 가 읽을 때마다 setGraphGlyphs).
// 글자 판의 루프 기호 = 빈 글자 — 그 줄은 «루프» · «타 프로젝트» 낱말로 시작한다. «서로 기다림» 앞 ↕ 도 글자 판에서는 뺀다
// (계획의 키 여덟 밖 · 그림 3-child 회신 ② 걸림 줄에서만 씀 — 글자 판 «basic 기호 0» 을 지키려고).
const SETS = {
  basic: { done: '◆', doing: '◐', waiting: '◇', blocked: '■', owner: '◉', goal: '★', warn: '▲', loop: '◷', both: '↕' },
  ascii: { done: '#', doing: '>', waiting: '-', blocked: 'X', owner: '!', goal: '*', warn: '^', loop: '', both: '' },
}

let cur = SETS.basic

// name = 'basic' | 'ascii' · 그 밖 = basic
export function setGraphGlyphs(name) {
  cur = name === 'ascii' ? SETS.ascii : SETS.basic
}

// key = done doing waiting blocked owner goal warn loop (+ both) · 모르는 키 = 빈 글자
export function G(key) {
  return Object.prototype.hasOwnProperty.call(cur, key) ? cur[key] : ''
}

export const graphGlyphsName = () => (cur === SETS.ascii ? 'ascii' : 'basic')
