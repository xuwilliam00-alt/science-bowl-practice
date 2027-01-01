// The team room, driven directly with fake sockets and a fake clock. Run: npx tsx tests/room.test.ts
import { Room } from '../worker/room'
import { p6, proj, signed } from '../src/pace'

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

function make(state: any = {}) {
  const room: any = new Room(state, {}),
    got: Record<string, any[]> = {}
  room.review = async () => room.next_ruling
  const join = (name: string, key: string) => {
    const on: any = {},
      inbox: any[] = (got[name] = [])
    room.attach(
      {
        accept() {},
        close() {},
        send: (s: string) => inbox.push(JSON.parse(s)),
        addEventListener: (t: string, f: any) => {
          on[t] = f
        },
      },
      name,
      key
    )
    return (m: any) => on.message({ data: JSON.stringify(m) })
  }
  const run = (ms: number) => {
    for (let i = 0; i < ms / 250; i++) {
      clock += 250
      room.tick()
    }
  }
  return { room, join, run, got }
}
const Q = (i: number, extra: any = {}) => ({
  sub: 'biology',
  topic: 'cells',
  d: 5,
  dr: true,
  tu: `Question number ${i}: what organelle makes most of the energy that a cell uses every day?`,
  ans: 'mitochondrion',
  bn: `Bonus ${i}: name the pigment that captures light in plants.`,
  ba: 'chlorophyll',
  ...extra,
})
const state = (room: any) => ({ pts: (id: string) => room.ps[id]?.pts || 0 })

async function scoring() {
  const { room, join, run } = make()
  const ann = join('Ann', 'ann-key-000'),
    bob = join('Bob', 'bob-key-000')
  ann({ t: 'seat', seat: 'A-C' })
  bob({ t: 'seat', seat: 'B-C' })
  room.rules = { ...room.rules, subs: ['biology'] }
  ann({ t: 'start' })
  bob({ t: 'start' })
  const id = (n: string) => [...room.pl.values()].find((p: any) => p.name === n).id,
    A = id('Ann'),
    B = id('Bob'),
    pts = state(room).pts
  let n = 0
  const ask = () => {
    if (room.st !== 'load') {
      if (room.phase === 'break') room.startHalf()
      else room.next()
    }
    ann({ t: 'q', q: Q(++n) })
    run(500)
  }
  const settle = async () => {
    await new Promise(r => setTimeout(r, 5))
    run(250)
  }
  const challenge = async (who: any, ruling: any, mode = 'ruling') => {
    room.next_ruling = ruling
    who({ t: 'challenge', mode, id: room.ev.find((e: any) => e.kind === 'tu').id })
    await settle()
  }
  const neg = async () => {
    ask()
    ann({ t: 'buzz' })
    ann({ t: 'ans', txt: 'ribosome' })
    await settle()
  }

  await neg()
  check('neg costs the player 4', pts(A) === -4, room.ps)
  check('neg still gives the other team 4', room.score.B === 4 && room.score.A === 0, room.score)
  check('the neg question counts while unfinished', room.heard()[A] === 1 && room.heard()[B] === 1, room.heard())
  run(20000)
  if (room.st === 'gap') {
    await challenge(ann, { overturn: true, reason: 'ok' })
    check('overturned neg is +8 to the player', pts(A) === 4, room.ps)
    check('team score follows', room.score.A === 4 && room.score.B === 0, room.score)
  } else check('reached the answer screen', false, room.st)

  await neg()
  run(20000)
  const before = pts(A)
  await challenge(ann, { overturn: true, badKey: true, reason: 'key wrong' }) // wrong answer that is not the key: a normal overturn
  check('second overturn adds 8', pts(A) === before + 8, room.ps)

  const heard = room.heard()[A],
    base = pts(A)
  await neg()
  run(20000)
  room.ev.find((e: any) => e.kind === 'tu').k = null // gave no answer: a broken key voids it
  await challenge(ann, { overturn: true, badKey: true, reason: 'key wrong' })
  check('voided neg is given back', pts(A) === base, [pts(A), base])
  check('voided question is not counted', room.heard()[A] === heard, [room.heard()[A], heard])

  // a wrong interrupt first marked right, then overturned, becomes a neg
  ask()
  ann({ t: 'buzz' })
  ann({ t: 'ans', txt: 'mitochondrion' })
  await settle()
  const mid = pts(A)
  for (let i = 0; i < 400 && room.st !== 'gap'; i++) run(250)
  const errs: any[] = []
  room.send = (_p: any, m: any) => {
    if (m.t === 'err') errs.push(m.text)
  }
  room.next_ruling = { overturn: true, reason: 'no' }
  bob({ t: 'challenge', mode: 'ruling', id: room.ev.find((e: any) => e.kind === 'tu').id })
  await settle()
  check('challenge accepted by the room', !errs.length, errs)
  check('right interrupt overturned is -4 net (from +4)', pts(A) === mid - 8, [pts(A), mid])

  await neg()
  const withNeg = pts(A)
  room.repl = { kind: 'tu', until: clock + 1000 }
  ann({ t: 'rq', q: Q(++n) })
  check('replaced toss-up gives the neg back', pts(A) === withNeg + 4, [pts(A), withNeg])

  run(1000)
  room.clock = 0
  run(60000)
  const st = [...Object.keys(room.ps)]
  check('stats kept per player', st.includes(A))
  room.phase = 'over'
  check('nothing left at the end', room.projLeft() === 0)
  check('PROJ equals the total at the end', proj(pts(A), room.heard()[A] || 0, 0, true) === pts(A))
  check(
    'P6 and PROJ formulas',
    p6(8, 4) === 12 &&
      proj(8, 4, 10) === 28 &&
      p6(4, 2) === null &&
      proj(-4, 3, 3) === -8 &&
      signed(-8) === '−8' &&
      signed(null) === '—'
  )
}

