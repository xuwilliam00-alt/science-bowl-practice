/** Scoring pace for the online scoreboard. Points are a player's NET toss-up points (+4 a correct toss-up, -4 a neg). */
/** Below this many toss-ups a pace is mostly luck, so the scoreboard shows a dash instead (until the game is over). */
export const PACE_MIN = 3
/** Average net points per 6 toss-ups the player was in for; null while there is too little to go on. */
export const p6 = (pts: number, heard: number, over = false): number | null =>
  heard >= (over ? 1 : PACE_MIN) ? (pts / heard) * 6 : null
/** Net points the player is on course to finish the game with. `left` = toss-ups still expected; at the end it is 0, so this is the actual total. */
export const proj = (pts: number, heard: number, left: number, over = false): number | null =>
  over ? pts : heard >= PACE_MIN ? pts + (pts / heard) * left : null
/** "−4", "12", "7.5": one decimal only when it says something. */
export const signed = (v: number | null): string =>
  v == null ? '—' : (Math.round(v * 10) / 10 || 0).toString().replace('-', '−')
/** P6 to the thousandth, everywhere it is shown. */
export const fmtP6 = (v: number | null | undefined): string =>
  v == null ? '—' : (Math.round(v * 1000) / 1000 || 0).toFixed(3).replace('-', '−')
/** Momentum: P6 over the last 6 toss-ups a player was in for, weighted heavily towards the newest: each one counts
 *  twice as much as the one before it, so the latest toss-up is about half of the figure. */
export const MOMENTUM_N = 6
export const momentum = (pts: number[], over = false): number | null => {
  const last = pts.slice(-MOMENTUM_N)
  if (last.length < (over ? 1 : PACE_MIN)) return null
  let top = 0,
    bottom = 0
  last.forEach((v, i) => {
    const w = 2 ** i
    top += w * v
    bottom += w
  })
  return (top / bottom) * 6
}
/** Which way momentum points against the player's whole-game P6, compared at the thousandth that is shown. */
export const trend = (mom: number | null, p6v: number | null): 'up' | 'down' | null => {
  if (mom == null || p6v == null) return null
  const d = Math.round(mom * 1000) - Math.round(p6v * 1000)
  return d > 0 ? 'up' : d < 0 ? 'down' : null
}
/** A player's net toss-up points on each question of the log they were in for, oldest first. Voided questions are left out. */
export function playerRuns(
  log: {
    in?: string[]
    void?: boolean
    ev: { kind: string; pid?: string; ok?: boolean; neg?: boolean; ch?: string }[]
  }[],
  id: string
): number[] {
  return log
    .filter(e => !e.void && e.in?.includes(id))
    .map(e =>
      e.ev
        .filter(x => x.kind === 'tu' && x.pid === id && x.ch !== 'voided')
        .reduce((a, x) => a + (x.ok ? 4 : x.neg ? -4 : 0), 0)
    )
}
