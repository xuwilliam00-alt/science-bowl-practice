/** Scoring pace for the online scoreboard. Points are a player's NET toss-up points (+4 a correct toss-up, -4 a neg). */
/** Below this many toss-ups a pace is mostly luck, so the scoreboard shows a dash instead (until the game is over). */
export const PACE_MIN = 3
/** Average net points per 6 toss-ups the player was in for; null while there is too little to go on. */
export const p6 = (pts: number, heard: number, over = false): number | null =>
  heard >= (over ? 1 : PACE_MIN) ? (pts / heard) * 6 : null
/** How much of the pace still to come is taken from momentum (recent form); the rest is the whole-game P6. */
export const PROJ_MOM = 0.4
/** Net points the player is on course to finish the game with. `left` = toss-ups still expected; at the end it is 0, so
 *  this is the actual total. `mom` is their momentum, on the P6 scale. */
export const proj = (
  pts: number,
  heard: number,
  left: number,
  over = false,
  mom: number | null = null
): number | null => {
  if (over) return pts
  if (heard < PACE_MIN) return null
  const whole = (pts / heard) * 6
  return pts + (((1 - PROJ_MOM) * whole + PROJ_MOM * (mom ?? whole)) / 6) * left
}
/** "−4", "12", "7.5": one decimal only when it says something. */
export const signed = (v: number | null): string =>
  v == null ? '—' : (Math.round(v * 10) / 10 || 0).toString().replace('-', '−')
/** P6 to the thousandth, everywhere it is shown. */
export const fmtP6 = (v: number | null | undefined): string =>
  v == null ? '—' : (Math.round(v * 1000) / 1000 || 0).toFixed(3).replace('-', '−')
/** Momentum: P6 as it stands right now. The last 6 toss-ups a player was in for are weighted 1 to 6, oldest to newest,
 *  and a neg counts half as much as it does in P6, so one bad interrupt doesn't wipe out a good run. The half a neg is
 *  worth on average is put back, which keeps the figure on P6's scale: a player performing as usual shows their P6. */
export const MOMENTUM_N = 6
const soft = (v: number) => (v < 0 ? v / 2 : v)
export const momentum = (pts: number[], over = false): number | null => {
  if (pts.length < (over ? 1 : PACE_MIN)) return null
  let top = 0,
    bottom = 0
  pts.slice(-MOMENTUM_N).forEach((v, i) => {
    top += (i + 1) * soft(v)
    bottom += i + 1
  })
  const usual = pts.reduce((a, v) => a + v - soft(v), 0) / pts.length
  return (top / bottom + usual) * 6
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