function bonus() {
  const { room, join } = make()
  const ann = join('Ann', 'ann-key-000')
  ann({ t: 'seat', seat: 'A-1' })
  ann({ t: 'addbot', seat: 'A-C', level: 5 })
  ann({ t: 'addbot', seat: 'A-2', level: 5 })
  ann({ t: 'addbot', seat: 'A-3', level: 5 })
  const bots = room.bots()
  for (const b of bots) b.bot.sr = Object.fromEntries(Object.keys(b.bot.sr).map(k => [k, 5])) // exactly level 5 in every subject
  const rows: string[] = []
  const acc: number[] = [],
    unsureAt: number[] = []
  for (const bd of [2, 4, 5, 6, 7, 8, 10]) {
    let idk = 0,
      named = 0,
      right = 0,
      split = 0,
      backs = 0,
      ideas = 0,
      cap = 0,
      N = 3000
    for (let i = 0; i < N; i++) {
      room.q = Q(i, { bd, bt: 'topic' + i })
      room.st = 'bonus'
      room.won = 'A'
      room.readEnd = clock
      room.queue = []
      room.talked = {}
      room.suggest()
      const s = bots.map((b: any) => room.bsug[b.id]),
        ks = new Set(s.filter((x: any) => !x.idk).map((x: any) => String(x.k).toLowerCase()))
      for (const x of s) {
        if (x.idk) idk++
        else {
          named++
          if (x.ok) right++
        }
      }
      if (ks.size > 1) split++
      ideas += ks.size
      if (room.queue.some((m: any) => /what .* said|go with/.test(m.text))) backs++
      let ok = false
      const real = room.bonusAns
      room.bonusAns = (_k: any, o: boolean) => {
        ok = o
      }
      room.botBonus(room.cap('A'))
      room.bonusAns = real
      if (ok) cap++
    }
    const u = idk / (N * bots.length)
    unsureAt.push(u)
    acc.push(cap / N)
    rows.push(
      `bonus ${String(bd).padStart(2)} (bots level 5): don't know ${(u * 100).toFixed(0)}%  split ideas ${((split / N) * 100).toFixed(0)}%  someone backs a teammate ${((backs / N) * 100).toFixed(0)}%  captain correct ${((cap / N) * 100).toFixed(0)}%`
    )
  }
  console.log(rows.join('\n'))
  check(
    'captain accuracy falls with difficulty',
    acc.every((v, i) => !i || v < acc[i - 1] + 0.01),
    acc
  )
  check('two points above: about even odds of not knowing', unsureAt[4] > 0.3 && unsureAt[4] < 0.65, unsureAt[4])
  check('easy bonuses: always have an idea', unsureAt[0] === 0)
  // a bot captain's line reaches the team chat
  room.q = Q(1, { bd: 5 })
  room.st = 'bonus'
  room.won = 'A'
  room.queue = []
  room.talked = {}
  room.suggest()
  room.botBonus(room.cap('A'))
  check(
    'captain says what it is going with',
    room.queue.some((m: any) => m.id === room.cap('A').id && /going with|guess|passing/.test(m.text)),
    room.queue.map((m: any) => m.text)
  )
}

