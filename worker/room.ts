import { answerSecs } from '../src/answertime'
import { gradeList, LIST_RULE, bonusChoices, loose, mcGrade, qkey, quickGrade, readText, readTimes } from '../src/read'
import { gemini, hasAiKey } from './gemini'
import {
  bonusOdds,
  botGuess,
  botKnows,
  earliestIndex,
  planBot,
  topicEdge,
  type BotPlan,
  type BotStyle,
  sharedRolls,
} from '../src/botsim'
import {
  botLvl,
  botRatings,
  subWeights,
  ruleSubs,
  cleanRules,
  cleanTiming,
  DEFAULT_RULES,
  DEFAULT_TIMING,
  GAP_STOP_MS,
  OT_MS,
  gapStops,
  periodLabel,
  periodName,
  rulesText,
  sameRules,
  sameTiming,
  timingText,
  type Rules,
  type Timing,
} from '../src/rules'
type T = 'A' | 'B'
import {
  aiLine,
  CHAT,
  claimsNeg,
  cleanLine,
  fitsScore,
  HEARD,
  LINES,
  say1,
  threadLength,
  type Kind,
  type Standing,
  fresh,
  shape,
} from './banter'
import { defect } from './botcheck'
import { statLines, type Fig } from './botstats'
import { subName } from '../src/types'
import { teamRating } from '../src/winprob'
import { groupStrength, type LPlayer } from '../src/lineup'
import { playerRuns } from '../src/pace'
import { pressFallback, pressParse, pressPrompt, pressStats, type PressFacts, type PressLine } from '../src/press'
const BOT_NAMES = [
  'Ada',
  'Boyle',
  'Curie',
  'Darwin',
  'Euler',
  'Faraday',
  'Gauss',
  'Hopper',
  'Ibn Sina',
  'Joule',
  'Kepler',
  'Lovelace',
  'Mendel',
  'Noether',
  'Pascal',
  'Raman',
  'Sagan',
  'Tesla',
  'Volta',
  'Wu',
]
/** A typed bot name, cleaned, with the robot that marks it as a computer player. */
const botName = (v: any) => {
  const n = String(v ?? '')
    .replace(/🤖/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18)
  return n ? '🤖 ' + n : ''
}
const other = (t: T): T => (t === 'A' ? 'B' : 'A')
const pick = <X>(a: X[]) => a[Math.floor(Math.random() * a.length)]
/** An answer as it can be typed in chat: math markup and notes to the moderator taken off. */
const plain = (s: string) =>
  String(s ?? '')
    .replace(/\s*[([](?:accept|also|do not|don'?t|prompt)[^)\]]*[)\]]/gi, '')
    .replace(/\\(?:frac)\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\(?:times|cdot)/g, '×')
    .replace(/\\(?:text|mathrm)\{([^{}]*)\}/g, '$1')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[${}]/g, '')
    .trim()
/** The same answer the way different people type it: another accepted wording, different capitals, sometimes with "the". Never changes what it means. */
export function vary(ans: string, alts: string[] = []): string {
  const all = [ans, ...alts].map(x => plain(String(x))).filter(x => x && x.length <= 60)
  let a = !all.length ? plain(ans) : Math.random() < 0.6 ? all[0] : pick(all)
  const word = /^[A-Za-z][a-z]+(?:[ -][A-Za-z][a-z]+)*$/.test(a),
    r = Math.random() // only ordinary words are re-cased: DNA, pH, NaCl and numbers stay as written
  if (word) a = r < 0.45 ? a.toLowerCase() : r < 0.65 ? a[0].toUpperCase() + a.slice(1) : a
  if (word && Math.random() < 0.12 && !/^(the|an?) /i.test(a)) a = 'the ' + a
  return a
}
const SAY = {
  first: [
    'i think the answer is {a}',
    'I think it’s {a}',
    'pretty sure it’s {a}',
    'i’d say {a}',
    'my guess is {a}',
    'i think the answer is {a}, but check me',
  ],
  agree: ['yeah i think it’s {a} too', 'agreed, {a}', 'i think the answer is {a} as well', '+1, {a}'],
  differ: [
    'hmm, i think the answer is {a}',
    'wait, i had {a}',
    'not sure, could it be {a}?',
    'i think it’s actually {a}',
  ],
  asked: ['i think the answer is {a}', 'i’d go with {a}', 'still thinking {a}'],
  idk: ['no idea on this one', 'i don’t know this one', 'not a clue, sorry', 'no clue, your call'],
  back: ['i’ll go with what {n} said', 'i’ll go with {n} on this', 'what {n} said'],
}
const nm = (p: { name: string } | null | undefined) => (p ? p.name.replace('🤖', '').trim() : '')
const STYLES = ['balanced', 'aggressive', 'patient', 'specialist']
/** An argument in progress between bots: how many more replies it gets. */
interface Spat {
  left: number
}
const REPLY = {
  gg: ['gg!', 'gg, well played', 'good game', 'gg, that was fun', 'ggs all round'],
  hi: ['hey 👋', 'hi!', 'yo', 'hello hello', 'sup', 'hey, ready when you are'],
  luck: ['you too!', 'good luck, you’ll need it 😄', 'same to you', 'luck is for the other team', 'have a good one'],
  rival: [
    'bring it on 😄',
    'talk is cheap, buzz faster',
    'we’ll see 👀',
    'sure, sure',
    'worry about your own buzzer',
    'that’s cute. anyway',
    'you first, then',
    'keep that energy',
    'noted. ignored',
    'see you on the next toss-up',
    'bold words',
    'i’ll answer on the scoreboard',
  ],
  careful: ['ok, i’ll wait for more clues', 'got it, no wild buzzes from me… mostly'],
  question: [
    'ask me when the bonus comes',
    'no question in play yet',
    'i’ll tell you when there’s something to answer',
  ],
  thanks: ['anytime!', 'np 👍', '🙌', 'you got it', 'happy to help', 'all in a day’s buzzing'],
  listening: ['listening… i’ll buzz if i know it', 'can’t confer on a toss-up 🤐', 'on it, waiting for the clue'],
  soon: ['let’s hear the bonus first', 'wait for the read', 'bonus first, then opinions'],
  mate: [
    'on it',
    'sounds good',
    'ok 👍',
    'got you',
    'sure, if you stop negging',
    'fine by me',
    'your wish, my buzz',
    'ok but you owe me',
    'heard',
    'bet',
    'i was already doing that',
  ],
}
const RUN = ['read', 'win', 'ans', 'bgap', 'bonus']
const cl = (v: any, a: number, b: number) => Math.min(b, Math.max(a, Math.round(+v || a)))
interface Pl {
  id: string
  name: string
  seat: string | null
  ws: any
  elo: number | null
  sr?: Record<string, number>
  bot?: {
    level: number
    main?: string[]
    sr?: Record<string, number>
    style?: BotStyle
    chat?: 'off' | 'quiet' | 'chatty'
    /** A bot that belongs to a saved team: its rating is kept there and moves with what it answers. */
    tid?: { squad: number; id: string }
  }
  bench?: boolean
}
/** A change to the computer players. Anything but a new name waits for every other human captain to agree. */
type BotChange = {
  op: 'add' | 'remove' | 'set' | 'bench'
  seats: string[]
  level?: number
  main?: string[]
  name?: string
  on?: boolean
}
/** How long the person who made the room can be away before someone else becomes host. */
const OWNER_MS = 180000
const SUBS = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']

/** One Durable Object per room code. It owns the game: seats, clocks, buzz order, scoring, pause/break rules, chat. */
/** Seconds a player gets to answer after buzzing, based on how long the answer is (never under 2). Plain numbers in math/physics: 2 s and up. Other typed answers: about 2.4 s for a one-character answer up to 10 s for a long one (+2 s for formulas). Picking a lettered choice: 2 to 5 s. */
/** A room is kept in storage this long after its last change. */
const KEEP_MS = 12 * 3600_000,
  CHUNK = 30_000, // characters per stored value, well under the size limit even for non-Latin text
  LONG = new Set(['usedTu', 'qlog', 'exMap', 'chatLog']),
  NOT_SAVED = new Set(['state', 'env', 'pl', 'iv', 'last', 'tickN', 'dirty', 'stored', 'savedAt', 'savedSig'])
/** JSON that keeps Sets, Maps and the Infinity used in bot plans. */
const encode = (v: unknown) =>
  JSON.stringify(v, (_, x) =>
    x instanceof Set
      ? { $set: [...x] }
      : x instanceof Map
        ? { $map: [...x] }
        : x === Infinity || x === -Infinity
          ? { $num: String(x) }
          : x
  )
const decode = (s: string) =>
  JSON.parse(s, (_, x) =>
    x && typeof x === 'object' ? (x.$set ? new Set(x.$set) : x.$map ? new Map(x.$map) : x.$num ? Number(x.$num) : x) : x
  )

export class Room {
  pl = new Map<string, Pl>()
  host = ''
  cfg: { sizeA: number; sizeB: number; perMin: number; np: number; wpm: number; sub?: boolean } = {
    sizeA: 5,
    sizeB: 5,
    perMin: 8,
    np: 2,
    wpm: 160,
  }
  phase = 'lobby'
  half = 1
  clock = 0
  st = 'idle'
  score = { A: 0, B: 0 }
  qn = 0
  note = ''
  q: any = null
  ts = 0
  rt: number[] = []
  readEnd = 0
  dl = 0
  locked = new Set<T>()
  tried = new Set<string>()
  buzzer = ''
  turn: T | null = null
  intr = false
  cut = false
  bi = 0
  won: T | null = null
  paused = false
  pauseAt = 0
  req: Record<string, Set<T>> = {
    pause: new Set(),
    resume: new Set(),
    proceed: new Set(),
    start: new Set(),
    brk: new Set(),
    endsec: new Set(),
    endgame: new Set(),
  }
  endReq: 'sec' | 'game' | null = null
  chHold: { t: T; until: number } | null = null
  brkSeen = 0
  bplan: Record<string, BotPlan & { ws?: number; wd?: number; wd0?: boolean }> = {}
  botAt = 0
  botBonusAt = 0
  pauseMid = false
  bRush = 0
  botCh = new Set<string>()
  /** Questions a bot captain has already considered, and how many it has had checked this game. */
  screened = new Set<string>()
  screens = 0
  gr = 0
  ei = 0
  nw = 0
  nqw = 0
  last = Date.now()
  iv: any = null
  tickN = 0
  dirty = true
  ev: any[] = []
  tuD = { A: 0, B: 0 }
  bnD = { A: 0, B: 0 }
  chFail = { A: 0, B: 0 }
  reviewing = false
  sr = false
  fmtDone = new Set<string>()
  rq: Record<string, string | null> = { A: null, B: null }
  repl: any = null
  decide: any = null
  usedTu = new Set<string>()
  clk0 = 0
  clkB = 0
  asec = 5
  nq = 0
  typed = false
  bsa = false
  btyping = false
  judging = false
  ps: Record<string, { tu: number; neg: number; pts: number }> = {}
  bp = { A: 0, B: 0 }
  reread = false
  rules: Rules = { ...DEFAULT_RULES }
  prop: { by: T; rules: Rules } | null = null
  names: Record<T, string> = { A: 'Team A', B: 'Team B' }
  timing: Timing = { ...DEFAULT_TIMING }
  tprop: { by: T; timing: Timing } | null = null
  qlog: any[] = []
  gid = 0
  tmo: { kind: 'tu' | 'bn'; pid?: string; team?: T }[] = []
  bzAt = 0
  finalQ = 0
  psnap: { A: number; B: number }[] = []
  ownerGone = 0
  feed = '' // host = who made the room; feed = whose browser supplies questions and explanations (the host while connected)
  botReq: {
    id: number
    by: string
    byName: string
    ch: BotChange
    ok: Set<string>
    text: string
    until: number
  } | null = null
  reqN = 0
  botTalk = true
  queue: {
    at: number
    id: string
    scope: 'main' | 'team'
    text: string
    ping?: boolean
    spat?: { s: Spat; to: string }
  }[] = []
  talked: Record<string, number> = {}
  bsug: Record<string, { ok: boolean; k: string; idk?: boolean }> = {}
  // ---- team matches (worker/teams.ts) ----
  accOf: Record<string, string> = {}
  sat: Record<string, T> = {}
  saidRight = new Set<number>()
  scrim: { id: number; name: string; test: boolean } | null = null
  reserved: Record<string, string> = {} // account name -> seat held for them
  constructor(
    public state: any,
    public env: any
  ) {
    // the server can restart a room at any time (a deploy, a platform move, a crash): bring the game back first
    if (state?.storage) state.blockConcurrencyWhile(() => this.restore())
  }
  /** What is already in storage, so only what changed is written again. */
  stored = new Map<string, string>()
  savedAt = 0
  savedSig = ''
  /** Writes the room to storage. The long fields have their own entries so a busy game does not rewrite them all. */
  save() {
    const store = this.state?.storage
    if (!store) return
    this.savedAt = Date.now()
    const parts: Record<string, unknown> = { core: {} },
      core = parts.core as Record<string, unknown>
    for (const [k, v] of Object.entries(this)) {
      if (NOT_SAVED.has(k)) continue
      if (LONG.has(k)) parts[k] = v
      else core[k] = v
    }
    core.pl = [...this.pl.values()].map(({ ws: _ws, ...p }) => p)
    const put: Record<string, string> = {}
    for (const [k, v] of Object.entries(parts)) {
      const s = encode(v)
      if (this.stored.get(k) === s) continue
      this.stored.set(k, s)
      const n = Math.ceil(s.length / CHUNK) || 1
      for (let i = 0; i < n; i++) put[k + ':' + i] = s.slice(i * CHUNK, (i + 1) * CHUNK)
      put[k + ':n'] = String(n)
    }
    if (!Object.keys(put).length) return
    // the time is only stamped when something changed, so an idle room is not written over and over
    put.at = String(this.savedAt)
    const failed = (e: unknown) => {
      this.stored.clear()
      console.error('room save failed', e)
    }
    try {
      // storage takes at most 128 entries at a time
      const entries = Object.entries(put)
      for (let i = 0; i < entries.length; i += 128)
        void Promise.resolve(store.put(Object.fromEntries(entries.slice(i, i + 128)))).catch(failed)
    } catch (e) {
      failed(e)
    }
  }
  async restore() {
    try {
      const all: Map<string, string> = await this.state.storage.list(),
        at = Number(all.get('at'))
      if (!at) return
      if (Date.now() - at > KEEP_MS) return void (await this.state.storage.deleteAll())
      const read = (k: string) => {
        const n = Number(all.get(k + ':n'))
        if (!n) return undefined
        let s = ''
        for (let i = 0; i < n; i++) s += all.get(k + ':' + i) || ''
        this.stored.set(k, s)
        return decode(s)
      }
      const core: any = read('core')
      if (!core) return
      const { pl, ...fields } = core
      Object.assign(this, fields)
      for (const k of LONG) {
        const v = read(k)
        if (v !== undefined) (this as any)[k] = v
      }
      // bots come straight back; people take their seats again when their browser reconnects
      for (const p of pl as Pl[]) {
        if (p.bot) this.pl.set(p.id, { ...p, ws: null })
        else if (p.seat) this.gone.set(p.id, { seat: p.seat, elo: p.elo })
      }
      const away = Date.now() - at
      this.last = Date.now()
      this.ownerGone = Date.now()
      this.judging = false
      this.reviewing = false
      this.btyping = false
      this.pressBusy = false
      // a game in progress comes back paused, exactly where it was
      if (this.phase === 'play' && !this.paused) {
        this.paused = true
        this.pauseAt = at
        this.pauseMid = ['read', 'win', 'ans', 'bonus'].includes(this.st)
        if (this.st === 'ans' || this.st === 'bonus') this.dl = Math.max(this.dl, at + 5000)
      } else if (this.phase === 'break') this.dl += away
      for (const held of [this.chHold, this.decide, this.repl, this.botReq]) if (held) held.until += away
      if (this.paused) this.req.resume.clear()
    } catch (e) {
      console.error('room restore failed', e)
    }
  }
  async team_(path: string, body: unknown): Promise<any> {
    const r = await this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName('main')).fetch(
        new Request('https://do/api/internal/team-' + path, { method: 'POST', body: JSON.stringify(body) })
      ),
      j: any = await r.json()
    if (!r.ok) throw new Error(j?.error || 'Server error')
    return j
  }
  /** The browser proves who it is, so a finished match can be saved to the right team. A typed room name alone never counts. */
  async auth(p: Pl, tok: string) {
    if (!tok || !this.env.ACCOUNTS) return
    try {
      const j = await this.team_('room-auth', { auth: 'Bearer ' + tok })
      if (this.pl.get(p.id) !== p) return
      for (const [id, n] of Object.entries(this.accOf)) if (n === j.name && id !== p.id && this.pl.has(id)) return // one seat per account
      this.accOf[p.id] = j.name
      this.rate(p, j.rating)
      this.seatReserved(p)
      this.send(p, { t: 'authed', name: j.name })
    } catch {
      /* not signed in: the game plays on, the match just isn't counted for them */
    }
  }
  /** A signed-in player's rating comes from their account. Signed-out players show as unrated. */
  rate(p: Pl, r: { elo: number | null; sr: Record<string, number> } | undefined) {
    if (r) {
      p.elo = r.elo
      p.sr = r.sr
      this.dirty = true
    }
  }
  ratedAt: Record<string, number> = {}
  /** The browser says its rating changed: read it again from the account, at most every 15 seconds. */
  async rerate(p: Pl) {
    const n = this.accOf[p.id]
    if (!n || Date.now() - (this.ratedAt[p.id] || 0) < 15000) return
    this.ratedAt[p.id] = Date.now()
    try {
      const j = await this.team_('room-rating', { user: n })
      if (this.pl.get(p.id) === p) this.rate(p, j.rating)
    } catch {
      /* keep what we have */
    }
  }
  seatReserved(p: Pl) {
    const seat = this.reserved[this.accOf[p.id]]
    if (!seat || p.seat === seat) return
    if ([...this.pl.values()].some(x => x !== p && x.seat === seat)) return
    if (this.phase !== 'lobby' && p.seat) return
    p.seat = seat
    this.req.start.clear()
    this.dirty = true
    this.sys(`${p.name} took seat ${seat.replace('-C', '-Captain')}.`)
  }
  waitingFor() {
    const here = new Set([...this.pl.values()].map(x => x.seat))
    return Object.entries(this.reserved)
      .filter(([n, seat]) => !here.has(seat) && n !== this.alt)
      .map(([n]) => n)
  }
  /** With a sub, one seat of the team sits out: five seats mean four on the floor. On by default for five a side. */
  subOn(t: T) {
    const n = this.size(t)
    return n >= 2 && (this.cfg.sub ?? n === 5)
  }
  onTeam(t: T) {
    const no = (s: string) => (s[2] === 'C' ? 0 : +s[2])
    return [...this.pl.values()].filter(p => p.seat?.[0] === t).sort((a, b) => no(a.seat!) - no(b.seat!))
  }
  /** Keeps the floor at one fewer than the seats: the last seat sits if everyone is there, and comes straight in if someone leaves. */
  fixBench(t: T) {
    if (!this.subOn(t)) return
    const all = this.onTeam(t),
      limit = this.size(t) - 1
    let on = all.filter(p => !p.bench).length
    for (const p of [...all].reverse())
      if (on > limit && !p.bench && !p.seat!.endsWith('-C')) {
        p.bench = true
        on--
        this.sys(`${p.name} starts on the bench.`)
      }
    for (const p of all)
      if (on < limit && p.bench) {
        p.bench = false
        on++
        this.sys(`${p.name} comes in.`)
      }
  }
  swap(inn: Pl, out: Pl) {
    inn.bench = false
    out.bench = true
    this.sys(`${this.tn(inn.seat![0] as T)} substitution: ${inn.name} comes in for ${out.name}.`)
    this.dirty = true
  }
  /** How badly a player's last six toss-ups have gone: above 0 is a slump (negs), below 0 is a good run. */
  slump(id: string) {
    const last = playerRuns(this.qlog, id).slice(-6)
    return -last.reduce((a, v) => a + v, 0) / 4
  }
  /** At every break, a bot captain picks which of its bots sits: ratings, best subjects and every answer in this match
   *  decide how strong each floor is, and a bot on a bad run is that much more likely to be pulled. */
  botSubs(T: T) {
    if (!this.subOn(T) || this.subbed[T]) return
    this.subbed[T] = true
    const all = this.onTeam(T),
      spare = all.find(p => p.bench && p.bot)
    if (!spare) return
    const log = this.qlog.filter(e => e.q).map(e => ({ sub: e.q.sub, d: e.q.d, bd: e.q.bd, void: e.void, ev: e.ev })),
      as = (p: Pl): LPlayer => ({ id: p.id, name: p.name, sr: p.bot?.sr || p.sr, base: p.bot?.level ?? p.elo }),
      on = all.filter(p => !p.bench),
      now = groupStrength(on.map(as), log)
    let best: Pl | null = null,
      gain = 0.25
    for (const out of on) {
      if (!out.bot || out.seat!.endsWith('-C')) continue
      const floor = on.map(p => as(p === out ? spare : p)),
        g = groupStrength(floor, log) - now + 0.5 * (this.slump(out.id) - this.slump(spare.id))
      if (g > gain) ((gain = g), (best = out))
    }
    if (!best) return this.sys(`${this.tn(T)} captain keeps the same lineup.`)
    this.swap(spare, best)
  }
  /** Seats the bots saved on the captain's team, with the ratings they have earned. */
  async teamBots(p: Pl, side: T) {
    const user = this.accOf[p.id]
    if (!user) return this.send(p, { t: 'err', text: 'Sign in to bring your team’s bots.' })
    let j: any
    try {
      j = await this.team_('bots', { user })
    } catch (e: any) {
      return this.send(p, { t: 'err', text: String(e?.message || e) })
    }
    if (this.phase !== 'lobby') return
    if (!j.bots.length)
      return this.send(p, { t: 'err', text: 'Your team has no bots yet. Add them on the Teams page.' })
    for (const b of j.bots) {
      if (this.bots().some(x => x.bot!.tid?.id === b.id)) continue
      const seat = this.openSeats([side])[0]
      if (!seat) break
      this.seatTeamBot(seat, j.squad, b)
    }
    this.req.start.clear()
    this.dirty = true
  }
  seatTeamBot(seat: string, squad: number, b: any) {
    this.addBot(seat, b.level, b.main, b.name)
    const x = [...this.pl.values()].find(x => x.seat === seat)
    if (!x?.bot) return
    x.bot.tid = { squad, id: b.id }
    x.bot.style = b.style
    x.bot.sr = { ...x.bot.sr, ...b.r }
    x.elo = b.level
  }
  /** The next round of the post-game press conference. */
  async pressNext() {
    if (this.pressBusy || this.phase !== 'over') return
    this.pressBusy = true
    const gid = this.gid
    this.sendPress()
    const facts: PressFacts = {
      teams: `${this.tn('A')} v ${this.tn('B')}`,
      score: `${this.score.A}-${this.score.B}`,
      players: Object.entries(this.sat).map(([id, t]) => ({
        name: this.satName[id] || this.name(id),
        team: this.tn(t),
        side: t,
        bot: id.startsWith('bot'),
        pts: this.ps[id]?.pts || 0,
        negs: this.ps[id]?.neg || 0,
        heard: this.heard()[id] || 0,
        ...pressStats(
          this.qlog.map(e => ({ sub: e.q.sub, ev: e.ev })),
          id
        ),
      })),
    }
    let lines: PressLine[] = [],
      note = hasAiKey(this.env) ? '' : 'no AI key is set on the server'
    if (hasAiKey(this.env) && this.pressCalls++ < 30)
      try {
        const raw = await gemini(this.env, pressPrompt(facts, this.press), {
          json: true,
          temp: 1,
          maxTokens: 2048,
          effort: 'low',
          signal: AbortSignal.timeout(15000),
        })
        lines = pressParse(raw, facts)
        if (!lines.length) note = 'the AI reply couldn’t be read'
      } catch (e) {
        note = String((e as Error)?.message || e).slice(0, 160)
      }
    else if (!note) note = 'this conference has used its AI allowance'
    if (this.gid !== gid) return
    this.press = [...this.press, ...(lines.length ? lines : pressFallback(facts, this.press))].slice(-60)
    this.pressBusy = false
    this.pressNote = note
    this.sendPress()
  }
  sendPress(p?: Pl) {
    const m = { t: 'press', lines: this.press, busy: this.pressBusy, note: this.pressNote }
    if (p) this.send(p, m)
    else this.all(m)
  }
  /** Sets the room up as a match against a moderator-built AI team. */
  async setScrim(p: Pl, m: any) {
    const ok = () => this.phase === 'lobby' && p.id === this.host && !this.scrim
    if (!ok() || !this.accOf[p.id]) return
    let j: any
    try {
      j = await this.team_('scrim', { user: this.accOf[p.id], id: m.id, four: m.four, test: !!m.test })
    } catch (e: any) {
      return this.send(p, { t: 'err', text: String(e?.message || e) })
    }
    if (!ok()) return
    const test = !!m.test,
      t = j.team
    this.scrim = { id: t.id, name: t.name, test }
    for (const b of this.bots()) this.pl.delete(b.id)
    for (const x of this.pl.values()) x.seat = null
    const spare = !test && t.players.length > 4
    this.cfg = { ...this.cfg, sizeA: test ? 1 : 5, sizeB: spare ? 5 : 4, sub: !test }
    this.names = {
      A: j.squad.toLowerCase() === t.name.toLowerCase() ? j.squad.slice(0, 20) + ' (us)' : j.squad.slice(0, 24),
      B: t.name.slice(0, 24),
    }
    t.players
      .slice(0, spare ? 5 : 4)
      .forEach((x: any, i: number) =>
        this.addBot(i ? 'B-' + i : 'B-C', x.level, x.main, x.name, { style: t.buzz, chat: t.chat })
      )
    const four: string[] = j.four,
      lead = four.includes(j.captain) ? j.captain : four[0]
    this.reserved = {}
    let i = 1
    for (const n of four) this.reserved[n] = n === lead ? 'A-C' : 'A-' + i++
    this.alt = four[4] || ''
    for (const b of (j.bots || []) as any[]) {
      if (i > 4) break
      this.seatTeamBot('A-' + i++, j.squadId, b)
    }
    for (const x of this.humans()) this.seatReserved(x)
    this.req.start.clear()
    this.dirty = true
  }
  /** Saves a finished game for any team with two or more members on a side. */
  record() {
    if (!this.env.ACCOUNTS || this.scrim?.test) return
    this.recordBots()
    // only a signed-in account is recorded under a bare username; everyone else is labelled, so a typed or bot name can't stand in for a teammate
    const at = (id: string) => {
      if (this.accOf[id]) return this.accOf[id]
      const n = this.pl.get(id)?.name || this.satName[id] || this.name(id)
      return id.startsWith('bot') ? (n.startsWith('🤖') ? n : `${n} (bot)`) : `${n} (guest)`
    }
    const players = { A: [] as string[], B: [] as string[] },
      human = { A: false, B: false }
    for (const [id, t] of Object.entries(this.sat)) {
      const n = at(id)
      if (!players[t].includes(n)) players[t].push(n)
      if (!id.startsWith('bot')) human[t] = true
    }
    const qs = this.qlog
      .filter(e => !e.void && e.q)
      .map((e, i) => {
        const ev = e.ev.filter((x: any) => x.ch !== 'voided'),
          bn = ev.filter((x: any) => x.kind === 'bn').pop(),
          lost = this.tmo_[e.qn]
        return {
          n: i + 1,
          half: e.per,
          sub: e.q.sub,
          topic: e.q.topic || '',
          inn: e.in.map(at),
          before: [e.score.A - e.tuD.A - e.bnD.A, e.score.B - e.tuD.B - e.bnD.B],
          ev: ev
            .filter((x: any) => x.kind === 'tu')
            .map((x: any) => ({
              s: x.team,
              who: at(x.pid),
              ok: !!x.ok,
              neg: !!x.neg,
              intr: !!x.intr,
              at: x.intr ? Math.min(1, Math.round(x.early * 100) / 100) : 1,
            })),
          bonus: bn
            ? { s: bn.team, ok: !!bn.ok, said: !bn.ok && this.saidRight.has(e.qn) }
            : lost
              ? { s: lost, ok: false, said: this.saidRight.has(e.qn) }
              : null,
          tu: String(e.q.tu).slice(0, 700),
          ans: String(e.q.choices ? `${e.q.ans}) ${e.q.choices[e.q.ans]}` : e.q.ans).slice(0, 200),
          bn: e.bto || bn ? String(e.q.bn || '').slice(0, 700) : '',
          ba: e.bto || bn ? String(e.q.ba || '').slice(0, 200) : '',
        }
      })
    if (qs.length < 4) return
    const rec = {
      ts: Date.now(),
      aiId: this.scrim?.id ?? null,
      names: { ...this.names },
      score: { ...this.score },
      players,
      human,
      np: this.cfg.np,
      mins: Math.round((this.playedMs() / 60000) * 100) / 100,
      qs,
    }
    void this.team_('match', { rec })
      .then(j => {
        if (j.saved) this.sys('Match saved to your team’s stats.')
      })
      .catch(() => this.sys('This match could not be saved to team stats.'))
  }
  satName: Record<string, string> = {}
  teamR: [number, number] = [5, 5]
  satTid: Record<string, { squad: number; id: string }> = {}
  /** Names this game's answers, so a bot's record of them can be replaced after a ruling. */
  botGame = ''
  /** A teammate holding the fifth seat of a team match: they can join, but the game doesn't wait for them. */
  alt = ''
  subbed: Partial<Record<T, boolean>> = {}
  press: PressLine[] = []
  pressBusy = false
  pressCalls = 0
  pressNote = ''
  /** The chat is told once per team match who is missing; the lobby shows the live list. */
  waitSaid = false
  /** Sends what each saved-team bot answered, so its ratings move. A bonus is a team answer: shared by everyone on the floor. */
  recordBots() {
    if (!Object.keys(this.satTid).length || !this.env.ACCOUNTS || this.scrim?.test) return
    const answers: any[] = [],
      keys: string[] = []
    for (const e of this.qlog) {
      if (!e.q) continue
      for (const x of e.ev) {
        const bn = x.kind === 'bn',
          key = `${this.botGame}-${e.qn}-${x.kind}`,
          d = bn ? (e.q.bd ?? e.q.d) : e.q.d
        keys.push(key)
        if (e.void || x.ch === 'voided' || typeof d !== 'number') continue
        const floor = (e.in as string[]).filter(id => this.sat[id] === x.team),
          who = bn ? floor : [x.pid]
        for (const id of who) {
          const tid = this.satTid[id]
          if (!tid) continue
          answers.push({
            ...tid,
            key,
            sub: e.q.sub,
            d,
            ok: !!x.ok,
            mc: !!(bn ? bonusChoices(e.q) : e.q.choices),
            w: bn ? 0.6 / Math.max(1, floor.length) : 1,
            speed: bn ? 0.5 : x.intr ? 1 - Math.min(1, x.early ?? 1) : 0,
          })
        }
      }
    }
    if (!keys.length) return
    const squads = [...new Set(Object.values(this.satTid).map(t => t.squad))]
    void this.team_('botans', { answers, keys, squads })
      .then((j: any) => {
        // the bots at the table play at their new ratings from the next question
        for (const u of j?.bots || [])
          for (const p of this.bots())
            if (p.bot!.tid?.id === u.id && p.bot!.tid.squad === u.squad) {
              p.bot!.level = u.level
              p.bot!.sr = { ...p.bot!.sr, ...u.r }
              p.elo = u.level
              this.dirty = true
            }
      })
      .catch(() => {})
  }
  tmo_: Record<number, T> = {}

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 })
    const pair = new (globalThis as any).WebSocketPair(),
      [c, s] = Object.values(pair) as any[]
    this.attach(
      s,
      new URL(req.url).searchParams.get('n') || 'Player',
      new URL(req.url).searchParams.get('k') || '',
      new URL(req.url).searchParams.get('d') || ''
    )
    const until = Number(req.headers.get('x-guest-until')) // set by the Worker for guest codes only: hang up when the guest's time is over
    if (until > 0) this.guestTimer(s, new URL(req.url).searchParams.get('c') || '', until)
    return new Response(null, { status: 101, webSocket: c } as any)
  }
  send(p: Pl, m: any) {
    if (!p.ws) return
    try {
      p.ws.send(JSON.stringify(m))
    } catch {
      /* closed */
    }
  }
  humans() {
    return [...this.pl.values()].filter(p => !p.bot)
  }
  bots() {
    return [...this.pl.values()].filter(p => p.bot)
  }
  all(m: any, f?: (p: Pl) => boolean) {
    if (m.t === 'chat') m = { ...m, qn: this.qn, at: this.qn ? Date.now() - this.q0 : 0 }
    for (const p of this.pl.values()) if (!f || f(p)) this.send(p, m)
  }
  sys(text: string) {
    this.all({ t: 'chat', scope: 'main', sys: true, text })
  }
  team(p: Pl): T | null {
    return p.seat ? (p.seat[0] as T) : null
  }
  cap(t: T) {
    return [...this.pl.values()].find(p => p.seat === t + '-C')
  }
  seated(t: T) {
    return [...this.pl.values()].some(p => p.seat?.[0] === t)
  }
  size(t: T) {
    return t === 'A' ? this.cfg.sizeA : this.cfg.sizeB
  }
  elapsed() {
    return (this.paused ? this.pauseAt : Date.now()) - this.ts
  }
  name(id: string) {
    return this.pl.get(id)?.name || 'Someone'
  }

  /** Players on a browser that sends its private key come back as the same person (same id, so the same stats and, if it is still free, the same seat). The id shown to others is only a hash of that key. */
  gone = new Map<string, { seat: string; elo: number | null; bench?: boolean }>()
  attach(ws: any, name: string, key = '', duel = '') {
    ws.accept()
    const ok = /^[A-Za-z0-9_-]{8,64}$/.test(key)
    let h = 2166136261
    if (ok) for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
    const id = ok ? 'u' + (h >>> 0).toString(16).padStart(8, '0') : crypto.randomUUID().slice(0, 8),
      prev = this.pl.get(id),
      g = this.gone.get(id)
    const p: Pl = {
      id,
      name: name.slice(0, 20) || 'Player',
      seat: prev?.seat ?? null,
      ws,
      elo: prev?.elo ?? g?.elo ?? null,
      bench: prev?.bench ?? g?.bench,
    }
    if (prev) {
      try {
        prev.ws?.close()
      } catch {
        /* already closed */
      }
    } // the same person opened a second tab or reconnected: the new connection takes over
    let back = !!prev
    if (!prev && g) {
      const [tm, r] = g.seat.split('-')
      if ((r === 'C' ? 0 : +r) < this.size(tm as T) && ![...this.pl.values()].some(x => x.seat === g.seat)) {
        p.seat = g.seat
        back = true
      }
    }
    this.gone.delete(id)
    this.pl.set(id, p)
    if (id === this.host) this.ownerGone = 0
    else if (!this.host || (!this.pl.has(this.host) && Date.now() - this.ownerGone > OWNER_MS)) this.claim(id)
    // a 1v1 between friends: a fresh room becomes 1 on 1 and each of the two is seated as their team's captain
    if ((duel === 'A' || duel === 'B') && this.phase === 'lobby' && !p.seat) {
      this.cfg = { ...this.cfg, sizeA: 1, sizeB: 1 }
      for (const x of this.pl.values()) if (x.seat && x.seat[2] !== 'C') x.seat = null
      const seat = duel + '-C'
      if (![...this.pl.values()].some(x => x.seat === seat)) p.seat = seat
    }
    this.send(p, { t: 'hello', id })
    this.send(p, { t: 'logs', list: this.qlog.map(e => this.pub(e)) })
    if (this.press.length) this.sendPress(p)
    this.sys(
      `${p.name} ${back ? 'is back' : 'joined'}${back && p.seat ? ' in ' + p.seat.replace('-C', '-Captain') : ''}.`
    )
    this.dirty = true
    const was = this.feed
    this.pickFeed()
    if (was === id && this.feed === id && this.st === 'load') this.need() // the same person on a new connection has not seen the request
    if (!this.iv)
      this.iv = setInterval(() => {
        // one bad tick must not take the whole room down
        try {
          this.tick()
        } catch (e) {
          console.error('room tick failed', e)
        }
      }, 250)
    ws.addEventListener('message', (e: any) => {
      try {
        this.msg(p, JSON.parse(e.data))
      } catch {
        /* ignore bad message */
      }
    })
    ws.addEventListener('close', () => this.drop(p))
    ws.addEventListener('error', () => this.drop(p))
  }
  drop(p: Pl) {
    if (this.pl.get(p.id) !== p) return // a newer connection from the same person already replaced this one
    this.pl.delete(p.id)
    if (p.seat && !p.bot) this.gone.set(p.id, { seat: p.seat, elo: p.elo, bench: p.bench })
    this.sys(`${p.name} left.`)
    if (this.host === p.id) this.ownerGone = Date.now()
    if (this.botReq?.by === p.id) this.botReq = null
    this.pickFeed()
    this.req.start.clear()
    if (!this.humans().length) {
      this.queue = []
      this.botReq = null
      // nothing is thrown away: the game waits, paused, for someone to come back
      if (this.phase === 'play' && !this.paused) this.halt()
      clearInterval(this.iv)
      this.iv = null
    }
    this.dirty = true
    this.save()
  }
  claim(id: string) {
    this.host = id
    this.ownerGone = 0
  }
  pickFeed() {
    const f = this.pl.has(this.host) ? this.host : this.humans()[0]?.id || ''
    if (f !== this.feed) {
      this.feed = f
      if (f && this.st === 'load') this.need()
    }
  }
  /** The subject of the next toss-up, chosen HERE so it is exact. Each subject is drawn in line with its share in the question rules (equal shares when none were set): the subject furthest behind its share so far comes next, with a little randomness, so a game stays close to the set percentages instead of drifting like independent coin flips. Only subjects the captains selected ever come up. */
  subCnt: Record<string, number> = {}
  subCntKey = ''
  badQ = 0
  used: string[] = []
  chatLog: string[] = []
  aiAt = 0
  aiSaid = 0
  idleQn = -1
  /** The host, rather than the bot captains, decides when a break ends early. */
  hostBreak = false
  /** What the queued packets still hold, as last reported by the browser that supplies the questions. */
  pkInfo: { left: number; d: number; bq: number; key: string } | null = null
  /** The packet count while it limits the game: packets are being played in order and the report matches the queue.
   *  Once the queue is used up and AI-written questions have taken over, the clock is the only limit again. */
  pkLive() {
    const r = this.rules,
      p = this.pkInfo
    if (!r.ino || !r.pk.length || !p || p.key !== r.pk.join('\n')) return null
    if (!p.left && this.q && !r.pk.includes(this.q.pk || '')) return null
    return { left: p.left, d: p.d, bq: p.bq }
  }
  /** The subject of a voided toss-up: the question that replaces it is drawn from the same one. */
  redoSub = ''
  nextSub(): string {
    if (this.redoSub && ruleSubs(this.rules).includes(this.redoSub as any)) return this.redoSub
    const subs = ruleSubs(this.rules),
      w = subWeights(this.rules, subs),
      key = subs.join(',') + '|' + w.join(','),
      tot = w.reduce((a, b) => a + b, 0)
    if (this.subCntKey !== key) {
      this.subCntKey = key
      this.subCnt = {}
    } // the rules changed: count again from here
    const n = subs.reduce((a, s) => a + (this.subCnt[s] || 0), 0)
    let best = subs[0],
      bd = -Infinity
    subs.forEach((s, i) => {
      if (!(w[i] > 0)) return
      const d = (w[i] / tot) * (n + 1) - (this.subCnt[s] || 0) + (Math.random() - 0.5) * 0.6
      if (d > bd) {
        bd = d
        best = s
      }
    })
    return best
  }
  need(extra?: any) {
    const h = this.pl.get(this.feed)
    if (h)
      this.send(h, {
        t: 'need',
        used: [...this.usedTu].slice(-4000),
        rules: this.rules,
        ...(extra?.replace ? {} : { sub: this.nextSub(), strict: !!this.redoSub }),
        ...extra,
      })
  }
  tn(t: T) {
    return this.names[t]
  }
  /** True while the game clock is running: during questions, and between them while more than 2 minutes remain in the period. It stops for pauses, challenge reviews and replacement searches. */
  runs() {
    const hold = this.chHold && this.st !== 'bgap' && this.st !== 'bonus' // preparing a challenge never stops a bonus in progress: the clock runs until it is over
    if (this.paused || this.reviewing || this.repl || hold || this.decide || this.phase !== 'play') return false
    return (
      RUN.includes(this.st) ||
      ((this.st === 'gap' || this.st === 'load') &&
        this.half <= this.cfg.np &&
        (this.clock >= GAP_STOP_MS || !gapStops(this.cfg.np, this.half)))
    )
  } // overtime: never runs between questions
  q0 = 0 // when the current question began, so chat and typing can be replayed in time
  kb: Record<number, any[]> = {}
  kbCur: any = null // answer-box typing, per question, for live view and recordings
  keystroke(p: Pl, v: string) {
    const k =
      this.st === 'ans' && this.typed && p.id === this.buzzer
        ? 'tu'
        : this.st === 'bonus' && this.btyping && p.seat?.endsWith('-C') && this.team(p) === this.won
          ? 'bn'
          : null
    if (!k || this.judging) return
    const list = (this.kb[this.qn] ||= [])
    if (!this.kbCur || !list.includes(this.kbCur) || this.kbCur.k !== k || this.kbCur.pid !== p.id)
      list.push((this.kbCur = { k, pid: p.id, name: p.name, t0: Date.now(), at: Date.now() - this.q0, f: [] }))
    v = v.slice(0, 120)
    if (this.kbCur.f.length < 600) this.kbCur.f.push([Date.now() - this.kbCur.t0, v])
    this.all({ t: 'kb', v, name: p.name, qn: this.qn, k, pid: p.id }, x => x.id !== p.id)
  }
  /** What a client may see of a finished question. */
  exMap: Record<number, string> = {} // AI explanations by question number
  bnSeen = false // the bonus of the current question was read out (even if it then ended with no answer)
  pub(e: any) {
    const q = e.q
    return {
      kb: this.kb[e.qn]?.map(({ k, name, at, f }) => ({ k, name, at, f })),
      ex: this.exMap[e.qn] || undefined,
      qn: e.qn,
      per: e.per,
      clk: e.clk,
      clk0: e.clk0,
      sub: q.sub,
      topic: q.topic,
      ai: !!q.ai,
      dr: !!q.dr,
      d: q.d,
      bd: q.bd,
      tu: q.tu,
      choices: q.choices || null,
      ans: q.ans,
      bn: q.bn || null,
      bc: bonusChoices(q),
      ba: q.ba ?? null,
      won: e.won,
      in: e.in,
      rt: e.rt,
      void: !!e.void,
      msg: e.msg,
      bto: !!e.bto,
      score: e.score,
      tuD: e.tuD,
      bnD: e.bnD,
      ei: e.ei,
      nw: e.nw,
      nq: e.nqw,
      ev: e.ev.map((x: any) => ({
        id: x.id,
        kind: x.kind,
        team: x.team,
        name: x.name,
        seat: x.seat,
        pid: x.pid,
        k: x.k,
        ok: x.ok,
        neg: x.neg,
        ch: x.ch || null,
        intr: x.intr,
        early: x.early,
        wf: x.wf,
        wi: x.wi,
        rel: x.rel,
      })),
    }
  }
  /**
   * The question in progress, for the graphs, momentum and performance figures: they move as soon as a buzz is ruled on.
   * It carries no question text and no answers, since the other team may still be able to answer.
   */
  liveEntry() {
    if (!this.q || !this.qn || !this.ev.length || this.qlog.some(x => x.qn === this.qn)) return null
    const q = this.q
    return {
      live: true,
      // open: the toss-up can still be answered, so it doesn't count as a played question yet
      open: !this.won && ['read', 'win', 'ans'].includes(this.st),
      qn: this.qn,
      per: this.half,
      clk: this.clock,
      clk0: this.clk0,
      sub: q.sub,
      d: q.d,
      bd: q.bd,
      dr: !!q.dr,
      ai: !!q.ai,
      choices: !!q.choices,
      bc: !!bonusChoices(q),
      bn: !!q.bn,
      won: this.won,
      in: this.whoIn(),
      rt: this.teamR,
      void: this.qVoid,
      score: { ...this.score },
      tuD: this.tuD,
      bnD: this.bnD,
      bto: this.tmo.some(x => x.kind === 'bn'),
      ev: this.ev.map(x => ({
        kind: x.kind,
        team: x.team,
        name: x.name,
        seat: x.seat,
        pid: x.pid,
        ok: x.ok,
        neg: x.neg,
        ch: x.ch || null,
        intr: x.intr,
        early: x.early,
        wf: x.wf,
      })),
    }
  }
  logQ(msg: string) {
    {
      const x = this.tmo.find(y => y.kind === 'bn')
      if (x?.team) this.tmo_[this.qn] = x.team
    }
    const rec = {
      clk0: this.clk0,
      qn: this.qn,
      per: this.half,
      clk: this.clock,
      q: this.q,
      ei: this.ei,
      nw: this.nw,
      nqw: this.nqw,
      won: this.won,
      msg,
      ev: this.ev,
      tuD: this.tuD,
      bnD: this.bnD,
      bto: this.tmo.some(x => x.kind === 'bn'),
      score: { ...this.score },
      in: this.whoIn(),
      rt: this.teamR,
      void: this.qVoid,
    }
    const i = this.qlog.findIndex(x => x.qn === this.qn)
    if (i >= 0) this.qlog[i] = rec
    else this.qlog.push(rec)
    this.all({ t: 'log', e: this.pub(rec) })
  }
  touchLog() {
    const e = this.qlog.find(x => x.qn === this.qn)
    if (!e) return
    e.won = this.won
    e.score = { ...this.score }
    e.void = this.qVoid
    e.bto = this.tmo.some(x => x.kind === 'bn')
    this.all({ t: 'log', e: this.pub(e) })
  }
  /** Keeps the per-player table right when a challenge changes a toss-up ruling. */
  psFix(e: any, dtu: number, dpts: number, dneg = 0) {
    const s = e.kind === 'tu' && e.pid ? this.ps[e.pid] : null
    if (s) {
      s.tu += dtu
      s.pts += dpts
      s.neg = Math.max(0, s.neg + dneg)
    }
  }
  /** Takes back what one toss-up answer did to its player: a correct one gave 4 net points, a neg cost 4. */
  unstat(x: any) {
    this.psFix(x, x.ok ? -1 : 0, x.ok ? -4 : x.neg ? 4 : 0, x.neg ? -1 : 0)
  }
  qIn: string[] = []
  qVoid = false // who was in for the current toss-up, and whether it was voided
  /** How many toss-ups each player has been in for (voided ones don't count, nor do those they sat out benched or before joining). */
  heard(): Record<string, number> {
    const out: Record<string, number> = {},
      count = (ids: string[]) => {
        for (const id of ids) out[id] = (out[id] || 0) + 1
      }
    for (const r of this.qlog) if (!r.void) count(r.in)
    const logged = this.qlog.some(r => r.qn === this.qn)
    if (!logged && !this.qVoid && this.ev.some(x => x.kind === 'tu')) count(this.whoIn()) // answered but not finished yet (bonus or reread): the points already count, so the question does too
    return out
  }
  whoIn() {
    return [...new Set([...this.qIn, ...this.ev.map(x => x.pid).filter(Boolean)])] as string[]
  }
  /** Game-clock time used so far. */
  playedMs() {
    const per = this.cfg.perMin * 60000
    return (
      Math.min(this.half - 1, this.cfg.np) * per +
      Math.max(0, this.half - 1 - this.cfg.np) * OT_MS +
      Math.max(0, (this.half > this.cfg.np ? OT_MS : per) - Math.max(0, this.clock))
    )
  }
  /** Toss-ups still expected, for the projected score: the game's own pace once there is enough of it, otherwise about 35 s each. */
  projLeft() {
    if (this.phase === 'over' || this.phase === 'lobby') return 0
    const per = this.cfg.perMin * 60000,
      time = this.clock + Math.max(0, this.cfg.np - this.half) * per,
      n = this.qlog.length
    const full = this.playedMs()
    const each = n >= 4 && full > 0 ? Math.min(60000, Math.max(12000, full / n)) : 35000,
      byClock = Math.round((time / each) * 10) / 10,
      pk = this.pkLive()
    if (!pk) return byClock
    // a toss-up nobody has buzzed on yet has been drawn from the packet but is still to be played
    const inPlay = ['read', 'win', 'ans'].includes(this.st) && !this.ev.some(x => x.kind === 'tu') ? 1 : 0
    return Math.min(byClock, pk.left + inPlay)
  }
  add(kind: 'tu' | 'bn', t: T, pts: number) {
    this.score[t] += pts
    ;(kind === 'tu' ? this.tuD : this.bnD)[t] += pts
  }

  msg(p: Pl, m: any) {
    const t = this.team(p),
      isCap = !!p.seat && p.seat.endsWith('-C'),
      host = p.id === this.host,
      feeder = p.id === this.feed
    const boss = host && !this.humanCaps().length // with only bot captains, the host stands in for them
    switch (m.t) {
      case 'ping':
        return this.send(p, { t: 'pong', c: m.c })
      case 'auth':
        void this.auth(p, String(m.tok || ''))
        return
      case 'scrim':
        void this.setScrim(p, m)
        return
      case 'seat': {
        const [tm, r] = String(m.seat).split('-')
        if ((tm !== 'A' && tm !== 'B') || !/^[C1-4]$/.test(r)) return
        if ((r === 'C' ? 0 : +r) >= this.size(tm as T) || [...this.pl.values()].some(x => x.seat === m.seat)) return
        const held = Object.entries(this.reserved).find(([, seat]) => seat === m.seat)?.[0]
        if (held && this.accOf[p.id] !== held)
          return this.send(p, { t: 'err', text: `That seat is held for @${held}.` })
        if (this.scrim && !this.scrim.test && tm === 'B')
          return this.send(p, { t: 'err', text: 'That side belongs to the AI team.' })
        p.seat = m.seat
        p.bench = false
        this.req.start.clear()
        this.dirty = true
        return
      }
      case 'up':
        p.seat = null
        this.req.start.clear()
        this.dirty = true
        return
      case 'addbot': {
        // a captain or the host puts a computer player in an open seat (or in every open seat)
        if (
          !(host || isCap) ||
          !(this.phase === 'lobby' || this.phase === 'break' || this.paused || this.st === 'wait')
        )
          return
        const seats =
          m.seat === 'all' || m.seat === 'A' || m.seat === 'B'
            ? this.openSeats(m.seat === 'all' ? ['A', 'B'] : [m.seat])
            : this.openSeats(['A', 'B']).filter(x => x === m.seat)
        if (!seats.length) return this.send(p, { t: 'err', text: 'That seat is taken.' })
        return this.askBots(p, {
          op: 'add',
          seats,
          level: m.level,
          main: m.main,
          name: seats.length === 1 ? m.name : '',
        })
      }
      case 'teambots':
        if (this.phase === 'lobby' && (host || isCap) && !(this.scrim && !this.scrim.test))
          void this.teamBots(p, t || 'A')
        return
      case 'sub': {
        // one player off, the benched one on: before the game and at breaks
        const side = (String(m.out)[0] === 'B' ? 'B' : 'A') as T,
          all = this.onTeam(side),
          off = all.find(x => x.seat === m.out),
          on = all.find(x => x.seat === m.in)
        if (!((isCap && side === t) || boss) || !this.subOn(side)) return
        if (this.phase !== 'lobby' && this.phase !== 'break')
          return this.send(p, { t: 'err', text: 'Substitutions happen at the break.' })
        if (!on?.bench || !off || off.bench || off.seat!.endsWith('-C')) return
        this.swap(on, off)
        return
      }
      case 'press': {
        if (this.phase !== 'over') return
        const said = String(m.text || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300)
        if (said) {
          if (!this.sat[p.id] && !p.seat)
            return this.send(p, { t: 'err', text: 'Only people who played can speak at the press conference.' })
          if (this.pressBusy)
            return this.send(p, { t: 'err', text: 'Someone is still speaking. Send it again in a moment.' })
          const to = [...this.pl.values()].find(x => x.bot && x.name === m.to)?.name
          this.press = [...this.press, { who: this.satName[p.id] || p.name, text: said, ...(to ? { to } : {}) }].slice(
            -60
          )
          void this.pressNext()
        } else if (!this.press.length) void this.pressNext()
        else this.sendPress(p)
        return
      }
      case 'botname':
      case 'botset':
      case 'rmbot':
      case 'bench': {
        // change computer players: the host any of them, a captain those on their own team
        const all = m.seat === 'all',
          seats = this.bots()
            .filter(x => all || x.seat === m.seat || m.seats?.includes?.(x.seat))
            .map(x => x.seat!)
        const mine = isCap && seats.every(x => x[0] === t)
        if (!seats.length || !(host || mine)) return
        if (m.t === 'botname') return this.askBots(p, { op: 'set', seats: seats.slice(0, 1), name: m.name })
        if (m.t === 'bench') {
          if (this.phase !== 'lobby' && this.phase !== 'break' && seats.some(x => this.subOn(x[0] as T)))
            return this.send(p, { t: 'err', text: 'Substitutions happen at the break.' })
          // benching is for teammates: a captain cannot sit down the captain
          const tm = seats.filter(x => !x.endsWith('-C'))
          if (!tm.length) return
          return this.askBots(p, { op: 'bench', seats: tm, on: !!m.on }, mine)
        }
        if (m.t === 'rmbot') {
          const out =
            this.phase === 'lobby' || this.phase === 'over'
              ? seats
              : this.phase === 'break' || this.paused
                ? seats.filter(x => !x.endsWith('-C'))
                : []
          if (!out.length)
            return this.send(p, {
              t: 'err',
              text: 'Bots can be removed in the lobby, or (not the captain) during a break or pause. You can bench them any time.',
            })
          return this.askBots(p, { op: 'remove', seats: out })
        }
        return this.askBots(p, {
          op: 'set',
          seats,
          level: m.level,
          main: m.main,
          name: seats.length === 1 ? m.name : undefined,
        })
      }
      case 'botok': {
        const r = this.botReq
        if (!r || r.id !== m.id || !this.humanCaps().some(c => c.id === p.id) || p.id === r.by) return
        if (m.ok) {
          r.ok.add(p.id)
          this.settleBots()
        } else {
          this.sys(`${p.name} declined the bot change (${r.text}).`)
          this.botReq = null
        }
        this.dirty = true
        return
      }
      case 'botcancel':
        if (this.botReq && this.botReq.by === p.id) {
          this.sys(`${p.name} withdrew the bot change.`)
          this.botReq = null
          this.dirty = true
        }
        return
      case 'hostbreak':
        if (host) {
          this.hostBreak = !!m.on
          this.req.brk.clear()
          this.brkSeen = 0
          this.sys(
            this.hostBreak
              ? 'Bot captains will wait out breaks: the host decides when to end one early.'
              : 'Bot captains may end breaks early again.'
          )
          this.dirty = true
        }
        return
      case 'botstyle': {
        // a captain sets how their own bots play; with no people in any seat, the host sets any bot's
        if (!STYLES.includes(m.style)) return
        const free = host && (this.phase === 'lobby' || !this.humans().some(h => h.seat))
        const seats = this.bots().filter(
          x =>
            x.seat &&
            (m.seat === 'all' || x.seat === m.seat || m.seat === x.seat[0]) &&
            (free || (isCap && x.seat[0] === t))
        )
        if (!seats.length)
          return this.send(p, {
            t: 'err',
            text: 'A captain can set the playstyle of their own bots; the host can set any bot’s when no people are playing.',
          })
        for (const b of seats) b.bot = { ...b.bot!, style: m.style }
        this.sys(
          `${seats.length > 1 ? seats.length + ' bots now play' : seats[0].name + ' now plays'} ${m.style}${this.phase === 'play' ? ', from the next toss-up' : ''}.`
        )
        this.dirty = true
        return
      }
      case 'bottalk':
        if (host) {
          this.botTalk = !!m.on
          if (!this.botTalk) this.queue = []
          this.sys(`Bot chat is ${this.botTalk ? 'on' : 'off'}.`)
          this.dirty = true
        }
        return
      case 'cfg': {
        if (!host || this.phase !== 'lobby') return
        const c = m.cfg || {}
        this.cfg = {
          sizeA: cl(c.sizeA, 1, 5),
          sizeB: this.scrim ? this.cfg.sizeB : cl(c.sizeB, 1, 5),
          perMin: cl(c.perMin, 1, 30),
          np: cl(c.np, 2, 6),
          wpm: cl(c.wpm, 80, 320),
          sub: this.scrim ? this.cfg.sub : typeof c.sub === 'boolean' ? c.sub : this.cfg.sub,
        }
        for (const x of this.humans()) x.bench = false
        for (const x of [...this.pl.values()])
          if (x.seat && (x.seat[2] === 'C' ? 0 : +x.seat[2]) >= this.size(x.seat[0] as T)) {
            if (x.bot) this.pl.delete(x.id)
            else x.seat = null
          }
        this.req.start.clear()
        this.dirty = true
        return
      }
      case 'start': {
        // BOTH captains must press Ready; pressing again takes it back
        if (this.phase !== 'lobby') return
        if (this.cap('A')?.bot && this.cap('B')?.bot) {
          if (host) this.maybeStart(true)
          this.dirty = true
          return
        } // two bot captains: the person who made the room says when
        if (!isCap) return
        if (!this.cap('A') || !this.cap('B'))
          return this.send(p, { t: 'err', text: 'Both teams need a captain seated first.' })
        if (this.req.start.has(t!)) {
          this.req.start.delete(t!)
          this.sys(`${this.tn(t!)} captain is no longer ready.`)
        } else {
          this.req.start.add(t!)
          this.sys(`${this.tn(t!)} captain is ready to start.`)
        }
        this.maybeStart()
        this.dirty = true
        return
      }
      case 'q': {
        if (!(feeder && this.st === 'load' && m.q?.tu)) return
        // only the subjects the captains chose are ever played
        if (!ruleSubs(this.rules).includes(m.q.sub)) {
          if (++this.badQ > 6) {
            this.badQ = 0
            return this.send(p, {
              t: 'err',
              text: 'Couldn’t find a question in the selected subjects. Check the question rules.',
            })
          }
          return this.need()
        }
        if (this.usedTu.has(String(m.q.tu))) {
          if (++this.badQ > 6) {
            this.badQ = 0
            return this.send(p, {
              t: 'err',
              text: 'No unused question could be found (everything under the filters has been played). Widen the filters.',
            })
          }
          return this.need()
        } // never a repeat
        this.badQ = 0
        this.redoSub = ''
        this.usedTu.add(String(m.q.tu))
        this.subCnt[m.q.sub] = (this.subCnt[m.q.sub] || 0) + 1
        this.q = this.strip(m.q)
        this.begin()
        return
      }
      case 'again': {
        // host takes everyone back to the lobby after a finished game (seats and settings stay)
        if (!host || this.phase !== 'over') return
        this.phase = 'lobby'
        this.st = 'idle'
        this.q = null
        this.ev = []
        this.qIn = []
        this.score = { A: 0, B: 0 }
        this.qn = 0
        this.ps = {}
        this.bp = { A: 0, B: 0 }
        this.qlog = []
        this.kb = {}
        this.psnap = []
        this.half = 1
        this.paused = false
        this.ts = 0
        this.dl = 0
        this.gone.clear()
        this.req.start.clear()
        this.clearEnd()
        this.chHold = null
        this.subCnt = {}
        this.exMap = {}
        this.queue = []
        this.botReq = null
        this.bsug = {}
        this.all({ t: 'reset' })
        this.sys('Back in the lobby. Change the settings and start again!')
        this.dirty = true
        return
      }
      case 'elo':
        void this.rerate(p)
        return // the numbers in the message are ignored
      case 'tname': {
        // a captain names their own team, any time
        if (!isCap) return
        const n =
            String(m.name || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 24) || (t === 'A' ? 'Team A' : 'Team B'),
          old = this.tn(t!)
        if (n.toLowerCase() === this.tn(other(t!)).toLowerCase())
          return this.send(p, { t: 'err', text: 'The two teams need different names.' })
        if (n !== old) {
          this.names[t!] = n
          this.sys(`${old} is now called ${n}.`)
        }
        this.dirty = true
        return
      }
      case 'timing': {
        // captains agree on the pauses and answer times: one proposes, the other accepts (or both propose the same thing)
        if (!(isCap || boss) || !(this.phase === 'lobby' || this.phase === 'break' || this.paused)) return
        const tm = cleanTiming(m.timing)
        if (boss) {
          if (!m.do && !sameTiming(tm, this.timing)) {
            this.timing = tm
            this.tprop = null
            this.sys('The host set the timing: ' + timingText(tm))
            this.dirty = true
          }
          return
        }
        if (m.do === 'accept') {
          if (this.tprop && this.tprop.by !== t) {
            this.timing = this.tprop.timing
            this.tprop = null
            this.sys('Both captains agreed on timing: ' + timingText(this.timing))
          }
        } else if (m.do === 'decline') {
          if (this.tprop) {
            this.sys(`${this.tn(t!)} captain ${this.tprop.by === t ? 'withdrew' : 'declined'} the proposed timing.`)
            this.tprop = null
          }
        } else if (sameTiming(tm, this.timing)) return
        else if (this.tprop && this.tprop.by !== t && sameTiming(this.tprop.timing, tm)) {
          this.timing = tm
          this.tprop = null
          this.sys('Both captains agreed on timing: ' + timingText(tm))
        } else {
          this.tprop = { by: t!, timing: tm }
          this.sys(`${this.tn(t!)} captain proposes timing: ${timingText(tm)}`)
        }
        this.dirty = true
        return
      }
      case 'rep': {
        // any player can report the toss-up (or, once the question is over, the bonus) of the current or an earlier question
        const w = m.w === 'bn' ? 'bn' : 'tu',
          qn = Math.round(+m.qn || 0)
        let q: any = null
        if (qn === this.qn && this.q) {
          if (w === 'tu' ? ['bgap', 'bonus', 'gap'].includes(this.st) : this.st === 'gap') q = this.q
        } else q = this.qlog.find(x => x.qn === qn)?.q
        if (!q || (w === 'bn' && !q.bn))
          return this.send(p, {
            t: 'err',
            text: 'That question can’t be reported right now (the answer must be revealed first).',
          })
        const ch = w === 'tu' ? q.choices : bonusChoices(q),
          key = w === 'tu' ? q.ans : q.ba,
          note = String(m.note || '').slice(0, 800)
        return this.send(p, {
          t: 'repq',
          qn,
          w,
          rep: {
            key: qkey(q),
            question: (w === 'bn' ? '[Bonus] ' : '') + (w === 'tu' ? q.tu : q.bn),
            answer: ch && ch[key] ? `${key}) ${ch[key]}` : String(key ?? ''),
            source: q.pk || q.src || '',
            sub: q.sub,
            difficulty: w === 'tu' ? q.d : (q.bd ?? q.d),
            at: Date.now(),
            note,
            gameId: 'online-room',
            ratingReversed: 0,
            tu: q.tu,
            part: w,
          },
        })
      }
      case 'ex': {
        // the AI explanation of the question: shown to everyone and kept in that question's log entry
        if (!feeder) return
        const text = String(m.text || '').slice(0, 8000),
          qn = Number.isInteger(m.qn) ? m.qn : this.qn
        this.all({ t: 'ex', text, qn })
        if (text.trim()) {
          this.exMap[qn] = text
          const e = this.qlog.find(x => x.qn === qn)
          if (e) this.all({ t: 'log', e: this.pub(e) })
        }
        return
      }
      case 'kb':
        return this.keystroke(p, String(m.v ?? ''))
      case 'buzz':
        return this.buzz(p)
      case 'ans':
        if (this.st === 'ans' && p.id === this.buzzer) this.answer(m)
        return
      case 'bans':
        if (this.st === 'bonus' && isCap && t === this.won && !this.bsa && !this.judging && Date.now() >= this.readEnd)
          this.bonusAns(typeof m.k === 'string' ? m.k : null)
        return
      case 'bsub':
        if (this.st === 'bonus' && isCap && t === this.won && this.bsa && !this.btyping && Date.now() >= this.readEnd) {
          this.btyping = true
          this.asec = answerSecs([this.q.ba, ...(this.q.bx || [])], true, this.q.sub)
          this.gr = 1000
          this.dl = Date.now() + this.asec * 1000 + this.gr
          this.dirty = true
        }
        return
      case 'btxt':
        if (this.st === 'bonus' && isCap && t === this.won && this.bsa && this.btyping)
          this.bonusText(String(m.txt || ''))
        return
      case 'proceed':
        if (!isCap || this.reviewing || this.repl || (this.chHold && this.st !== 'bgap')) return
        if (this.paused && this.pauseMid) return // paused in the middle of a question: it can't be skipped past while paused
        if (this.st === 'bgap' && t === this.won) this.startBonus()
        else if (this.st === 'gap') {
          this.req.proceed.add(t!)
          if (this.req.proceed.size === 2 || this.clock < 60000) this.afterGap()
          else this.sys(`${this.tn(t!)} captain is ready to move on.`)
        }
        this.dirty = true
        return
      case 'pause':
        if (boss && !this.paused && this.phase === 'play') {
          this.halt()
          this.sys('The host paused the game.')
          return
        }
        if (!isCap || this.paused || this.phase !== 'play') return
        if (this.req.pause.has(t!)) {
          this.req.pause.delete(t!)
          this.sys(`${this.tn(t!)} captain takes back the pause request.`)
          this.dirty = true
          return
        } // pressing pause again retracts it
        this.req.pause.add(t!)
        this.sys(`${this.tn(t!)} captain asks to pause.`)
        if (this.req.pause.size === 2) {
          this.halt()
          this.sys('Game paused. Both captains must agree to unpause.')
        }
        this.dirty = true
        return
      case 'resume':
        if (boss && this.paused) {
          this.unhalt()
          return
        }
        if (!isCap || !this.paused) return
        this.req.resume.add(t!)
        this.sys(`${this.tn(t!)} captain is ready to unpause.`)
        if (this.req.resume.size === 2) this.unhalt()
        this.dirty = true
        return
      case 'brk': {
        // both captains must agree to end the break early
        if ((boss || (host && this.hostBreak)) && this.phase === 'break') {
          this.startHalf()
          return
        }
        if (!isCap || this.phase !== 'break') return
        if (this.req.brk.has(t!)) {
          this.req.brk.delete(t!)
          this.sys(`${this.tn(t!)} captain wants to keep waiting.`)
        } else {
          this.req.brk.add(t!)
          this.sys(`${this.tn(t!)} captain is ready to end the break.`)
        }
        if (this.req.brk.size === 2) this.startHalf()
        this.dirty = true
        return
      }
      case 'endearly': {
        // both captains must agree to end the current period, or the whole game, early
        if (!isCap || this.phase !== 'play' || (m.kind !== 'sec' && m.kind !== 'game')) return
        this.endVote(t!, m.kind)
        this.dirty = true
        return
      }
      case 'chopen': {
        // the challenge button was clicked: between questions the clock and the countdown wait (a bonus carries on) while the captain writes the challenge
        if (!isCap || !['gap', 'bgap', 'bonus'].includes(this.st) || this.reviewing || this.repl || this.sr) return
        this.chHold = { t: t!, until: Date.now() + 15000 } // a captain gets at most 15 seconds to prepare a challenge
        this.dirty = true
        return
      }
      case 'chclose':
        if (this.chHold?.t === t) this.releaseHold()
        return
      case 'challenge':
        this.challenge(p, m)
        return
      case 'replace': {
        // a replacement request is a challenge of the question's formatting: either captain may make it, whoever got the question right or wrong; the AI decides
        if (!isCap) return
        const kind = m.kind === 'bonus' ? 'bonus' : 'tu'
        if (kind === 'bonus' && (!this.won || !this.q?.bn)) return
        this.chHold = null
        void this.challenge(p, {
          mode: 'format',
          part: kind === 'bonus' ? 'bn' : 'tu',
          reason: m.reason || 'Replacement requested because of a formatting problem.',
        })
        return
      }
      case 'decide': {
        // the other captain's answer after the AI turned a replacement request down
        if (!this.decide || !isCap || t !== this.decide.t) return
        const d = this.decide
        this.decide = null
        this.dirty = true
        if (m.ok === true) {
          this.sys(`${this.tn(d.t)} captain accepts the replacement.`)
          this.requestRepl(d.kind, 'Both captains want a replacement.')
        } else {
          this.chFail[d.from as T]++
          this.sys(
            `${this.tn(d.t)} captain keeps the question. Play unpauses. ${this.tn(d.from)} unsuccessful challenges this period: ${this.chFail[d.from as T]}/2.`
          )
          this.dl = Date.now() + 5000
        }
        return
      }
      case 'rules': {
        // captains agree on where questions come from: one proposes, the other accepts (or both propose the same thing)
        if (!(isCap || boss) || !(this.phase === 'lobby' || this.phase === 'break' || this.paused)) return
        const r = cleanRules(m.rules)
        if (boss) {
          if (!m.do && !sameRules(r, this.rules)) {
            this.rules = r
            this.prop = null
            this.sys('The host set the question rules: ' + rulesText(r))
            this.dirty = true
          }
          return
        }
        if (m.do === 'accept') {
          if (this.prop && this.prop.by !== t) {
            this.rules = this.prop.rules
            this.prop = null
            this.sys('Both captains agreed on question rules: ' + rulesText(this.rules))
          }
        } else if (m.do === 'decline') {
          if (this.prop) {
            this.sys(
              `${this.tn(t!)} captain ${this.prop.by === t ? 'withdrew' : 'declined'} the proposed question rules.`
            )
            this.prop = null
          }
        } else if (sameRules(r, this.rules)) return
        else if (this.prop && this.prop.by !== t && sameRules(this.prop.rules, r)) {
          this.rules = r
          this.prop = null
          this.sys('Both captains agreed on question rules: ' + rulesText(r))
        } else {
          this.prop = { by: t!, rules: r }
          this.sys(`${this.tn(t!)} captain proposes question rules: ${rulesText(r)}`)
        }
        this.dirty = true
        return
      }
      case 'rq':
        if (feeder && this.repl && m.q?.tu && (!this.q?.sub || m.q.sub === this.q.sub)) {
          this.usedTu.add(String(m.q.tu))
          this.applyRepl(m.q)
        }
        return
      case 'pk': {
        if (!feeder || !Number.isFinite(+m.left)) return
        const num = (v: any, lo: number, hi: number) => Math.min(hi, Math.max(lo, +v || 0))
        this.pkInfo = {
          left: Math.round(num(m.left, 0, 100000)),
          d: num(m.d, 0, 10),
          bq: num(m.bq, 0, 1),
          key: String(m.key || ''),
        }
        this.dirty = true
        return
      }
      case 'low':
        if (feeder && Number.isFinite(+m.n)) {
          const n = Math.max(0, Math.round(+m.n))
          this.sys(
            n === 0
              ? '⚠ No unused questions are left under the current filters. Widen the filters (more subjects, a wider difficulty range, more sources) or the game will use AI-written questions where the rules allow.'
              : `⚠ Only ${n} unused question${n === 1 ? '' : 's'} left under the current filters. Questions never repeat, so consider widening the filters.`
          )
        }
        return
      case 'chat': {
        const text = String(m.text || '')
          .slice(0, 300)
          .trim()
        if (!text) return
        const scope = m.scope === 'team' ? 'team' : 'main',
          out = { t: 'chat', scope, from: p.name, seat: p.seat, team: t, text }
        if (scope === 'team') {
          if (t) this.all(out, x => this.team(x) === t)
        } else this.all(out)
        if (scope === 'team' && this.st === 'bonus' && t === this.won && !isCap && this.saysRight(text))
          this.saidRight.add(this.qn)
        this.heardLine(p.name, text)
        this.botReply(p, scope, text)
      }
    }
  }
  /** Did this chat line contain the bonus answer? Used to show the captain points that were there to take. */
  saysRight(text: string) {
    const q = this.q
    if (!q?.bn) return false
    const bc = bonusChoices(q),
      low = text.toLowerCase(),
      has = (a: string) => {
        const x = plain(a).toLowerCase().trim()
        return (
          x.length > 1 &&
          new RegExp('(^|[^a-z0-9])' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])').test(low)
        )
      }
    if (bc) return low.trim().replace(/[).!?]+$/, '') === String(q.ba).toLowerCase() || has(String(bc[q.ba] ?? ''))
    return [q.ba, ...(q.bx || [])].map(String).some(has)
  }
  halt() {
    this.paused = true
    this.pauseAt = Date.now()
    this.pauseMid = ['read', 'win', 'ans', 'bonus'].includes(this.st)
    this.req.pause.clear()
    this.dirty = true
  }
  unhalt() {
    const d = Date.now() - this.pauseAt
    this.ts += d
    this.readEnd += d
    this.dl += d
    this.paused = false
    this.req.resume.clear()
    this.sys('Game unpaused.')
    this.dirty = true
  }
  humanCaps() {
    return (['A', 'B'] as T[]).map(T => this.cap(T)).filter((c): c is Pl => !!c && !c.bot)
  }
  // ---- changes to computer players ----
  botText(ch: BotChange) {
    const names = ch.seats.map(x => [...this.pl.values()].find(p => p.seat === x)?.name || x.replace('-C', '-Captain')),
      who = names.length > 3 ? `${names.length} bots` : names.join(', ')
    if (ch.op === 'add')
      return `add ${ch.seats.length > 1 ? ch.seats.length + ' bots' : 'a bot'} at level ${(+ch.level! || 5).toFixed(1)}`
    if (ch.op === 'remove') return `remove ${who}`
    if (ch.op === 'bench') return `${ch.on ? 'bench' : 'bring back'} ${who}`
    return `change ${who}: ${[ch.level != null ? 'level ' + (+ch.level).toFixed(1) : '', ch.main ? 'best subjects ' + (ch.main.join(', ') || 'none') : ''].filter(Boolean).join(', ') || 'name'}`
  }
  /** Makes the change now, or holds it until every other human captain has agreed. A new name, or a captain benching their own teammate, needs no one. */
  askBots(p: Pl, ch: BotChange, own = false) {
    if (this.scrim && !this.scrim.test && ch.seats.some(x => x[0] === 'B'))
      return this.send(p, { t: 'err', text: 'The AI team was built by a moderator and can’t be changed here.' })
    const nameOnly = ch.op === 'set' && ch.level == null && !ch.main
    if (nameOnly || own || !this.humanCaps().some(c => c.id !== p.id)) return this.doBots(ch, p)
    if (this.botReq && this.botReq.by !== p.id)
      return this.send(p, { t: 'err', text: 'Another bot change is waiting for approval.' })
    this.botReq = {
      id: ++this.reqN,
      by: p.id,
      byName: p.name,
      ch,
      ok: new Set(),
      text: this.botText(ch),
      until: Date.now() + 60000,
    }
    this.sys(
      `${p.name} asks to ${this.botReq.text}. Waiting for ${this.humanCaps()
        .filter(c => c.id !== p.id)
        .map(c => c.name)
        .join(' and ')} to approve.`
    )
    this.dirty = true
  }
  waiting() {
    const r = this.botReq
    return r ? this.humanCaps().filter(c => c.id !== r.by && !r.ok.has(c.id)) : []
  }
  settleBots() {
    const r = this.botReq
    if (!r || this.waiting().length) return
    this.botReq = null
    this.sys('Bot change approved.')
    this.doBots(r.ch, this.pl.get(r.by))
  }
  doBots(ch: BotChange, p?: Pl) {
    const at = (seat: string) => this.bots().find(x => x.seat === seat)
    if (ch.op === 'add') {
      const open = new Set(this.openSeats(['A', 'B']))
      for (const seat of ch.seats) if (open.has(seat)) this.addBot(seat, ch.level, ch.main, ch.name)
      if (this.st === 'wait' && this.cap('A') && this.cap('B')) this.next()
    } else if (ch.op === 'remove') {
      for (const seat of ch.seats) {
        const b = at(seat)
        if (b && !(this.phase === 'play' && seat.endsWith('-C'))) {
          this.pl.delete(b.id)
          delete this.bplan[b.id]
          this.sys(`${b.name} left.`)
        }
      }
    } else if (ch.op === 'bench') {
      for (const seat of ch.seats) {
        const b = at(seat)
        if (!b || !!b.bench === !!ch.on) continue
        b.bench = !!ch.on
        if (b.bench) {
          delete this.bplan[b.id]
          this.queue = this.queue.filter(x => x.id !== b.id)
        }
        this.sys(`${b.name} ${b.bench ? 'is benched' : 'is back in the game'}.`)
      }
    } else {
      const many = ch.seats.length > 1
      if (many) this.sys(`Bots changed: ${this.botText(ch).replace(/^change /, '')}.`) // one line, not one per bot
      for (const seat of ch.seats) {
        const b = at(seat)
        if (!b?.bot) continue
        const n = ch.name != null ? botName(ch.name) : ''
        if (n && n !== b.name) {
          if ([...this.pl.values()].some(x => x !== b && x.name.toLowerCase() === n.toLowerCase())) {
            if (p) this.send(p, { t: 'err', text: 'Someone already has that name.' })
          } else {
            this.sys(`${b.name} is now called ${n}.`)
            b.name = n
          }
        }
        if (ch.level == null && !ch.main) continue
        const level = ch.level == null ? b.bot.level : Math.round(Math.min(10, Math.max(1, +ch.level || 5)) * 2) / 2
        const main = ch.main
          ? ch.main
              .map(String)
              .filter(x => SUBS.includes(x))
              .slice(0, 2)
          : b.bot.main || []
        if (level === b.bot.level && main.join() === (b.bot.main || []).join()) continue
        b.bot = { ...b.bot, level, main, sr: botRatings(level, main) }
        b.elo = level
        if (!many)
          this.sys(`${b.name} is now level ${level.toFixed(1)}${main.length ? ', best at ' + main.join(' and ') : ''}.`)
      }
    }
    if (this.phase === 'lobby') this.req.start.clear()
    this.dirty = true
  }
  // ---- bot chat ----
  active(T: T) {
    return this.bots().filter(b => this.team(b) === T && !b.bench)
  }
  humansOn(T: T) {
    return this.humans().some(h => this.team(h) === T)
  }
  /** Puts a line in a bot's mouth after a delay; a bot never floods the chat. */
  say(
    b: Pl,
    scope: 'main' | 'team',
    text: string,
    delay = 900,
    gap = 4000,
    ping = false,
    spat?: { s: Spat; to: string }
  ) {
    if (
      !this.botTalk ||
      (!ping && this.queue.length > 14) ||
      b.bot?.chat === 'off' ||
      (!ping && b.bot?.chat === 'quiet' && Math.random() < 0.65)
    )
      return // a reply to a ping is never dropped
    const at = Date.now() + delay
    if (gap && at - (this.talked[b.id] || 0) < gap) return
    this.talked[b.id] = at
    this.queue.push({ at, id: b.id, scope, text, ping, spat })
  }
  flushTalk(now: number) {
    const due = this.queue.filter(x => x.at <= now)
    if (!due.length) return
    this.queue = this.queue.filter(x => x.at > now)
    for (const x of due) {
      const b = this.pl.get(x.id)
      if (!b || b.bench) continue
      const t = this.team(b),
        out = { t: 'chat', scope: x.scope, from: b.name, seat: b.seat, team: t, text: x.text }
      if (x.scope === 'team') this.all(out, y => this.team(y) === t)
      else this.all(out)
      this.heardLine(b.name, x.text)
      if (x.spat) this.answerBack(b, x.spat.s, x.spat.to, x.scope)
    }
  }
  /** Recent chat, for the AI-written replies. */
  heardLine(who: string, text: string) {
    this.chatLog.push(`${who.replace('🤖', '').trim()}: ${text}`)
    if (this.chatLog.length > 8) this.chatLog.shift()
  }
  negged(p?: Pl | null) {
    return !!p && (this.ps[p.id]?.neg || 0) > 0
  }
  /** `about` is who a neg in the line would refer to: the person spoken to, or the speaker for an apology. */
  /** A player's real figures so far, with their record in the subject of the latest question. */
  fig(p: Pl, subject?: string): Fig {
    const s = this.ps[p.id] || { tu: 0, neg: 0, pts: 0 }
    let subOk = 0,
      subNeg = 0
    const now = this.q && !this.qlog.some(e => e.qn === this.qn) ? [{ sub: this.q.sub, ev: this.ev }] : []
    for (const e of [...this.qlog.map(e => ({ sub: e.q.sub, ev: e.ev })), ...now])
      if (e.sub === subject)
        for (const x of e.ev)
          if (x.kind === 'tu' && x.pid === p.id && x.ch !== 'voided') {
            if (x.ok) subOk++
            else if (x.neg) subNeg++
          }
    return { name: nm(p), tu: s.tu, neg: s.neg, pts: s.pts, heard: this.heard()[p.id] || 0, subOk, subNeg }
  }
  /** A line quoting a real figure from this match, if there is a true one that hasn't been used. */
  statLine(by: Pl, kind: Kind, to?: Pl | null): string {
    const t = this.team(by)
    if (!t) return ''
    const sub = this.q?.sub,
      lines = statLines(
        kind,
        this.fig(by, sub),
        to ? this.fig(to, sub) : null,
        this.score[t] - this.score[other(t)],
        sub ? subName(sub).toLowerCase() : ''
      ),
      names = [...this.pl.values()].map(p => nm(p)),
      free = lines.filter(l => !this.used.includes(shape(l, names)))
    return free.length ? fresh(free, this.used, names) : ''
  }
  line(by: Pl, kind: Kind, to?: Pl | null, about = to) {
    const stat = Math.random() < 0.6 ? this.statLine(by, kind, to) : ''
    if (stat) return stat
    return say1(LINES[kind], this.used, nm(to), this.negged(about), this.standing(by))
  }
  /** Whether the speaker's team is ahead, so that nobody gloats from behind. */
  standing(b: Pl): Standing {
    const t = this.team(b)
    if (!t) return 'even'
    const a = this.score[t],
      o = this.score[other(t)]
    return a > o ? 'up' : a < o ? 'down' : 'even'
  }
  /** A bot says something at someone, which may turn into a long argument. Only one argument runs at a time. */
  provoke(b: Pl, to: Pl | null | undefined, kind: Kind, scope: 'main' | 'team', delay = 1200) {
    const busy = this.queue.some(x => x.spat)
    this.say(
      b,
      scope,
      this.line(b, kind, to),
      delay,
      0,
      false,
      to && !busy ? { s: { left: threadLength() }, to: to.id } : undefined
    )
  }
  /** The next line of an argument: whoever was aimed at (if it is a bot), or another bot that can hear it. */
  answerBack(from: Pl, s: Spat, toId: string, scope: 'main' | 'team') {
    if (s.left-- <= 0 || !this.botTalk) return
    const t = this.team(from),
      target = this.pl.get(toId)
    const can = this.bots().filter(
      b => b !== from && !b.bench && b.seat && (scope === 'team' ? this.team(b) === t : this.team(b) !== t)
    )
    if (!can.length) return
    const next = target?.bot && can.includes(target) && Math.random() < 0.8 ? target : pick(can)
    const kind: Kind = scope === 'main' ? 'clap' : Math.random() < 0.55 ? 'defend' : 'teamClap'
    this.say(next, scope, this.line(next, kind, from), 1300 + Math.random() * 1600, 0, false, { s, to: from.id })
  }
  /** Talk after something happens in the game: praise and blame between teammates, needling across the table. */
  banter(kind: 'tu' | 'neg' | 'miss' | 'bonusOk' | 'bonusNo' | 'over' | 'half', T: T, who?: Pl) {
    if (!this.botTalk) return
    const one = (team: T, not?: Pl) => {
        const a = this.active(team).filter(b => b !== who && b !== not)
        return a.length ? pick(a) : null
      },
      chance = (x: number) => Math.random() < x,
      f = other(T)
    const mates = (team: T): 'team' | 'main' => (this.humansOn(team) ? 'team' : 'main') // a team of bots argues where someone can see it
    const someone = (team: T) => {
      const a = [...this.pl.values()].filter(p => p.seat?.[0] === team && !p.bench)
      return a.length ? pick(a) : null
    }
    if (kind === 'tu') {
      if (who?.bot && chance(0.6)) this.provoke(who, someone(f), 'brag', 'main')
      else if (chance(0.65)) {
        const m = one(T)
        if (m) this.say(m, mates(T), this.line(m, 'nice', who), 1200)
      }
      if (chance(0.4)) {
        const o = one(f)
        if (o) this.provoke(o, who, 'salty', 'main', 2600)
      }
    } else if (kind === 'neg' || kind === 'miss') {
      const neg = kind === 'neg'
      if (who?.bot && chance(neg ? 0.45 : 0.3)) this.say(who, mates(T), this.line(who, 'sorry', null, who), 900)
      if (who && chance(neg ? 0.5 : 0.28)) {
        const m = one(T)
        if (m) this.provoke(m, who, neg ? 'blame' : 'blameMiss', mates(T), 2000)
      }
      if (neg && chance(0.75)) {
        const o = one(f)
        if (o) this.provoke(o, who, 'mockNeg', 'main', 1500)
      }
    } else if (kind === 'bonusOk') {
      if (chance(0.45)) {
        const m = one(T)
        if (m) this.say(m, mates(T), this.line(m, 'bonusYay', this.cap(T)), 1000)
      }
    } else if (kind === 'bonusNo') {
      if (chance(0.55)) {
        const o = one(f)
        if (o) this.provoke(o, this.cap(T), 'mockBonus', 'main', 1500)
      }
      const c = this.cap(T),
        m = one(T, c)
      if (c && m && chance(0.3)) this.provoke(m, c, 'bonusBlame', mates(T), 2400)
    } else {
      const lead: T | null = this.score.A === this.score.B ? null : this.score.A > this.score.B ? 'A' : 'B'
      for (const team of ['A', 'B'] as T[]) {
        const b = one(team)
        if (b && chance(kind === 'over' ? 0.95 : 0.7))
          this.provoke(
            b,
            someone(other(team)),
            !lead ? 'tied' : lead === team ? (kind === 'over' ? 'won' : 'ahead') : kind === 'over' ? 'lost' : 'trail',
            'main',
            1500 + Math.random() * 2500
          )
      }
    }
  }
  /** Once in a while, between questions, a bot starts talking for no reason. */
  idleTalk() {
    if (this.idleQn === this.qn || !this.botTalk) return
    this.idleQn = this.qn
    const all = this.bots().filter(b => b.seat && !b.bench)
    if (!all.length || this.queue.length || Math.random() >= 0.3) return
    const b = pick(all),
      foes = [...this.pl.values()].filter(p => p.seat && p.seat[0] !== b.seat![0] && !p.bench)
    this.provoke(b, foes.length ? pick(foes) : null, 'idle', 'main', 1500 + Math.random() * 3000)
  }
  scoreText(T: T) {
    const a = this.score[T],
      b = this.score[other(T)]
    return a === b ? `${a}–${b}, all square` : `${a}–${b}, ${a > b ? 'we’re up' : 'we’re down'}`
  }
  /** What a bot says to something typed that did not ping it. */
  chime(b: Pl, p: Pl, low: string): string {
    const mine = this.team(b) === this.team(p),
      rule = HEARD.find(r => r.re.test(low)),
      pool = rule ? (mine ? rule.mate : rule.foe) : mine ? CHAT.mate : CHAT.foe
    const stat = Math.random() < 0.5 ? this.statLine(b, mine ? 'nice' : 'salty', p) : ''
    if (stat) return stat
    return say1(pool, this.used, nm(p), this.negged(p), this.standing(b)).replace(
      '{score}',
      this.scoreText(this.team(b)!)
    )
  }
  /** Now and then the AI writes the reply instead of a stock line. It is given the chat and the score, never a live answer. */
  aiReply(b: Pl, p: Pl, scope: 'main' | 'team', fallback: string, delay: number): boolean {
    if (!hasAiKey(this.env || {}) || this.aiSaid >= 40 || Date.now() - this.aiAt < 12000 || Math.random() >= 0.4)
      return false
    this.aiSaid++
    this.aiAt = Date.now()
    const t = this.team(b)!,
      ac = new AbortController(),
      to = setTimeout(() => ac.abort(), 5000)
    const negs = [...this.pl.values()].filter(x => this.negged(x)).map(x => nm(x))
    void gemini(
      this.env,
      aiLine(
        nm(b),
        this.team(p) === t,
        nm(p),
        this.scoreText(t),
        this.chatLog,
        negs,
        this.standing(b),
        [this.fig(b, this.q?.sub), this.fig(p, this.q?.sub)].map(
          x => `${x.name}: ${x.tu} toss-ups, ${x.neg} negs, ${x.pts} points, ${x.heard} heard`
        )
      ),
      {
        json: true,
        temp: 1,
        maxTokens: 120,
        signal: ac.signal,
      }
    )
      .then(r => cleanLine(JSON.parse((r.match(/\{[\s\S]*\}/) || ['{}'])[0]).line))
      // talk of a neg is dropped unless the person replied to has one, and gloating unless the bot's team is ahead
      .then(line => ((claimsNeg(line) && !this.negged(p)) || !fitsScore(line, this.standing(b)) ? '' : line))
      .then(line => {
        const k =
          line &&
          shape(
            line,
            [...this.pl.values()].map(x => nm(x))
          )
        if (!k || this.used.includes(k)) return ''
        this.used.push(k)
        return line
      })
      .catch(() => '')
      .then(line => {
        clearTimeout(to)
        this.say(b, scope, line || fallback, 200, 0, true)
        this.dirty = true
      })
    return true
  }
  /** At the start of a bonus, the team's bots say what they would answer. Each thinks for itself: it may not know, may see it differently, or may back a teammate who has already spoken. */
  suggest() {
    this.bsug = {}
    const T = this.won!
    if (!this.q?.bn) return
    const team = this.active(T),
      cap = this.cap(T)
    if (cap?.bot && !team.includes(cap)) team.push(cap)
    if (!team.length) return
    const q = this.q,
      bc = bonusChoices(q),
      d = this.bonusD(),
      lvl = (b: Pl) => this.bonusLvl(b)
    const order = [...team].sort((a, b) => lvl(b) - lvl(a)),
      wrong: string[] = []
    /** A wrong idea, different from the ones teammates already hold when there is another to be had. */
    const miss = (not: string[]) => {
      let k = ''
      for (let i = 0; i < 6; i++) {
        k = botGuess({ tu: q.bn, ans: String(q.ba), ax: q.bx, choices: bc, sub: q.sub, alts: q.balts }, not).k
        if (!not.some(x => x.toLowerCase() === k.toLowerCase())) break
      }
      wrong.push(k)
      return k
    }
    for (const b of order) {
      const o = bonusOdds(lvl(b), d, !!bc)
      if (Math.random() < o.unsure) {
        this.bsug[b.id] = { ok: false, k: '', idk: true }
        continue
      }
      const ok = Math.random() < o.right
      this.bsug[b.id] = { ok, k: ok ? String(q.ba) : miss(wrong) }
    }
    const named = order.filter(b => !this.bsug[b.id].idk)
    const dissent = Math.min(0.3, Math.max(0.08, 0.22 + 0.05 * (d - lvl(order[0])))) // easy bonuses are argued about less
    for (const b of named.slice(1)) {
      const s = this.bsug[b.id]
      if (b !== cap && s.k === this.bsug[named[0].id].k && Math.random() < dissent)
        this.bsug[b.id] = { ok: false, k: miss([...wrong, s.k]) }
    } // second thoughts: more than one idea on the table
    const speakers = order.filter(b => b !== cap).slice(0, 3)
    if (!speakers.length && cap?.bot) speakers.push(cap)
    const backs: Record<string, string> = {}
    speakers.forEach((b, i) => {
      const earlier = speakers.slice(0, i).filter(x => !this.bsug[x.id].idk && !backs[x.id])
      if (!earlier.length || Math.random() >= (this.bsug[b.id].idk ? 0.2 : 0.15)) return
      const m = pick(earlier)
      this.bsug[b.id] = { ...this.bsug[m.id] }
      backs[b.id] = m.name.replace('🤖', '').trim()
    })
    if (!this.humansOn(T)) return // nobody to tell
    const wait = Math.max(0, this.readEnd - Date.now()),
      said: string[] = []
    speakers.forEach((b, i) => {
      const s = this.bsug[b.id]
      let line: string
      if (backs[b.id]) line = fresh(SAY.back, this.used).replace('{n}', backs[b.id])
      else if (s.idk) line = fresh(SAY.idk, this.used)
      else {
        line = fresh(
          !said.length ? SAY.first : said.includes(s.k.toLowerCase()) ? SAY.agree : SAY.differ,
          this.used
        ).replace('{a}', this.sugText(s))
        said.push(s.k.toLowerCase())
      }
      this.say(b, 'team', line, wait + 700 + i * 1500 + Math.random() * 600, 0)
    })
  }
  bonusD(): number {
    return this.q.bd ?? (this.q.dr || this.q.ai ? Number(this.q.d) : 5)
  }
  bonusLvl(b: Pl) {
    return botLvl(b.bot!, this.q.sub) + topicEdge(b.id, this.q.sub, this.q.bt || this.q.topic)
  }
  /** A suggestion as it would be typed in chat. */
  sugText(s: { ok: boolean; k: string }) {
    const bc = bonusChoices(this.q)
    return bc ? `${s.k}) ${plain(String(bc[s.k] ?? ''))}` : vary(s.ok ? String(this.q.ba) : s.k, s.ok ? this.q.bx : [])
  }
  /** The bot captain's bonus answer: the best-placed teammate who has one. If none does, a blind guess, or a pass on a short answer. */
  botBonus(c: Pl) {
    const team = this.active(this.won!)
    if (!team.includes(c)) team.push(c)
    if (team.some(b => !this.bsug[b.id])) this.suggest()
    const q = this.q,
      bc = bonusChoices(q),
      best = team.filter(b => !this.bsug[b.id].idk).sort((a, b) => this.bonusLvl(b) - this.bonusLvl(a))[0]
    let k: string, ok: boolean, line: string
    if (best) {
      const s = this.bsug[best.id]
      ok = s.ok
      k = bc ? s.k : vary(ok ? String(q.ba) : s.k, ok ? q.bx : [])
      line = `going with ${bc ? this.sugText(s) : k}`
    } else if (bc) {
      k = pick(Object.keys(bc))
      ok = k === q.ba
      line = `none of us know, guessing ${this.sugText({ ok, k })}`
    } else if (Math.random() < 0.5) {
      k = 'pass'
      ok = false
      line = 'we don’t know this one, passing'
    } else {
      k = botGuess({ tu: q.bn, ans: String(q.ba), ax: q.bx, choices: null, sub: q.sub, alts: q.balts }).k
      ok = false
      line = `total guess: ${k}`
    }
    const tell = this.humansOn(this.won!)
    this.bonusAns(k, ok) // first: answering clears unsent suggestions from the queue
    if (tell) this.say(c, 'team', line, 0, 0)
  }
  /** Bots answer anyone who pings them (by name, seat, team or @all), or a teammate asking about the answer. */
  botReply(p: Pl, scope: 'main' | 'team', text: string) {
    const t = this.team(p),
      low = text.toLowerCase()
    const tagged = (key: string) => {
      const k = '@' + key
      for (let i = low.indexOf(k); i >= 0; i = low.indexOf(k, i + 1))
        if (!/[\p{L}\p{N}]/u.test(low[i + k.length] || '')) return true
      return false
    }
    const tagsOf = (b: Pl) => {
      const n = b.name.replace('🤖', '').trim().toLowerCase(),
        seat = b.seat!.toLowerCase()
      return [n, n.replace(/\s+/g, ''), n.split(/\s+/)[0], seat, seat.replace('-c', '-captain'), seat.replace('-', '')]
    }
    const pool = this.bots().filter(b => b.seat && (scope === 'main' || this.team(b) === t))
    const pinged = pool.filter(b => tagsOf(b).some(tagged))
    let to = pinged.filter(b => !b.bench)
    const asks = /\b(answer|think|guess|idea|anyone|know|got|help|sure)\b|\?/.test(low)
    if (!pinged.length) {
      const active = pool.filter(b => !b.bench),
        everyone = ['all', 'everyone', 'here', 'bots'].some(tagged)
      const team = (['A', 'B'] as T[]).find(
        T =>
          tagged(this.tn(T).toLowerCase()) ||
          tagged(this.tn(T).toLowerCase().replace(/\s+/g, '')) ||
          tagged('team' + T.toLowerCase())
      )
      if (everyone) to = active
      else if (team) to = active.filter(b => this.team(b) === team)
      else if (scope === 'team' && asks && !low.includes('@'))
        to = [...active].sort(() => Math.random() - 0.5).slice(0, 2)
      else if (
        scope === 'team' &&
        this.st === 'bonus' &&
        this.won === t &&
        !low.includes('@') &&
        text.length <= 60 &&
        Math.random() < 0.3
      ) {
        // a teammate offered an answer: a bot that has none may back it
        const b = active.find(x => this.bsug[x.id]?.idk && !x.seat!.endsWith('-C'))
        if (b) this.say(b, 'team', fresh(SAY.back, this.used).replace('{n}', p.name), 1200, 1500)
        return
      } else if (!low.includes('@')) {
        // nobody was pinged: somebody answers anyway
        if (!this.botTalk || !active.length || this.queue.filter(x => x.ping).length > 2) return
        const named = active.filter(b => low.includes(nm(b).toLowerCase())),
          foes = active.filter(b => this.team(b) !== t),
          mates = active.filter(b => this.team(b) === t)
        if (!named.length && scope === 'main' && Math.random() < 0.15) return
        const first = named[0] || pick(scope === 'team' ? mates : foes.length && Math.random() < 0.65 ? foes : active)
        if (!first) return
        const chosen = [first]
        if (active.length > 1 && Math.random() < 0.25)
          chosen.push(pick(active.filter(b => b !== first && (scope === 'main' || this.team(b) === t))) || first)
        ;[...new Set(chosen)].forEach((b, i) => {
          const line = this.chime(b, p, low),
            delay = 900 + i * 1400 + Math.random() * 900
          if (i || !this.aiReply(b, p, scope, line, delay)) this.say(b, scope, line, delay, 1500, true)
        })
        return
      }
    }
    if (!to.length && !pinged.length) return
    if (!this.botTalk)
      return this.send(p, { t: 'err', text: 'Bot chat is off, so bots can’t reply. The host can turn it on.' })
    if (!to.length)
      return this.send(p, {
        t: 'err',
        text: `${pinged.map(b => b.name).join(', ')} ${pinged.length > 1 ? 'are' : 'is'} benched and can’t reply.`,
      })
    to.forEach((b, i) => {
      const r = this.replyLine(b, p, scope, low, asks)
      if (!i && !asks && !r.also && this.aiReply(b, p, r.scope, r.line, 700)) return
      this.queue = this.queue.filter(x => !(x.ping && x.id === b.id && x.scope === r.scope)) // one waiting reply per bot
      this.say(b, r.scope, r.line, 700 + i * 800 + Math.random() * 500, 0, true)
      if (r.also) this.say(b, 'team', r.also, 900 + i * 800 + Math.random() * 500, 0, true)
    })
  }
  /** What one pinged bot says, going by what was asked and where the game stands. */
  replyLine(
    b: Pl,
    p: Pl,
    scope: 'main' | 'team',
    low: string,
    asks: boolean
  ): { scope: 'main' | 'team'; line: string; also?: string } {
    const mine = this.team(b) === this.team(p),
      say = (line: string) => ({ scope, line })
    const heard = !asks && HEARD.slice(0, 1).find(r => r.re.test(low))
    if (heard) return say(say1(mine ? heard.mate : heard.foe, this.used, nm(p), this.negged(p), this.standing(b)))
    if (/\b(gg|good game)\b/.test(low)) return say(fresh(REPLY.gg, this.used))
    if (/\b(good luck|glhf|gl)\b/.test(low)) return say(fresh(REPLY.luck, this.used))
    if (/\b(good at|best subject|strong|mains?)\b/.test(low))
      return say(
        b.bot!.main?.length ? `my best: ${b.bot!.main.join(' and ')}` : 'no favourite subject, a bit of everything'
      )
    if (/\b(wait|slow down|careful|hold|don'?t)\b/.test(low) && mine) return say(fresh(REPLY.careful, this.used))
    if (/\b(thanks|thank you|ty|nice|great|good job)\b/.test(low)) return say(fresh(REPLY.thanks, this.used))
    if (/\b(hi|hey|hello|yo)\b/.test(low) && !asks) return say(fresh(REPLY.hi, this.used))
    if (!mine)
      return say(
        fresh(
          REPLY.rival.filter(l => fitsScore(l, this.standing(b))),
          this.used
        )
      )
    if (asks) {
      if (this.st === 'bonus' && this.won === this.team(b) && this.q?.bn) {
        if (!this.bsug[b.id]) this.suggest()
        const s = this.bsug[b.id],
          line = !s || s.idk ? fresh(SAY.idk, this.used) : fresh(SAY.asked, this.used).replace('{a}', this.sugText(s))
        return scope === 'team' ? say(line) : { scope, line: 'answering in team chat', also: line } // never give the other side the answer
      }
      if (this.st === 'gap' && this.q) {
        const ch = this.q.choices
        return say(
          `the toss-up answer was ${ch?.[this.q.ans] ? `${this.q.ans}) ${plain(String(ch[this.q.ans]))}` : plain(String(this.q.ans))}`
        )
      }
      if (['read', 'win', 'ans'].includes(this.st)) return say(fresh(REPLY.listening, this.used))
      if (this.st === 'bgap') return say(fresh(REPLY.soon, this.used))
      return say(fresh(REPLY.question, this.used))
    }
    return say(fresh(/\b(hi|hey|hello|yo)\b/.test(low) ? REPLY.hi : REPLY.mate, this.used))
  }
  openSeats(teams: T[]) {
    const taken = new Set([...this.pl.values()].map(x => x.seat))
    return teams
      .flatMap(t => Array.from({ length: this.size(t) }, (_, i) => `${t}-${i || 'C'}`))
      .filter(x => !taken.has(x))
  }
  addBot(
    seat: string,
    lv: any,
    mains: any,
    name?: any,
    how: { style?: BotStyle; chat?: 'off' | 'quiet' | 'chatty' } = {}
  ) {
    const level = Math.round(Math.min(10, Math.max(1, +lv || 5)) * 2) / 2,
      id = 'bot' + crypto.randomUUID().slice(0, 5),
      main = (Array.isArray(mains) ? mains : [])
        .map(String)
        .filter((x: string) => ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy'].includes(x))
        .slice(0, 2)
    const used = new Set([...this.pl.values()].map(x => x.name.toLowerCase())),
      pool = BOT_NAMES.map(n => '🤖 ' + n).filter(n => !used.has(n.toLowerCase()))
    let n = botName(name)
    if (!n || used.has(n.toLowerCase())) n = pool[Math.floor(Math.random() * pool.length)] || `🤖 Bot ${id.slice(3)}`
    this.pl.set(id, {
      id,
      name: n,
      seat,
      ws: null,
      elo: level,
      bot: { level, main, sr: botRatings(level, main), ...how },
    })
    this.sys(`${n} (level ${level.toFixed(1)}) took seat ${seat.replace('-C', '-Captain')}.`)
  }
  /** A captain stopped preparing a challenge (closed it, or ran out of time): between questions, leave at least 5 seconds before the next one. */
  releaseHold() {
    this.chHold = null
    this.dirty = true
    if (this.st === 'gap' && !this.paused) this.dl = Math.max(this.dl, Date.now() + 5000)
  }
  /** The game begins once both captains (a bot captain counts as always ready) have said they are ready. */
  maybeStart(go = false) {
    if (this.phase !== 'lobby' || !this.cap('A') || !this.cap('B')) return
    if (this.cap('A')!.bot && this.cap('B')!.bot && !go) return
    const missing = this.waitingFor()
    if (missing.length) {
      this.req.start.clear()
      const who = missing.map(n => '@' + n).join(', ')
      if (!this.waitSaid) {
        this.waitSaid = true
        this.sys(`Waiting for ${who} to join.`)
      }
      return
    }
    for (const T of ['A', 'B'] as T[]) if (this.cap(T)?.bot) this.req.start.add(T)
    if (this.req.start.size < 2) return
    this.req.start.clear()
    this.redoSub = ''
    this.aiSaid = 0
    this.idleQn = -1
    this.clearEnd()
    this.gone.clear()
    this.satTid = {}
    this.botGame = crypto.randomUUID().slice(0, 8)
    this.subbed = {}
    this.press = []
    this.pressBusy = false
    this.pressCalls = 0
    this.pressNote = ''
    this.fixBench('A')
    this.fixBench('B')
    this.ev = []
    this.qIn = []
    this.sat = {}
    this.satName = {}
    this.tmo_ = {}
    this.saidRight.clear()
    this.phase = 'play'
    this.half = 1
    this.clock = this.cfg.perMin * 60000
    this.score = { A: 0, B: 0 }
    this.qn = 0
    this.ps = {}
    this.bp = { A: 0, B: 0 }
    this.chFail = { A: 0, B: 0 }
    this.qlog = []
    this.kb = {}
    this.psnap = []
    this.finalQ = 0
    this.exMap = {}
    this.gid++
    this.screens = 0
    this.screened.clear()
    this.all({ t: 'logs', list: [] })
    this.sys(`Game started. ${periodLabel(this.cfg.np, 1)}!`)
    this.next()
  }
  askReplace(t: T, kind: 'tu' | 'bonus') {
    this.rq[t] = kind
    this.sys(`${this.tn(t)} captain requests a replacement ${kind === 'tu' ? 'toss-up' : 'bonus'}.`)
    if (this.rq.A && this.rq.A === this.rq.B) {
      this.repl = { kind, until: Date.now() + 45000 }
      this.sys('Both captains agreed. Finding a replacement…')
      this.need({ replace: { kind, sub: this.q.sub, d: this.q.d, tu: this.q.tu } })
    }
    this.dirty = true
  }
  // ---- flow ----
  next() {
    if (!this.cap('A') || !this.cap('B')) {
      this.st = 'wait'
      this.note = 'Waiting for both captains to be seated…'
      this.dirty = true
      return
    }
    this.st = 'load'
    this.note = 'Loading question…'
    this.dirty = true
    this.need()
  }
  begin() {
    this.clk0 = this.clock // a replacement toss-up puts the period clock back to where it stood when the flawed one began to be read
    this.qn++
    this.qVoid = false
    this.fixBench('A')
    this.fixBench('B')
    this.qIn = [...this.pl.values()].filter(p => p.seat && !p.bench).map(p => p.id)
    for (const id of this.qIn) {
      const x = this.pl.get(id)!
      this.sat[id] = this.team(x)!
      this.satName[id] = x.name
      if (x.bot?.tid) this.satTid[id] = x.bot.tid
    }
    this.teamR = (['A', 'B'] as T[]).map(t =>
      teamRating(
        [...this.pl.values()].filter(p => p.seat?.[0] === t && !p.bench).map(p => (p.bot ? p.bot.level : p.elo))
      )
    ) as [number, number]
    this.q0 = Date.now()
    delete this.kb[this.qn]
    this.kbCur = null
    this.bnSeen = false
    this.bRush = 0
    this.botCh.clear()
    this.reread = false
    this.fmtDone.clear()
    this.tried.clear()
    this.ev = []
    this.tmo = []
    this.tuD = { A: 0, B: 0 }
    this.bnD = { A: 0, B: 0 }
    this.rq = { A: null, B: null }
    this.locked = new Set()
    this.turn = null
    this.buzzer = ''
    this.won = null
    this.note = ''
    this.st = 'read'
    this.ts = Date.now()
    if (this.paused) this.pauseAt = this.ts // a question that starts while the game is paused must be frozen at its beginning, not at the old pause time (which put it before its own start)
    const rx = readText(this.q.tu, this.q.choices)
    this.nq = rx.nq
    this.typed = false
    this.bsa = false
    this.btyping = false
    this.judging = false
    this.rt = readTimes(rx.text, this.cfg.wpm)
    this.readEnd = this.ts + (this.rt[this.rt.length - 1] || 0) + 300 // the choices are read after the stem, at the same pace
    this.nw = rx.words.length
    this.nqw = rx.nq
    this.ei = 0
    this.botAt = 0
    try {
      this.ei = earliestIndex(this.q, rx.words, rx.nq).at
      this.planBots()
    } catch {
      /* extras must never stop a question from being read */
    }
    const { tu, choices, sub, topic, ai } = this.q
    this.all({
      t: 'read',
      kind: 'tu',
      qn: this.qn,
      q: { tu, choices, sub, topic, ai, qtype: this.q.bn ? 'pair' : 'tu' },
    })
    this.dirty = true
  }
  startBonus() {
    this.clkB = this.clock
    this.bnSeen = true
    const bc = bonusChoices(this.q),
      rx = readText(this.q.bn, bc)
    this.st = 'bonus'
    this.bsa = !bc
    this.btyping = false
    this.judging = false
    this.ts = Date.now()
    if (this.paused) this.pauseAt = this.ts
    this.rt = readTimes(rx.text, this.cfg.wpm)
    this.readEnd = this.ts + (this.rt[this.rt.length - 1] || 0) + 300
    this.dl = this.readEnd + this.timing.bonus * 1000 // the answer time starts only after the bonus and its choices have been read
    this.suggest()
    {
      const wc = this.cap(this.won!),
        adv = wc?.bot ? Math.max(-1, Math.min(1, (botLvl(wc.bot, this.q.sub) - (this.q.bd ?? this.q.d ?? 5)) / 3)) : 0,
        losing = !!wc?.bot && this.score[this.won!] < this.score[other(this.won!)]
      const milk = !!wc?.bot && this.behind(other(this.won!)) && this.half >= this.cfg.np && this.clock < 120000 // ahead late: use the time
      this.botBonusAt = wc?.bot
        ? milk
          ? this.dl - 1500 - Math.random() * 1500
          : this.readEnd + (losing ? 250 + Math.random() * 600 : (2500 + Math.random() * 4500) * (1 - 0.3 * adv))
        : 0
    } // a bot that is behind rushes; a stronger bot answers faster
    this.all({
      t: 'read',
      kind: 'bonus',
      qn: this.qn,
      q: { tu: this.q.bn, choices: bc, sub: this.q.sub, topic: this.q.topic, ai: this.q.ai, qtype: 'pair' },
    })
    this.dirty = true
  }
  buzz(p: Pl) {
    const t = this.team(p)
    if (!t || p.bench || this.paused || !['read', 'win'].includes(this.st) || this.locked.has(t)) return
    this.bzAt = Date.now()
    this.buzzer = p.id
    this.turn = t
    // buzzing within the last 0.3 s of the reading is not an interrupt: no neg risk, and a multiple-choice question is answered by picking the choice
    // cut = the buzz landed before the end of the reading (first read OR reread); only a first-read cut is an interrupt that can neg
    const cut = this.st === 'read' && Date.now() < this.ts + (this.rt[this.rt.length - 1] || 0) - 300,
      early = cut && !this.reread
    this.cut = cut
    this.intr = early
    this.typed = this.st === 'read' ? cut || !this.q.choices : !this.q.choices
    this.bi = cut ? this.rt.filter(x => x <= Date.now() - this.ts).length : this.nw
    this.asec = answerSecs(
      this.q.choices ? [this.q.choices[this.q.ans]] : [this.q.ans, ...(this.q.ax || [])],
      this.typed,
      this.q.sub
    )
    this.st = 'ans'
    this.judging = false
    this.gr = this.typed ? 1000 : 700
    this.dl = Date.now() + this.asec * 1000 + this.gr // the visible countdown is asec; the extra grace only covers network delay
    this.all({ t: 'lock', name: p.name, team: t, typed: this.typed })
    this.dirty = true
  }
  /** " (answered X)": what a player or bot actually said, with the text of a chosen multiple-choice letter. */
  saidText(k: string, ch?: Record<string, string> | null) {
    return ch && ch[k] ? ` (answered ${k}: ${String(ch[k]).slice(0, 80)})` : ` (answered “${String(k).slice(0, 80)}”)`
  }
  grade(k: string | null, okIn?: boolean) {
    const t = this.turn!,
      who = this.name(this.buzzer),
      ok = okIn ?? k === this.q.ans,
      neg = !ok && this.intr // an interrupt that isn't right (a wrong answer or no answer at all) is a neg
    const N = Math.max(1, this.nw),
      early = this.intr ? this.bi / Math.max(1, this.q.tu.split(/\s+/).length) : 1,
      wf = this.intr ? 0 : Math.min(1, Math.max(0, (this.bzAt - this.readEnd) / (this.timing.win * 1000)))
    const wi = this.intr ? this.bi : N,
      rel = this.intr ? (wi - this.ei) / Math.max(1, N - this.ei) : 1
    const ans = ok ? (this.q.choices ? `${this.q.ans}) ${this.q.choices[this.q.ans]}` : String(this.q.ans)) : undefined
    this.all({ t: 'res', ok, k, neg, name: who, early, ans })
    const ev = {
      id: 'tu' + this.ev.length,
      kind: 'tu',
      team: t,
      name: who,
      seat: this.pl.get(this.buzzer)?.seat,
      pid: this.buzzer,
      early,
      wf,
      intr: this.intr,
      wi,
      rel,
      k,
      ok,
      neg,
    }
    this.ev.push(ev) // every answer is logged (right, wrong, neg or no answer) so every ruling can be challenged
    if (ok) {
      this.add('tu', t, 4)
      this.pstat(this.buzzer, 'tu', 4)
      this.won = t
      this.sys(`${who} (${this.tn(t)}) got the toss-up! +4`)
      this.banter('tu', t, this.pl.get(this.buzzer))
      if (!this.q.bn) return this.endQ('Correct!')
      this.st = 'bgap'
      this.dl = Date.now() + this.timing.bgap * 1000
    } else {
      // an interrupt neg gives the other team 4 points and counts as a neg for the player
      if (neg) {
        this.add('tu', other(t), 4)
        this.pstat(this.buzzer, 'neg', -4)
      } // the neg also comes off the player's own net points
      this.banter(neg ? 'neg' : 'miss', t, this.pl.get(this.buzzer))
      this.locked.add(t)
      if (typeof k === 'string') this.tried.add(k)
      this.sys(
        `${who} (${this.tn(t)}) ${k === null ? (neg ? 'interrupted and gave no answer (neg)' : 'ran out of time') : (neg ? 'negged' : 'missed') + this.saidText(k, this.q.choices)}${neg ? `: ${this.tn(other(t))} +4` : ''}.`
      )
      if (this.seated(other(t)) && !this.locked.has(other(t))) {
        if (neg) this.restartRead()
        else {
          this.buzzer = ''
          this.st = 'win'
          this.dl = Date.now() + this.timing.win * 1000
        }
      } else return this.endQ('No correct answer.')
    }
    this.dirty = true
  }
  bonusAns(k: string | null, okIn?: boolean) {
    const ok = okIn ?? k === this.q.ba
    this.queue = this.queue.filter(x => x.scope !== 'team' || x.ping)
    this.banter(ok ? 'bonusOk' : 'bonusNo', this.won!)
    if (ok) {
      this.add('bn', this.won!, 10)
      this.bp[this.won!] += 10
    }
    if (k !== null)
      this.ev.push({
        id: 'bn' + this.ev.length,
        kind: 'bn',
        team: this.won,
        name: this.cap(this.won!)?.name || 'Captain',
        seat: this.won + '-C',
        pid: this.cap(this.won!)?.id,
        k,
        ok,
        neg: false,
      })
    else this.tmo.push({ kind: 'bn', pid: this.cap(this.won!)?.id, team: this.won! })
    this.all({
      t: 'bres',
      ok,
      k,
      name: this.cap(this.won!)?.name || 'Captain',
      ans: bonusChoices(this.q) ? `${this.q.ba}) ${bonusChoices(this.q)![this.q.ba]}` : String(this.q.ba),
    })
    this.sys(
      `Bonus ${ok ? 'correct! +10' : 'missed' + (k === null ? '.' : this.saidText(k, bonusChoices(this.q)) + '.')}`
    )
    this.endQ(ok ? 'Bonus correct! +10' : 'Bonus missed.')
  }
  /** A toss-up answer typed because the buzz came before the choices were fully read. */
  async answer(m: any) {
    if (this.judging) return
    if (!this.typed) return this.grade(typeof m.k === 'string' ? m.k : null)
    const txt = String(m.txt ?? m.k ?? '')
      .trim()
      .slice(0, 120)
    if (!txt) return this.grade(null)
    this.judging = true
    this.note = 'Checking the answer…'
    this.dirty = true
    const ch = this.q.choices || null,
      acc = ch ? [ch[this.q.ans]] : [this.q.ans, ...(this.q.ax || [])]
    let ok: boolean | null
    if (ch)
      ok = mcGrade(txt, ch, this.q.ans) // multiple choice: the letter, or the choice's words (small typos only). No AI leniency.
    else {
      ok =
        gradeList(this.q.tu, txt, acc.map(String), this.q.nx || []) ??
        quickGrade(txt, acc, ch, this.q.ans, this.q.nx || [])
      if (ok === null) ok = await this.judgeAI(this.q.tu, acc, txt, this.q.nx || [])
    }
    this.judging = false
    this.note = ''
    if (this.st === 'ans') this.grade(txt, ok)
  }
  /** Short-answer bonus text from the captain. */
  async bonusText(raw: string) {
    if (this.judging) return
    const txt = raw.trim().slice(0, 120)
    if (!txt) return this.bonusAns(null)
    this.judging = true
    this.note = 'Checking the answer…'
    this.dirty = true
    const acc = [this.q.ba, ...(this.q.bx || [])].map(String)
    let ok = gradeList(this.q.bn, txt, acc, this.q.bnx || []) ?? quickGrade(txt, acc, null, '', this.q.bnx || [])
    if (ok === null) ok = await this.judgeAI(this.q.bn, acc, txt, this.q.bnx || [])
    this.judging = false
    this.note = ''
    if (this.st === 'bonus') this.bonusAns(txt, ok)
  }
  async judgeAI(stem: string, accepts: string[], typed: string, rejects: string[] = []): Promise<boolean> {
    try {
      const txt = await gemini(
        this.env,
        `You are grading a Science Bowl response.\nQuestion: ${stem}\nOfficial answer(s): ${JSON.stringify(accepts)}${rejects.length ? '\nDo NOT accept: ' + JSON.stringify(rejects) : ''}\nStudent response: ${JSON.stringify(typed)}\nMark it correct only if it clearly means the same thing as an official answer (an equivalent form, synonym, equal number or expression, or a harmless spelling error). Be fair about spelling: a response with a small misspelling, typo or phonetic spelling that clearly reflects the true answer in the context of the question counts as CORRECT, for example "microtubuls" for "microtubules", "cubits" for "qubits" in a quantum computing question, or "mitocondria". Judge by meaning: it must sound the same or differ by a letter or two, AND (given the question) it must unmistakably point to the official answer and not to a different valid answer. Do not give leeway to answers that are only partly right, vague, merely related, or that name a different thing. Reject answers that are only partly right, vague, or merely related. ${LIST_RULE} Return ONLY JSON {"correct":true|false}.`,
        { json: true, temp: 0.1, maxTokens: 1024 }
      )
      return JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0]).correct === true
    } catch {
      this.sys('No AI could be reached: that answer was graded offline by a text match.')
      return loose(typed, accepts)
    }
  }
  pstat(id: string, k: 'tu' | 'neg', pts: number) {
    const s = (this.ps[id] ||= { tu: 0, neg: 0, pts: 0 })
    s[k]++
    s.pts += pts
  }
  /** After an interrupt neg the whole question is read again for the other team (no neg possible on the reread), and they can still earn the bonus. */
  restartRead() {
    const rx = readText(this.q.tu, this.q.choices),
      { tu, choices, sub, topic, ai } = this.q
    this.buzzer = ''
    this.reread = true
    this.st = 'read'
    this.ts = Date.now()
    this.rt = readTimes(rx.text, this.cfg.wpm)
    this.readEnd = this.ts + (this.rt[this.rt.length - 1] || 0) + 300
    this.all({
      t: 'read',
      kind: 'tu',
      reread: true,
      qn: this.qn,
      q: { tu, choices, sub, topic, ai, qtype: this.q.bn ? 'pair' : 'tu' },
    })
    this.sys('The question is being reread for the other team.')
    this.planBots()
    this.botAt = 0
    this.dirty = true
  }
  endQ(msg: string) {
    this.st = 'gap'
    if (this.sr) this.reviewing = true // a challenge made during the bonus is still being reviewed: the next question waits for it
    this.dl = Date.now() + this.timing.gap * 1000
    this.req.proceed.clear()
    this.logQ(msg)
    this.all({
      t: 'reveal',
      q: this.q,
      bnRead: !!this.q.bn && this.bnSeen,
      msg,
      ei: this.ei,
      nw: this.nw,
      nq: this.nqw,
    })
    this.sendFinal()
    this.dirty = true
  }
  /** Tells every player's browser the final ruling for the question that just finished (after challenges and replacements), so each can update their own rating. */
  sendFinal() {
    if (!this.q || !this.qn) return // sent when a question ends and again whenever a challenge changes the ruling; clients undo the earlier version first
    const { sub, topic, d, bd, ai, dr, tu } = this.q
    this.all({
      t: 'final',
      gid: this.gid,
      qn: this.qn,
      q: { sub, topic, bt: this.q.bt, d, bd, ai, dr, tu },
      ei: this.ei,
      nw: this.nw,
      nq: this.nqw,
      in: this.qIn,
      floor: {
        A: this.qIn.filter(id => this.sat[id] === 'A').length,
        B: this.qIn.filter(id => this.sat[id] === 'B').length,
      },
      evs: this.ev
        .filter(e => e.ch !== 'voided')
        .map(e => ({
          kind: e.kind,
          team: e.team,
          k: e.k,
          pid: e.pid,
          ok: e.ok,
          neg: e.neg,
          early: e.early,
          wf: e.wf,
          intr: e.intr,
          wi: e.wi,
          rel: e.rel,
        })),
      miss: this.tmo,
    })
  }
  clearEnd() {
    this.endReq = null
    this.req.endsec.clear()
    this.req.endgame.clear()
  }
  /** A captain asks (or takes back the ask) to end the period or the game early; the other captain agreeing makes it happen. */
  endVote(t: T, kind: 'sec' | 'game') {
    const set = kind === 'sec' ? this.req.endsec : this.req.endgame,
      what =
        kind === 'sec'
          ? this.half > this.cfg.np
            ? 'the overtime period'
            : `the ${periodName(this.cfg.np)}`
          : 'the game'
    if (this.endReq === kind) {
      this.clearEnd()
      this.sys(`${this.tn(t)} captain cancelled ending ${what} early.`)
      return
    }
    if (set.has(t)) {
      set.delete(t)
      this.sys(`${this.tn(t)} captain no longer wants to end ${what} early.`)
      return
    }
    set.add(t)
    this.sys(`${this.tn(t)} captain asks to end ${what} early.`)
    if (set.size < 2) return
    this.clearEnd()
    if (['gap', 'load', 'wait', 'idle'].includes(this.st) && !this.reviewing && !this.repl) this.endEarly(kind)
    else {
      this.endReq = kind
      this.sys(`Both captains agreed: ${what} ends after this question.`)
    }
  }
  endEarly(kind: 'sec' | 'game') {
    this.clearEnd()
    this.paused = false
    this.req.pause.clear()
    this.req.resume.clear()
    this.req.proceed.clear()
    this.chHold = null
    this.decide = null
    const np = this.cfg.np
    if (kind === 'sec') {
      this.sys(`Both captains agreed to end the ${this.half > np ? 'overtime period' : periodName(np)} early.`)
      return this.endHalf()
    }
    this.st = 'idle'
    this.psnap.push({ ...this.score })
    this.phase = 'over'
    this.dirty = true
    this.banter('over', 'A')
    this.record()
    this.sys(
      `Both captains agreed to end the game early. Game over! ${this.tn('A')} ${this.score.A} – ${this.tn('B')} ${this.score.B}`
    )
  }
  afterGap() {
    this.recordBots()
    if (this.endReq) return this.endEarly(this.endReq)
    if (this.clock <= 0) return this.endHalf()
    this.next()
  }
  endHalf() {
    this.st = 'idle'
    this.dirty = true
    const np = this.cfg.np,
      sc = `${this.tn('A')} ${this.score.A} – ${this.tn('B')} ${this.score.B}`
    this.psnap.push({ ...this.score })
    this.subbed = {}
    if (this.half < np || this.score.A === this.score.B) {
      if (this.half >= np)
        this.sys(
          `Tied ${this.score.A}–${this.score.B}: ${periodLabel(np, this.half + 1)} is next (2:00, the clock stops after every question).`
        )
      this.phase = 'break'
      this.dl = Date.now() + this.timing.brk * 1000
      this.banter('half', 'A')
      this.sys(
        `${periodLabel(np, this.half)} over. ${sc}. ${this.timing.brk >= 60 && this.timing.brk % 60 === 0 ? this.timing.brk / 60 + '-minute' : this.timing.brk + '-second'} break; a captain can end it early.`
      )
    } else {
      this.phase = 'over'
      this.sys(`Game over! ${sc}`)
      this.banter('over', 'A')
      this.record()
    }
  }
  startHalf() {
    this.req.brk.clear()
    this.clearEnd()
    this.half++
    this.chFail = { A: 0, B: 0 }
    this.phase = 'play'
    this.clock = this.half > this.cfg.np ? OT_MS : this.cfg.perMin * 60000
    this.sys(`${periodLabel(this.cfg.np, this.half)}!`)
    this.next()
  }
  // ---- challenges & replacements ----
  async review(prompt: string): Promise<{ overturn: boolean; badKey?: boolean; reason: string; err?: boolean }> {
    for (let attempt = 0; attempt < 2; attempt++) {
      // the model sometimes spends its whole budget thinking and returns nothing: ask again once before giving up
      const ac = new AbortController(),
        to = setTimeout(() => ac.abort(), 30000)
      try {
        const txt = await gemini(this.env, prompt, {
            json: true,
            temp: 0.2,
            maxTokens: 4096,
            effort: attempt ? 'low' : 'medium',
            signal: ac.signal,
          }),
          m = txt.match(/\{[\s\S]*\}/)
        if (!m) throw new Error('empty reply')
        const o = JSON.parse(m[0])
        if (typeof o.overturn !== 'boolean') throw new Error('no ruling in the reply') // a missing ruling is an error, never silently "denied"
        return {
          overturn: o.overturn || o.badKey === true,
          badKey: o.badKey === true,
          reason: String(o.reason || 'No reason given.').slice(0, 300),
        }
      } catch {
        /* try again */
      } finally {
        clearTimeout(to)
      }
    }
    return { overturn: false, reason: '', err: true }
  }
  /** What the AI reviewer is told about judging written responses, shared by every kind of challenge. */
  guestTimer(s: any, code: string, until: number) {
    setTimeout(
      async () => {
        try {
          // a moderator may have extended the code since this player joined
          const r = await this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName('main')).fetch(
              'https://do/api/internal/guest-check',
              { method: 'POST', body: JSON.stringify({ code }) }
            ),
            j: any = await r.json()
          if (j?.ok && j.until > Date.now() + 1000) return this.guestTimer(s, code, j.until)
        } catch {
          /* treat as ended */
        }
        try {
          s.close(4001, 'Guest access ended')
        } catch {
          /* already closed */
        }
      },
      Math.max(0, Math.min(until - Date.now(), 2 ** 31 - 1))
    )
  }
  judgeRules(typedMC: boolean) {
    return `Rules for judging a written response (apply them strictly):
${typedMC ? '- This is a MULTIPLE-CHOICE question answered with typed text instead of a letter. It is CORRECT only if the text matches the correct answer choice exactly (capitals, spacing and punctuation do not matter), apart from a small spelling mistake where the intended choice is unmistakable. Synonyms, paraphrases, equivalent forms, singular for plural, and missing or extra words are INCORRECT. A letter naming the correct choice is correct.\n' : ''}- Spelling: a misspelling, typo or phonetic spelling is acceptable ONLY when the intended answer is very clear from the question AND the mistake does not look like the player meant a different form of the word (for example, a singular where the official answer is plural, or the reverse). Example: "microtubuls" for "microtubules" is correct.
- Mark INCORRECT any response that differs from the official answer in number (singular/plural), leaves out a word that is part of the answer (such as "effect" in "photoelectric effect"), adds a word that changes the meaning, or is only partly right, vague, merely related, or names a different thing.
- ${LIST_RULE}
${typedMC ? '' : '- Judge by meaning otherwise: an equivalent form, synonym, equal number or equal expression is correct.'}`
  }
  /** Asks the host's browser for a replacement toss-up or bonus (same subject and about the same difficulty); the old one's effects are removed when it arrives. */
  requestRepl(kind: 'tu' | 'bonus', why: string) {
    this.rq = { A: null, B: null }
    this.repl = { kind, until: Date.now() + 45000 }
    this.sys(why + ' Finding a replacement…')
    this.need({ replace: { kind, sub: this.q.sub, d: this.q.d, tu: this.q.tu } })
    this.dirty = true
  }
  /** Takes back what one part of the question did, with no replacement: the bonus alone, or the toss-up and the bonus together. */
  voidPart(part: 'tu' | 'bn') {
    for (const T of ['A', 'B'] as T[]) {
      if (part === 'tu') {
        this.score[T] -= this.tuD[T]
        this.tuD[T] = 0
      }
      this.score[T] -= this.bnD[T]
      this.bp[T] -= this.bnD[T]
      this.bnD[T] = 0
    }
    for (const x of this.ev)
      if (part === 'tu' || x.kind === 'bn') {
        if (x.kind === 'tu') this.unstat(x)
        x.ok = false
        x.neg = false
        x.ch = 'voided'
      }
    this.tmo = part === 'tu' ? [] : this.tmo.filter(x => x.kind !== 'bn')
    if (part === 'tu') {
      this.won = null
      this.qVoid = true
      this.redoSub = this.q?.sub || ''
    }
  }
  /** Three kinds of challenge, all decided by the AI: of a RULING (the marking of an answer), of a QUESTION (poorly formatted or flawed: it is replaced), and of an earlier challenge's ruling (an APPEAL: the question may be voided, with no effect). */
  async challenge(p: Pl, m: any) {
    const t = this.team(p)!,
      no = (text: string) => {
        if (this.chHold?.t === t) this.chHold = null
        this.dirty = true
        this.send(p, { t: 'err', text })
      }
    if (!p.seat?.endsWith('-C')) return no('Only a captain can challenge.')
    const mode: 'ruling' | 'format' | 'appeal' =
        m.mode === 'format' ? 'format' : m.mode === 'appeal' ? 'appeal' : 'ruling',
      live = this.st === 'bgap' || this.st === 'bonus'
    if (this.st !== 'gap' && !(live && (mode === 'ruling' || mode === 'format')))
      return no(
        live
          ? 'While a bonus is being played you can only challenge the toss-up ruling or the question’s format.'
          : 'Challenges can only be made while the answer is shown, before the next question starts.'
      )
    if (this.reviewing || this.repl || this.sr) return no('Another challenge or replacement is already being handled.')
    if (this.chFail[t] >= 2) return no('Your team has used both of its unsuccessful challenges this period.')
    const q = this.q,
      part: 'tu' | 'bn' = m.part === 'bn' ? 'bn' : 'tu',
      e = mode === 'format' ? null : this.ev.find(x => x.id === m.id)
    if (mode !== 'format') {
      if (!e || e.ch === 'voided') return no('That answer can no longer be challenged.')
      if (live && e.kind !== 'tu') return no('While a bonus is being played you can only challenge the toss-up ruling.')
      if (mode === 'ruling') {
        if (e.ch) return no('That ruling was already challenged. You can appeal it instead.')
        if (!((e.team === t && !e.ok) || (e.team !== t && e.ok)))
          return no('You can challenge your own team’s incorrect answers or the other team’s correct ones.')
      } else {
        if (!e.ch) return no('Only a ruling that has already been challenged can be appealed.')
        if (e.ap) return no('That ruling was already appealed.')
      }
    } else {
      if (this.fmtDone.has(part)) return no('That question was already challenged as flawed.')
      if (part === 'bn' && !(q.bn && this.won)) return no('There is no bonus to challenge.') // a bonus can be challenged as soon as its team has it, whether it is being read, answered or finished: only the bonus is replaced, never the toss-up
    }
    this.chHold = null
    if (live) this.sr = true
    else this.reviewing = true
    const gid0 = this.gid,
      qn0 = this.qn,
      tu = (e ? e.kind : part) === 'tu',
      ch = tu ? q.choices || {} : bonusChoices(q) || {},
      key = tu ? q.ans : q.ba,
      why = m.reason ? ' and says: ' + String(m.reason).slice(0, 300) : ''
    const typedMC = !!e && Object.keys(ch).length > 0 && e.k != null && !ch[e.k],
      given = !e ? '' : e.k === null ? '(no answer)' : ch[e.k] ? e.k + ' (' + ch[e.k] + ')' : e.k
    const stem = `Question: ${tu ? q.tu : q.bn}\nChoices: ${JSON.stringify(ch)}\nAnswer key: ${key}${tu && !q.choices && q.ax?.length ? ' (also accepted: ' + q.ax.join(', ') + ')' : ''}`
    let prompt = ''
    if (mode === 'ruling') {
      this.sys(
        `${this.tn(t)} captain challenges ${e.name}'s ${tu ? 'toss-up' : 'bonus'} ruling (${e.ok ? 'marked correct' : 'marked incorrect'}). The AI is reviewing…`
      )
      prompt = `You are a strict, fair Science Bowl moderator ruling on a challenge.\n${stem}\nAnswer given: ${given}${typedMC ? ' (typed as text for a multiple-choice question)' : ''}, ruled ${e.ok ? 'CORRECT' : 'INCORRECT'}.\nThe ${this.tn(t)} captain challenges this ruling${why}.\nOverturn ONLY if the evidence shows the ruling was wrong: for an incorrect ruling, the given answer is also correct or the key is wrong; for a correct ruling, the given answer is actually not correct.\n${this.judgeRules(typedMC)}\nFirst judge the answer key itself: if it does not actually answer the question, contradicts it, is nonsense or is plainly wrong, the challenge SUCCEEDS (set overturn and badKey to true) even when the given answer matches the key word for word. If the given answer is nevertheless the truly correct one, rule on the truth and set badKey to false.\nReturn ONLY JSON {"overturn":true|false,"badKey":true|false,"reason":"one sentence"}.`
    } else if (mode === 'format') {
      this.sys(
        `${this.tn(t)} captain challenges the ${tu ? 'toss-up' : 'bonus'} as poorly formatted or flawed. The AI is reviewing…`
      )
      prompt = `You are a strict, fair Science Bowl moderator. A captain claims this ${tu ? 'toss-up' : 'bonus'} is poorly formatted or flawed and should be replaced.\nPlayers cannot see any topic label while the question is played, so a complaint about the topic is never a reason to replace it.\n${stem}\nThe ${this.tn(t)} captain says${m.reason ? ': ' + String(m.reason).slice(0, 300) : ' nothing more'}.\nReplace it ONLY for a real defect: the answer key is wrong, the question is ambiguous so that different answers could be correct, a needed part is missing or garbled, the choices do not fit the question, a choice listed as correct is not the best one, the formatting makes it unreadable or unanswerable. Do not replace a question just because it is hard.\nReturn ONLY JSON {"overturn":true|false,"reason":"one sentence"} where overturn=true means REPLACE it.`
    } else {
      this.sys(
        `${this.tn(t)} captain appeals the ruling on ${e.name}'s ${tu ? 'toss-up' : 'bonus'} challenge. The AI is reviewing…`
      )
      prompt = `You are a strict, fair Science Bowl moderator handling an APPEAL of an earlier challenge ruling.\n${stem}\nAnswer given: ${given}${typedMC ? ' (typed as text for a multiple-choice question)' : ''}. The answer was first ruled ${e.ch === 'overturned' ? (e.ok ? 'INCORRECT, then the ruling was overturned to CORRECT' : 'CORRECT, then the ruling was overturned to INCORRECT') : e.ok ? 'CORRECT, and a challenge was upheld (stayed CORRECT)' : 'INCORRECT, and a challenge was upheld (stayed INCORRECT)'}${e.chWhy ? ' because: ' + e.chWhy : ''}.\nThe ${this.tn(t)} captain appeals${why}.\nVOID the question (so that it has no effect at all) ONLY if it is so flawed that the rulings are arbitrary: several different answers could reasonably be accepted or rejected, the key is wrong or contradicts the question, or it cannot fairly be answered. Do not void it just because someone disagrees with a fair ruling.\nReturn ONLY JSON {"overturn":true|false,"reason":"one sentence"} where overturn=true means VOID the question.`
    }
    const r = await this.review(prompt)
    this.sr = false
    this.reviewing = false
    this.dirty = true
    if (this.gid !== gid0 || this.qn !== qn0 || this.phase !== 'play') return // the game moved on while the AI was thinking
    const fail = () => {
      this.chFail[t]++
      const run = this.clock > 120000
      if (run) this.clock = Math.max(0, this.clock - 10000)
      return `${run ? ' (10-second runoff.)' : ''} Unsuccessful challenges this period: ${this.chFail[t]}/2.`
    }
    let moved = false
    if (r.err) {
      this.sys(
        'The AI review failed (no usable ruling). Nothing changes and this challenge does not count against you: you can challenge again.'
      )
      this.send(p, { t: 'err', text: 'The AI could not rule on that challenge. Try again.' })
    } else if (mode === 'format') {
      this.fmtDone.add(part)
      if (r.overturn) {
        moved = true
        this.requestRepl(
          tu ? 'tu' : 'bonus',
          `Question flawed (${r.reason})${tu ? ': the toss-up and its bonus are both voided.' : ': only the bonus is voided.'}`
        )
      } else {
        // rejected: the game stops until the other captain decides whether to have a replacement anyway
        const o = other(t)
        if (this.cap(o)) {
          this.decide = { t: o, from: t, kind: tu ? 'tu' : 'bonus', reason: r.reason, until: Date.now() + 10000 }
          this.sys(
            `Replacement request rejected by the AI: ${r.reason} The game is paused until the ${this.tn(o)} captain decides whether to replace the question anyway (10 seconds).`
          )
        } else this.sys(`Challenge rejected: ${r.reason}${fail()}`)
      }
    } else if (mode === 'appeal') {
      e.ap = true
      if (r.overturn) {
        this.voidPart(e.kind)
        this.sys(
          `Appeal granted: ${r.reason} The ${tu ? 'toss-up and its bonus are' : 'bonus is'} void and have no effect.`
        )
      } else this.sys(`Appeal rejected: the earlier ruling stands. ${r.reason}${fail()}`)
    } else if (r.overturn && r.badKey && (e.ok || (e.k ?? '') === '' || e.k === key)) {
      // the key is at fault: the challenge succeeds, and nobody is rewarded or punished for it
      e.ch = 'overturned'
      e.chWhy = r.reason
      this.voidPart(e.kind)
      this.sys(
        `Challenge upheld, the answer key is wrong: ${r.reason} The ${tu ? 'toss-up and its bonus are' : 'bonus is'} void.`
      )
      if (tu && (this.st === 'bgap' || this.st === 'bonus')) {
        moved = true
        this.endQ('The answer key was wrong: the question is void.')
      }
    } else if (r.overturn) {
      const kind = tu ? 'tu' : 'bn',
        win = tu ? 4 : 10
      let bonusFor: T | null = null
      if (!e.ok) {
        // marked wrong, now right
        if (e.neg) this.add('tu', other(e.team), -4)
        this.add(kind, e.team, win)
        if (!tu) this.bp[e.team as T] += 10
        this.psFix(e, 1, e.neg ? 8 : 4, e.neg ? -1 : 0)
        e.ok = true
        e.neg = false
        if (tu) bonusFor = e.team
      } else {
        // marked right, now wrong
        this.add(kind, e.team, -win)
        this.psFix(e, -1, -4)
        e.ok = false
        if (!tu) this.bp[e.team as T] -= 10
        if (tu && e.intr) {
          e.neg = true
          this.add('tu', other(e.team), 4)
          this.psFix(e, 0, -4, 1)
        } // an interrupt that is wrong is a neg
        if (tu)
          for (const x of this.ev)
            if (x.kind === 'bn' && x.team === e.team && x.ok) {
              this.add('bn', e.team, -10)
              this.bp[e.team as T] -= 10
              x.ok = false
              x.ch = 'voided'
            }
      }
      e.ch = 'overturned'
      e.chWhy = r.reason
      this.sys(`Initial ruling OVERTURNED: ${r.reason}`)
      if (tu && bonusFor) {
        for (const x of this.ev) {
          // the other team's credit for this toss-up (and a bonus it earned from it) is taken back
          if (x.team === bonusFor || !x.ok) continue
          if (x.kind === 'tu') {
            this.add('tu', x.team, -4)
            this.psFix(x, -1, -4)
            x.ok = false
            x.ch = 'voided'
          } else {
            this.add('bn', x.team, -10)
            this.bp[x.team as T] -= 10
            x.ok = false
            x.ch = 'voided'
          }
        }
        if (q.bn) {
          const seen = this.ev.some(x => x.kind === 'bn') || this.tmo.some(x => x.kind === 'bn')
          this.won = bonusFor
          if (this.st === 'gap') {
            moved = true
            this.sendFinal()
            if (seen)
              this.requestRepl(
                'bonus',
                `${this.tn(bonusFor)} earns the bonus for the corrected toss-up, but the bonus was already read to the other team, so it is replaced.`
              )
            else {
              this.sys(`${this.tn(bonusFor)} gets the bonus for the corrected toss-up!`)
              this.touchLog()
              this.startBonus()
            }
          } else if (this.st === 'bonus' || seen) {
            moved = true
            this.st = 'bgap'
            this.dl = Date.now() + 3600e3
            this.botBonusAt = 0
            this.judging = false
            this.btyping = false
            this.requestRepl(
              'bonus',
              `${this.tn(bonusFor)} earns the bonus for the corrected toss-up; the bonus being played is cancelled and replaced.`
            )
          } else {
            this.dl = Date.now() + this.timing.bgap * 1000
            this.sys(`${this.tn(bonusFor)} now gets the bonus for the corrected toss-up.`)
          } // still in the pause before the bonus: the original is not read yet
        }
      } else if (tu && !e.ok && (this.st === 'bgap' || this.st === 'bonus')) {
        moved = true
        this.endQ('Toss-up ruling overturned: no one scored it.')
      }
    } else {
      e.ch = 'upheld'
      e.chWhy = r.reason
      this.sys(`Initial ruling UPHELD: ${r.reason}${fail()}`)
    }
    if (!r.err && p.bot) this.chTalk(p, r.overturn)
    this.dirty = true
    this.touchLog()
    if (!moved) {
      this.sendFinal()
      if (this.st === 'gap') this.dl = Math.max(this.dl, Date.now() + 5000)
    }
  }
  // ---- computer players ----
  /** Rough number of toss-ups still to come, from the time left in the game (about 35 s each). */
  tossupsLeft() {
    const byClock = Math.ceil((this.clock + Math.max(0, this.cfg.np - this.half) * this.cfg.perMin * 60000) / 35000),
      pk = this.pkLive()
    return Math.max(1, pk ? Math.min(byClock, pk.left + 1) : byClock)
  }
  behind(T: T) {
    return this.score[T] < this.score[other(T)]
  }
  /** Decides, once per toss-up, what each bot does: when it buzzes (a word number in the stem, or a delay after the read) and whether it is right. Uses the same model as the solo bot. */
  planBots() {
    this.bplan = {}
    if (!this.q) return
    const rx = readText(this.q.tu, this.q.choices),
      d = this.q.dr || this.q.ai ? Number(this.q.d) : 5
    const bots = this.bots(),
      rolls = sharedRolls(bots.length)
    for (const [n, b] of bots.entries()) {
      const t = this.team(b)
      if (!t || b.bench || this.locked.has(t)) continue
      const lvl = botLvl(b.bot!, this.q.sub),
        pk = botKnows(lvl + topicEdge(b.id, this.q.sub, this.q.topic), d),
        acc = this.q.choices ? 0.25 + 0.75 * pk : pk
      const pl = (this.bplan[b.id] = planBot(this.q, lvl, acc, rx.words, rx.nq, {
        lead: this.score[t] - this.score[other(t)],
        left: this.tossupsLeft(),
        roll: rolls[n],
        mates: this.active(t).length,
        // a specialist plays its own subjects normally and holds back in the others
        style:
          b.bot!.style === 'specialist' ? (b.bot!.main?.includes(this.q.sub) ? 'balanced' : 'patient') : b.bot!.style,
      }))
      if (pl.mode !== 'none' && !pl.correct && !this.q.choices)
        void this.aiGuess(pl, this.q.tu, String(this.q.ans), this.q.ax || [])
    }
    this.botDiscipline()
  }
  /** Only one bot a side jumps in early on a question; the rest wait until they actually know it. A late guess is mostly
   *  left to a teammate who does know. */
  botDiscipline() {
    const quiet = { mode: 'none' as const, at: Infinity, winT: Infinity }
    for (const T of ['A', 'B'] as T[]) {
      const mine = this.active(T),
        early = mine.filter(b => {
          const pl = this.bplan[b.id]
          return !!pl && pl.at < pl.earliest
        }),
        first = early[Math.floor(Math.random() * early.length)]
      for (const b of early) if (b !== first) Object.assign(this.bplan[b.id], this.bplan[b.id].calm ?? quiet)
      if (mine.some(b => this.bplan[b.id]?.mode === 'know'))
        for (const b of mine) {
          const pl = this.bplan[b.id]
          if (b === first || pl?.mode !== 'gamble') continue
          const jumps = b.bot!.style === 'aggressive' ? 0.8 : b.bot!.style === 'patient' ? 0.15 : 0.55
          // only a buzz during the reading can get in first, so a guess made after it is always held
          if (!(pl.at < Infinity && Math.random() < jumps)) Object.assign(pl, quiet)
        }
    }
  }
  /** Asks the AI for a believable wrong answer for a bot that will miss (short answer only); if it arrives in time the bot says that, otherwise a built-in near miss. */
  async aiGuess(pl: any, stem: string, ans: string, ax: string[]) {
    const ac = new AbortController(),
      to = setTimeout(() => ac.abort(), 6000)
    try {
      const t = await gemini(
        this.env,
        `Science Bowl toss-up: ${stem}\nCorrect answer: ${ans}\nGive ONE plausible but INCORRECT short answer that a student who half-knows the topic might blurt out (at most six words, no explanation, not a synonym or another form of the correct answer). Return ONLY JSON {"guess":"..."}`,
        { json: true, temp: 0.9, maxTokens: 120, signal: ac.signal }
      )
      const g = String(JSON.parse((t.match(/\{[\s\S]*\}/) || ['{}'])[0]).guess || '')
        .trim()
        .slice(0, 60)
      if (g && !loose(g, [ans, ...ax])) pl.guess = g
    } catch {
      /* the built-in guess is used */
    } finally {
      clearTimeout(to)
    }
  }
  botTick(now: number) {
    if (this.reviewing || this.repl || !(this.phase === 'play' || this.phase === 'break') || !this.bots().length) return
    if (this.phase === 'break') return this.botCaptains(now)
    if (this.st === 'bgap' && this.won && !this.paused && !this.sr && !this.decide) {
      // a bot team that is behind doesn't wait out the pause before its bonus
      const wc = this.cap(this.won)
      if (wc?.bot && this.score[this.won] < this.score[other(this.won)]) {
        this.bRush ||= now + 500 + Math.random() * 700
        if (now >= this.bRush) {
          this.bRush = 0
          this.startBonus()
          this.dirty = true
          return
        }
      }
    }
    if (this.st === 'gap' && !this.paused && !this.chHold && !this.sr && !this.decide) this.botChallenge()
    this.botCaptains(now)
    if (this.st === 'read') {
      const read = this.rt.filter(x => x <= now - this.ts).length
      const ready = this.bots().filter(b => {
        const pl = this.bplan[b.id],
          side = this.team(b)
        // not if the other side has missed: then they hear the whole question and answer after it
        return !!pl && pl.at !== Infinity && read >= pl.at && !(side && this.locked.has(other(side)))
      })
      if (ready.length) {
        // whoever wanted in earliest gets it; a tie is a coin flip, so neither team is favoured by seat order
        const first = Math.min(...ready.map(b => this.bplan[b.id].at)),
          tied = ready.filter(b => this.bplan[b.id].at === first)
        return void this.buzz(tied[Math.floor(Math.random() * tied.length)])
      }
    } else if (this.st === 'win') {
      for (const b of this.bots()) {
        const pl = this.bplan[b.id],
          t = this.team(b)
        if (!pl || pl.mode === 'none' || !t || this.locked.has(t)) continue
        pl.ws ??= now
        pl.wd ??=
          pl.winT !== Infinity
            ? pl.winT * 1000
            : (250 + Math.random() * 1000) *
              (1 -
                0.3 *
                  Math.max(
                    -1,
                    Math.min(1, (botLvl(b.bot!, this.q.sub) - (this.q.dr || this.q.ai ? Number(this.q.d) : 5)) / 3)
                  ))
        if (this.q.choices && this.locked.has(other(t))) ((pl.wd += 3000 * (pl.wd0 ? 0 : 1)), (pl.wd0 = true))
        if (now - pl.ws >= pl.wd) return void this.buzz(b)
      }
    } else if (this.st === 'ans') {
      const b = this.pl.get(this.buzzer)
      if (!b?.bot || this.judging) return
      if (!this.botAt)
        this.botAt =
          now +
          (1200 + Math.random() * 1800) *
            (1 -
              0.25 *
                Math.max(
                  -1,
                  Math.min(1, (botLvl(b.bot, this.q.sub) - (this.q.dr || this.q.ai ? Number(this.q.d) : 5)) / 3)
                ))
      else if (now >= Math.min(this.botAt, this.dl - this.gr - 150)) {
        this.botAt = 0
        const q = this.q,
          out = q.choices ? Object.keys(q.choices).filter(x => x !== q.ans && this.tried.has(x)).length : 0
        // a guessing bot never repeats a choice the other side already got wrong, which also improves its odds from 1 in 4 to 1 in 3
        const ok =
            !!this.bplan[b.id]?.correct || (out > 0 && this.bplan[b.id]?.mode === 'gamble' && Math.random() < 1 / 9),
          k = ok
            ? q.choices
              ? q.ans
              : vary(String(q.ans), q.ax)
            : (this.bplan[b.id]?.guess ?? botGuess(q, [...this.tried]).k)
        this.grade(k, ok)
      }
    } else if (this.st === 'bonus' && this.botBonusAt && now >= this.botBonusAt && !this.judging) {
      const c = this.cap(this.won!)
      if (!c?.bot) return
      this.botBonusAt = 0
      this.botBonus(c)
    }
  }
  /** What a bot captain does without being asked: it votes to skip the break, and when its team is behind with the clock running it moves on between questions. */
  botCaptains(now: number) {
    if (this.phase === 'break') {
      this.brkSeen ||= now
      this.idleTalk()
      for (const T of ['A', 'B'] as T[]) if (this.cap(T)?.bot) this.botSubs(T)
      if (this.hostBreak) return
      for (const T of ['A', 'B'] as T[])
        if (this.cap(T)?.bot && !this.req.brk.has(T) && now - this.brkSeen > 2500) {
          this.req.brk.add(T)
          this.sys(`${this.tn(T)} captain is ready to end the break.`)
          this.dirty = true
        }
      if (this.req.brk.size === 2) {
        this.brkSeen = 0
        this.startHalf()
      }
      return
    }
    this.brkSeen = 0
    if (this.st === 'gap' && !this.paused) this.idleTalk()
    if (
      this.st !== 'gap' ||
      this.paused ||
      this.reviewing ||
      this.repl ||
      this.chHold ||
      this.decide ||
      this.sr ||
      this.clock < 60000 ||
      !this.runs()
    )
      return
    for (const T of ['A', 'B'] as T[])
      if (
        this.cap(T)?.bot &&
        this.behind(T) &&
        !this.req.proceed.has(T) &&
        now > this.dl - this.timing.gap * 1000 + 3500
      ) {
        this.req.proceed.add(T)
        this.dirty = true
        if (this.req.proceed.size === 2) return this.afterGap()
        this.sys(`${this.tn(T)} captain is ready to move on.`)
      }
  }
  /** After a bot's challenge is ruled on: it has its say, and the other side may answer. */
  chTalk(p: Pl, won: boolean) {
    const t = this.team(p)
    if (!t || !this.botTalk) return
    const foes = this.active(other(t)),
      foe = foes.length ? pick(foes) : null
    this.say(p, 'main', this.line(p, won ? 'chWin' : 'chLose', this.cap(other(t))), 900, 0)
    if (foe && Math.random() < 0.55) this.say(foe, 'main', this.line(foe, won ? 'chGrumble' : 'chMock', p), 2400, 0)
  }
  /** Bot captains challenge only when something really looks wrong. A question that is plainly broken is challenged
   *  outright; a ruling or a subtler flaw is first checked by the AI, once per question and team. Without an AI key no
   *  challenge can be ruled on, so none is made. */
  botChallenge() {
    if (!this.q || !hasAiKey(this.env || {})) return
    for (const T of ['A', 'B'] as T[]) {
      const c = this.cap(T)
      if (!c?.bot || this.botCh.has(T) || this.chFail[T] >= 2 || this.reviewing || this.repl) continue
      const got = this.ev.some(x => x.kind === 'tu' && x.team === T && x.ok)
      const broken = this.fmtDone.has('tu') || got ? '' : defect(this.q.tu, this.q.choices, this.q.ans)
      if (broken) {
        this.botCh.add(T)
        void this.challenge(c, { mode: 'format', part: 'tu', reason: broken })
        return
      }
      const items = this.ev.filter(x => {
        if (x.ch || (x.kind !== 'tu' && x.kind !== 'bn') || !x.k) return false
        const ch = x.kind === 'tu' ? this.q.choices : bonusChoices(this.q)
        // its own side's answers marked wrong, and typed answers the other side was given credit for
        return x.team === T ? !x.ok : x.ok && !ch?.[x.k]
      })
      const lost = !got && this.ev.some(x => x.kind === 'tu' && x.team !== T && x.ok)
      const key = `${this.gid}:${this.qn}:${T}`
      if (this.screened.has(key)) continue
      this.screened.add(key)
      // with no answer in dispute, the question is only now and then worth a second look
      if (!items.length && !(lost && !this.fmtDone.has('tu') && Math.random() < 0.25)) continue
      if (this.screens >= 40) continue
      this.screens++
      this.dl = Math.max(this.dl, Date.now() + 5000) // give the captain time to decide
      void this.botScreen(T, c, items)
    }
  }
  async botScreen(T: T, c: Pl, items: any[]) {
    const gid = this.gid,
      qn = this.qn,
      q = this.q,
      ac = new AbortController(),
      to = setTimeout(() => ac.abort(), 6000)
    const list = items.map((e, i) => {
      const tu = e.kind === 'tu',
        ch: any = (tu ? q.choices : bonusChoices(q)) || {}
      return `${i + 1}. ${tu ? 'Toss-up' : 'Bonus'} (key: ${tu ? q.ans : q.ba}). ${e.team === T ? 'Our' : 'Their'} answer "${ch[e.k] ? `${e.k}) ${ch[e.k]}` : e.k}" was ruled ${e.ok ? 'CORRECT' : 'INCORRECT'}.`
    })
    try {
      const txt = await gemini(
          this.env,
          `You are a strict, fair Science Bowl moderator advising a captain on whether a challenge would SUCCEED.\nToss-up: ${q.tu}\nChoices: ${JSON.stringify(q.choices || {})}\nKey: ${q.ans}${q.ax?.length ? ' (also accepted: ' + q.ax.join(', ') + ')' : ''}\n${q.bn ? `Bonus: ${q.bn}\nChoices: ${JSON.stringify(bonusChoices(q) || {})}\nKey: ${q.ba}\n` : ''}Disputable rulings:\n${list.join('\n') || 'none'}\n${this.judgeRules(false)}\nSolve the question yourself first. Advise "ruling" only if one of the numbered rulings is clearly wrong or its answer key is wrong. Advise "question" only if the toss-up itself is defective (wrong key, more than one correct answer, missing or garbled part). Otherwise "none". Being hard is not a defect.\nReturn ONLY JSON {"challenge":"ruling"|"question"|"none","item":1,"reason":"one short sentence"}.`,
          { json: true, temp: 0.1, maxTokens: 2048, effort: 'low', signal: ac.signal }
        ),
        o = JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0])
      if (this.gid !== gid || this.qn !== qn || this.st !== 'gap' || this.paused) return
      if (this.reviewing || this.repl || this.sr || this.chHold || this.decide || this.botCh.has(T)) return
      // a stronger captain is quicker to spot that it has a case
      if (Math.random() >= Math.min(0.97, 0.45 + 0.055 * (c.bot?.level ?? 5))) return
      const reason = String(o.reason || '').slice(0, 300),
        e = items[Number(o.item) - 1]
      if (o.challenge === 'ruling' && e) {
        this.botCh.add(T)
        void this.challenge(c, { mode: 'ruling', id: e.id, reason })
      } else if (o.challenge === 'question' && !this.fmtDone.has('tu')) {
        this.botCh.add(T)
        void this.challenge(c, { mode: 'format', part: 'tu', reason })
      }
    } catch {
      /* no advice, no challenge */
    } finally {
      clearTimeout(to)
    }
  }
  /** A bot captain agrees to whatever the other captain asks for (start, break, pause, unpause, moving on, rule and timing proposals, replacements). */
  botAgree() {
    for (const T of ['A', 'B'] as T[]) {
      const c = this.cap(T)
      if (!c?.bot) continue
      const o = other(T)
      if (this.phase === 'lobby') this.maybeStart()
      if (this.prop && this.prop.by === o) {
        this.rules = this.prop.rules
        this.prop = null
        this.sys('Both captains agreed on question rules: ' + rulesText(this.rules))
        this.dirty = true
      }
      if (this.tprop && this.tprop.by === o) {
        this.timing = this.tprop.timing
        this.tprop = null
        this.sys('Both captains agreed on timing: ' + timingText(this.timing))
        this.dirty = true
      }
      if (this.phase === 'break' && this.req.brk.has(o)) {
        this.req.brk.add(T)
        this.startHalf()
        return
      }
      if (this.phase === 'play' && !this.paused && this.req.pause.has(o) && !this.req.pause.has(T)) {
        this.req.pause.add(T)
        this.paused = true
        this.pauseAt = Date.now()
        this.pauseMid = ['read', 'win', 'ans', 'bonus'].includes(this.st)
        this.req.pause.clear()
        this.sys('Game paused. Both captains must agree to unpause.')
        this.dirty = true
      }
      if (this.paused && this.req.resume.has(o) && !this.req.resume.has(T)) {
        const d = Date.now() - this.pauseAt
        this.ts += d
        this.readEnd += d
        this.dl += d
        this.paused = false
        this.req.resume.clear()
        this.sys('Game unpaused.')
        this.dirty = true
      }
      if (this.phase === 'play')
        for (const k of ['sec', 'game'] as const) {
          const set = k === 'sec' ? this.req.endsec : this.req.endgame
          if (
            set.has(o) &&
            !set.has(T) &&
            this.endReq !== k &&
            !(this.behind(T) && (k === 'game' || this.half >= this.cfg.np))
          ) {
            this.endVote(T, k)
            this.dirty = true
            return
          }
        } // a team that is behind doesn't give up the time it needs
      if (
        this.st === 'gap' &&
        !(this.paused && this.pauseMid) &&
        !this.reviewing &&
        !this.repl &&
        !this.chHold &&
        this.req.proceed.has(o) &&
        !this.req.proceed.has(T)
      ) {
        this.req.proceed.add(T)
        this.afterGap()
        return
      }
      if (this.st === 'gap' && !this.reviewing && !this.repl && this.rq[o] && !this.rq[T])
        this.askReplace(T, this.rq[o] as any)
    }
  }
  /** With "toss-ups only" agreed, the bonus that came with a question is never played. */
  strip(q: any) {
    if (!this.rules.to || !q) return q
    const { bn: _b, bc: _c, ba: _a, bx: _x, bnx: _n, ...rest } = q
    return rest
  }
  applyRepl(q: any) {
    const kind = this.repl.kind
    this.repl = null
    this.rq = { A: null, B: null }
    this.clock = Math.max(this.clock, kind === 'tu' ? this.clk0 : this.clkB) // the time the flawed question used is given back
    if (kind === 'tu') {
      for (const T of ['A', 'B'] as T[]) this.score[T] -= this.tuD[T] + this.bnD[T]
      for (const x of this.ev) this.unstat(x)
      for (const T of ['A', 'B'] as T[]) this.bp[T] -= this.bnD[T]
      this.qlog = this.qlog.filter(x => x.qn !== this.qn)
      this.all({ t: 'logdel', qn: this.qn })
      this.all({ t: 'unfinal', qn: this.qn })
      this.q = this.strip(q)
      this.sys('Replacement toss-up! Results for the previous question are voided.')
      this.begin()
    } else {
      for (const T of ['A', 'B'] as T[]) {
        this.score[T] -= this.bnD[T]
        this.bp[T] -= this.bnD[T]
      }
      this.bnD = { A: 0, B: 0 }
      this.ev = this.ev.filter(x => x.kind !== 'bn')
      this.tmo = this.tmo.filter(x => x.kind !== 'bn')
      this.q = {
        ...this.q,
        bn: q.bn || q.tu,
        bc: q.bn ? q.bc : q.choices,
        ba: q.bn ? q.ba : q.ans,
        bx: q.bn ? q.bx : undefined,
      }
      this.fmtDone.delete('bn')
      this.sys('Replacement bonus!')
      this.startBonus()
    }
  }
  tick() {
    const now = Date.now(),
      dt = now - this.last
    this.last = now
    this.tickN++
    if (this.chHold && (now > this.chHold.until || !['gap', 'bgap', 'bonus'].includes(this.st))) {
      this.releaseHold()
    }
    if (this.decide && now > this.decide.until) {
      const d = this.decide
      this.decide = null
      this.chFail[d.from as T]++
      this.sys(`No decision from the ${this.tn(d.t)} captain: the question stays. Play unpauses.`)
      this.dl = now + 5000
      this.dirty = true
    }
    if (
      !this.paused &&
      ((this.st === 'gap' && (this.chHold || this.decide || this.reviewing || this.repl)) ||
        (this.st === 'bgap' && this.decide))
    )
      this.dl += dt // the countdown to the next question stands still while a challenge is written, reviewed or decided
    if (this.repl && now > this.repl.until) {
      const hold = this.st === 'bgap'
      this.repl = null
      this.rq = { A: null, B: null }
      this.sys('No replacement question was available.')
      if (hold) this.endQ('No replacement bonus was available.')
      else this.dl = now + 5000
      this.dirty = true
    }
    if (!this.paused) {
      if (this.runs()) this.clock = Math.max(0, this.clock - dt)
      if (this.st === 'wait' && this.cap('A') && this.cap('B')) this.next()
      else if (this.st === 'read' && now >= this.readEnd) {
        this.st = 'win'
        this.dl = now + this.timing.win * 1000
        this.dirty = true
      } else if (this.st === 'win' && now >= this.dl) this.endQ('No buzz.')
      else if (this.st === 'ans' && now >= this.dl && !this.judging) this.grade(null)
      else if (this.st === 'bgap' && now >= this.dl) this.startBonus()
      else if (this.st === 'bonus' && now >= this.dl && !this.judging) this.bonusAns(null)
      else if (this.st === 'gap' && !this.reviewing && !this.repl && now >= this.dl) this.afterGap()
      else if (this.phase === 'break' && now >= this.dl) this.startHalf()
      this.botTick(now)
    }
    this.botAgree()
    this.flushTalk(now)
    if (this.botReq) {
      if (now > this.botReq.until) {
        this.sys(`The bot change was not approved in time (${this.botReq.text}).`)
        this.botReq = null
        this.dirty = true
      } else this.settleBots()
    } // a captain who has left no longer needs to agree
    if (this.host && !this.pl.has(this.host) && now - this.ownerGone > OWNER_MS && this.humans().length) {
      const n = this.humans()[0]
      this.claim(n.id)
      this.sys(`${n.name} is now the host.`)
      this.pickFeed()
      this.dirty = true
    }
    if (this.dirty || this.tickN % 4 === 0) {
      this.dirty = false
      this.broadcast()
    }
    const sig = `${this.phase}|${this.st}|${this.qn}|${this.score.A}|${this.score.B}|${this.paused}`
    if (sig !== this.savedSig || now - this.savedAt >= 3000) {
      this.savedSig = sig
      this.save()
    }
  }
  broadcast() {
    const now = Date.now()
    this.all({
      t: 'state',
      live: this.liveEntry(),
      scrim: this.scrim && { name: this.scrim.name, test: this.scrim.test, waiting: this.waitingFor() },
      phase: this.phase,
      half: this.half,
      np: this.cfg.np,
      names: this.names,
      timing: this.timing,
      tprop: this.tprop,
      psnap: this.psnap,
      gid: this.gid,
      clock: this.clock,
      run: this.runs(),
      score: this.score,
      st: this.st,
      cfg: this.cfg,
      host: this.host,
      feed: this.feed,
      talk: this.botTalk,
      hostBreak: this.hostBreak,
      botReq: this.botReq
        ? {
            id: this.botReq.id,
            by: this.botReq.by,
            byName: this.botReq.byName,
            text: this.botReq.text,
            need: this.waiting().map(c => c.id),
            left: Math.max(0, this.botReq.until - now),
          }
        : null,
      pm: this.paused && this.pauseMid,
      paused: this.paused,
      note: this.note,
      qn: this.qn,
      items: ['gap', 'bgap', 'bonus'].includes(this.st)
        ? this.ev
            .filter(e => this.st === 'gap' || e.kind === 'tu')
            .map(e => ({
              id: e.id,
              kind: e.kind,
              team: e.team,
              name: e.name,
              ok: e.ok,
              ch: e.ch || null,
              ap: !!e.ap,
              sub: this.q?.sub,
            }))
        : [],
      chFail: this.chFail,
      reviewing: this.reviewing,
      sr: this.sr,
      fmt: [...this.fmtDone],
      hasBn: !!this.q?.bn && !!this.won && (this.ev.some(x => x.kind === 'bn') || this.tmo.some(x => x.kind === 'bn')),
      rq: this.rq,
      repl: !!this.repl,
      hold: !!this.chHold,
      holdLeft: this.chHold ? Math.max(0, this.chHold.until - now) : 0,
      decide: this.decide
        ? {
            t: this.decide.t,
            kind: this.decide.kind,
            reason: this.decide.reason,
            left: Math.max(0, this.decide.until - Date.now()),
          }
        : null,
      holdBy: this.chHold?.t || null,
      ei: this.st === 'gap' || this.st === 'bgap' || this.st === 'bonus' ? this.ei : null,
      rules: this.rules,
      prop: this.prop,
      locked: [...this.locked],
      ps: this.ps,
      heard: this.heard(),
      left: this.projLeft(),
      pk: this.pkLive(),
      bp: this.bp,
      typed: this.typed,
      as: this.asec,
      gr: this.st === 'ans' || (this.st === 'bonus' && this.btyping) ? this.gr : 0,
      bsa: this.bsa,
      bt: this.btyping,
      judging: this.judging,
      rd: this.readEnd && this.ts ? this.readEnd - this.ts : 0,
      buzzer: this.buzzer,
      turn: this.turn,
      won: this.won,
      intr: this.intr,
      cut: this.cut,
      bi: this.bi,
      el: this.st === 'idle' || !this.ts ? 0 : this.elapsed(),
      rem: this.dl
        ? Math.max(0, (this.paused ? this.pauseAt : now) && this.dl - (this.paused ? this.pauseAt : now))
        : 0,
      req: {
        pause: [...this.req.pause],
        resume: [...this.req.resume],
        proceed: [...this.req.proceed],
        start: [...this.req.start],
        brk: [...this.req.brk],
        endsec: [...this.req.endsec],
        endgame: [...this.req.endgame],
      },
      endReq: this.endReq,
      players: [...this.pl.values()].map(p => ({
        id: p.id,
        name: p.name,
        seat: p.seat,
        elo: p.elo,
        // a bot's subject ratings are never sent: finding its weak spots is part of playing it
        sr: p.bot ? undefined : p.sr,
        bot: p.bot ? { level: p.bot.level, main: p.bot.main || [], style: p.bot.style || 'balanced' } : false,
        bench: !!p.bench,
      })),
    })
  }
}
