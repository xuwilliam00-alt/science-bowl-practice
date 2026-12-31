// Load test of the game logic itself (no network): many rooms, ten sockets each, playing many questions.
// Run: npx tsx scripts/load-test.ts [rooms] [questions]
import { Room } from '../worker/room'

const ROOMS = +process.argv[2] || 50,
  QS = +process.argv[3] || 20
let clock = Date.UTC(2026, 11, 1)
Date.now = () => clock
;(globalThis as any).setInterval = () => 1
;(globalThis as any).clearInterval = () => {}
const realNow = () => Number(process.hrtime.bigint()) / 1e6
let msgs = 0,
  bytes = 0,
  biggest = 0
const Q = (i: number) => ({
  sub: 'biology',
  topic: 'cells',
  d: 5,
  dr: true,
  tu: `Question number ${i}: what organelle makes most of the energy that a cell uses every day?`,
  ans: 'mitochondrion',
  bn: 'Name the pigment that captures light in plants.',
  ba: 'chlorophyll',
})

const rooms = Array.from({ length: ROOMS }, (_, r) => {
  const room: any = new Room({}, {})
  const send = Array.from({ length: 10 }, (_, k) => {
    const on: any = {}
    room.attach(
      {
        accept() {},
        close() {},
        send: (s: string) => {
          msgs++
          bytes += s.length
          if (s.length > biggest) biggest = s.length
        },
        addEventListener: (t: string, f: any) => {
          on[t] = f
        },
      },
      `P${k}`,
      `room${r}-player${k}-key`
    )
    return (m: any) => on.message({ data: JSON.stringify(m) })
  })
  const seats = ['A-C', 'A-1', 'A-2', 'A-3', 'B-C', 'B-1', 'B-2', 'B-3']
  seats.forEach((seat, k) => send[k]({ t: 'seat', seat }))
  room.rules = { ...room.rules, subs: ['biology'] }
  send[0]({ t: 'start' })
  send[4]({ t: 'start' })
  return { room, send }
})
const ticks: number[] = []
const tickAll = () => {
  clock += 250
  for (const { room } of rooms) {
    const a = realNow()
    room.tick()
    ticks.push(realNow() - a)
  }
}
let played = 0
const t0 = realNow()
for (let q = 0; q < QS; q++) {
  for (const { room, send } of rooms) {
    if (room.phase === 'over') continue
    if (room.st !== 'load') {
      if (room.phase === 'break') room.startHalf()
      else room.next()
    }
    send[0]({ t: 'q', q: Q(q) })
  }
  for (let i = 0; i < 4; i++) tickAll()
  for (const { send } of rooms) {
    send[q % 8]({ t: 'buzz' })
    send[q % 8]({ t: 'ans', txt: q % 3 ? 'mitochondrion' : 'ribosome' })
    send[9]({ t: 'chat', text: 'nice one', scope: 'main' })
  }
  await new Promise(r => setTimeout(r, 0))
  for (let i = 0; i < 120; i++) tickAll()
  played = rooms.reduce((a, { room }) => a + room.qlog.length, 0)
}
const ms = realNow() - t0
ticks.sort((a, b) => a - b)
const at = (p: number) => ticks[Math.floor((ticks.length - 1) * p)].toFixed(3)
console.log(`${ROOMS} rooms x 10 sockets, ${played} questions finished in ${(ms / 1000).toFixed(1)} s`)
console.log(`tick ms: median ${at(0.5)}, 99th ${at(0.99)}, worst ${at(1)}`)
console.log(
  `messages ${msgs}, total ${(bytes / 1e6).toFixed(1)} MB, largest ${(biggest / 1024).toFixed(1)} KB, per socket per question ${(bytes / (ROOMS * 10) / Math.max(1, played / ROOMS) / 1024).toFixed(1)} KB`
)
