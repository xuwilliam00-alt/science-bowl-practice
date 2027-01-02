// Momentum, points per 16 minutes, and how a packet queue limits win probability and projected score.
// Run: npx tsx tests/scoring.test.ts
import { momentum, trend } from '../src/pace'
import { matchMins, per16 } from '../src/teamstats'
import { winProb } from '../src/winprob'
import { cleanRules, packetRest } from '../src/rules'
import { claimsNeg, LINES, say1 } from '../worker/banter'

let fails = 0
const check = (name: string, ok: unknown, got?: unknown) => {
  if (!ok) {
    fails++
    console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got))
  }
}

check('with no negs, momentum looks only at the last six', momentum([4, 4, 4, 0, 0, 0, 0, 0, 0]) === 0)
const late = momentum([0, 0, 0, 0, 0, 4])!
check('the newest toss-up counts most, without taking over', late > 6 && late < 8, late)
check('newer counts more', momentum([4, 0, 0, 0, 0, 0])! < late)
check('one late neg is a dip, not a collapse', momentum([4, 0, 4, 0, 4, -4])! > 0)
check('a player performing as usual shows their P6', Math.abs(momentum([-4, -4, -4, -4, -4, -4])! + 24) < 1e-9)
check('too little to go on', momentum([4, 4]) === null)
check('trend', trend(2, 1) === 'up' && trend(1, 2) === 'down' && trend(1, 1.0001) === null && trend(null, 1) === null)

check('per 16 minutes', per16(50, 8) === 100 && per16(100, 24) === 66.7, per16(100, 24))
check('no time, no figure', per16(10, 0) === null)
check('recorded minutes are used', matchMins({ mins: 12.5, qs: [] }) === 12.5)
check('old match that reached the last period', matchMins({ np: 2, qs: [{ half: 1 }, { half: 2 }] }) === 16)
check('old match ended early', matchMins({ np: 2, qs: Array(12).fill({ half: 1 }) }) === 7)

const base = {
  rA: 6,
  rB: 6,
  dm: 5,
  diff: 20,
  done: 10,
  a: 5,
  b: 4,
  bnA: [3, 5] as [number, number],
  bnB: [2, 4] as [number, number],
  elapsed: 300,
  total: 960,
  spqPrior: 35,
}
const open = winProb(base),
  two = winProb({ ...base, left: 2 }),
  none = winProb({ ...base, left: 0 }),
  more = winProb({ ...base, left: 60 })
check('a short queue makes a lead safer', two.p > open.p && two.nRem === 2, [open.p, two.p])
check('nothing left in the queue: the leader has it', none.p > 0.99, none.p)
check('a long queue leaves the clock in charge', more.p === open.p && more.nRem === open.nRem)

const q = (pk: string, tu: string, d: number, bn?: string) => ({ pk, tu, d, dr: true, bn, sub: 'math' }) as any
const bank = [q('P1', 'a', 4, 'x'), q('P1', 'b', 6), q('P2', 'c', 8, 'y')]
const one = packetRest(cleanRules({ ino: true, pk: ['P1'] }), bank, new Set(['a']))!
check('what is left in one packet', one.left === 1 && one.d === 6 && one.bq === 0, one)
const both = packetRest(cleanRules({ ino: true, pk: ['P1', 'P2'] }), bank, new Set(['a']))!
check('adding a packet adds its questions', both.left === 2 && both.d === 7 && both.bq === 0.5, both)
check('not playing packets in order', packetRest(cleanRules({}), bank, new Set()) === null)

// bots only bring up a neg when there was one
for (const [kind, pool] of Object.entries(LINES))
  for (let i = 0; i < 200; i++) {
    const l = say1(pool, [], 'Sam', false)
    if (claimsNeg(l)) check('no neg talk about a player without one: ' + kind, false, l)
  }
check(
  'neg lines are still there for a player who did',
  LINES.mockNeg.some(claimsNeg) && claimsNeg('predicting a {n} neg')
)
check('plain lines are not caught', !claimsNeg('nice one {n}!') && !claimsNeg('negative numbers'))

if (fails) process.exit(1)
console.log('scoring: all passed')
