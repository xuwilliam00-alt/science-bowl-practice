// Calibration and measures on the real Accounts code. Run: npx tsx tests/stats.test.ts
import { DatabaseSync } from 'node:sqlite'
import { Accounts } from '../worker/accounts'
import { fitDifficulty } from '../worker/stats'

let fails = 0
const check = (name: string, ok: unknown, got?: unknown) => {
  if (!ok) {
    fails++
    console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got))
  }
}
const db = new DatabaseSync(':memory:')
const sql = {
  exec(q: string, ...b: any[]) {
    const st = db.prepare(q)
    const rows = /^\s*select/i.test(q) ? st.all(...b) : (st.run(...b), [])
    return { toArray: () => rows }
  },
}
const A = new Accounts({ storage: { sql }, getWebSockets: () => [] }, { MOD_USERS: 'boss' })
const call = (path: string, b: any = {}, tok = '') => A.route(path, b, tok ? 'Bearer ' + tok : '')
async function main() {
  check('all misses by strong players raise it', fitDifficulty(4, Array(12).fill([7, 0, 0])) > 6)
  check('all right by weak players lowers it', fitDifficulty(6, Array(12).fill([3, 1, 0])) < 4)
  check('one answer barely moves it', Math.abs(fitDifficulty(5, [[5, 1, 0]]) - 5) < 0.6)
  const boss = (await call('register', { username: 'boss', password: 'password123' })).token
  for (let i = 0; i < 10; i++) {
    const t = (await call('register', { username: 'plr' + i, password: 'password123' })).token
    await call(
      'stat',
      {
        answers: [
          { k: 'q1', d: 3, r: 7, s: 0 },
          { k: 'q1', d: 3, r: 7, s: 0 },
        ],
        metrics: [{ m: 'session' }, { m: 'review', v: 1 }],
      },
      t
    )
  }
  await call('stat', {
    answers: [{ k: 'q2', d: 3, r: 7, s: 0 }],
    metrics: [{ m: 'visit' }, { m: 'bogus' }, { m: '__proto__' }, { m: 'lag', v: 1e9 }],
  })
  const r = await call('mod/stats', {}, boss)
  check('one answer per person', r.changes.length === 1 && r.changes[0].n === 10 && r.changes[0].d > 5, r.changes)
  check('signed-out answers are ignored', !r.changes.some((c: any) => c.k === 'q2'))
  check(
    'counts',
    r.metrics.visit.n === 1 && r.metrics.review.n === 10 && r.metrics.lag.total === 60 && !r.metrics.bogus,
    r.metrics
  )
  check('weekly players', r.weeks[0].players === 10 && r.weeks[0].sessions === 10, r.weeks)
  let refused = false
  try {
    await call('mod/stats', {}, '')
  } catch {
    refused = true
  }
  check('moderators only', refused)
  console.log(fails ? fails + ' failed' : 'stats: all passed')
  process.exit(fails ? 1 : 0)
}
main()
