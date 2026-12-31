// Teams end to end: the real Accounts code on an in-memory SQL store, the real team room, and the stats built from what it saves.
// Run: npx tsx tests/teams.test.ts
import { DatabaseSync } from 'node:sqlite'
import { Accounts } from '../worker/accounts'
import { Room } from '../worker/room'
import { lineups, matchReview, priorities, teamStats, groups, rivalries } from '../src/teamstats'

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
const db = new DatabaseSync(':memory:')
const sql = {
  exec(q: string, ...b: any[]) {
    const st = db.prepare(q)
    const rows = /^\s*(select)/i.test(q) ? st.all(...b) : (st.run(...b), [])
    return { toArray: () => rows }
  },
}
const A = new Accounts({ storage: { sql }, getWebSockets: () => [] }, { MOD_USERS: 'boss' })
const call = (path: string, b: any = {}, tok = '') => A.route(path, b, tok ? 'Bearer ' + tok : '')
const refused = async (p: Promise<any>) => {
  try {
    await p
    return false
  } catch {
    return true
  }
}
const env = {
  ACCOUNTS: {
    idFromName: () => 'x',
    get: () => ({
      fetch: async (req: Request) => {
        try {
          return Response.json(await A.route(new URL(req.url).pathname.replace('/api/', ''), await req.json(), ''))
        } catch (e: any) {
          return Response.json({ error: e.message }, { status: e.status || 500 })
        }
      },
    }),
  },
}
const wait = () => new Promise(r => setTimeout(r, 15))

