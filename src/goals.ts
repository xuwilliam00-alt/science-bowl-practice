// Reasons to come back: a day streak, a weekly target for effort and accuracy, and milestones.
// The record is one small count per calendar day (the player's own), kept in the profile so it follows the account.
import type { Profile } from './types'

export const DAY_MIN = 5 // toss-ups that make a day count towards the streak
export const WEEK_GOAL = 60 // toss-ups a week unless the player picks another number
const KEEP = 400
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const back = (from: Date, n: number) => new Date(from.getFullYear(), from.getMonth(), from.getDate() - n, 12) // midday, so a clock change can't skip a date

export function noteDay(P: Profile, ok: boolean, now = new Date()) {
  const days = (P.days ||= {}),
    d = (days[dayKey(now)] ||= { n: 0, ok: 0 })
  d.n++
  if (ok) d.ok++
  if (d.n === DAY_MIN) {
    // a day just counted: keep the longest run ever seen
    P.bestStreak = Math.max(P.bestStreak || 0, streak(P, now).days)
    const keys = Object.keys(days).sort()
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete days[k]
  }
}
/** Days in a row, counting today once it has enough; until then yesterday's run is still alive. */
export function streak(P: Profile, now = new Date()) {
  const counts = (i: number) => (P.days?.[dayKey(back(now, i))]?.n || 0) >= DAY_MIN
  const today = counts(0)
  let n = 0
  for (let i = today ? 0 : 1; counts(i); i++) n++
  return { days: n, today, left: today ? 0 : DAY_MIN - (P.days?.[dayKey(now)]?.n || 0) }
}
function weekOf(P: Profile, weeksAgo: number, now: Date) {
  const monday = ((now.getDay() + 6) % 7) + 7 * weeksAgo
  let n = 0,
    ok = 0
  for (let i = 0; i < 7; i++) {
    const d = P.days?.[dayKey(back(now, monday - i))]
    if (d) {
      n += d.n
      ok += d.ok
    }
  }
  return { n, ok, acc: n ? (ok / n) * 100 : 0 }
}
/** This week against its targets. The accuracy target is a little above last week's, once last week was big enough to mean something. */
export function week(P: Profile, goal = WEEK_GOAL, now = new Date()) {
  const cur = weekOf(P, 0, now),
    last = weekOf(P, 1, now)
  const accGoal = last.n >= 20 ? Math.min(90, Math.round(last.acc) + 3) : null
  return {
    n: cur.n,
    ok: cur.ok,
    acc: cur.acc,
    goal,
    accGoal,
    accMet: accGoal !== null && cur.n >= 20 && cur.acc >= accGoal,
    last,
  }
}
const STEPS = [
  {
    of: (P: Profile) => P.st.tu,
    at: [50, 100, 250, 500, 1000, 2500, 5000],
    name: (n: number) => `${n.toLocaleString()} toss-ups answered`,
  },
  { of: (P: Profile) => P.bestStreak || 0, at: [3, 7, 14, 30, 60, 100], name: (n: number) => `${n}-day streak` },
]
export const milestones = (P: Profile) =>
  STEPS.map(s => {
    const have = s.of(P),
      next = s.at.find(x => x > have)
    return {
      reached: s.at.filter(x => x <= have).map(s.name),
      next: next ? { name: s.name(next), have, need: next } : null,
    }
  })
