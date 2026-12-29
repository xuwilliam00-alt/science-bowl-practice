// Captain dashboard on the real Accounts code with an in-memory SQL store. Run: npx tsx tests/squad.test.ts
import { DatabaseSync } from 'node:sqlite'
import { Accounts } from '../worker/accounts'
import { coverage, weakTopics } from '../src/squadcov'

let fails = 0
const check = (name: string, ok: unknown, got?: unknown) => { if (!ok) { fails++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)) } }
const db = new DatabaseSync(':memory:')
const sql = { exec(q: string, ...b: any[]) { const st = db.prepare(q); const rows = /^\s*(select)/i.test(q) ? st.all(...b) : (st.run(...b), []); return { toArray: () => rows } } }
const A = new Accounts({ storage: { sql }, getWebSockets: () => [] }, { MOD_USERS: 'boss' })
const call = (path: string, b: any = {}, tok = '') => A.route(path, b, tok ? 'Bearer ' + tok : '')
const refused = async (p: Promise<any>) => { try { await p; return false } catch { return true } }

async function main() {
  const [boss, cap, kid, out] = await Promise.all(['boss', 'cap', 'kid', 'out'].map(async u => (await call('register', { username: u, password: 'password123' })).token))
  await call('profile/put', { profile: { r: { biology: 6.5 }, n: { biology: 12 }, t: { 'biology:cells': { a: 6, c: 1 } } } }, kid)
  check('signed-out people are refused', await refused(call('squad/get')))
  check('no team yet', (await call('squad/get', {}, cap)).squad === null)
  const t = (await call('squad/create', { name: 'Comets' }, cap)).squad
  check('captain gets a code', t.code?.length === 8 && t.captain === 'cap')
  check('wrong code', await refused(call('squad/join', { code: 'NOPE2345' }, kid)))
  const m = (await call('squad/join', { code: t.code.toLowerCase() }, kid)).squad
  check('member does not see the code', m.code === undefined)
  check('member does not see others’ figures', !m.members.find((x: any) => x.name === 'cap').r)
  check('one team at a time', await refused(call('squad/create', { name: 'Other' }, kid)))
  check('members cannot assign', await refused(call('squad/assign', { subs: ['biology'] }, kid)))
  check('outsiders cannot assign', await refused(call('squad/assign', { subs: ['biology'] }, out)))
  let v = (await call('squad/assign', { title: 'Bio', subs: ['biology', 'bogus'], n: 8, to: ['kid', 'out'] }, cap)).squad
  const set = v.sets[0]
  check('set is cleaned', set.subs.join() === 'biology' && set.to.join() === 'kid' && set.n === 8, set)
  check('captain sees the member’s ratings', v.members.find((x: any) => x.name === 'kid').r.biology === 6.5)
  await call('squad/done', { id: set.id, answered: 3, correct: 2 }, kid)
  await call('squad/done', { id: set.id, answered: 8, correct: 99 }, kid)
  await call('squad/done', { id: set.id, answered: 8, correct: 1 }, kid)
  check('outsider results are ignored', (await call('squad/done', { id: set.id, answered: 8, correct: 8 }, out)).ok === false)
  v = (await call('squad/get', {}, cap)).squad
  check('first full attempt stands, clamped', JSON.stringify(v.sets[0].done) === JSON.stringify([{ name: 'kid', answered: 8, correct: 8 }]), v.sets[0].done)
  const c = coverage(v.members, ['biology', 'physics'])
  check('coverage: one deep and gap', c[0].status === 'thin' && c[0].best?.name === 'kid' && c[1].status === 'gap', c)
  check('weak topics', weakTopics(v.members)[0]?.topic === 'cells')
  await call('mod/account/delete', { user: 'kid' }, boss)
  v = (await call('squad/get', {}, cap)).squad
  check('a deleted account leaves the team', v.members.length === 1 && v.sets[0].done.length === 0)
  check('captain cannot remove themself', await refused(call('squad/remove', { user: 'cap' }, cap)))
  await call('squad/leave', {}, cap)
  check('closing removes everything', (await call('squad/get', {}, cap)).squad === null && db.prepare('SELECT COUNT(*) c FROM squads_sets').get()!.c === 0)
  console.log(fails ? `squad: ${fails} failed` : 'squad: all passed'); process.exit(fails ? 1 : 0)
}
main()
