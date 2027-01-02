/** Win probability for an online team game, like the graphs on sports broadcasts.
 *  It combines four things: how strong each team looks on paper (the players' overall ratings against the question difficulty),
 *  how the teams have actually played so far (toss-ups won, bonus conversion), the score, and how much of the game is left
 *  (clock, pace of play, point values: 4 for a toss-up, 10 for a bonus). */
export interface WPIn {
  rA: number
  rB: number // team ratings (0-10): weighted average of the seated players' overall ratings
  dm: number // middle of the difficulty range chosen in the question rules
  diff: number // score A - B
  done: number
  a: number
  b: number // questions finished, toss-ups won by A / by B
  bnA: [number, number]
  bnB: [number, number] // bonuses [correct, tried]
  elapsed: number
  total: number // game seconds played / in the whole game
  spqPrior: number // expected seconds per question from the reading speed and timing rules
  over?: boolean
  /** Playing packets in order: toss-ups not yet started that the queue still holds, and the share of them with a bonus. */
  left?: number
  bonusShare?: number
  /** The question in play right now, which will be finished even if the clock has run out: an unanswered toss-up, or the bonus a team has earned. */
  pending?: { kind: 'tu' } | { kind: 'bn'; team: 'A' | 'B' }
}
type Outcome = [number, number]
/** Chance side A ends ahead (a tie counts half) after `n` more questions from a score difference, worked out exactly. */
function exact(start: Map<number, number>, oc: Outcome[], n: number): number {
  let dist = start
  const rest = Math.max(0, 1 - oc.reduce((a, [p]) => a + p, 0))
  for (let i = 0; i < n; i++) {
    const next = new Map<number, number>(),
      put = (k: number, v: number) => next.set(k, (next.get(k) || 0) + v)
    for (const [d, q] of dist) {
      put(d, q * rest)
      for (const [p, v] of oc) put(d + v, q * p)
    }
    dist = next
  }
  let w = 0
  for (const [d, q] of dist) w += d > 0 ? q : d === 0 ? q / 2 : 0
  return w
}
const sig = (x: number) => 1 / (1 + Math.exp(-x))
/** Standard normal CDF (Abramowitz-Stegun). */
export const phi = (z: number) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)),
    d = 0.3989423 * Math.exp((-z * z) / 2),
    p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return z > 0 ? 1 - p : p
}
/** Team strength from its players' ratings: the best players count most, because they win the buzzes. */
export const teamRating = (r: (number | null | undefined)[]): number => {
  const v = r.map(x => x ?? 5).sort((a, b) => b - a),
    w = [0.34, 0.26, 0.2, 0.12, 0.08].slice(0, v.length),
    sw = w.reduce((a, b) => a + b, 0)
  return v.length ? v.reduce((a, x, i) => a + x * w[i], 0) / sw : 5
}
export function winProb(i: WPIn): { p: number; mu: number; sd: number; nRem: number } {
  if (i.over) return { p: i.diff > 0 ? 1 : i.diff < 0 ? 0 : 0.5, mu: 0, sd: 0, nRem: 0 }
  // prior (on-paper) chances per question: someone gets the toss-up, and who gets it
  const avg = (i.rA + i.rB) / 2,
    qAny = 0.35 + 0.55 * sig((avg - i.dm) / 1.4),
    sA = sig((i.rA - i.rB) / 2.6)
  let pa = qAny * sA,
    pb = qAny * (1 - sA)
  const pa0 = pa,
    pb0 = pb
  // what has actually happened counts more and more (a prior worth ~24 questions, so one early question can't swing the whole projection)
  const K = 24
  pa = (i.a + K * pa) / (i.done + K)
  pb = (i.b + K * pb) / (i.done + K)
  const bc = (r: number) => 0.2 + 0.65 * sig((r - i.dm) / 1.5),
    K2 = 10
  const ca = (i.bnA[0] + K2 * bc(i.rA)) / (i.bnA[1] + K2),
    cb = (i.bnB[0] + K2 * bc(i.rB)) / (i.bnB[1] + K2),
    bq = i.bonusShare ?? 1 // a packet toss-up without a bonus is only worth its own points
  // one question: A wins it (+4, plus 10 with the bonus), B wins it, or nobody does. Some are won after the other side negs, which is worth 4 more.
  const NEG = 0.12
  const side = (p: number, c: number, sg: number): Outcome[] => [
    [p * (1 - NEG) * c, 14 * sg],
    [p * (1 - NEG) * (1 - c), 4 * sg],
    [p * NEG * c, 18 * sg],
    [p * NEG * (1 - c), 8 * sg],
  ]
  const oc: Outcome[] = [...side(pa, ca * bq, 1), ...side(pb, cb * bq, -1)]
  const mu = oc.reduce((s, [p, v]) => s + p * v, 0),
    v2 = oc.reduce((s, [p, v]) => s + p * v * v, 0) - mu * mu
  // Questions still to START: any question begun before time runs out is played to the end, bonus included.
  const spq = (i.spqPrior * 4 + i.elapsed) / (4 + i.done),
    left = Math.max(0, i.total - i.elapsed),
    byClock = left > 0 ? left / spq + (i.pending ? 0 : 0.5) : 0,
    nRem = i.left == null ? byClock : Math.min(byClock, i.left)
  // where the score could be once the question in play is finished
  let now = new Map<number, number>([[i.diff, 1]])
  if (i.pending?.kind === 'bn') {
    const c = i.pending.team === 'A' ? ca : cb,
      sg = i.pending.team === 'A' ? 1 : -1
    now = new Map([
      [i.diff + 10 * sg, c],
      [i.diff, 1 - c],
    ])
  }
  if (i.pending?.kind === 'tu') {
    now = new Map()
    const rest = Math.max(0, 1 - oc.reduce((a, [p]) => a + p, 0))
    now.set(i.diff, rest)
    for (const [p, v] of oc) now.set(i.diff + v, (now.get(i.diff + v) || 0) + p)
  }
  const mNow = [...now].reduce((a, [d, q]) => a + d * q, 0),
    vNow = [...now].reduce((a, [d, q]) => a + (d - mNow) ** 2 * q, 0)
  // the true edge between the teams is itself uncertain (a few ratings, a few questions), so the spread also grows with the size of the expected edge
  const edgeSd = (0.5 * Math.abs(mu) + 0.6) * nRem,
    sd = Math.sqrt(Math.max(0.01, v2) * Math.max(nRem, 0.0001) + vNow + edgeSd * edgeSd)
  // projecting the form seen so far over everything left is only trusted as far as there is form to go on
  const mu0 = pa0 * (4 + 10 * bq * bc(i.rA)) - pb0 * (4 + 10 * bq * bc(i.rB)),
    m = mNow + nRem * (mu0 + ((mu - mu0) * i.done) / (i.done + 15))
  // Near the end the score moves in big steps (4, 10, 14), so the chances are counted exactly; early on a smooth curve is used, with a blend between.
  const lo = Math.floor(nRem),
    frac = nRem - lo
  const counted = () => (1 - frac) * exact(now, oc, lo) + (frac ? frac * exact(now, oc, lo + 1) : 0)
  const smooth = () => phi(m / Math.max(0.01, sd)),
    blend = Math.min(1, Math.max(0, (nRem - 5) / 5))
  const p = blend >= 1 ? smooth() : blend <= 0 ? counted() : (1 - blend) * counted() + blend * smooth()
  return { p: Math.min(0.999, Math.max(0.001, p)), mu, sd, nRem }
}
