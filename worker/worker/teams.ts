// Teams: a captain and up to four teammates, with chat, saved match records, a saved lineup, and the AI opponent teams
// that moderators build. Match records arrive only from the team room (never from a browser), through internal routes.
import { Fail, type Accounts, overall, confO } from './accounts'
/** The rating shown in a team room, read from the account's saved progress (never from a number the browser sends). */
function roomRating(p: any) {
  const sr: Record<string, number> = {}
  for (const k of ['math', 'biology', 'chemistry', 'physics', 'energy', 'earth-space'])
    if (confO(+p?.n?.[k] || 0) > 0 && Number.isFinite(+p.r?.[k])) sr[k] = Math.min(10, Math.max(0, +p.r[k]))
  const ov = overall(p)
  return { elo: ov == null ? null : Math.round(Math.min(10, Math.max(0, ov)) * 1000) / 1000, sr }
}
import {
  botAnswer,
  cleanStats,
  newBot,
  plainName,
  tallyRating,
  totals,
  type Imported,
  type TeamBot,
  botForget,
  cleanMains,
  cleanStyle,
} from '../src/teambots'
import { matchMins, SUBS, type MatchRec, type Side } from '../src/teamstats'

export const MAX_MEMBERS = 5,
  KEEP_MATCHES = 200,
  KEEP_CHAT = 300,
  PER_MINUTE = 20,
  MAX_AI = 100
