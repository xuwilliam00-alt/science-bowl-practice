// Figures taken from saved games, shared by Progress and History.
import type { GameRec, QRec } from './types'

export interface GamePoint {
  id: string
  ts: number
  label: string
  mode: GameRec['mode']
  /** net toss-up points (4 per correct, −4 per neg) and toss-ups heard; heard is 0 when the record cannot tell */
  net: number
  heard: number
  p6: number | null
  accuracy: number | null
  negRate: number | null
  buzz: number | null
}
export interface SubLine {
  sub: string
  asked: number
  buzzes: number
  ok: number
  negs: number
  net: number
  heard: number
  p6: number | null
  accuracy: number | null
  negRate: number | null
}

export const didBuzz = (q: QRec) => !q.noBuzz && !q.botWon && !q.idk
const div = (a: number, b: number) => (b ? a / b : null)
const netOf = (q: QRec) => (q.ok ? 4 : q.neg ? -4 : 0)
/** Online games keep only the questions you acted on, so their toss-ups heard come from the room's own count. */
export const complete = (g: GameRec) => g.mode !== 'room'

export function gamePoint(g: GameRec): GamePoint {
  const b = g.qs.filter(didBuzz)
  const heard = g.me ? g.me.heard : complete(g) ? g.qs.length : 0
  const net = g.me ? g.me.net : complete(g) ? g.qs.reduce((a, q) => a + netOf(q), 0) : 0
  return {
    id: g.id,
    ts: g.ts,
    label: g.label,
    mode: g.mode,
    net,
    heard,
    p6: heard ? (net / heard) * 6 : null,
    accuracy: div(b.filter(q => q.ok).length, b.length),
    negRate: heard ? div(b.filter(q => q.neg).length, Math.max(heard, b.length)) : null,
    buzz: div(
      b.reduce((a, q) => a + q.frac, 0),
      b.length
    ),
  }
}
/** Oldest first. Placement tests are left out: they are not games. */
export const gamePoints = (games: GameRec[]) =>
  games
    .filter(g => g.mode !== 'place' && !g.watched)
    .map(gamePoint)
    .sort((a, b) => a.ts - b.ts)

/** Net points per 6 toss-ups over a set of games, using only games that know how many were heard. */
export function p6Of(points: GamePoint[]) {
  const l = points.filter(p => p.heard)
  return div(
    l.reduce((a, p) => a + p.net, 0) * 6,
    l.reduce((a, p) => a + p.heard, 0)
  )
}

export function subjectLines(games: GameRec[]): SubLine[] {
  const by = new Map<string, SubLine>()
  const get = (sub: string) => {
    let s = by.get(sub)
    if (!s)
      by.set(
        sub,
        (s = { sub, asked: 0, buzzes: 0, ok: 0, negs: 0, net: 0, heard: 0, p6: null, accuracy: null, negRate: null })
      )
    return s
  }
  for (const g of games) {
    if (g.mode === 'place' || g.watched) continue
    for (const q of g.qs) {
      const s = get(q.sub)
      s.asked++
      if (didBuzz(q)) {
        s.buzzes++
        if (q.ok) s.ok++
        if (q.neg) s.negs++
      }
      if (complete(g) && !g.me) {
        s.heard++
        s.net += netOf(q)
      }
    }
    for (const [sub, [net, heard]] of Object.entries(g.me?.sub || {})) {
      const s = get(sub)
      s.net += net
      s.heard += heard
    }
  }
  return [...by.values()]
    .map(s => ({
      ...s,
      p6: s.heard ? (s.net / s.heard) * 6 : null,
      accuracy: div(s.ok, s.buzzes),
      negRate: div(s.negs, Math.max(s.heard, s.buzzes)),
    }))
    .sort((a, b) => b.asked - a.asked)
}

/** Each subject's rating after every rated question, oldest first. */
export function ratingLines(games: GameRec[]) {
  const by = new Map<string, { ts: number; v: number }[]>()
  for (const g of [...games].sort((a, b) => a.ts - b.ts)) {
    if (g.watched) continue
    for (const q of g.qs) {
      const v = q.bonus?.rated && q.bonus.e1 !== undefined ? q.bonus.e1 : q.rated ? q.e1 : null
      if (v === null) continue
      const l = by.get(q.sub) || []
      l.push({ ts: g.ts, v })
      by.set(q.sub, l)
    }
  }
  return [...by].filter(([, l]) => l.length > 1).sort((a, b) => b[1].length - a[1].length)
}
