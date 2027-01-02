// Performance rating: what a player's rating would be if this match were all that was known about them. It judges answers
// the way the rating does (same curve, same allowance for guessing on multiple choice, same credit for speed, a bonus
// shared by everyone on the floor), with only a light pull towards 5 so that it follows what happened.
import { expected } from '../worker/rating'

export interface PAns {
  d: number
  /** 1 right, 0 wrong. */
  s: number
  w?: number
  mc?: boolean
}
/** The difficulty an answer counts at: a right toss-up is worth a little more the sooner it came, as in the rating. */
export const answerD = (d: number, ok: boolean, intr?: boolean, early?: number, wf?: number): number => {
  if (!ok || (typeof early !== 'number' && typeof wf !== 'number')) return d
  const speed = intr ? 0.55 + 0.45 * (1 - Math.min(1, Math.max(0, early ?? 1))) : 0.4 * (1 - (wf || 0))
  return Math.min(10, Math.max(0, d + 0.36 * speed))
}
/** The same strength of prior as a brand-new player's rating. */
const PRIOR = 0.11 * 1.5
/** `from` and `weight` set the pull: a new player's by default, or towards a player's overall rating for a lineup. */
export function perfRating(rs: PAns[], from = 5, weight = PRIOR): number | null {
  if (!rs.length) return null
  const score = (r: number) =>
    rs.reduce(
      (t, a) => {
        const e = expected(r, a.d),
          p = Math.min(0.999, Math.max(0.001, a.mc ? 0.25 + 0.75 * e : e))
        return t + (a.w ?? 1) * (a.s * Math.log(p) + (1 - a.s) * Math.log(1 - p))
      },
      -0.5 * weight * (r - from) ** 2
    )
  let best = from,
    top = -Infinity
  const scan = (from: number, to: number, step: number) => {
    for (let r = Math.max(0, from); r <= Math.min(10, to) + 1e-9; r += step) {
      const v = score(r)
      if (v > top) ((top = v), (best = r))
    }
  }
  scan(0, 10, 0.05)
  scan(best - 0.05, best + 0.05, 0.001)
  return +Math.min(10, best).toFixed(3)
}
