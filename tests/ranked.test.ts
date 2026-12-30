// Ranked play on the real Accounts code with an in-memory SQL store. Run: npx tsx tests/ranked.test.ts
import { DatabaseSync } from 'node:sqlite'
import { build } from 'esbuild'
import { Accounts } from '../worker/accounts'
import { answer, newHist } from '../worker/rating'
import { readText, readTimes } from '../src/read'

let fails = 0
const check = (name: string, ok: unknown) => { if (!ok) { fails++; console.log('FAIL', name) } }
const db = new DatabaseSync(':memory:')
const sql = { exec(q: string, ...b: any[]) { const st = db.prepare(q); const rows = /^\s*(select)/i.test(q) ? st.all(...b) : (st.run(...b), []); return { toArray: () => rows } } }
const A = new Accounts({ storage: { sql }, getWebSockets: () => [] }, { MOD_USERS: 'boss' })
let clock = Date.UTC(2026, 11, 1); Date.now = () => clock
const call = (path: string, b: any = {}, tok = '') => A.route(path, b, tok ? 'Bearer ' + tok : '')
const fails_ = async (p: Promise<any>) => { try { await p; return false } catch { return true } }

async function main() {
  const boss = (await call('register', { username: 'boss', password: 'password123' })).token
  const kid = (await call('register', { username: 'kid', password: 'password123' })).token
  const SUBS = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
  const qs = SUBS.flatMap(sub => Array.from({ length: 30 }, (_, i) => ({ sub, d: 2 + (i % 7), tu: `What is the ${sub} number ${i} in this long ranked toss up question?`, ans: `answer${sub}${i}` })))
  check('players cannot load questions', await fails_(call('ranked/load', { qs }, kid)))
  check('guests cannot play', await fails_(call('ranked/status')))
  check('no set without a pool', await fails_(call('ranked/start', {}, kid)))
  check('loaded', (await call('ranked/load', { qs }, boss)).added === 180)
  check('no duplicates', (await call('ranked/load', { qs }, boss)).added === 0)

  const s = await call('ranked/start', {}, kid)
  check('12 questions', s.now.of === 12)
  check('nothing but the position is sent', !JSON.stringify(s).includes('answer'))
  check('restart resumes', (await call('ranked/start', {}, kid)).now.i === 0)
  const answerFor = (text: string) => { const [, sub, i] = /the (\S+) number (\d+)/.exec(text)!; return `answer${sub}${i}` }
  const hear = async () => { let words: string[] = [], times: number[] = [], done = false; while (!done) { clock += 700; const r = await call('ranked/words', { have: words.length }, kid); words.push(...r.words); times.push(...r.times); done = r.done } return words.join(' ') }

  // 1: correct early buzz
  const r0 = await call('ranked/read', {}, kid)
  check('only the start is released', r0.words.length > 0 && !r0.done && !r0.words.join(' ').includes('question?'))
  check('a claimed future time gives nothing', (await call('ranked/words', { have: r0.words.length }, kid)).words.length === 0)
  check('cannot answer before buzzing', await fails_(call('ranked/answer', { typed: 'x' }, kid)))
  clock += 2500; const seen = (await call('ranked/words', { have: 0 }, kid)).words.join(' ')
  await call('ranked/buzz', { at: 2500 }, kid)
  check('cannot buzz twice', await fails_(call('ranked/buzz', {}, kid)))
  check('no words after a buzz', (await call('ranked/words', { have: 0 }, kid)).words.length === 0)
  const a0 = await call('ranked/answer', { typed: answerFor(seen) }, kid)
  const stored = () => JSON.parse(A.one("SELECT data FROM rplay WHERE name = 'kid'").data).m.res
  check('right answer scores 4 and raises the rating', a0.result.ok && a0.result.pts === 4 && stored()[0].after > stored()[0].before)
  check('rating changes are hidden until the set ends', a0.result.after === undefined && a0.you === null && a0.now.track.length === 12 && a0.now.track[0].pts === 4)
  check('one question only scored once', await fails_(call('ranked/answer', { typed: 'x' }, kid)))

  // 2: wrong interrupt
  await call('ranked/read', {}, kid); await call('ranked/buzz', {}, kid)
  const a1 = await call('ranked/answer', { typed: 'nonsense' }, kid)
  check('wrong interrupt is -4', !a1.result.ok && a1.result.pts === -4 && stored()[1].after < stored()[1].before)

  // 3: right answer, but too late
  await call('ranked/read', {}, kid); const t2 = await hear(); await call('ranked/buzz', {}, kid); clock += 60000
  const a2 = await call('ranked/answer', { typed: answerFor(t2) }, kid)
  check('a late answer is a miss', a2.late && !a2.result.ok)

  // 4: leaving a question counts as a miss
  await call('ranked/read', {}, kid)
  const sk = await call('ranked/read', {}, kid)
  check('reload cannot skip', sk.skipped && sk.now.i === 4)

  // 5: a claimed early buzz is only believed within the network allowance
  await call('ranked/read', {}, kid); await hear(); await call('ranked/buzz', { at: 0 }, kid)
  const m = JSON.parse(A.one("SELECT data FROM rplay WHERE name = 'kid'").data).m
  check('buzz time cannot be faked', m.sp < .5)
  await call('ranked/answer', { typed: 'nope' }, kid)

  let last: any
  for (let i = 5; i < 12; i++) { await call('ranked/read', {}, kid); await hear(); last = await call('ranked/pass', {}, kid) }
  check('set closes', last.now === null && last.set.of === 12 && last.review.length === 12 && last.you.season.sets === 1)
  check('unplaced until three sets', last.you.division === 'Unplaced')
  check('the review has every question, answer and buzz point', last.review[0].question && last.review[0].answer && last.review[0].at > 0 && last.review[11].at === null)
  check('the set keeps each subject change', Object.keys(last.you.sets[0].ch).length === 6 && last.you.sets[0].qs.length === 12)
  check('ratings have 3 decimals at most', Object.values(last.you.r).every((v: any) => +v.toFixed(3) === v))

  // leaderboard is opt-in and needs three sets
  for (let k = 0; k < 2; k++) { await call('ranked/start', {}, kid); for (let i = 0; i < 12; i++) { await call('ranked/read', {}, kid); await hear(); await call('ranked/pass', {}, kid) } }
  check('not listed without opting in', (await call('ranked/board', {}, boss)).rows.length === 0)
  await call('ranked/join', { board: true, cls: 'Room 12!' }, kid)
  check('listed after opting in', (await call('ranked/board', {}, boss)).rows[0]?.name === 'kid')
  check('ladder gives your place', (await call('ranked/board', {}, kid)).place === 1)
  check('team filter without a team', (await call('ranked/board', { team: true }, kid)).rows.length === 0)
  await call('teams/create', { name: 'Atoms' }, kid)
  check('team filter', (await call('ranked/board', { team: true }, kid)).rows.length === 1)
  check('class filter', (await call('ranked/board', { cls: 'room12' }, boss)).rows.length === 1 && (await call('ranked/board', { cls: 'other' }, boss)).rows.length === 0)
  clock += 120 * 864e5
  const st = await call('ranked/status', {}, await call('login', { username: 'kid', password: 'password123' }).then(x => x.token))
  check('a new season starts empty but keeps ratings', st.you.season.sets === 0 && st.you.ov != null)

  // an upheld report takes the answer back
  const kid2 = (await call('login', { username: 'kid', password: 'password123' })).token, boss2 = (await call('login', { username: 'boss', password: 'password123' })).token
  const before = (await call('ranked/status', {}, kid2)).you.n[a1.result.sub]
  await call('report', { report: { sub: a1.result.sub, rid: a1.result.id, key: a1.result.qk } }, kid2)
  await call('reports/uphold', { id: A.one('SELECT MAX(id) AS m FROM reports').m }, boss2)
  check('upheld report reverses the answer', (await call('ranked/status', {}, kid2)).you.n[a1.result.sub] === before - 1)

  // the server's rating fit is the practice one
  const out = await build({ stdin: { contents: "export { upd } from './src/engine'", resolveDir: '.', loader: 'ts' }, bundle: true, format: 'esm', write: false, platform: 'neutral', define: { 'import.meta.env': '{}' }, jsx: 'automatic', plugins: [{ name: 'no-react', setup(b) { b.onResolve({ filter: /^react/ }, a => ({ path: a.path, namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'module.exports = {}' })) } }] })
  const g = globalThis as any; g.addEventListener ||= () => {}
  const { upd } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
  const P: any = { r: { math: 5 }, n: { math: 0 }, t: {}, st: {} }, h = newHist()
  let same = true, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 320; i++) {
    const d = +(rnd() * 10).toFixed(1), ok = rnd() < .55, s = ok ? .55 + .45 * rnd() : 0, w = rnd() < .2 ? .4 : 1, mc = rnd() < .3
    upd(P, 'math', d, s, 0, { w, mc }); const r = answer(h, 'x' + i, d, s, { w, mc }); if (Math.abs(r - P.r.math) > 1e-9) { same = false; console.log('differs at', i, r, P.r.math); break }
  }
  check('server rating equals practice rating', same)
  // --- best-of-three against a friend ---
  const amy = (await call('register', { username: 'amy', password: 'password123' })).token, bo = (await call('register', { username: 'bo_b', password: 'password123' })).token
  check('friends only', await fails_(call('ranked/duel/create', { user: 'bo_b' }, amy)))
  await call('friends/request', { to: 'bo_b' }, amy); await call('friends/accept', { from: 'amy' }, bo)
  let dl = await call('ranked/duel/create', { user: 'bo_b' }, amy)
  const id = dl.list[0].id
  check('invited', dl.list[0].status === 'invited' && dl.rating === 1000)
  check('one series per pair', await fails_(call('ranked/duel/create', { user: 'amy' }, bo)))
  check('not before acceptance', await fails_(call('ranked/duel/play', { id }, amy)))
  check('only the invited player accepts', await fails_(call('ranked/duel/accept', { id }, amy)))
  check('others cannot touch it', await fails_(call('ranked/duel/play', { id }, kid)))
  await call('ranked/duel/accept', { id }, bo)
  const game = async (tok: string, right: boolean) => {
    const st = await call('ranked/duel/play', { id }, tok); check('five questions', st.now.of === 5)
    let last: any
    for (let k = 0; k < 5; k++) {
      let r = await call('ranked/read', {}, tok); const words = [...r.words]
      while (!r.done) { clock += 700; r = await call('ranked/words', { have: words.length }, tok); words.push(...r.words) }
      clock += 300; await call('ranked/buzz', {}, tok)
      last = await call('ranked/answer', { typed: right ? answerFor(words.join(' ')) : 'zzz wrong' }, tok)
    }
    return last
  }
  const g1 = await game(amy, true)
  check('game summary', g1.set.of === 5 && g1.set.pts === 20)
  check('subject ratings untouched', Object.keys(g1.you.r).length === 0)
  check('opponent sees no scores early', (await call('ranked/duel/list', {}, bo)).list[0].games.length === 0)
  await game(amy, true); await game(amy, true)
  check('no fourth game', await fails_(call('ranked/duel/play', { id }, amy)))
  await game(bo, false); await game(bo, false)
  check('not decided early', (await call('ranked/duel/list', {}, amy)).list[0].status === 'open')
  await game(bo, false)
  dl = await call('ranked/duel/list', {}, amy); const other = await call('ranked/duel/list', {}, bo)
  check('winner and rating', dl.list[0].result === 'won' && dl.rating === 1016 && other.rating === 984 && other.list[0].delta === -16)
  // a series left unfinished goes to the player who finished
  dl = await call('ranked/duel/create', { user: 'bo_b' }, amy); const id2 = dl.list[0].id
  await call('ranked/duel/accept', { id: id2 }, bo)
  clock += 8 * 86400000
  dl = await call('ranked/duel/list', {}, amy)
  check('nobody finished: unrated', dl.list[0].status === 'expired' && dl.rating === 1016)
  console.log(fails ? `${fails} failed` : 'ranked: all passed')
  process.exit(fails ? 1 : 0)
}
void main()
