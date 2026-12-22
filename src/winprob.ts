/** Win probability for an online team game, like the graphs on sports broadcasts.
 *  It combines four things: how strong each team looks on paper (the players' overall ratings against the question difficulty),
 *  how the teams have actually played so far (toss-ups won, bonus conversion), the score, and how much of the game is left
 *  (clock, pace of play, point values: 4 for a toss-up, 10 for a bonus). */
export interface WPIn {
  rA: number; rB: number            // team ratings (0-10): weighted average of the seated players' overall ratings
  dm: number                        // middle of the difficulty range chosen in the question rules
  diff: number                      // score A - B
  done: number; a: number; b: number // questions finished, toss-ups won by A / by B
  bnA: [number, number]; bnB: [number, number] // bonuses [correct, tried]
  elapsed: number; total: number    // game seconds played / in the whole game
  spqPrior: number                  // expected seconds per question from the reading speed and timing rules
  over?: boolean
}
const sig = (x: number) => 1 / (1 + Math.exp(-x))
/** Standard normal CDF (Abramowitz-Stegun). */
export const phi = (z: number) => { const t = 1 / (1 + .2316419 * Math.abs(z)), d = .3989423 * Math.exp(-z * z / 2), p = d * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p }
/** Team strength from its players' ratings: the best players count most, because they win the buzzes. */
export const teamRating = (r: (number | null | undefined)[]): number => { const v = r.map(x => x ?? 5).sort((a, b) => b - a), w = [.34, .26, .2, .12, .08].slice(0, v.length), sw = w.reduce((a, b) => a + b, 0); return v.length ? v.reduce((a, x, i) => a + x * w[i], 0) / sw : 5 }
export function winProb(i: WPIn): { p: number; mu: number; sd: number; nRem: number } {
  if (i.over) return { p: i.diff > 0 ? 1 : i.diff < 0 ? 0 : .5, mu: 0, sd: 0, nRem: 0 }
  // prior (on-paper) chances per question: someone gets the toss-up, and who gets it
  const avg = (i.rA + i.rB) / 2, qAny = .35 + .55 * sig((avg - i.dm) / 1.4), sA = sig((i.rA - i.rB) / 2.6)
  let pa = qAny * sA, pb = qAny * (1 - sA)
  // what has actually happened counts more and more (a prior worth ~8 questions)
  const K = 8; pa = (i.a + K * pa) / (i.done + K); pb = (i.b + K * pb) / (i.done + K)
  const bc = (r: number) => .2 + .65 * sig((r - i.dm) / 1.5), K2 = 4
  const ca = (i.bnA[0] + K2 * bc(i.rA)) / (i.bnA[1] + K2), cb = (i.bnB[0] + K2 * bc(i.rB)) / (i.bnB[1] + K2)
  // one question: A wins it (+4, plus 10 with the bonus), B wins it (-4 / -14), or nobody does (0)
  const oc: [number, number][] = [[pa * ca, 14], [pa * (1 - ca), 4], [pb * cb, -14], [pb * (1 - cb), -4]]
  const mu = oc.reduce((s, [p, v]) => s + p * v, 0), v2 = oc.reduce((s, [p, v]) => s + p * v * v, 0) - mu * mu
  // how many questions are left: remaining time at the pace seen so far (blended with the expected pace early on)
  const spq = (i.spqPrior * 4 + i.elapsed) / (4 + i.done), left = Math.max(0, i.total - i.elapsed), nRem = left > 0 ? left / spq + .5 : 0
  // the true edge between the teams is itself uncertain (a few ratings, a few questions), so the spread also grows with the size of the expected edge
  const edgeSd = (.5 * Math.abs(mu) + .6) * nRem, sd = Math.sqrt(Math.max(.01, v2) * Math.max(nRem, .0001) + edgeSd * edgeSd), m = i.diff + nRem * mu
  // a tie is a coin flip; a lead has to be overcome by the other side's scoring
  const p = nRem <= 0 ? (i.diff > 0 ? 1 : i.diff < 0 ? 0 : .5) : phi(m / sd)
  return { p: Math.min(.999, Math.max(.001, p)), mu, sd, nRem }
}
