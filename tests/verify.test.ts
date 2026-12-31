import assert from 'node:assert/strict'
import { verify } from '../src/verify'

const q = (o: any) => ({ sub: 'math', topic: 't', d: 3, tu: 'Stem?', ans: 'x', ...o }) as any
const never = async (_s: string, _a: string[], typed: string) => typed === 'mitochondria' // stands in for the AI judge
const mc = q({ choices: { W: 'one', X: 'two', Y: 'three', Z: 'four' }, ans: 'X' })
const sa = q({ ans: 'mitochondrion', bn: 'Bonus?', ba: '12' })
const run = (answers: Record<string, string>, qs = [mc, sa]) => verify(qs, async () => answers, never)

let r = await run({ '0': 'X', '1': 'mitochondria', '1b': '12' })
assert.equal(r.length, 2)
assert.ok(r.every(x => x.checked))
r = await run({ '0': 'Y', '1': 'ribosome', '1b': '12' })
assert.equal(r.length, 0, 'a disputed key is dropped')
r = await run({ '0': 'X) two', '1': 'mitochondrion', '1b': '15' })
assert.equal(r.length, 2)
assert.equal(r[1].bn, undefined, 'only the disputed bonus is removed')
assert.equal(r[1].qtype, 'tu')
r = await run({})
assert.equal(r.length, 2)
assert.ok(
  r.every(x => !x.checked),
  'unanswered items are kept but not called checked'
)
r = await verify(
  [mc],
  async () => {
    throw new Error('offline')
  },
  never
)
assert.equal(r.length, 1)
assert.ok(!r[0].checked)
r = await run({ '0': 'none' }, [mc])
assert.equal(r.length, 0)
console.log('verify tests passed')
