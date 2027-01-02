// A bot captain challenges what is really wrong, says something about the result, and leaves sound rulings alone.
import { Room } from '../worker/room'

let fails = 0
const check = (name: string, ok: unknown, got?: unknown) => {
  if (!ok) {
    fails++
    console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got))
  }
}
let clock = Date.UTC(2026, 11, 1)
Date.now = () => clock
;(globalThis as any).setInterval = () => 1
;(globalThis as any).clearInterval = () => {}
let advice: any = { challenge: 'none' },
  asked = 0
;(globalThis as any).fetch = async () => {
  asked++
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(advice) }] } }] }), {
    status: 200,
  })
}

async function play(wrongRuling: boolean, upheld: boolean) {
  const room: any = new Room({} as any, { GEMINI_API_KEY: 'test-key' } as any)
  room.review = async () => ({ overturn: upheld, reason: 'checked' })
  const cap = { id: 'botx', name: '🤖 Ada', seat: 'B-C', ws: null, elo: 10, bot: { level: 10, main: [], sr: {} } }
  room.pl.set(cap.id, cap)
  room.phase = 'play'
  room.st = 'gap'
  room.qn = 1
  room.gid = 1
  room.botTalk = true
  room.q = { sub: 'biology', d: 5, tu: 'What organelle makes most of the energy in a cell?', ans: 'mitochondrion' }
  room.ev = [{ id: 1, kind: 'tu', team: 'B', pid: 'botx', name: '🤖 Ada', ok: false, k: 'mitochondria' }]
  advice = wrongRuling ? { challenge: 'ruling', item: 1, reason: 'same thing' } : { challenge: 'none' }
  const random = Math.random
  Math.random = () => 0.1
  asked = 0
  room.botChallenge()
  room.botChallenge()
  for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 5))
  Math.random = random
  return { room, said: room.queue.map((x: any) => x.text) }
}

const won = await play(true, true)
check('checked once', asked === 1, asked)
check('a wrong ruling is challenged and overturned', won.room.ev[0].ch === 'overturned', won.room.ev[0])
check('the bot says something about winning it', won.said.length > 0, won.said)
const lost = await play(true, false)
check('a failed challenge is upheld', lost.room.ev[0].ch === 'upheld', lost.room.ev[0])
check('the bot says something about losing it', lost.said.length > 0, lost.said)
console.log(won.said, lost.said)
const sound = await play(false, true)
check('a sound ruling is left alone', !sound.room.ev[0].ch, sound.room.ev[0])
if (fails) process.exit(1)
