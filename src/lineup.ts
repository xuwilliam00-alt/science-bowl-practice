// Who should be on the floor, and who takes each subject, from what is known about each player plus this match so far.
// Used by the Performance tab (updates after every answer) and by bot captains choosing substitutions.
export const LSUBS = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
export interface LPlayer {
  id: string
  name: string
  /** Subject ratings (0-10) known before the match; `base` is used where a subject is missing. */
  sr?: Record<string, number>
  base?: number | null
}
export interface LLog {
  sub: string
  d?: number
  bd?: number
  void?: boolean
  ev: { kind: string; pid?: string; ok?: boolean; ch?: string | null; intr?: boolean; neg?: boolean }[]
}
const known = (r: number, d: number) => 1 / (1 + Math.exp(-(r - d) / 1.5))
/** One player's current level in a subject: the rating they came in with counts like three average questions, and every
 *  answer in this match moves it. A bonus is a team answer, so it counts for much less than a toss-up; a neg counts extra. */
export function form(p: LPlayer, sub: string, log: LLog[]): number {
  const prior = p.sr?.[sub] ?? p.base ?? 5
  const rs: { d: number; s: number; w: number }[] = [{ d: prior, s: 0.5, w: 3 }]
  for (const e of log) {
    if (e.void || e.sub !== sub) continue
    for (const x of e.ev) {
      if (x.pid !== p.id || x.ch === 'voided') continue
      const d = (x.kind === 'bn' ? e.bd : e.d) ?? 5
      rs.push({ d, s: x.ok ? 1 : 0, w: x.kind === 'bn' ? 0.25 : x.neg ? 1.5 : 1 })
    }
  }
  const got = rs.reduce((a, x) => a + x.s * x.w, 0)
  let lo = 0,
    hi = 10
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (rs.reduce((a, x) => a + known(mid, x.d) * x.w, 0) < got) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}
/** A group's strength: in each subject mostly its best player, helped by the second, with a little for depth (so that
 *  between two groups with the same stars, the one with the stronger others wins). */
export type Value = (p: LPlayer, sub: string, log: LLog[]) => number
export function groupStrength(four: LPlayer[], log: LLog[], of: Value = form, subs = LSUBS): number {
  return subs.reduce((total, sub) => {
    const v = four.map(p => of(p, sub, log)).sort((a, b) => b - a)
    const depth = v.reduce((a, x) => a + x, 0) / (v.length || 1)
    return total + 0.72 * (v[0] ?? 0) + 0.23 * (v[1] ?? v[0] ?? 0) + 0.05 * depth
  }, 0)
}
/** The best `n` to have on the floor and who takes each subject among them. */
export function bestLineup(players: LPlayer[], log: LLog[], n = 4, of: Value = form) {
  let four = players.slice(0, n),
    top = -1
  const pick = (from: number, chosen: LPlayer[]) => {
    if (chosen.length === Math.min(n, players.length)) {
      const s = groupStrength(chosen, log, of)
      if (s > top) ((top = s), (four = chosen))
      return
    }
    for (let i = from; i < players.length; i++) pick(i + 1, [...chosen, players[i]])
  }
  pick(0, [])
  const owners = LSUBS.map(sub => {
    const best = four.map(p => ({ p, v: of(p, sub, log) })).sort((a, b) => b.v - a.v)[0]
    return { sub, id: best?.p.id, name: best?.p.name, v: best?.v ?? 0 }
  })
  return { four, owners, sits: players.filter(p => !four.includes(p)) }
}

/** Subjects with enough to go on: at least `min` questions of it that someone on the team answered. */
export function readySubjects(ids: Set<string>, log: LLog[], min = 2): string[] {
  return LSUBS.filter(
    sub =>
      log.filter(e => !e.void && e.sub === sub && e.ev.some(x => x.pid && ids.has(x.pid) && x.ch !== 'voided'))
        .length >= min
  )
}
/** The first and second choice for a subject among those on the floor; a level figure goes to the higher overall rating. */
export function topTwo(four: LPlayer[], sub: string, log: LLog[], of: Value) {
  return four
    .map(p => ({ id: p.id, v: of(p, sub, log), base: p.base ?? 5 }))
    .sort((a, b) => b.v - a.v || b.base - a.base)
    .slice(0, 2)
    .map(x => x.id)
}
