// Password change, moderator reset and the daily AI allowance on the real Accounts code. Run: npx tsx tests/password.test.ts
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Accounts } from '../worker/accounts'

const db = new DatabaseSync(':memory:')
const sql = { exec(q: string, ...b: any[]) { const st = db.prepare(q); const rows = /^\s*select/i.test(q) ? st.all(...b) : (st.run(...b), []); return { toArray: () => rows } } }
const env: any = { MOD_USERS: 'boss', AI_DAILY_LIMIT: '2' }
const A = new Accounts({ storage: { sql }, getWebSockets: () => [] }, env)
const call = (path: string, b: any = {}, tok = '') => A.route(path, b, tok ? 'Bearer ' + tok : '')
const user = async (u: string) => (await call('register', { username: u, password: 'password123' })).token
const [boss, ann, mia] = [await user('boss'), await user('ann'), await user('mia')]

await assert.rejects(call('password', { old: 'wrong-one', next: 'newpassword1' }, ann))
await assert.rejects(call('password', { old: 'password123', next: 'short' }, ann))
const fresh = (await call('password', { old: 'password123', next: 'newpassword1' }, ann)).token
await assert.rejects(call('password', { old: 'newpassword1', next: 'x'.repeat(9) }, ann), 'the old session is gone')
await call('login', { username: 'ann', password: 'newpassword1' })
await assert.rejects(call('mod/account/password', { user: 'boss' }, fresh), 'players cannot reset anyone')
const temp = (await call('mod/account/password', { user: 'ann' }, boss)).password
assert.match(temp, /^[a-z0-9]{12}$/)
await assert.rejects(call('login', { username: 'ann', password: 'newpassword1' }))
await call('login', { username: 'ann', password: temp })
await assert.rejects(call('mod/account/password', { user: 'boss' }, boss), 'not your own')
await call('mod/account/mod', {}, boss).catch(() => {})
A.run("UPDATE users SET mod = 1 WHERE name = 'mia'")
await assert.rejects(call('mod/account/password', { user: 'boss' }, mia), 'a promoted moderator cannot reset an owner')

const allow = (auth = '', ip = '1.1.1.1') => call('internal/ai-allow', { auth: auth ? 'Bearer ' + auth : '', ip })
assert.equal((await allow()).ok, true); assert.equal((await allow()).ok, true)
assert.equal((await allow()).status, 429, 'third request of the day')
assert.equal((await allow('', '2.2.2.2')).ok, true, 'another address has its own count')
for (let i = 0; i < 5; i++) assert.equal((await allow(boss)).ok, true, 'moderators are not counted')
env.AI_REQUIRE_ACCOUNT = '1'
assert.equal((await allow('', '3.3.3.3')).status, 403)
env.AI_DAILY_LIMIT = '0'
assert.equal((await allow(mia)).ok, true)
console.log('password and allowance tests passed')
