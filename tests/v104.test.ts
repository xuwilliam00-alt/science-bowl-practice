import { bestLineup } from '../src/lineup'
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
console.log(failed ? `v104: ${failed} failed` : 'v104: all passed')
if (failed) process.exit(1)
