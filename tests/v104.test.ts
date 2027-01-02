import { perfRating } from '../src/perf'
import { expected } from '../worker/rating'
import { matchAwards } from '../src/awards'
import { bestLineup } from '../src/lineup'
import { proj } from '../src/pace'
import { statLines } from '../worker/botstats'
import { LINES, fresh, say1, shape } from '../worker/banter'
import { defect } from '../worker/botcheck'
import { botKnows, planBot, sharedRolls } from '../src/botsim'
import { readText } from '../src/read'
import { pressFallback, pressParse, type PressFacts } from '../src/press'
import { botAnswer, botForget, cleanStats, newBot, tallyRating, totals } from '../src/teambots'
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
const bf = {
  teams: 'A v B',
  score: '4-0',
  players: [{ name: '🤖 Volta', team: 'B', bot: true, pts: 4, negs: 1, heard: 3 }],
}
const loose = pressParse(
  '{"lines":[{"who":"volta","text":"Fine."},{"who":"Dana Vickers (The Early Buzz)","text":"Sure?"}]}',
  bf
)
check(
  'names are matched without the emoji or outlet',
  loose[0]?.who === '🤖 Volta' && loose[1]?.who === 'Dana Vickers',
  loose
)
const reply = pressFallback(bf, [{ who: 'ann', text: 'Why neg?', to: '🤖 Volta' }])
check('a bot answers a question put to it', reply[0]?.who === '🤖 Volta', reply)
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
check('aggressive bots neg often', wild.neg > 0.2, wild)
// aggression depends on how the question compares with the bot: bold below its rating, careful at or above it
const early = (d: number) => {
  let n = 0
  for (let i = 0; i < 4000; i++) {
    const p = planBot({ ...question, d } as any, 5, botKnows(5, d), words, 30, { style: 'aggressive' })
    if (p.at < p.earliest) n++
  }
  return n / 4000
}
const under = early(2),
  level = early(5),
  over = early(8)
check('bolder on questions under their rating', under > level + 0.15 && level > over, { under, level, over })
// multiple choice with sentence-long choices: nobody buzzes before the first choice is nearly read
const choices = {
    W: 'it speeds up only the forward reaction',
    X: 'it lowers the activation energy both ways',
    Y: 'it shifts the equilibrium to the products',
    Z: 'it raises the equilibrium constant overall',
  },
  mcTu = 'Which of the following best describes what a catalyst does?'
const rx = readText(mcTu, choices),
  second = rx.words.indexOf('X)')
let soonest = Infinity
for (let i = 0; i < 6000; i++) {
  const ans = 'WXYZ'[i % 4],
    p = planBot({ tu: mcTu, d: 2, dr: true, ans, choices } as any, 9, 0.95, rx.words, rx.nq, { style: 'aggressive' })
  soonest = Math.min(soonest, p.at)
}
check('no multiple-choice buzz before the first choice is nearly done', soonest >= second - 1, { soonest, second })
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

// a ruling can take an answer back, and recording a game twice counts it once
{
  const b = newBot('x', 'Volt', 5, ['math'], 'patient'),
    a = { sub: 'math', d: 6, ok: true, key: 'g-1-tu' }
  botAnswer(b, a)
  const once = b.r.math
  botForget(b, new Set([a.key]))
  check('taken back', b.r.math === 6 && b.n.math === 0, [b.r.math, b.n])
  botAnswer(b, a)
  botForget(b, new Set([a.key]))
  botAnswer(b, a)
  check('recorded once', Math.abs(b.r.math - once) < 0.002 && b.n.math === 1, [b.r.math, once, b.n])
  check('style is kept', b.style === 'patient')
}

// performance: answers from a player of a known rating should read back as about that rating
{
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const r of [3, 5, 8]) {
    let total = 0
    for (let g = 0; g < 200; g++)
      total += perfRating(
        Array.from({ length: 12 }, () => {
          const d = 2 + rnd() * 6,
            mc = rnd() < 0.5,
            e = expected(r, d)
          return { d, mc, s: rnd() < (mc ? 0.25 + 0.75 * e : e) ? 1 : 0 }
        })
      )!
    check('performance reads back a rating of ' + r, Math.abs(total / 200 - r) < 0.6, total / 200)
  }
  check(
    'a lucky guess counts less than knowing',
    perfRating([{ d: 7, s: 1, mc: true }])! < perfRating([{ d: 7, s: 1 }])!
  )
}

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

// bot lines quote figures that are true, and none that aren't
{
  const me = { name: 'Volt', tu: 3, neg: 0, pts: 12, heard: 5, subOk: 2, subNeg: 0 },
    them = { name: 'Ann', tu: 0, neg: 2, pts: 0, heard: 5, subOk: 0, subNeg: 0 }
  const brag = statLines('brag', me, them, 12, 'biology'),
    mock = statLines('mockNeg', me, them, 12, 'biology')
  check('a brag quotes the speaker’s own figures', brag.includes('2 biology toss-ups now. keep asking'), brag)
  check(
    'mocking a neg quotes the target’s',
    mock.some(l => l.includes('2 negs')),
    mock
  )
  check(
    'no boast about leading from behind',
    !statLines('brag', them, me, -12, 'biology').some(l => /^up /.test(l)),
    statLines('brag', them, me, -12, 'biology')
  )
}

// no bot line comes round again while others are left, whoever it was said about
{
  const used: string[] = [],
    said = Array.from({ length: 40 }, (_, k) => say1(LINES.brag, used, k % 2 ? 'Ada' : 'Ben', true, 'up'))
  const shapes = said.map(l => shape(l, ['Ada', 'Ben']))
  check('forty brags, all different', new Set(shapes).size === 40, said)
  const two: string[] = []
  check('a small pool alternates', fresh(['gg!', 'good game'], two) !== fresh(['gg!', 'good game'], two))
  check(
    'the same stat line with another number or name is still the same line',
    shape('that’s 3 toss-ups for me this game') === shape('that’s 1 toss-up for me this game') &&
      shape('first neg of the game for Ada. frame it', ['Ada']) ===
        shape('first neg of the game for Ben. frame it', ['Ben'])
  )
  for (const k of ['chWin', 'chLose', 'chMock', 'chGrumble'] as const) check('lines for ' + k, LINES[k].length >= 6)
}
// only plainly broken questions are challenged without asking the AI
{
  const mc = { W: 'iron', X: 'gold', Y: 'tin', Z: 'lead' }
  check('a sound question', !defect('Which of the following is a noble metal?', mc, 'X'))
  check(
    'a sound short answer list',
    !defect('Which of the following is a metal: 1) iron; 2) argon; 3) neon?', null, '1')
  )
  check('key not among the choices', !!defect('Which of the following is a noble metal?', mc, 'Q'))
  check('two choices alike', !!defect('Which of the following is a noble metal?', { ...mc, Z: 'Gold' }, 'X'))
  check('no list to choose from', !!defect('Which of the following is a noble metal?', null, 'gold'))
}
