import { matchAwards } from '../src/awards'
import { bestLineup } from '../src/lineup'
import { proj } from '../src/pace'
import { botKnows, planBot, sharedRolls } from '../src/botsim'
import { pressFallback, pressParse, type PressFacts } from '../src/press'
import { botAnswer, cleanStats, newBot, tallyRating, totals } from '../src/teambots'
import { appPrompt } from '../worker/prompts'
import { pressPrompt } from '../src/press'

let failed = 0
const check = (name: string, ok: boolean, got?: unknown) => {
  if (!ok) {
    failed++
    console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got))
  }
}
const bot = newBot('b', 'Ada', 5, ['math'])
check('best subject starts higher', bot.r.math === 6 && bot.r.physics === 5, bot.r)
for (let i = 0; i < 4; i++) botAnswer(bot, { sub: 'physics', d: 7, ok: true })
const up = bot.r.physics
check('right answers raise a bot', up > 5, up)
const hit = structuredClone(bot),
  miss = structuredClone(bot)
botAnswer(hit, { sub: 'physics', d: 3, ok: true })
botAnswer(miss, { sub: 'physics', d: 3, ok: false })
check('a miss leaves it lower than a right answer would', miss.r.physics < hit.r.physics, [hit.r, miss.r])

const players = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, name: id, base: 3 + i }))
const l = bestLineup(players, [], 4)
check('the weakest sits', l.sits.map(p => p.id).join() === 'a', l.sits)
const log = Array.from({ length: 6 }, () => ({ sub: 'math', d: 8, ev: [{ kind: 'tu', pid: 'b', ok: true }] }))
check('a hot streak shows at once', bestLineup(players, log, 4).owners.find(o => o.sub === 'math')!.id === 'b')

const f: PressFacts = {
  teams: 'A v B',
  score: '10-4',
  players: [
    { name: 'maya', team: 'A', bot: false, pts: 10, negs: 0, heard: 5 },
    { name: '🤖 Ada', team: 'B', bot: true, pts: 4, negs: 1, heard: 5 },
  ],
}
const got = pressParse(
  JSON.stringify({
    lines: [
      { who: 'Rex Harlow', text: 'Well?' },
      { who: 'maya', text: 'I am bad' },
      { who: '🤖 Ada', text: 'Fine.' },
    ],
  }),
  f
)
check('the AI never speaks for a real player', got.map(x => x.who).join() === 'Rex Harlow,🤖 Ada', got)
check('there is always a question', pressFallback(f, []).length > 0)
check('the server accepts the press prompt', appPrompt(pressPrompt(f, [])))
const stats = cleanStats({ math: { ok: 3, wrong: 1, neg: 0 }, cooking: { ok: 9 } })
check('unknown subjects are dropped', Object.keys(stats).join() === 'math', stats)
check('a better record rates higher', tallyRating(stats.math) > tallyRating({ ok: 1, wrong: 3, neg: 0 }))
const sum = totals(
  [
    { ts: 1, who: 'maya', csv: 'Maya', stats },
    { ts: 2, who: 'maya', csv: 'Maya', stats },
  ],
  'maya'
)
check('imports add up', sum.math.ok === 6, sum)
check('a hot run projects higher than a flat one', proj(8, 8, 10, false, 12)! > proj(8, 8, 10, false, 6)!)
check('with no momentum the projection is the pace', proj(6, 6, 6) === 12)
check('the final is the real total', proj(6, 6, 6, true, 20) === 6)
// how bots buzz: a higher rating helps without making a bot certain or instant
const words = Array.from({ length: 30 }, () => 'word'),
  question = { tu: words.join(' '), d: 5, dr: true, ans: 'x', choices: null, sub: 'biology' }
const run = (r: number, style: 'balanced' | 'aggressive' | 'patient') => {
  const out = { right: 0, neg: 0, instant: 0 }
  for (let i = 0; i < 4000; i++) {
    const p = planBot(question as any, r, botKnows(r, 5), words, 30, { style })
    if (p.mode === 'none') continue
    if (p.correct) out.right++
    else if (p.at !== Infinity) out.neg++
    if (p.at <= p.earliest + 1) out.instant++
  }
  return { right: out.right / 4000, neg: out.neg / 4000, instant: out.instant / 4000 }
}
const six = run(6, 'balanced')
check('a point above the question is far from certain', six.right > 0.45 && six.right < 0.65, six)
check('and rarely at the first chance', six.instant < 0.3, six)
const wild = run(5, 'aggressive'),
  calm = run(5, 'patient')
check('aggressive bots neg often', wild.neg > 0.45, wild)
check('patient bots hardly ever', calm.neg < 0.1, calm)
const tied = Array.from({ length: 4000 }, () => sharedRolls(5).some(x => x < 0.5)).filter(Boolean).length / 4000
check('five level bots are not five independent chances', tied > 0.6 && tied < 0.85, tied)

// a bot captain pulls a bot on a bad run, and keeps the lineup when nothing has gone wrong
const subbed = async (negs: number) => {
  const { Room } = await import('../worker/room')
  const room: any = new Room({} as any, {})
  room.cfg = { ...room.cfg, sizeA: 5, sizeB: 1, sub: true }
  for (const [i, seat] of ['A-C', 'A-1', 'A-2', 'A-3', 'A-4'].entries())
    room.pl.set('p' + i, { id: 'p' + i, name: 'p' + i, seat, ws: null, elo: 5, bot: { level: 5 }, bench: i === 4 })
  room.qlog = Array.from({ length: negs }, () => ({
    q: { sub: 'math', d: 5 },
    in: ['p0', 'p1', 'p2', 'p3'],
    ev: [{ kind: 'tu', pid: 'p2', ok: false, neg: true }],
  }))
  room.botSubs('A')
  return [room.pl.get('p2').bench, room.pl.get('p4').bench]
}
;(async () => {
  check('no slump, no change', (await subbed(0)).join() === 'false,true', await subbed(0))
  check('a bot that keeps negging is pulled', (await subbed(3)).join() === 'true,false', await subbed(3))
  console.log(failed ? `v104: ${failed} failed` : 'v104: all passed')
  if (failed) process.exit(1)
})()

// titles: the star is never also the neg monster, and minor things earn nothing
{
  const seated = ['a', 'b', 'c'].map((id, i) => ({ id, name: id, seat: 'A-' + (i + 1) })),
    titles = (ps: any) => matchAwards(seated, ps, 'A', []).map(x => x.title + ':' + x.p.id)
  check(
    'a negging star is only the star',
    titles({ a: { pts: 20, tu: 8, neg: 3 }, b: { pts: 4, tu: 1, neg: 0 } }).join() === 'Star player:a'
  )
  check(
    'one neg is not a monster',
    titles({ a: { pts: 8, tu: 2, neg: 0 }, b: { pts: -4, tu: 0, neg: 1 } }).length === 1
  )
  check(
    'three negs are',
    titles({ a: { pts: 8, tu: 2, neg: 0 }, b: { pts: -12, tu: 0, neg: 3 } }).includes('Neg monster:b')
  )
  if (failed) process.exit(1)
}
