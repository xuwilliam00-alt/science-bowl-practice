// Streaks, weekly targets and milestones. Run: npx tsx tests/goals.test.ts
import assert from 'node:assert/strict'
import { milestones, noteDay, streak, week } from '../src/goals'
import { newProfile } from '../src/types'

const at = (d: number) => new Date(2026, 11, d, 15) // 28 December 2026 is a Monday
const P = newProfile(),
  play = (d: number, n: number, right: number) => {
    for (let i = 0; i < n; i++) {
      noteDay(P, i < right, at(d))
      P.st.tu++
    }
  }
play(21, 10, 5)
play(22, 10, 5)
play(23, 4, 2)
assert.equal(streak(P, at(23)).days, 2, 'four toss-ups do not make a day')
assert.equal(streak(P, at(23)).left, 1)
play(23, 1, 1)
assert.equal(streak(P, at(23)).days, 3)
assert.equal(streak(P, at(24)).days, 3, 'still alive the next morning')
assert.equal(streak(P, at(25)).days, 0, 'gone after a missed day')
assert.equal(P.bestStreak, 3)
play(28, 30, 20)
const w = week(P, 60, at(29))
assert.equal(w.n, 30)
assert.equal(w.last.n, 25)
assert.equal(w.accGoal, Math.round(w.last.acc) + 3)
assert.ok(w.accMet)
assert.equal(week(P, 60, at(21)).accGoal, null, 'no accuracy target without a previous week')
const [count, run] = milestones(P)
assert.equal(count.next!.need, 100)
assert.ok(count.reached.includes('50 toss-ups answered'))
assert.ok(run.reached.includes('3-day streak'))
console.log('goals tests passed')