export const TEAM_TABLES = [
  `CREATE TABLE IF NOT EXISTS squads(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, captain TEXT UNIQUE, code TEXT UNIQUE)`,
  `CREATE TABLE IF NOT EXISTS squadm(name TEXT PRIMARY KEY, squad INTEGER)`,
  `CREATE TABLE IF NOT EXISTS teamx(squad INTEGER PRIMARY KEY, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS tchat(id INTEGER PRIMARY KEY AUTOINCREMENT, squad INTEGER, name TEXT, ts INTEGER, kind TEXT, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS treport(id INTEGER PRIMARY KEY AUTOINCREMENT, squad INTEGER, msg INTEGER, by TEXT, who TEXT, text TEXT, ts INTEGER)`,
  `CREATE TABLE IF NOT EXISTS tvs(id INTEGER PRIMARY KEY AUTOINCREMENT, squad INTEGER, ts INTEGER, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS tmatch(id INTEGER PRIMARY KEY AUTOINCREMENT, squad INTEGER, ts INTEGER, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS aiteams(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT)`,
]
const uname = (v: any) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
const clean = (v: any, n: number) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
const newCode = () =>
  [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('')
const parse = <T>(s: string | undefined, d: T): T => {
  try {
    return s ? JSON.parse(s) : d
  } catch {
    return d
  }
}

export const teamOf = (A: Accounts, me: string) =>
  A.one('SELECT s.* FROM squadm m JOIN squads s ON s.id = m.squad WHERE m.name = ?', me)
interface Extra {
  note: string
  lineup: string[]
  plan: string[]
  bots: TeamBot[]
  invites: string[]
  imports: Imported[]
}
const extra = (A: Accounts, id: number): Extra => ({
  note: '',
  lineup: [],
  plan: [],
  bots: [],
  invites: [],
  imports: [],
  ...parse(A.one('SELECT data FROM teamx WHERE squad = ?', id)?.data, {}),
})
const setExtra = (A: Accounts, id: number, p: object) =>
  A.run('INSERT OR REPLACE INTO teamx(squad, data) VALUES(?,?)', id, JSON.stringify({ ...extra(A, id), ...p }))
/** Invitations waiting for this account. */
export const invitesFor = (A: Accounts, me: string): { squad: number; name: string; captain: string }[] =>
  A.rows(
    'SELECT s.id, s.name, s.captain, x.data FROM squads s JOIN teamx x ON x.squad = s.id ORDER BY s.name LIMIT 2000'
  )
    .filter((r: any) => (parse<any>(r.data, {}).invites || []).includes(me))
    .map((r: any) => ({ squad: r.id, name: r.name, captain: r.captain }))
const names = (A: Accounts, id: number): string[] =>
  A.rows('SELECT name FROM squadm WHERE squad = ? ORDER BY name', id).map((r: any) => r.name)
function drop(A: Accounts, id: number) {
  for (const t of ['squadm', 'teamx', 'tchat', 'treport', 'tmatch', 'tvs'])
    A.run(`DELETE FROM ${t} WHERE squad = ?`, id)
  A.run('DELETE FROM squads WHERE id = ?', id)
}
function leave(A: Accounts, id: number, name: string) {
  A.run('DELETE FROM squadm WHERE name = ? AND squad = ?', name, id)
  const x = extra(A, id)
  setExtra(A, id, { lineup: x.lineup.filter(n => n !== name) })
}
/** Seats that are taken for good. A bot standing in for someone in an imported file gives its place up when they arrive. */
const seatsTaken = (A: Accounts, id: number) => names(A, id).length + extra(A, id).bots.filter(b => !b.standIn).length
/** Moves a stand-in bot's results to the teammate it was holding them for, and retires the bot. */
function claim(A: Accounts, id: number, botId: string, user: string) {
  const x = extra(A, id)
  setExtra(A, id, {
    bots: x.bots.filter(b => b.id !== botId),
    imports: x.imports.map(i => (i.who === botId ? { ...i, who: user } : i)),
  })
}
function addMember(A: Accounts, id: number, me: string) {
  A.run('INSERT INTO squadm VALUES(?,?)', me, id)
  const x = extra(A, id),
    mine = x.bots.find(b => b.standIn && plainName(b.standIn) === plainName(me))
  setExtra(A, id, { invites: x.invites.filter(n => n !== me) })
  post(A, id, me, 'sys', { text: `@${me} joined the team.` })
  if (mine) {
    claim(A, id, mine.id, me)
    post(A, id, me, 'sys', { text: `The results held for ${mine.standIn} are now @${me}’s.` })
  }
}
/** An account is being deleted: captaincy passes on, and an empty team closes. */
export function teamForget(A: Accounts, name: string) {
  const s = teamOf(A, name)
  if (!s) return
  leave(A, s.id, name)
  if (s.captain !== name) return
  const next = names(A, s.id)[0]
  if (next) A.run('UPDATE squads SET captain = ? WHERE id = ?', next, s.id)
  else drop(A, s.id)
}

const chat = (A: Accounts, id: number) =>
  A.rows('SELECT id, name, ts, kind, data FROM tchat WHERE squad = ? ORDER BY id DESC LIMIT 80', id)
    .reverse()
    .map((r: any) => ({ id: r.id, name: r.name, ts: r.ts, kind: r.kind, ...parse<any>(r.data, {}) }))
function post(A: Accounts, id: number, name: string, kind: string, data: object) {
  A.run(
    'INSERT INTO tchat(squad, name, ts, kind, data) VALUES(?,?,?,?,?)',
    id,
    name,
    Date.now(),
    kind,
    JSON.stringify(data)
  )
  A.run(
    'DELETE FROM tchat WHERE squad = ? AND id NOT IN (SELECT id FROM tchat WHERE squad = ? ORDER BY id DESC LIMIT ?)',
    id,
    id,
    KEEP_CHAT
  )
}
/** Match records without the question text (that is fetched one match at a time). */
const matches = (A: Accounts, id: number): MatchRec[] =>
  A.rows('SELECT id, data FROM tmatch WHERE squad = ? ORDER BY id DESC LIMIT ?', id, KEEP_MATCHES)
    .map((r: any) => {
      const m = parse<MatchRec>(r.data, null as any)
      return m && { ...m, id: r.id, qs: m.qs.map(({ tu: _a, ans: _b, bn: _c, ba: _d, ...q }) => q) }
    })
    .filter(Boolean)

const WEEK = (t: number) => Math.floor((t - 4 * 864e5) / (7 * 864e5))
const online = (A: Accounts, name: string, seen: number) => Date.now() - seen < 60000 || !!A.playing(name)
/** Teammates see each other's ratings and how much they answered this week, never their practice history. */
function member(A: Accounts, name: string, captain: string) {
  const u = A.one('SELECT profile, seen FROM users WHERE name = ?', name) || {},
    p = parse<any>(u.profile, {}) || {}
  const r: Record<string, number> = {},
    n: Record<string, number> = {}
  for (const k of SUBS)
    if (Number(p.n?.[k]) > 0 && Number.isFinite(+p.r?.[k])) {
      r[k] = +p.r[k]
      n[k] = +p.n[k]
    }
  const squad = A.one('SELECT squad FROM squadm WHERE name = ?', name)?.squad
  // a subject never practised here is filled in from imported results, if there are any
  for (const [k, t] of Object.entries(totals(extra(A, squad).imports, name)))
    if (k !== 'all' && !n[k]) {
      r[k] = tallyRating(t)
      n[k] = t.ok + t.wrong + t.neg
    }
  const snap = parse<any>(A.one('SELECT data FROM snap WHERE name = ? AND wk = ?', name, WEEK(Date.now()))?.data, null)
  return {
    name,
    captain: name === captain,
    r,
    n,
    online: online(A, name, u.seen || 0),
    week: snap ? Math.max(0, (p.st?.tu || 0) - (snap.st?.tu || 0)) : 0,
  }
}
const aiRows = (A: Accounts) =>
  A.rows('SELECT id, data FROM aiteams ORDER BY id').map((r: any) => ({ ...parse<any>(r.data, {}), id: r.id }))
const allowed = (t: any, squad: number) =>
  t.status === 'published' && (t.to === 'all' || (Array.isArray(t.to) && t.to.includes(squad)))
function view(A: Accounts, me: string) {
  const s = teamOf(A, me)
  if (!s)
    return {
      team: null,
      invites: invitesFor(A, me),
    }
  const x = extra(A, s.id),
    members = names(A, s.id).map(n => member(A, n, s.captain))
  return {
    team: {
      id: s.id as number,
      name: s.name,
      captain: s.captain,
      code: s.code,
      you: me,
      members,
      // a bot's subject ratings stay on the server: only its overall level is shown
      bots: x.bots.map(({ h: _h, r: _r, n: _n, ...b }) => b),
      invited: s.captain === me ? x.invites : [],
      imports: x.imports,
      note: x.note,
      lineup: x.lineup,
      plan: x.plan,
      chat: chat(A, s.id),
      matches: matches(A, s.id),
      versus: A.rows('SELECT data FROM tvs WHERE squad = ? ORDER BY id DESC LIMIT ?', s.id, KEEP_MATCHES)
        .map((r: any) => parse<any>(r.data, null))
        .filter(Boolean),
      ai: aiRows(A)
        .filter(t => allowed(t, s.id))
        .map(({ to: _t, status: _s, ...t }) => t),
    },
  }
}

/** A tidied AI team, or a refusal. */
export function cleanAi(t: any) {
  const name = clean(t?.name, 30)
  if (!name) throw new Fail(400, 'Give the AI team a name.')
  const players = (Array.isArray(t.players) ? t.players : []).slice(0, 5).map((p: any, i: number) => ({
    name: clean(p?.name, 16) || `Player ${i + 1}`,
    level: Math.round(Math.min(10, Math.max(1, +p?.level || 5)) * 2) / 2,
    main: [...new Set<string>((Array.isArray(p?.main) ? p.main : []).filter((s: any) => SUBS.includes(s)))].slice(0, 2),
  }))
  if (players.length !== 5) throw new Fail(400, 'An AI team has five players.')
  if (new Set(players.map((p: any) => p.name.toLowerCase())).size !== 5)
    throw new Fail(400, 'Each player needs a different name.')
  return {
    name,
    players,
    buzz: ['patient', 'balanced', 'aggressive'].includes(t.buzz) ? t.buzz : 'balanced',
    chat: ['off', 'quiet', 'chatty'].includes(t.chat) ? t.chat : 'quiet',
    to: t.to === 'all' || !Array.isArray(t.to) ? 'all' : t.to.map(Number).filter(Number.isInteger).slice(0, 200),
    status: t.status === 'published' ? 'published' : 'draft',
  }
}

/** Routes the team room uses. index.ts blocks /api/internal/ from outside. */
export async function roomRoutes(A: Accounts, path: string, b: any): Promise<any> {
  if (path === 'room-auth') {
    const me = await A.who(String(b.auth || '')),
      s = teamOf(A, me)
    let p: any = null
    try {
      p = JSON.parse(A.one('SELECT profile FROM users WHERE name = ?', me)?.profile || 'null')
    } catch {
      /* unreadable profile: unrated */
    }
    return { name: me, squad: s?.id ?? null, mod: A.modName(me), rating: roomRating(p) }
  }
  if (path === 'room-rating') {
    let p: any = null
    try {
      p = JSON.parse(A.one('SELECT profile FROM users WHERE name = ?', uname(b.user))?.profile || 'null')
    } catch {
      /* unrated */
    }
    return { rating: roomRating(p) }
  }
  if (path === 'bots') {
    const s = teamOf(A, uname(b.user))
    if (!s) throw new Fail(404, 'You’re not on a team.')
    return { squad: s.id, bots: extra(A, s.id).bots.map(({ h: _h, ...x }) => x) }
  }
  if (path === 'botans') {
    const by = new Map<number, any[]>()
    for (const a of (b.answers || []).slice(0, 2000)) by.set(+a.squad, [...(by.get(+a.squad) || []), a])
    // `keys` are all the answers of the game so far: whatever they counted before is taken back first
    const keys = new Set<string>((b.keys || []).slice(0, 2000).map(String)),
      out: { squad: number; id: string; level: number; r: Record<string, number> }[] = []
    for (const squad of new Set<number>([...by.keys(), ...(b.squads || []).map(Number)])) {
      if (!A.one('SELECT 1 AS x FROM squads WHERE id = ?', squad)) continue
      const bots = extra(A, squad).bots
      for (const bot of bots) botForget(bot, keys)
      for (const a of by.get(squad) || []) {
        const bot = bots.find(x => x.id === a.id)
        if (bot) botAnswer(bot, a)
      }
      setExtra(A, squad, { bots })
      out.push(...bots.map(x => ({ squad, id: x.id, level: x.level, r: x.r })))
    }
    return { ok: true, bots: out }
  }
  if (path === 'scrim') {
    // may this player start a match against this AI team, and with whom?
    const me = uname(b.user),
      row = aiRows(A).find(t => t.id === +b.id)
    if (!row) throw new Fail(404, 'That AI team is gone.')
    if (b.test) {
      if (!A.modName(me)) throw new Fail(403, 'Only a moderator can run a test match.')
      return { team: row, squad: 'Testers', four: [me], captain: me }
    }
    const s = teamOf(A, me)
    if (!s || s.captain !== me) throw new Fail(403, 'Only your team’s captain can start a team match.')
    if (!allowed(row, s.id)) throw new Fail(403, 'Your team can’t play that AI team.')
    const mine = names(A, s.id),
      four = (Array.isArray(b.four) ? b.four : [])
        .map(uname)
        .filter((n: string, i: number, a: string[]) => mine.includes(n) && a.indexOf(n) === i)
        .slice(0, 4),
      // the four who start, then whoever else is on the team as the sub; team bots fill what is left
      first = four.length ? four : mine.slice(0, 4),
      five = [...first, ...mine.filter(n => !first.includes(n))].slice(0, 5)
    return { team: row, squad: s.name, squadId: s.id, four: five, captain: me, bots: extra(A, s.id).bots }
  }
  if (path === 'match') {
    // a finished game: saved for each side that has at least two members of one team on it
    const { human, ...rec } = b.rec as Omit<MatchRec, 'side' | 'bots'> & { human?: Record<Side, boolean> }
    let saved = 0
    for (const side of ['A', 'B'] as Side[]) {
      const count = new Map<number, number>()
      for (const n of rec?.players?.[side] || []) {
        const id = A.one('SELECT squad FROM squadm WHERE name = ?', n)?.squad
        if (id != null) count.set(id, (count.get(id) || 0) + 1)
      }
      // the team's own bots count as teammates alongside at least one real member
      for (const [id, n] of count) {
        const bots = new Set(extra(A, id).bots.map(x => plainName(x.name)))
        count.set(id, n + (rec.players[side] || []).filter(p => p.startsWith('🤖') && bots.has(plainName(p))).length)
      }
      const top = [...count].sort((a, b2) => b2[1] - a[1])[0]
      if (!top || top[1] < 2) continue
      A.run(
        'INSERT INTO tmatch(squad, ts, data) VALUES(?,?,?)',
        top[0],
        rec.ts,
        JSON.stringify({ ...rec, side, bots: !human?.[side === 'A' ? 'B' : 'A'] })
      )
      saved++
      A.run(
        'DELETE FROM tmatch WHERE squad = ? AND id NOT IN (SELECT id FROM tmatch WHERE squad = ? ORDER BY id DESC LIMIT ?)',
        top[0],
        top[0],
        KEEP_MATCHES
      )
    }
    // teammates on opposite sides: kept once per team, for head-to-head figures
    const onSide = (side: Side) =>
      new Set(
        (rec?.players?.[side] || [])
          .map(n => A.one('SELECT squad FROM squadm WHERE name = ?', n)?.squad)
          .filter(x => x != null)
      )
    const inB = onSide('B')
    for (const squad of onSide('A')) {
      if (!inB.has(squad)) continue
      const slim = {
        ts: rec.ts,
        score: rec.score,
        mins: matchMins(rec),
        players: rec.players,
        qs: rec.qs.map(({ sub, ev, inn }) => ({ sub, ev, inn })),
      }
      A.run('INSERT INTO tvs(squad, ts, data) VALUES(?,?,?)', squad, rec.ts, JSON.stringify(slim))
      saved++
      A.run(
        'DELETE FROM tvs WHERE squad = ? AND id NOT IN (SELECT id FROM tvs WHERE squad = ? ORDER BY id DESC LIMIT ?)',
        squad,
        squad,
        KEEP_MATCHES
      )
    }
    return { saved }
  }
  throw new Fail(404, 'Not found')
}

export async function teams(A: Accounts, path: string, b: any, auth: string): Promise<any> {
  const me = await A.who(auth),
    s = teamOf(A, me)
  if (path.startsWith('mod/')) {
    await A.needMod(auth)
    if (path === 'mod/ai/list')
      return { list: aiRows(A), teams: A.rows('SELECT id, name, captain FROM squads ORDER BY name LIMIT 500') }
    if (path === 'mod/ai/save') {
      const t = cleanAi(b.team),
        id = +b.team?.id || 0
      if (id && A.one('SELECT 1 AS x FROM aiteams WHERE id = ?', id)) {
        A.run('UPDATE aiteams SET data = ? WHERE id = ?', JSON.stringify(t), id)
        return { id }
      }
      if (A.one('SELECT COUNT(*) AS c FROM aiteams').c >= MAX_AI)
        throw new Fail(429, 'Too many AI teams. Delete one first.')
      A.run('INSERT INTO aiteams(data) VALUES(?)', JSON.stringify(t))
      return { id: A.one('SELECT MAX(id) AS id FROM aiteams').id }
    }
    if (path === 'mod/ai/delete') {
      A.run('DELETE FROM aiteams WHERE id = ?', +b.id || 0)
      return { ok: true }
    }
    if (path === 'mod/reports')
      return {
        list: A.rows(
          'SELECT r.id, r.msg, r.by, r.who, r.text, r.ts, s.name AS team FROM treport r JOIN squads s ON s.id = r.squad ORDER BY r.id DESC LIMIT 200'
        ),
      }
    if (path === 'mod/reports/resolve') {
      const r = A.one('SELECT * FROM treport WHERE id = ?', +b.id || 0)
      if (r) {
        if (b.remove) A.run('DELETE FROM tchat WHERE id = ? AND squad = ?', r.msg, r.squad)
        A.run('DELETE FROM treport WHERE id = ?', r.id)
      }
      return { ok: true }
    }
    throw new Fail(404, 'Not found')
  }
  const need = () => {
    if (!s) throw new Fail(409, 'You’re not on a team.')
    return s
  }
  const needCaptain = () => {
    if (need().captain !== me) throw new Fail(403, 'Only the team’s captain can do that.')
    return s
  }
  switch (path) {
    case 'get':
      return view(A, me)
    case 'create': {
      if (s) throw new Fail(409, 'You’re already on a team. Leave it first.')
      const name = clean(b.name, 30)
      if (!name) throw new Fail(400, 'Give the team a name.')
      A.run('INSERT INTO squads(name, captain, code) VALUES(?,?,?)', name, me, newCode())
      A.run('INSERT INTO squadm VALUES(?,?)', me, A.one('SELECT id FROM squads WHERE captain = ?', me).id)
      return view(A, me)
    }
    case 'join': {
      if (s) throw new Fail(409, 'You’re already on a team. Leave it first.')
      const t = A.one('SELECT id FROM squads WHERE code = ?', clean(b.code, 12).toUpperCase())
      if (!t) throw new Fail(404, 'No team has that code.')
      if (seatsTaken(A, t.id) >= MAX_MEMBERS) throw new Fail(429, 'That team is full (five players).')
      addMember(A, t.id, me)
      return view(A, me)
    }
    case 'invite': {
      const t = needCaptain(),
        n = uname(b.user).replace(/^@/, ''),
        x = extra(A, t.id)
      if (!A.one('SELECT 1 AS x FROM users WHERE name = ?', n)) throw new Fail(404, `There is no account called @${n}.`)
      if (teamOf(A, n)) throw new Fail(409, `@${n} is already on a team.`)
      if (x.invites.length >= 10 && !x.invites.includes(n))
        throw new Fail(429, 'Too many invitations are waiting. Withdraw one first.')
      setExtra(A, t.id, { invites: [...x.invites.filter(v => v !== n), n] })
      return view(A, me)
    }
    case 'uninvite': {
      const t = needCaptain()
      setExtra(A, t.id, { invites: extra(A, t.id).invites.filter(v => v !== uname(b.user)) })
      return view(A, me)
    }
    case 'invite/accept':
    case 'invite/decline': {
      if (s) throw new Fail(409, 'You’re already on a team. Leave it first.')
      const id = +b.squad || 0,
        x = extra(A, id)
      if (!A.one('SELECT 1 AS x FROM squads WHERE id = ?', id) || !x.invites.includes(me))
        throw new Fail(404, 'That invitation was withdrawn.')
      if (path === 'invite/decline') setExtra(A, id, { invites: x.invites.filter(v => v !== me) })
      else {
        if (seatsTaken(A, id) >= MAX_MEMBERS) throw new Fail(429, 'That team is full (five players).')
        addMember(A, id, me)
      }
      return view(A, me)
    }
    case 'bot/add': {
      const t = needCaptain(),
        x = extra(A, t.id),
        name = clean(b.name, 16).replace('🤖', '').trim()
      if (names(A, t.id).length + x.bots.length >= MAX_MEMBERS)
        throw new Fail(429, 'That team is full (five players and bots).')
      if (!name) throw new Fail(400, 'Give the bot a name.')
      if (x.bots.some(v => plainName(v.name) === plainName(name))) throw new Fail(409, 'A bot already has that name.')
      setExtra(A, t.id, {
        bots: [...x.bots, newBot(newCode(), name, +b.level, cleanMains(b.main), b.style)],
      })
      return view(A, me)
    }
    case 'bot/edit': {
      // style and mains only: the rating is what the bot has earned
      const t = needCaptain(),
        x = extra(A, t.id),
        bot = x.bots.find(v => v.id === b.id)
      if (!bot) throw new Fail(404, 'That bot is no longer on the team.')
      if (b.style !== undefined) bot.style = cleanStyle(b.style)
      if (b.main !== undefined) bot.main = cleanMains(b.main)
      setExtra(A, t.id, { bots: x.bots })
      return view(A, me)
    }
    case 'bot/remove': {
      const t = needCaptain(),
        x = extra(A, t.id)
      setExtra(A, t.id, {
        bots: x.bots.filter(v => v.id !== b.id),
        imports: x.imports.filter(i => i.who !== b.id),
      })
      return view(A, me)
    }
    case 'import': {
      const t = needCaptain(),
        mine = names(A, t.id),
        ts = Date.now()
      const left: string[] = []
      for (const row of (Array.isArray(b.rows) ? b.rows : []).slice(0, 12)) {
        const csv = clean(row?.csv, 30),
          stats = cleanStats(row?.stats),
          to = uname(row?.to)
        if (!csv || !Object.keys(stats).length || row?.to === 'skip') continue
        const x = extra(A, t.id)
        let who = mine.includes(to) ? to : ''
        if (!who) {
          // not on the team yet: a bot holds the results until they are
          let bot = x.bots.find(v => v.standIn && plainName(v.standIn) === plainName(csv))
          if (!bot) {
            if (mine.length + x.bots.length >= MAX_MEMBERS) {
              left.push(csv)
              continue
            }
            bot = { ...newBot(newCode(), csv.slice(0, 16), 5, []), standIn: csv }
            x.bots.push(bot)
          }
          who = bot.id
          const imports = [...x.imports, { ts, who, csv, stats }]
          for (const [k, tally] of Object.entries(totals(imports, who)))
            if (k !== 'all') {
              bot.r[k] = tallyRating(tally)
              bot.n[k] = tally.ok + tally.wrong + tally.neg
              delete bot.h[k]
            }
          bot.level = Math.round((SUBS.reduce((a, k) => a + (bot!.r[k] ?? 5), 0) / SUBS.length) * 2) / 2
        }
        setExtra(A, t.id, { bots: x.bots, imports: [...x.imports, { ts, who, csv, stats }].slice(-100) })
      }
      return { ...view(A, me), left }
    }
    case 'import/claim': {
      const t = needCaptain(),
        n = uname(b.user)
      if (!names(A, t.id).includes(n) || !extra(A, t.id).bots.some(v => v.id === b.bot && v.standIn))
        throw new Fail(400, 'Pick a teammate.')
      claim(A, t.id, String(b.bot), n)
      return view(A, me)
    }
    case 'leave': {
      if (!s) return view(A, me)
      if (s.captain === me && names(A, s.id).length > 1)
        throw new Fail(409, 'Hand over captaincy first, or close the team.')
      if (s.captain === me) drop(A, s.id)
      else {
        leave(A, s.id, me)
        post(A, s.id, me, 'sys', { text: `@${me} left the team.` })
      }
      return view(A, me)
    }
    case 'close': {
      drop(A, needCaptain().id)
      return view(A, me)
    }
    case 'remove': {
      const t = needCaptain(),
        n = uname(b.user)
      if (n === me) throw new Fail(400, 'To leave, hand over captaincy first.')
      leave(A, t.id, n)
      return view(A, me)
    }
    case 'handoff': {
      const t = needCaptain(),
        n = uname(b.user)
      if (n === me || !names(A, t.id).includes(n)) throw new Fail(400, 'Pick a teammate.')
      A.run('UPDATE squads SET captain = ? WHERE id = ?', n, t.id)
      post(A, t.id, me, 'sys', { text: `@${n} is now captain.` })
      return view(A, me)
    }
    case 'newcode': {
      const t = needCaptain()
      A.run('UPDATE squads SET code = ? WHERE id = ?', newCode(), t.id)
      return view(A, me)
    }
    case 'note': {
      const t = needCaptain()
      setExtra(A, t.id, { note: clean(b.text, 200) })
      return view(A, me)
    }
    case 'lineup': {
      const t = needCaptain(),
        mine = names(A, t.id)
      setExtra(A, t.id, {
        lineup: (Array.isArray(b.four) ? b.four : [])
          .map(uname)
          .filter((n: string, i: number, a: string[]) => mine.includes(n) && a.indexOf(n) === i)
          .slice(0, 4),
      })
      return view(A, me)
    }
    case 'plan': {
      const t = needCaptain(),
        x = extra(A, t.id),
        text = clean(b.text, 160)
      setExtra(A, t.id, {
        plan: (b.remove ? x.plan.filter(p => p !== text) : [...x.plan.filter(p => p !== text), text])
          .filter(Boolean)
          .slice(-8),
      })
      return view(A, me)
    }
    case 'chat': {
      const t = need()
      return {
        chat: chat(A, t.id),
        online: names(A, t.id).filter(n => online(A, n, A.one('SELECT seen FROM users WHERE name = ?', n)?.seen || 0)),
        note: extra(A, t.id).note,
      }
    }
    case 'chat/send': {
      const t = need()
      if (
        A.one('SELECT COUNT(*) AS c FROM tchat WHERE squad = ? AND name = ? AND ts > ?', t.id, me, Date.now() - 60000)
          .c >= PER_MINUTE
      )
        throw new Fail(429, 'Slow down a little.')
      if (b.kind === 'question') {
        const q = b.q || {},
          tu = clean(q.tu, 900),
          ans = clean(q.ans, 200)
        if (!tu || !ans) throw new Fail(400, 'No question to share.')
        post(A, t.id, me, 'question', { q: { sub: SUBS.includes(q.sub) ? q.sub : '', tu, ans } })
      } else if (b.kind === 'ready') {
        const text = clean(b.text, 120)
        if (!text) throw new Fail(400, 'Say what the check is for.')
        post(A, t.id, me, 'ready', {
          text,
          room: clean(b.room, 8)
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, ''),
          yes: [me],
          no: [],
        })
      } else {
        const text = clean(b.text, 500)
        if (!text) return { chat: chat(A, t.id) }
        post(A, t.id, me, 'msg', { text })
      }
      return { chat: chat(A, t.id) }
    }
    case 'chat/ready': {
      const t = need(),
        r = A.one(`SELECT data FROM tchat WHERE id = ? AND squad = ? AND kind = 'ready'`, +b.id || 0, t.id)
      if (!r) throw new Fail(404, 'That check is gone.')
      const d = parse<any>(r.data, {})
      d.yes = (d.yes || []).filter((n: string) => n !== me)
      d.no = (d.no || []).filter((n: string) => n !== me)
      ;(b.in ? d.yes : d.no).push(me)
      A.run('UPDATE tchat SET data = ? WHERE id = ?', JSON.stringify(d), +b.id)
      return { chat: chat(A, t.id) }
    }
    case 'chat/del': {
      const t = need(),
        r = A.one('SELECT name FROM tchat WHERE id = ? AND squad = ?', +b.id || 0, t.id)
      if (r && t.captain !== me && r.name !== me)
        throw new Fail(403, 'Only the captain can delete other people’s messages.')
      if (r) A.run('DELETE FROM tchat WHERE id = ?', +b.id)
      return { chat: chat(A, t.id) }
    }
    case 'chat/report': {
      const t = need(),
        r = A.one('SELECT name, data FROM tchat WHERE id = ? AND squad = ?', +b.id || 0, t.id)
      if (!r) throw new Fail(404, 'That message is gone.')
      const d = parse<any>(r.data, {})
      if (!A.one('SELECT 1 AS x FROM treport WHERE msg = ? AND by = ?', +b.id, me))
        A.run(
          'INSERT INTO treport(squad, msg, by, who, text, ts) VALUES(?,?,?,?,?,?)',
          t.id,
          +b.id,
          me,
          r.name,
          String(d.text || d.q?.tu || '').slice(0, 500),
          Date.now()
        )
      return { ok: true }
    }
    case 'match': {
      const t = need(),
        r = A.one('SELECT id, data FROM tmatch WHERE id = ? AND squad = ?', +b.id || 0, t.id)
      if (!r) throw new Fail(404, 'That match is gone.')
      return { match: { ...parse<any>(r.data, {}), id: r.id } }
    }
  }
  throw new Fail(404, 'Not found')
}
