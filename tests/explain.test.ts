// Shared explanations on the real Accounts code. Run: npx tsx tests/explain.test.ts
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Accounts } from '../worker/accounts'

const db = new DatabaseSync(':memory:')
const sql = {
  exec(q: string, ...b: any[]) {
    const st = db.prepare(q)
    const rows = /^\s*select/i.test(q) ? st.all(...b) : (st.run(...b), [])
    return { toArray: () => rows }
  },
}
let verdict = true,
  checks = 0
;(globalThis as any).fetch = async () => {
  checks++
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ok: verdict }) }] } }] })
  )
}
const A = new Accounts({ storage: { sql }, getWebSockets: () => [] }, { MOD_USERS: 'boss', GEMINI_API_KEY: 'k' } as any)
const call = (path: string, b: any = {}, tok = '') => A.route(path, b, tok ? 'Bearer ' + tok : '')
const user = async (u: string) => (await call('register', { username: u, password: 'password123' })).token

const [boss, ann, bob, cat] = [await user('boss'), await user('ann'), await user('bob'), await user('cat')]
const q = { stem: 'What is 2+2?', ans: '4' },
  text = 'Add two and two. 1) Start at two. 2) Count up two more to reach four.'
await assert.rejects(call('ex/put', { ...q, text }), 'saving needs an account')
verdict = false
assert.equal((await call('ex/put', { ...q, text }, ann)).stored, false, 'a text that fails the check is not shared')
assert.equal((await call('ex/get', q)).text, '')
verdict = true
assert.equal((await call('ex/put', { ...q, text }, ann)).stored, true)
assert.equal((await call('ex/get', q)).text, text, 'readable without an account')
assert.equal((await call('ex/get', { ...q, ans: '5' })).text, '', 'a different answer key is a different entry')
const before = checks
assert.equal((await call('ex/put', { ...q, text: text + ' more' }, bob)).stored, false, 'the first text stays')
assert.equal(checks, before, 'and no second AI call is spent')
assert.equal((await call('ex/flag', q, bob)).hidden, false)
assert.equal((await call('ex/flag', q, bob)).hidden, false, 'one person counts once')
assert.equal((await call('ex/flag', q, cat)).hidden, true)
assert.equal((await call('ex/get', q)).text, '')
await assert.rejects(call('ex/mod', {}, ann), 'players cannot list flags')
const list = await call('ex/mod', {}, boss)
assert.equal(list.flagged.length, 1)
await call('ex/mod', { op: 'keep', k: list.flagged[0].k }, boss)
assert.equal((await call('ex/get', q)).text, text)
assert.equal((await call('ex/flag', q, bob)).hidden, false, 'a kept text is not hidden by players again')
assert.equal((await call('ex/flag', q, boss)).hidden, true)
console.log('explain tests passed')