function pings() {
  const { room, join, run, got } = make()
  const ann = join('Ann', 'ann-key-000'),
    bob = join('Bob', 'bob-key-000')
  ann({ t: 'seat', seat: 'A-1' })
  bob({ t: 'seat', seat: 'B-C' })
  for (const [seat, name] of [
    ['A-C', 'Ibn Sina'],
    ['A-2', "Dr. O'Neil"],
    ['A-3', 'Ada'],
    ['A-4', 'Boyle'],
  ]) {
    ann({ t: 'addbot', seat, level: 6, name })
    if (room.botReq) bob({ t: 'botok', id: room.botReq.id, ok: true })
  }
  check('four bots seated', room.bots().length === 4, [
    room.bots().map((b: any) => b.seat),
    got.Ann.filter((m: any) => m.t === 'err' || m.sys).map((m: any) => m.text),
  ])
  const inbox = got.Ann
  const replies = (text: string, scope = 'team') => {
    inbox.length = 0
    ann({ t: 'chat', scope, text })
    run(9000)
    return inbox.filter(m => m.t === 'chat' && !m.sys && m.from !== 'Ann')
  }
  const names = (l: any[]) => [...new Set(l.map(m => m.from))].length
  for (const tag of ['@IbnSina', '@Ibn Sina', '@ibn', "@Dr.O'Neil", '@A-Captain', '@a-2', '@a3'])
    check(`ping ${tag}`, replies(tag + ' you there?').length === 1)
  check('@all: every bot replies', names(replies('@all what do you think?')) === 4)
  check('@team name', names(replies('@TeamA ready?', 'main')) === 4)
  check('two pings, two replies', names(replies('@IbnSina @a3 hi')) === 2)
  const bot = room.bots()[0]
  room.say(bot, 'team', 'earlier line', 3000, 0)
  check('a bot with a line waiting still answers a ping', replies('@IbnSina ok?').length === 2)
  // during a bonus: the answer in team chat only
  room.q = Q(1, { bd: 3 })
  room.st = 'bonus'
  room.won = 'A'
  room.phase = 'play'
  room.paused = true
  room.bsug = {}
  room.readEnd = clock
  const r = replies('@a3 what is it?')
  check(
    'bonus ping gets a suggestion or "no idea"',
    r.length >= 1 && r.every(m => m.scope === 'team'),
    r.map(m => m.text)
  )
  const main = replies('@a3 what is it?', 'main')
  check(
    'a main-chat ping never leaks the bonus',
    main.filter(m => m.scope === 'main').every(m => m.text === 'answering in team chat'),
    main.map(m => [m.scope, m.text])
  )
  room.st = 'read'
  check('no answers during a toss-up', !replies('@a3 answer?').some(m => /mitochon/i.test(m.text)))
  ann({ t: 'chat', scope: 'team', text: '@a3 help?' })
  room.queue = room.queue.filter((x: any) => x.scope !== 'team' || x.ping)
  check('ping replies survive the end of a bonus', room.queue.length === 1)
  room.queue = []
  const off = join('Cy', 'cy-key-00000')
  off({ t: 'seat', seat: 'B-1' })
  room.botTalk = false
  inbox.length = 0
  ann({ t: 'chat', scope: 'team', text: '@a3 hi' })
  check(
    'says why when bot chat is off',
    inbox.some(m => m.t === 'err')
  )
}

/** A server restart must not lose the game. */
async function restart() {
  const disk = new Map<string, string>()
  let ready: Promise<unknown> = Promise.resolve()
  const state = {
    blockConcurrencyWhile: (f: () => Promise<unknown>) => (ready = f()),
    storage: {
      put: async (o: Record<string, string>) => {
        for (const [k, v] of Object.entries(o)) {
          check('stored values stay under the size limit', v.length <= 30000)
          disk.set(k, v)
        }
      },
      list: async () => new Map(disk),
      deleteAll: async () => disk.clear(),
    },
  }
  const a = make(state),
    host = a.join('Ann', 'ann-key-0000')
  host({ t: 'seat', seat: 'A-C' })
  a.room.phase = 'play'
  a.room.st = 'gap'
  a.room.score = { A: 24, B: 10 }
  a.room.qn = 7
  a.room.clock = 123000
  a.room.dl = clock + 4000
  a.room.usedTu = new Set(Array.from({ length: 900 }, (_, i) => 'a fairly long toss-up text number ' + i))
  a.room.bplan = { x: { at: Infinity } }
  const me = a.room.pl.values().next().value.id
  a.room.ps[me] = { tu: 2, neg: 1, pts: 4 }
  a.run(4000)
  const b = make(state)
  await ready
  const r = b.room
  check('the score survives a restart', r.score.A === 24 && r.score.B === 10, r.score)
  check('so do the question number and clock', r.qn === 7 && r.clock <= 123000 && r.clock > 100000, [r.qn, r.clock])
  check('and the used questions', r.usedTu.size === 900 && r.usedTu.has('a fairly long toss-up text number 5'))
  check('and the bots’ plans', r.bplan.x.at === Infinity)
  check('the game comes back paused', r.paused === true && r.phase === 'play')
  b.join('Ann', 'ann-key-0000')
  const p = [...r.pl.values()].find((x: any) => !x.bot) as any
  check('the player gets the same seat and stats back', p.seat === 'A-C' && r.ps[p.id].pts === 4, p.seat)
  // leaving an all-bot game does not delete the bots
  r.pl.set('bot1', { id: 'bot1', name: 'Bot', seat: 'B-C', ws: null, elo: 5, bot: { style: 'balanced' } })
  r.paused = false
  r.drop(p)
  check('bots stay and the game pauses when the last person leaves', r.pl.has('bot1') && r.paused)
  clock += 13 * 3600_000
  const c = make(state)
  await ready
  check('a room abandoned for half a day starts fresh', c.room.phase === 'lobby' && disk.size === 0)
}

scoring().then(async () => {
  await restart()
  bonus()
  pings()
  console.log(fails ? `room: ${fails} failed` : 'room: all passed')
  process.exit(fails ? 1 : 0)
})
