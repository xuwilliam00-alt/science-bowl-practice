// Team role finder. Run: npx tsx tests/roles.test.ts
import assert from 'node:assert/strict'
import { roles } from '../src/squadcov'

const m = (name: string, r: Record<string, number>) => ({
  name,
  r,
  n: Object.fromEntries(Object.keys(r).map(k => [k, 10])),
})
const subs = ['math', 'physics', 'biology', 'chemistry']
let out = roles(
  [
    m('ann', { math: 9, physics: 8.5, biology: 4, chemistry: 4 }),
    m('bob', { math: 8, physics: 3, biology: 7, chemistry: 6 }),
  ],
  subs
)
const by = (s: string) => out.find(x => x.sub === s)!
assert.deepEqual(
  subs.map(s => by(s).owner),
  ['ann', 'ann', 'bob', 'bob'],
  'two each, best total'
)
assert.equal(by('math').backup, 'bob')
out = roles([m('ann', { math: 9 }), m('bob', { physics: 5 })], subs)
assert.deepEqual(
  subs.map(s => by(s).owner),
  ['ann', 'bob', null, null]
)
assert.ok(roles([], subs).every(x => x.owner === null))
const big = Array.from({ length: 12 }, (_, i) =>
  m('p' + i, Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((s, j) => [s, ((i * 7 + j * 3) % 10) + 0.5])))
)
const t = Date.now()
const six = roles(big, ['a', 'b', 'c', 'd', 'e', 'f'])
assert.ok(Date.now() - t < 3000)
assert.equal(new Set(six.map(x => x.owner)).size, 6, 'one each when there are enough players')
console.log('roles tests passed')