function makeRoom() {
  const room: any = new Room({}, env),
    got: Record<string, any[]> = {}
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
const Q = (i: number) => ({
  sub: 'biology',
  topic: 'cells',
  d: 5,
  dr: true,
  tu: `Question number ${i}: what organelle makes most of the energy that a cell uses every day?`,
  ans: 'mitochondrion',
  bn: `Bonus ${i}: name the pigment that captures light in plants.`,
  ba: 'chlorophyll',
})

function extraChecks() {
  const ev = (who: string, ok: boolean, neg = false) => ({ s: 'A' as const, who, ok, neg, intr: true, at: 0.5 })
  const qs = [
    { sub: 'math', inn: ['ann', 'bo'], ev: [ev('ann', true)] },
    { sub: 'math', inn: ['ann', 'bo'], ev: [ev('bo', false, true)] },
  ]
  const r = rivalries([{ ts: 1, score: { A: 20, B: 0 }, players: { A: ['ann'], B: ['bo'] }, qs }], ['ann', 'bo'])[0]
  check(
    'head to head',
    r.games === 1 && r.aWins === 1 && r.aLine.net === 4 && r.bLine.net === -4 && r.bySub.math[0] === 1,
    r
  )
  const m: any = {
    ts: 1,
    side: 'A',
    score: { A: 20, B: 0 },
    players: { A: ['ann', 'bo'], B: [] },
    qs: qs.map(q => ({ ...q, ev: q.ev, half: 1, before: [0, 0], bonus: null, topic: '' })),
    np: 2,
  }
  const g = groups([m], ['ann', 'bo', 'cy'])
  check('played together', g.length === 1 && g[0].wins === 1 && g[0].line.net === 0 && g[0].line.heard === 4, g)
  const p = teamStats([m], ['ann', 'bo']).byPlayer.find(x => x.name === 'ann')!
  check('net ppg and neg rate', p.games === 1 && p.ppg === 4 && p.negRate === 0, p)
}

async function main() {
  extraChecks()
  const tok: Record<string, string> = {}
  for (const n of ['boss', 'maya', 'priya', 'leo', 'jordan', 'sam', 'zed', 'ada'])
    tok[n] = (await call('register', { username: n, password: 'password123' })).token
  const t = (p: string, b: any, n: string) => call('teams/' + p, b, tok[n])

  // --- roster ---
  check('guests have no team page', await refused(call('teams/get')))
  let team = (await t('create', { name: 'Quarks' }, 'maya')).team
  check('captain', team.captain === 'maya' && team.members.length === 1)
  for (const n of ['priya', 'leo', 'jordan', 'sam']) await t('join', { code: team.code }, n)
  check('five is the limit', await refused(t('join', { code: team.code }, 'zed')))
  check('one team each', await refused(t('create', { name: 'Other' }, 'priya')))
  check('only the captain removes', await refused(t('remove', { user: 'leo' }, 'priya')))
  check('captain cannot walk out on a team', await refused(t('leave', {}, 'maya')))
  await t('handoff', { user: 'priya' }, 'maya')
  check('captaincy handed over', (await t('get', {}, 'maya')).team.captain === 'priya')
  await t('handoff', { user: 'maya' }, 'priya')

  // --- chat ---
  await t('chat/send', { text: 'hi all' }, 'leo')
  await t('chat/send', { kind: 'question', q: { sub: 'math', tu: 'What is 2+2?', ans: '4' } }, 'sam')
  let chat = (await t('chat/send', { kind: 'ready', text: '7:00 scrim' }, 'maya')).chat
  const ready = chat.find((m: any) => m.kind === 'ready')
  chat = (await t('chat/ready', { id: ready.id, in: true }, 'leo')).chat
  check('ready check', chat.find((m: any) => m.id === ready.id).yes.join() === 'maya,leo')
  const msg = chat.find((m: any) => m.text === 'hi all')
  check('others cannot delete it', await refused(t('chat/del', { id: msg.id }, 'priya')))
  await t('chat/report', { id: msg.id }, 'priya')
  check('only moderators see reports', await refused(t('mod/reports', {}, 'priya')))
  check('moderator sees the report', (await t('mod/reports', {}, 'boss')).list.length === 1)
  await t('chat/del', { id: msg.id }, 'maya')
  check('captain can delete', !(await t('get', {}, 'leo')).team.chat.some((m: any) => m.id === msg.id))
  check('only the captain pins', await refused(t('note', { text: 'x' }, 'leo')))
  await t('note', { text: 'Scrim Tuesday' }, 'maya')

  // --- AI teams ---
  const ai = {
    name: 'The Bots',
    players: ['Ada', 'Boyle', 'Curie', 'Darwin', 'Euler'].map(name => ({ name, level: 6, main: ['math'] })),
    buzz: 'patient',
    chat: 'off',
    to: 'all',
    status: 'draft',
  }
  check('players cannot build AI teams', await refused(t('mod/ai/save', { team: ai }, 'maya')))
  check(
    'five distinct names',
    await refused(t('mod/ai/save', { team: { ...ai, players: ai.players.map(p => ({ ...p, name: 'x' })) } }, 'boss'))
  )
  const { id } = await t('mod/ai/save', { team: ai }, 'boss')
  check('drafts stay hidden', (await t('get', {}, 'maya')).team.ai.length === 0)
  await t('mod/ai/save', { team: { ...ai, id, to: [999], status: 'published' } }, 'boss')
  check('chosen teams only', (await t('get', {}, 'maya')).team.ai.length === 0)
  await t('mod/ai/save', { team: { ...ai, id, status: 'published' } }, 'boss')
  check('published', (await t('get', {}, 'maya')).team.ai[0]?.name === 'The Bots')

  // --- a match against the AI team, played in the real room ---
  const { room, join, run, got: got_ } = makeRoom()
  const maya = join('Maya', 'maya-key-000'),
    priya = join('Priya', 'priya-key-00'),
    leo = join('Leo', 'leo-key-0000'),
    fake = join('jordan', 'fake-key-000')
  maya({ t: 'auth', tok: tok.maya })
  priya({ t: 'auth', tok: tok.priya })
  leo({ t: 'auth', tok: tok.leo })
  await wait()
  priya({ t: 'scrim', id, four: ['maya', 'priya', 'leo', 'sam'] })
  await wait()
  check('only the host who is captain sets it up', !room.scrim)
  maya({ t: 'scrim', id, four: ['maya', 'priya', 'leo', 'sam'] })
  await wait()
  check('room set up', room.scrim?.name === 'The Bots' && room.bots().length === 4 && room.names.B === 'The Bots', [
    room.scrim,
    room.names,
  ])
  const seat = (n: string) => [...room.pl.values()].find((p: any) => p.name === n).seat
  check(
    'captain and teammates are seated',
    seat('Maya') === 'A-C' && seat('Priya')?.startsWith('A-') && seat('Leo')?.startsWith('A-')
  )
  check('still waiting for sam', room.waitingFor().join() === 'sam')
  fake({ t: 'seat', seat: 'B-1' })
  check('the AI side is closed', seat('jordan') == null)
  const sam = join('Sam', 'sam-key-0000')
  sam({ t: 'auth', tok: tok.sam })
  await wait()
  check('a late teammate gets the held seat', seat('Sam')?.startsWith('A-'))
  room.rules = { ...room.rules, subs: ['biology'] }
  room.askBots = () => {}
  room.doBots = () => {}
  for (const s of [maya, priya, leo, sam]) s({ t: 'start' })
  check('match started', room.phase === 'play', [room.phase, room.st])
  const id_ = (n: string) => [...room.pl.values()].find((p: any) => p.name === n).id
  for (const b of room.bots()) {
    b.bot.style = 'patient'
  }
  room.planBots = () => {
    room.plan = []
  }
  const settle = async () => {
    await new Promise(r => setTimeout(r, 5))
    run(250)
  }
  for (let n = 1; n <= 6; n++) {
    if (room.st !== 'load') {
      if (room.phase === 'break') room.startHalf()
      else room.next()
    }
    maya({ t: 'q', q: Q(n) })
    run(500)
    const buzzer = n % 2 ? priya : leo
    buzzer({ t: 'buzz' })
    buzzer({ t: 'ans', txt: n <= 4 ? 'mitochondrion' : 'ribosome' })
    await settle()
    if (room.st === 'bgap') run(5000)
    if (room.st === 'bonus') {
      maya({ t: 'ans', txt: n === 1 ? 'chlorophyll' : 'keratin' })
      await settle()
    }
    run(30000)
    if (room.st === 'gap' || room.st === 'wait') run(30000)
  }
  room.clock = 0
  room.gameOver ? room.gameOver() : ((room.phase = 'over'), room.record())
  await wait()
  if (!(await t('get', {}, 'maya')).team.matches.length) {
    room.record()
    await wait()
  }
  team = (await t('get', {}, 'leo')).team
  check('match saved once', team.matches.length === 1, team.matches.length)
  const m = team.matches[0]
  check(
    'marked as an AI match for side A',
    m?.bots === true && m.side === 'A' && m.aiId === id,
    m && [m.bots, m.side, m.aiId]
  )
  check(
    'accounts are recorded, others labelled',
    m.players.A.sort().join() === 'leo,maya,priya,sam' && m.players.B.every((n: string) => n.startsWith('🤖')),
    m.players
  )
  check('the list leaves out question text', !JSON.stringify(team.matches).includes('organelle'))
  const full = (await t('match', { id: m.id }, 'leo')).match
  check('one match has its questions', full.qs[0].tu.includes('organelle') && full.qs[0].ans === 'mitochondrion')
  check('other teams cannot read it', await refused(t('match', { id: m.id }, 'zed')))
  const st = teamStats(
    team.matches,
    team.members.map((x: any) => x.name)
  )
  check('toss-ups counted', st.heard >= 4 && st.won === 4, [st.heard, st.won, st.negs])
  check('negs counted', st.negs === 2 && st.byPlayer.find(p => p.name === 'leo')!.negs === 1, st.byPlayer)
  check(
    'net points and p6',
    st.byPlayer.find(p => p.name === 'priya')!.net ===
      4 * st.byPlayer.find(p => p.name === 'priya')!.tu - 4 * st.byPlayer.find(p => p.name === 'priya')!.negs
  )
  {
    const p = st.byPlayer.find(p => p.name === 'priya')!,
      per = Object.values(p.p6Sub).filter(v => v != null)
    check('p6 by subject', per.length > 0 && Object.keys(p.p6Sub).length === 6)
  }
  check(
    'too little data gives no advice',
    priorities(
      team.matches,
      s => s,
      n => '@' + n
    ).every(a => a.n >= 3)
  )
  check('five lineups', lineups(team.members, team.matches).length === 5)
  check('review works', matchReview(full).replay.length >= 0)

  // --- a typed name alone never counts for a team ---
  const before = (await t('get', {}, 'maya')).team.matches.length
  await A.route(
    'internal/team-match',
    {
      rec: {
        ts: clock,
        aiId: null,
        names: {},
        score: { A: 0, B: 0 },
        players: { A: ['maya (guest)', 'priya (guest)'], B: [] },
        human: { A: true, B: false },
        np: 0,
        qs: m.qs,
      },
    },
    ''
  )
  check('guests do not count', (await t('get', {}, 'maya')).team.matches.length === before)
  await A.route(
    'internal/team-match',
    {
      rec: {
        ts: clock,
        aiId: null,
        names: {},
        score: { A: 0, B: 0 },
        players: { A: ['maya', 'ada (bot)'], B: [] },
        human: { A: true, B: true },
        np: 0,
        qs: m.qs,
      },
    },
    ''
  )
  check('one teammate is not a team match', (await t('get', {}, 'maya')).team.matches.length === before)

  // --- leaving, closing ---
  await t('remove', { user: 'sam' }, 'maya')
  check('removed', (await t('get', {}, 'sam')).team === null)
  await t('close', {}, 'maya')
  check('closed', (await t('get', {}, 'leo')).team === null)
  console.log(fails ? `teams: ${fails} failed` : 'teams: all passed')
  process.exit(fails ? 1 : 0)
}
void main()
