import { answerSecs } from './answertime'
import { answered, count, countFirst, countOnce } from './qstats'
import { API, hasKeys, coach, lsGet, lsSet, store, type Room } from './platform'
import { meme } from './memes'
import { interruptPoints, isCalc } from './training'
import { weightedElo } from './overall'
import { botGuess, botKnows, earliestIndex, planBot, secondTry, topicEdge, type BotPlan } from './botsim'
import type { Mk } from './marked'
import { otherAnswers } from './distractors'
import {
  takeHids,
  Ability,
  PLACE_SHIFT,
  PlacementPool,
  plain,
  nForConf,
  placeConf,
  botAcc,
  botElo,
  botWinP,
  clamp,
  confOf,
  expected,
  topic,
  upd,
  hasRating,
  rebase,
} from './engine'
import { genChecked } from './gencheck'
import { judgeSaid } from './grading'
import { noteDay } from './goals'
import { exApi } from './account'
import { exArgs } from './read'
import {
  gradeList,
  listed,
  bonusChoices,
  bonusD,
  qkey,
  quickGrade,
  mcGrade,
  rejectsBareNumber,
  readText,
  readTimes,
  showWords,
  tokenize,
} from './read'
import { subName, type GameRec, type Profile, type QRec, type Question, type Sub } from './types'

/** A question counts toward ratings only if its difficulty is known: rated on the current scale, or AI-written at a requested level. */
/** Toss-ups last missed at least a week ago, from the history saved in this browser. */
function missedWeekAgo(): Set<string> {
  const last = new Map<string, { ok: boolean; ts: number }>()
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      if (!k.includes('bl-hist:')) continue
      for (const g of JSON.parse(localStorage.getItem(k) || '[]'))
        for (const r of g.qs || [])
          if (r.tu && (last.get(r.tu)?.ts ?? 0) < g.ts) last.set(r.tu, { ok: !!r.ok, ts: g.ts })
    }
  } catch {
    /* ignore */
  }
  return new Set([...last].filter(([, v]) => !v.ok && Date.now() - v.ts >= 7 * 864e5).map(([k]) => k))
}
export const isRated = (q: Question) => {
  try {
    const excluded = JSON.parse(localStorage.getItem('bl-reported-question-keys') || '[]') as string[]
    if (excluded.includes(q.tu)) return false
  } catch {}
  return !!(q.dr || q.ai)
}
export interface Opts {
  kind: 'bot' | 'prac' | 'mp' | 'place'
  getP(): Profile
  mutate(f: (P: Profile) => void): void
  saveGame?: (g: GameRec) => void
  fix?: Sub
  len?: number
  tp?: string
  packet?: string
  pool?: Question[]
  ordered?: boolean
  room?: Room
  host?: boolean
  drill?: 'interrupt' | 'math'
  label?: string
  series?: { you: number; bot: number; best: number }
}
export interface View {
  phase: 'idle' | 'loading' | 'read' | 'win' | 'ans' | 'bonus' | 'done' | 'error' | 'placed' | 'ended'
  tag: string
  text: string
  status: string
  pct: number
  choices: Record<string, string> | null
  pick: string | null
  correct: string | null
  msg: string
  ex: string
  n: number
  sc: [number, number]
  ss: { tu: number; ok: number; neg: number }
  scores: { name: string; s: number }[]
  canBuzz: boolean
  canNext: boolean
  typing: string | null
  sa: boolean
  note: string
  off?: boolean
  exq?: [string, string]
  placed: null | { r: number; sd: number; n: number; ok: number; conf: number }
  mk: Mk | null
  board: BoardRow[]
  log: LogRow[]
  paused: boolean
  ended: null | { n: number; ok: number; neg: number; subs: { sub: string; from: number; to: number; n: number }[] } // summary after "End match"
}
/** Scoreboard: one row per player (totals) and one entry per question (what each player scored on it). */
export interface BoardRow {
  name: string
  tu: number
  neg: number
  bonus: number
  pts: number
}
export interface LogRow {
  n: number
  sub: string
  cells: string[]
}
const ansText = (q: Question) => (q.choices ? `${q.ans}) ${q.choices[q.ans]}` : q.ans)
const bAns = (q: Question) => {
  const c = bonusChoices(q)
  return c ? `${q.ba}) ${c[q.ba!]}` : String(q.ba)
}
/** Seconds to type an answer: the base time, plus more for long answers and formulas. */
const typeSecs = (base: number, answers: (string | undefined)[]) => {
  const a = answers.filter(Boolean).map(s => String(s)),
    lens = a.map(s => s.replace(/\$/g, '').length),
    len = Math.max(1, a.length > 1 ? Math.round((lens[0] + Math.max(...lens)) / 2) : lens[0] || 1),
    formula = a.some(s => /\$|[\^=\\/]|\d\s*[a-z(]/i.test(s)),
    lo = base * 0.5
  return Math.max(
    3,
    Math.min(
      30,
      Math.round(lo + ((base - lo) * Math.min(len, 10)) / 10 + Math.max(0, len - 10) * 0.35 + (formula ? 4 : 0))
    )
  )
} // shorter answers get less time (a one-character answer gets about half the base time); long answers and formulas get more
/** Questions already played in this browser, so bot matches go through unplayed questions first. */
const PLAYED = 'bl-played-keys'
const playedKeys = (): Record<string, number> => {
  try {
    return JSON.parse(lsGet(PLAYED) || '{}')
  } catch {
    return {}
  }
}
const seedPlayed = () => {
  // once: everything already in the saved game histories counts as played
  if (lsGet('bl-played-seeded')) return
  const m = playedKeys()
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      if (!k.includes('bl-hist:')) continue
      for (const g of JSON.parse(localStorage.getItem(k) || '[]'))
        for (const r of g.qs || []) if (r.tu && r.sub) m[qkey({ sub: r.sub, tu: r.tu })] ||= g.ts || 1
    }
  } catch {
    /* ignore */
  }
  lsSet(PLAYED, JSON.stringify(m))
  lsSet('bl-played-seeded', '1')
}
const markPlayed = (q: Question) => {
  const m = playedKeys()
  m[qkey(q)] = Date.now()
  const ks = Object.keys(m)
  if (ks.length > 8000)
    ks.sort((a, b) => m[a] - m[b])
      .slice(0, ks.length - 8000)
      .forEach(k => delete m[k])
  lsSet(PLAYED, JSON.stringify(m))
}
/** True for any question this browser has already shown, in a placement test or anywhere else. */
const seenBefore = () => {
  seedPlayed()
  const keys = playedKeys(),
    texts = new Set<string>()
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      if (!k.includes('bl-hist:')) continue
      for (const g of JSON.parse(localStorage.getItem(k) || '[]'))
        for (const r of g.qs || []) if (r.tu) texts.add(plain(r.tu))
    }
  } catch {
    /* ignore */
  }
  return (q: Question) => !!keys[qkey(q)] || texts.has(plain(q.tu))
}
const choiceLines = (c?: Record<string, string> | null) =>
  c
    ? Object.entries(c)
        .map(([k, v]) => `${k}) ${v}`)
        .join(' ')
    : 'none' // plain text, so the AI doesn't copy JSON-style doubled backslashes
const V0: View = {
  phase: 'idle',
  tag: '',
  text: '',
  status: '',
  pct: 100,
  choices: null,
  pick: null,
  correct: null,
  msg: '',
  ex: '',
  n: 0,
  sc: [0, 0],
  ss: { tu: 0, ok: 0, neg: 0 },
  scores: [],
  canBuzz: false,
  canNext: false,
  typing: null,
  sa: false,
  note: '',
  placed: null,
  mk: null,
  board: [],
  log: [],
  paused: false,
  ended: null,
}

/** One match: solo practice, vs bot, or a multiplayer room (host-authoritative). UI subscribes via useSyncExternalStore. */
export class Match {
  v: View = { ...V0 }
  L = new Set<() => void>()
  tm: any
  rd = 0
  n = 0
  q!: Question
  w: string[] = []
  N = 0
  i = 0
  ph = ''
  who = ''
  intr = false
  bi = 0
  el = 0
  bf = 1
  bot = 5
  plan: BotPlan = { mode: 'none', at: Infinity, winT: Infinity, correct: false, earliest: 0 }
  Qs: Record<string, Question[]> = {}
  used = new Set<string>()
  cb: ((k: string | null) => void) | null = null
  paused = false
  queuedPlace?: Question
  outs = new Set<string>()
  lockedBy = ''
  lk: any = null
  done1 = false
  at: any
  mpSc: Record<string, number> = {}
  nq = 0
  starts: number[] = []
  ab?: Ability
  pool?: PlacementPool
  winSec = 5
  game: GameRec
  idk = false
  t0 = 0
  buzzAt = 0
  lastBonusPick: string | null = null
  draft = ''
  tcb: ((t: string | null) => void) | null = null
  saGo: (() => void) | null = null
  times: number[] = []
  ei = 0
  second = false
  rereadMode = false
  lastOk: boolean | null = null
  pausedMs = 0
  outLoss = 0
  pStart = 0
  prevStatus = ''
  simBot: number | null = null
  simBotP = 0
  simBotR = 5
  simBotWhy = ''
  botAtIdx: number | null = null
  cur: { me: string[]; bot: string[] } = { me: [], bot: [] }
  /** Overall rating when the match began, and the interrupt drill's running points. */
  ov0: number | null = null
  drillPts = 0
  private oldMisses: Set<string> | null = null
  constructor(public o: Opts) {
    const label = o.drill
      ? o.drill === 'interrupt'
        ? 'Interrupt drill'
        : 'Math sprint'
      : o.label
        ? o.label
        : o.kind === 'place'
          ? `${subName(o.fix || '')} placement test`
          : o.kind === 'bot'
            ? 'Vs bot' + (o.packet ? ` · ${o.packet}` : '')
            : o.packet
              ? `Packet: ${o.packet}`
              : o.pool
                ? 'Filtered questions'
                : o.tp
                  ? `Weak spot: ${o.tp}`
                  : 'Practice'
    this.v = {
      ...this.v,
      board: [
        { name: o.kind === 'place' ? 'You' : 'You', tu: 0, neg: 0, bonus: 0, pts: 0 },
        ...(o.kind === 'bot' ? [{ name: 'Bot', tu: 0, neg: 0, bonus: 0, pts: 0 }] : []),
      ],
    }
    this.ov0 = weightedElo(o.getP())
    this.game = {
      id: Math.random().toString(36).slice(2) + Date.now().toString(36),
      ts: Date.now(),
      mode: o.kind === 'place' ? 'place' : o.kind === 'bot' ? 'bot' : 'prac',
      label,
      subs: [],
      qs: [],
    }
  }
  /** Seconds since the question started being read, not counting time spent paused. */
  elapsedSec() {
    return (performance.now() - this.t0 - this.pausedMs) / 1000
  }
  /** Where a buzz at word index `i` landed relative to the earliest realistic buzz point: 0 = at that point, 1 = after everything (stem and choices) has been read, negative = before it. */
  relPos(i: number) {
    const e = this.ei,
      N = Math.max(1, this.N)
    return (i - e) / Math.max(1, N - e)
  }
  /** Seconds between the earliest realistic buzz point and the buzz (negative = before it). */
  lagSec(): number | undefined {
    if (!this.who || this.idk) return undefined
    const base = this.ei > 0 ? this.times[this.ei - 1] : 0
    return base === undefined ? undefined : +(this.buzzAt - base / 1000).toFixed(2)
  }
  /** Where a bot rated like you in this subject would typically have buzzed on this question (a word index). Also sets `simBotP`, the chance such a bot answers it correctly (at least 25% for multiple choice). Deterministic: the same question always shows the same spot. When the question is well above your rating the spot is where it would have buzzed IF it knew the answer. */
  simulateBot(q: Question, words: string[], nq: number): number | null {
    const r = this.o.getP().r[q.sub] ?? 5,
      d = q.dr || q.ai ? Number(q.d) : 5
    this.simBotR = r
    this.simBotP = botWinP(r, d, !!q.choices)
    this.simBotWhy = ''
    const { at: earliest, needsChoices } = earliestIndex(q, words, nq),
      end = needsChoices ? words.length : nq
    const a = 0.35 + r * 0.25,
      u = Math.pow(0.5, a) * (1 - 0.5 * clamp((r - d) / 5, 0, 1)) // the median of a bot's buzz distribution, earlier the easier the question is for you
    return Math.max(earliest, Math.min(end, Math.round(earliest + (end - earliest) * u)))
  }
  /** Runs `f` after `ms`, but not while the match is paused. */
  later(ms: number, f: () => void) {
    let left = ms
    const tick = () => {
      if (this.paused) return void setTimeout(tick, 120)
      if (left <= 0) return f()
      left -= 120
      setTimeout(tick, 120)
    }
    setTimeout(tick, 0)
  }
  sub = (f: () => void) => {
    this.L.add(f)
    return () => {
      this.L.delete(f)
    }
  }
  get = () => this.v
  set(p: Partial<View>) {
    this.v = { ...this.v, ...p }
    this.L.forEach(f => f())
  }
  stop() {
    this.rd++
    clearInterval(this.tm)
    clearTimeout(this.at)
    this.cb = null
    this.tcb = null
    this.saGo = null
  }
  dead = false
  dispose() {
    this.dead = true
    this.stop()
    this.o.room?.leave()
  }
  /** Ends a practice or bot match right now and shows a summary. Everything answered so far is already saved in History, and the ratings already moved as you answered. */
  end() {
    if (this.mp || this.o.kind === 'place' || this.ph === 'ended') return
    this.abandon()
    this.stop()
    this.ph = 'ended'
    const qs = this.game.qs,
      by = new Map<string, { sub: string; from: number; to: number; n: number }>()
    for (const q of qs)
      if (q.rated) {
        const s = by.get(q.sub) || { sub: q.sub, from: q.e0, to: q.e1, n: 0 }
        s.to = q.bonus?.rated && q.bonus.e1 !== undefined ? q.bonus.e1 : q.e1
        s.n++
        by.set(q.sub, s)
      }
    this.persist()
    this.set({
      phase: 'ended',
      canBuzz: false,
      canNext: false,
      choices: null,
      typing: null,
      sa: false,
      status: '',
      pct: 0,
      ended: {
        n: qs.length,
        ok: qs.filter(q => q.ok).length,
        neg: qs.filter(q => q.neg).length,
        subs: [...by.values()],
      },
    })
  }
  /** Ending a match while you hold the buzzer, or after the whole question was read, counts as a miss: leaving is not a way to protect a rating. */
  abandon() {
    const q = this.q
    if (!q) return
    if (this.ph === 'ans' && this.who === 'me') {
      this.cb = null
      this.tcb = null
      this.saveMiss(this.intr)
    } else if (this.ph === 'win' && !this.who && !this.second) this.saveMiss(false, true)
  }
  saveMiss(neg: boolean, noBuzz = false) {
    const q = this.q
    let e0 = 0,
      e1 = 0
    takeHids()
    this.o.mutate(P => {
      e0 = P.r[q.sub] ?? 5
      if (isRated(q)) upd(P, q.sub, q.d, 0, 0, { w: noBuzz ? 0.4 : 1, mc: !!q.choices })
      topic(P, q.sub, q.topic, false)
      P.st.tu++
      if (neg) P.st.neg++
      e1 = P.r[q.sub] ?? 5
    })
    this.bump(false, neg)
    this.record({ ok: false, neg, given: null, e0, e1, pts: 0, rated: isRated(q), noBuzz, hid: takeHids() })
  }
  get mp() {
    return this.o.kind === 'mp'
  }
  get me() {
    return this.o.room!.id
  }
  nm(id: string) {
    return this.o.room!.peers().find(p => p.id === id)?.name || 'Player'
  }
  scoreboard() {
    if (this.mp) this.set({ scores: this.o.room!.peers().map(p => ({ name: p.name, s: this.mpSc[p.id] || 0 })) })
  }

  started = false
  start() {
    if (this.started) return
    this.started = true
    if (this.o.kind === 'place') return void this.startPlace()
    if (!this.mp) return void this.round()
    const r = this.o.room!,
      on = (t: string, f: (d: any, from: string) => void) => r.on(t, f)
    r.onPeers(() => this.scoreboard())
    this.scoreboard()
    on('q', d => this.mpQ(d))
    on('lock', d => this.onLock(d))
    on('res', d => this.onRes(d))
    on('unlock', d => this.onUnlock(d))
    on('bonus', d => this.onBonus(d))
    on('end', d => this.fin(d.msg))
    on('buzz', (_, f) => this.o.host && this.hostBuzz(f))
    on('ans', (d, f) => this.o.host && this.hostAns(f, d.k))
    on('bres', (d, f) => (this.o.host ? this.hostBres(f, d.ok) : d.sc && this.onBres(d)))
    if (this.o.host) {
      r.emit('start')
      setTimeout(() => this.mpRound(), 1500)
    } else this.set({ status: 'Waiting for the host…' })
  }
  // ---- helpers ----
  /** The reading in progress, so a spectator's browser can reveal the words itself. */
  rdg: { id: number; w: string[]; times: number[]; starts: number[] } | null = null
  read(text: string, onIdx: (i: number) => void, done: () => void, starts = this.starts) {
    const my = ++this.rd,
      w = tokenize(text),
      times = readTimes(text, this.o.getP().p.wpm),
      t0 = performance.now()
    let i = 0 // same schedule as team games, with pauses at punctuation
    this.rdg = { id: my, w, times, starts }
    const waitStep = (delay: number) =>
      setTimeout(
        () => {
          if (this.rd !== my) return
          if (this.paused && !this.mp) return waitStep(100)
          step()
        },
        Math.max(0, delay)
      )
    const step = () => {
      if (this.rd !== my) return
      onIdx(++i)
      if (i >= w.length) return done()
      waitStep(Math.max(0, times[i] - times[i - 1]))
    }
    waitStep(Math.max(0, times[0]))
  }
  timer(sec: number, fn: ((t: number) => void) | null, end: () => void) {
    clearInterval(this.tm)
    let elapsed = 0,
      last = performance.now()
    this.tm = setInterval(() => {
      const now = performance.now()
      if (!(this.paused && !this.mp)) elapsed += (now - last) / 1000
      last = now
      const t = elapsed
      this.el = t
      this.set({ pct: Math.max(0, 100 - (t / sec) * 100) })
      fn?.(t)
      if (t >= sec) {
        clearInterval(this.tm)
        end()
      }
    }, 80)
  }
  ask(c: Record<string, string>, sec: number, cb: (k: string | null) => void) {
    this.draft = ''
    this.cb = k => {
      this.cb = null
      clearInterval(this.tm)
      cb(k)
    }
    this.set({ choices: c, pick: null, correct: null })
    this.timer(sec, null, () => this.cb?.(null))
  }
  answer(k: string) {
    this.cb?.(k)
  }
  /** Free-text answer with a countdown. Submits whatever is typed when time runs out. */
  askType(label: string, sec: number, cb: (t: string | null) => void) {
    this.draft = ''
    this.tcb = t => {
      this.tcb = null
      clearInterval(this.tm)
      this.set({ typing: null })
      cb(t && t.trim() ? t.trim().slice(0, 120) : null)
    }
    this.set({ typing: label, choices: null, correct: null, pick: null })
    this.timer(sec, null, () => this.tcb?.(this.draft))
  }
  setDraft(t: string) {
    this.draft = t
  }
  answerText(t: string) {
    this.tcb?.(t)
  }
  submitSA() {
    if (this.v.sa && this.saGo) {
      const g = this.saGo
      this.saGo = null
      g()
    }
  }
  diffs(sub: Sub) {
    const r = Math.round(this.o.getP().r[sub] ?? 5)
    return [-1, 0, 0, 1].map(o => clamp(r + o, 1, 10))
  }
  async nextQ(sub: Sub): Promise<Question | undefined> {
    const m: any = this
    if (this.o.pool)
      return (m.plq ||= this.o.ordered ? [...this.o.pool] : [...this.o.pool].sort(() => Math.random() - 0.5)).shift()
    if (this.o.packet)
      return (m.pkq ||= store
        .bank()
        .filter(x => x.pk === this.o.packet)
        .sort((a, b) => (a.ord || 0) - (b.ord || 0))).shift()
    const src = this.o.getP().p.src
    const fromBank = (): Question | undefined => {
      seedPlayed()
      const r = this.o.getP().r[sub] ?? 5,
        pl = playedKeys(),
        all = store.bank().filter(x => x.sub === sub && !this.used.has(x.tu) && (!this.o.tp || x.topic === this.o.tp)),
        fresh = all.filter(x => !pl[qkey(x)])
      // unplayed questions first; when they run out, the ones played longest ago
      const c = (fresh.length ? fresh : all.sort((x, y) => (pl[qkey(x)] || 0) - (pl[qkey(y)] || 0)).slice(0, 60)).sort(
        (x, y) => (isRated(x) ? Math.abs(x.d - r) : 1.5) - (isRated(y) ? Math.abs(y.d - r) : 1.5)
      )
      if (c.length) {
        const gap = (x: Question) => (isRated(x) ? Math.abs(x.d - r) : 1.5),
          near = c.filter(x => gap(x) <= 0.6),
          wider = near.length >= 12 ? near : c.filter(x => gap(x) <= 1.2),
          band = wider.length >= 12 ? wider : c.slice(0, 20),
          q = band[Math.floor(Math.random() * band.length)]
        this.used.add(q.tu)
        markPlayed(q)
        return q
      }
    }
    if (src !== 'ai' && !(src === 'both' && Math.random() < 0.5)) {
      const b = fromBank()
      if (b) return b
    }
    const Q = (this.Qs[sub] ||= [])
    if (!Q.length && !API && !hasKeys()) {
      const b = fromBank()
      if (b) return b
    }
    if (!Q.length) {
      try {
        Q.push(...(await genChecked(sub, this.diffs(sub), this.o.tp)))
      } catch (e) {
        const b = fromBank() || (this.o.tp ? ((this.o.tp = undefined), fromBank()) : undefined)
        if (b) return b
        throw e
      }
    } else if (Q.length < 2)
      genChecked(sub, this.diffs(sub), this.o.tp)
        .then(a => Q.push(...a))
        .catch(() => {})
    return Q.shift()
  }
  pickSub(): Sub {
    const P = this.o.getP(),
      all = store.subjects(),
      L0 = all.filter(s => P.diag[s]),
      L = L0.length ? L0 : all,
      sel = (P.p.subjs || []).filter(s => L.includes(s)),
      pool = sel.length ? sel : L
    if (this.o.fix) return this.o.fix
    const m: any = this,
      key = pool.join(',')
    if (m.bagKey !== key || !m.bag?.length) {
      m.bagKey = key
      m.bag = [...pool].sort(() => Math.random() - 0.5)
    }
    return m.bag.pop()
  } // shuffled bag: every chosen subject comes up once per round, in random order
  present(q: Question, winEnd: () => void) {
    const rt = readText(q.tu, q.choices || q.items) // the stem, then the choices, read at the same pace
    this.times = readTimes(rt.text, this.o.getP().p.wpm)
    this.ei = earliestIndex(q, rt.words, rt.nq).at
    if (this.o.kind === 'bot' && this.o.getP().p.tuOnly)
      q = { ...q, bn: undefined, bc: undefined, ba: undefined, bx: undefined, bnx: undefined } // toss-ups only
    if (this.o.kind === 'bot' && !q.choices && !q.alts) q = { ...q, alts: otherAnswers(store.bank(), q) }
    this.draft = ''
    this.q = q
    this.w = rt.words
    this.nq = rt.nq
    this.starts = rt.starts
    this.N = rt.words.length
    this.i = 0
    this.who = ''
    this.idk = false
    this.buzzAt = 0
    this.t0 = performance.now()
    this.pausedMs = 0
    this.paused = false
    this.botAtIdx = null
    this.simBot = this.mp ? null : this.simulateBot(q, rt.words, rt.nq)
    if (!this.game.subs.includes(q.sub)) this.game.subs.push(q.sub)
    this.ph = 'read'
    this.outs = new Set()
    this.lockedBy = ''
    this.done1 = false
    this.second = false
    this.rereadMode = false
    this.lastOk = null
    this.cur = { me: [], bot: [] }
    this.set({
      mk: null,
      phase: 'read',
      tag: `${subName(q.sub)} · toss-up${q.ai ? (q.checked ? ' · 🤖 AI-generated, answer double-checked' : ' · 🤖 AI-generated, answer not checked') : ''} ${this.o.kind === 'place' ? '· placement question' : '· 4 pts'}`,
      text: '',
      status: 'Reading…',
      pct: 100,
      choices: null,
      correct: null,
      pick: null,
      msg: '',
      ex: '',
      canBuzz: true,
      canNext: false,
      n: this.n,
      typing: null,
      sa: false,
      note: '',
      off: false,
    })
    this.offline = false
    const bot = this.o.kind === 'bot'
    if (bot)
      this.plan = planBot(q, this.bot, this.botAccOn(q, Number(q.d)), rt.words, rt.nq, {
        style: this.o.getP().p.style,
        lead: this.v.sc[1] - this.v.sc[0],
        left: this.o.len ? this.o.len - this.n : undefined,
      })
    this.read(
      rt.text,
      i => {
        this.i = i
        this.set({ text: showWords(this.w, i, this.starts) })
        if (bot && !this.who && this.ph === 'read' && i >= this.plan.at) this.botBuzz()
      },
      () => {
        if (this.ph !== 'read') return
        this.ph = 'win'
        this.set({
          phase: 'win',
          status:
            this.o.kind === 'place' ? `${this.winSec} seconds to buzz, or press “I don’t know”…` : '5 seconds to buzz…',
        })
        this.timer(
          this.winSec,
          t => {
            if (bot && !this.who && t >= this.plan.winT) this.botBuzz()
          },
          winEnd
        )
      }
    )
  }
  /** Chance the solo bot knows this question: its rating, its own strong and weak topics, and its style. */
  botAccOn(q: Question, d: number, topicName = q.topic) {
    const st = this.o.getP().p.style || 'balanced'
    return botKnows(
      this.bot + topicEdge('solo:' + st, q.sub, topicName) + (st === 'aggressive' ? -0.6 : st === 'patient' ? 0.3 : 0),
      q.dr || q.ai ? d : 5
    )
  }
  // ---- solo / bot ----
  async startPlace() {
    const P0 = this.o.getP(),
      sub0 = this.o.fix!
    this.startR = hasRating(P0, sub0) ? (P0.r[sub0] ?? 5) : 5 // a retake starts from the rating you already have; a first placement from the default 5.000
    this.ab = Ability.starting(this.startR)
    this.pool = new PlacementPool(sub0, seenBefore())
    this.set({ phase: 'loading', status: `Building your ${subName(this.o.fix!)} placement test…`, text: '' })
    try {
      await this.pool.warm()
    } catch {
      /* questions are generated on demand instead */
    }
    this.round()
  }
  async round() {
    this.stop()
    const place = this.o.kind === 'place'
    if (place && this.n >= this.placeLen()) return this.finishPlace() // the chosen length (5, 10 or 20) is done
    if (!place && this.o.len && this.n >= this.o.len) return this.end()
    this.n++
    const sub = place ? this.o.fix! : this.pickSub()
    this.set({
      phase: 'loading',
      status: place
        ? `Choosing question ${this.n}…`
        : this.n < 2
          ? 'Writing your first packet…'
          : 'Writing a question…',
      text: '',
      choices: null,
      canBuzz: false,
      canNext: false,
      msg: '',
      ex: '',
      note: '',
      typing: null,
      sa: false,
      n: this.n,
    })
    let q: Question | undefined
    try {
      q = place ? this.queuedPlace || (await this.pool!.next(clamp(this.ab!.mean + 0.3, 0, 10))) : await this.nextQ(sub)
      if (place) this.queuedPlace = undefined
    } catch (e: any) {
      q = undefined
    }
    if (q && place) markPlayed(q)
    if (!q) {
      if (place && this.ab!.n >= 6) return this.finishPlace()
      return void this.set({
        phase: 'error',
        status:
          this.o.packet || this.o.pool
            ? 'Packet finished! 🎉'
            : 'Couldn’t get a question (check your key / connection).',
        canNext: !(this.o.packet || this.o.pool),
      })
    }
    this.winSec = place || this.o.drill === 'math' ? 10 : 5 // math sprint: a little longer to finish the working. Placement questions run like toss-ups: after the read you get 10 seconds to buzz
    if (this.o.kind === 'bot') {
      const p = this.o.getP(),
        sp = p.p.style === 'specialist' ? (q.sub === 'math' || q.sub === 'physics' ? 1.5 : -1.5) : 0
      this.bot = clamp(botElo(p, q.sub) + sp, 0, 10)
    }
    this.present(q, () => this.noBuzz())
  }
  placeDone = -1
  startR = 5
  placeLen() {
    return [5, 10, 20].includes(this.o.len as number) ? this.o.len! : 20
  }
  finishPlace() {
    const ab = this.ab!,
      sub = this.o.fix!,
      ok = this.game.qs.filter(x => x.ok).length
    this.stop()
    let r = 5,
      conf = 0
    this.o.mutate(P => {
      r = P.r[sub] ?? 5
      conf = +confOf(P.n[sub] || 0).toFixed(3)
      P.r[sub] = r
      P.diag[sub] = true
      P.confidence ||= {}
      P.confidence[sub] = conf
    })
    this.game.end = { r, sd: +ab.sd.toFixed(3), conf, est: r, start: +this.startR.toFixed(3) } as any
    this.persist()
    this.set({
      phase: 'placed',
      placed: { r, sd: ab.sd, n: ab.n, ok, conf },
      text: '',
      choices: null,
      typing: null,
      sa: false,
      canBuzz: false,
      status: '',
      msg: '',
      note: '',
    })
  }
  /** Speed tier, judged against the earliest realistic buzz point (rel: <= 0 is at or before it, 1 is the end of everything read). A buzz before that point is always Lightning or Fast, never Late. */
  tierOf(rel: number, buzzed: boolean, interrupt = true, ok = true) {
    return !buzzed
      ? 'No buzz'
      : !interrupt
        ? 'After the full read'
        : !ok && rel < 0.5
          ? 'Early buzz' // speed is only praised when the answer was right
          : rel <= 0.25
            ? '⚡ Lightning'
            : rel < 0.5
              ? 'Fast'
              : rel < 0.75
                ? 'Steady'
                : 'Late'
  }
  /** Adds this toss-up to the saved game history (when you buzzed, how it moved your rating, and so on). */
  record(r: {
    ok: boolean
    neg: boolean
    given: string | null
    e0: number
    e1: number
    pts: number
    rated: boolean
    botWon?: boolean
    sp?: number
    noBuzz?: boolean
    hid?: string[]
  }) {
    const q = this.q,
      buzzed = !r.noBuzz && !r.botWon,
      frac = buzzed ? (this.intr ? clamp(this.bi / Math.max(1, this.N), 0, 1) : 1) : 1,
      rel = buzzed && this.intr ? this.relPos(this.bi) : 1
    this.game.qs.push({
      sub: q.sub,
      topic: q.topic,
      d: isRated(q) ? q.d : null,
      ai: q.ai,
      src: q.src,
      tu: q.tu,
      choices: q.choices || null,
      ans: q.ans,
      given: r.given,
      ok: r.ok,
      neg: r.neg,
      idk: this.idk || undefined,
      noBuzz: r.noBuzz || undefined,
      botWon: r.botWon || undefined,
      at: buzzed ? +this.buzzAt.toFixed(2) : 0,
      frac: +frac.toFixed(3),
      tier: this.tierOf(rel, buzzed, this.intr, r.ok),
      rel: +rel.toFixed(3),
      nw: this.N,
      e0: +r.e0.toFixed(3),
      e1: +r.e1.toFixed(3),
      speed: r.sp ?? 0,
      pts: r.pts,
      rated: r.rated,
      hid: r.hid,
      wi: buzzed ? (this.intr ? this.bi : this.N) : undefined,
      ei: this.ei,
      nq: this.nq,
      mc: !!q.choices,
      lag: buzzed && !this.idk ? this.lagSec() : undefined,
    } as QRec) // lag = seconds between the earliest realistic buzz point and your buzz
    countOnce('session')
    if (buzzed && !this.idk) this.o.mutate(P => noteDay(P, r.ok))
    if (buzzed && !this.idk) countFirst()
    if (buzzed && !this.idk && this.o.kind !== 'place') {
      // real answers, used to check how hard each question is
      answered({
        k: qkey(q),
        d: isRated(q) ? q.d : 5,
        r: this.o.getP().r[q.sub] ?? 5,
        s: r.ok ? 1 : 0,
        mc: q.choices ? 1 : 0,
      })
      if (this.intr) count('neg', r.neg ? 1 : 0)
      const lag = this.lagSec()
      if (r.ok && lag !== undefined) count('lag', Math.max(-60, Math.min(60, lag)))
    }
    if ((this.oldMisses ||= missedWeekAgo()).has(q.tu)) {
      this.oldMisses.delete(q.tu)
      count('review', r.ok ? 1 : 0)
    }
    this.persist()
  }
  persist() {
    if (this.o.kind !== 'mp' && this.game.qs.length) this.o.saveGame?.({ ...this.game })
  }
  next() {
    this.paused = false
    if (this.o.kind === 'place' && this.v.phase === 'done' && this.v.canNext) {
      this.set({ canNext: false, msg: '', paused: false })
      return void this.round()
    }
    this.mp ? this.o.host && this.mpRound() : this.round()
  }
  togglePause() {
    if (this.mp || !['read', 'win', 'ans', 'bonus'].includes(this.v.phase)) return
    this.paused = !this.paused
    if (this.paused) {
      this.pStart = performance.now()
      this.prevStatus = this.v.status
    } else this.pausedMs += performance.now() - this.pStart
    this.set({
      paused: this.paused,
      status: this.paused ? 'Paused — press Unpause when you’re ready.' : this.prevStatus,
    })
  }
  buzz() {
    if (this.v.sa) return this.submitSA()
    if (this.mp) return this.mpBuzz()
    if (this.who || this.paused || !['read', 'win'].includes(this.ph)) return
    const early =
      this.ph === 'read' &&
      !(!this.rereadMode && this.elapsedSec() * 1000 >= (this.times[this.times.length - 1] || 0) - 300) // the last 0.3 s of the reading doesn't count as an interrupt
    this.who = 'me'
    this.intr = early && !this.rereadMode
    this.bi = this.i
    this.buzzAt = this.elapsedSec()
    this.rd++
    clearInterval(this.tm)
    this.ph = 'ans'
    this.set({ phase: 'ans', canBuzz: false })
    const acc = this.q.choices ? [this.q.choices[this.q.ans]] : [this.q.ans, ...(this.q.ax || [])],
      place = this.o.kind === 'place',
      pick = place ? answerSecs(acc, false, this.q.sub) : 5
    if (early || !this.q.choices) {
      const ts = place ? answerSecs(acc, true, this.q.sub) : typeSecs(8, acc)
      this.set({
        status: this.q.choices
          ? `You buzzed before the choices were fully read. Type your answer (${ts} seconds).`
          : `Type your answer (${ts} seconds).`,
      })
      this.askType(this.q.choices ? 'Type your answer (or the letter if you caught it)' : 'Type your answer', ts, t =>
        this.gradeText(t)
      )
    } else {
      this.set({ status: `Answer! ${pick} seconds` })
      this.ask(this.q.choices!, pick, k => this.grade(k))
    }
  }
  /** Placement tests only: "I don't know" at any point. No penalty, and no lucky guess can count. */
  dontKnow() {
    if (this.o.kind !== 'place' || !['read', 'win', 'ans'].includes(this.ph)) return
    this.idk = true
    if (!this.who) {
      this.who = 'me'
      this.intr = this.ph === 'read'
      this.bi = this.i
      this.buzzAt = this.elapsedSec()
    }
    this.rd++
    clearInterval(this.tm)
    this.cb = null
    this.tcb = null
    this.ph = 'ans'
    this.set({ phase: 'ans', canBuzz: false, typing: null, sa: false })
    this.placeGrade(false, null)
  }
  placeGrade(ok: boolean, given: string | null) {
    if (this.placeDone === this.n) return // one answer per question: a double-fire (very fast buzzing and a timer) must never count twice
    this.placeDone = this.n
    const q = this.q,
      ab = this.ab!
    ab.update(q.d, ok, this.idk, !!q.choices) // only used to choose how hard the next question is
    // The rating itself moves exactly as it does for any other toss-up.
    const skipped = this.idk || !this.who,
      neg = !ok && !skipped && this.intr && given !== null
    const sp = skipped
      ? 0
      : this.intr
        ? 0.55 + 0.45 * (1 - clamp(this.relPos(this.bi), 0, 1))
        : 0.4 * (1 - this.el / this.winSec)
    let r0 = 0,
      r1 = 0
    takeHids()
    this.o.mutate(P => {
      topic(P, q.sub, q.topic, ok)
      P.st.tu++
      P.st.tm += sp
      if (ok) P.st.ok++
      if (neg) P.st.neg++
      r0 = P.r[q.sub] ?? 5
      if (isRated(q)) {
        upd(P, q.sub, q.d, ok ? 0.55 + 0.45 * sp : 0, 0, { w: skipped ? 0.4 : 1, mc: !!q.choices, place: true })
        P.confidence ||= {}
        P.confidence[q.sub] = confOf(P.n[q.sub] || 0)
      }
      r1 = P.r[q.sub] ?? 5
    })
    this.bump(ok, neg)
    this.record({ ok, neg, given, e0: r0, e1: r1, pts: 0, rated: isRated(q), noBuzz: !this.who, hid: takeHids() })
    this.set({
      note: `${this.idk ? 'Skipped' : this.tierOf(this.intr ? this.relPos(this.bi) : 1, !!this.who, this.intr, ok)} · rating ${r0.toFixed(3)} → ${r1.toFixed(3)}`,
    })
    this.fin(
      this.idk
        ? (this.who && !given && this.ph !== 'ans' ? '' : '') +
            'You skipped this one (I don’t know). Answer: ' +
            ansText(q) +
            '.'
        : ok
          ? 'Correct.'
          : (given ? 'Incorrect. ' : 'Time. ') + 'Answer: ' + ansText(q) + '.'
    )
  }
  /** The last ruling came from the offline matcher because no AI could be reached. */
  offline = false
  async gradeText(t: string | null) {
    const q = this.q
    if (t === null) return this.grade(null)
    const accepts = q.choices ? [q.choices[q.ans]] : [q.ans, ...(q.ax || [])]
    let ok = q.choices
      ? mcGrade(t, q.choices, q.ans)
      : rejectsBareNumber(q.tu, t)
        ? false
        : (gradeList(q.tu, t, accepts, q.nx) ?? quickGrade(t, accepts, null, q.ans, q.nx))
    if (ok === null) {
      this.set({ status: 'Checking your answer…' })
      const j = await judgeSaid(q.tu, accepts, t, q.nx || [])
      ok = j.ok
      this.offline = j.offline
    }
    if (this.ph === 'ans') this.grade(t, ok)
  }
  botBuzz() {
    this.who = 'bot'
    this.rd++
    clearInterval(this.tm)
    const early = this.ph === 'read'
    this.botAtIdx = early ? this.i : this.N
    this.ph = 'ans'
    this.set({
      phase: 'ans',
      canBuzz: false,
      status:
        early && this.i < this.N
          ? `🤖 Bot buzzed ${Math.round(Math.min(1, this.i / Math.max(1, this.nq)) * 100)}% of the way through the question…`
          : '🤖 Bot buzzed…',
    })
    const q = this.q,
      p = this.botAccOn(q, bonusD(q), q.bt || q.topic) // the bonus has its own difficulty and topic
    this.later(1300, () => {
      const r0 = this.o.getP().r[q.sub] ?? 5
      if (this.plan.correct) {
        // You never answered, so this is only a small loss, and only when someone rated like you should have buzzed first.
        const botAt = early ? this.i : this.N
        let e0 = r0,
          e1 = r0,
          loss = 0
        this.o.mutate(P => {
          if (!isRated(q)) return
          e0 = P.r[q.sub] ?? 5
          const k = 0.6 / (1 + (P.n[q.sub] || 0) / 18),
            f = this.simBot == null ? 0 : clamp(1 - Math.max(0, this.simBot - botAt) / Math.max(1, 0.25 * this.N), 0, 1)
          loss = +(f * 0.12 * k * expected(e0, q.d)).toFixed(3)
          P.r[q.sub] = +clamp(e0 - loss, 0, 10).toFixed(3)
          e1 = P.r[q.sub]
        })
        this.outLoss = loss
        this.record({ ok: false, neg: false, given: null, e0, e1, pts: 0, rated: isRated(q), botWon: true })
        this.award('bot', 'tu', 4)
        const bn = !!q.bn && Math.random() < p
        if (bn) this.award('bot', 'bonus', 10) // the bot's bonus is just decided by chance, from its strength against the difficulty
        this.fin(
          'Bot answered correctly' +
            (bn ? ' and got the bonus' : '') +
            '. Answer: ' +
            ansText(q) +
            '.' +
            (this.outLoss > 0
              ? ` You were outbuzzed on a question someone rated like you should have beaten it on: rating −${this.outLoss.toFixed(3)}.`
              : '')
        )
      } else {
        if (early) {
          this.award('bot', 'neg', 0)
          this.award('me', 'pen', 4)
        } // the bot's wrong interrupt is a neg on the bot's row
        const g = botGuess(
          q,
          early && q.choices ? Object.keys(q.choices).filter(k => this.w.indexOf(k + ')', this.nq) >= this.i) : []
        ).text // what the bot said (never a choice it has not heard)

        this.rereadForPlayer(
          early
            ? `The bot interrupted and was wrong, answering “${g}”! You get 4 points, and the question is reread for you.`
            : `The bot was wrong, answering “${g}”. You get 5 seconds to buzz.`,
          early
        )
      }
    })
  }
  /** After the bot gets it wrong the question is NOT over: you get a reread (after an interrupt neg, with no neg possible) or a fresh 5 seconds (after a wrong answer once the read was finished), and you still get the bonus. */
  rereadForPlayer(msg: string, reread: boolean) {
    const q = this.q,
      rt = readText(q.tu, q.choices || q.items)
    this.second = true
    this.rereadMode = reread
    this.who = ''
    this.idk = false
    this.lastOk = null
    this.set({ msg, choices: null, correct: null, pick: null, typing: null, sa: false })
    const win = () => {
      this.ph = 'win'
      this.set({ phase: 'win', canBuzz: true, status: '5 seconds to buzz…' })
      this.timer(5, null, () => this.noBuzz())
    }
    if (!reread) return void win()
    this.ph = 'read'
    this.t0 = performance.now()
    this.buzzAt = 0
    this.i = 0
    this.times = readTimes(rt.text, this.o.getP().p.wpm)
    this.set({
      phase: 'read',
      canBuzz: true,
      text: '',
      status: '🔁 The question is being reread for you. Buzz any time; there is no neg on a reread.',
    })
    this.read(
      rt.text,
      i => {
        this.i = i
        this.set({ text: showWords(this.w, i, this.starts) })
      },
      () => {
        if (this.ph === 'read') win()
      }
    )
  }
  /** After YOU get it wrong the bot gets its turn (reread after an interrupt neg, otherwise a fresh 5 seconds). */
  botSecond(neg: boolean, base: string, theirs: string | null) {
    const q = this.q,
      mine = theirs && /^[WXYZ]$/.test(theirs) ? theirs : null,
      t = secondTry(q, this.botAccOn(q, Number(q.d)), mine),
      p = this.botAccOn(q, bonusD(q), q.bt || q.topic)
    this.second = true
    this.set({ msg: base, canBuzz: false, typing: null, sa: false })
    const answer = () => {
      if (t.correct) {
        this.award('bot', 'tu', 4)
        const bn = !!q.bn && Math.random() < p
        if (bn) this.award('bot', 'bonus', 10)
        this.fin(`${base}The bot got it${bn ? ' and the bonus' : ''}. Answer: ${ansText(q)}.`)
      } else
        this.fin(
          `${base}The bot didn’t get it either (it guessed “${t.guess || botGuess(q, [mine]).text}”). Answer: ${ansText(q)}.`
        )
    }
    const window = () => {
      this.ph = 'win'
      this.set({ phase: 'win', status: '🤖 5 seconds for the bot to buzz…' })
      const winT = 0.4 + Math.random() * 2.6 * (1 - this.bot / 14)
      this.timer(
        5,
        el => {
          if (t.answers && el >= winT) {
            clearInterval(this.tm)
            answer()
          }
        },
        answer
      )
    }
    if (neg) {
      this.ph = 'bot2'
      this.set({ phase: 'read', status: '🔁 The question is reread for the bot…', text: '' })
      this.read(readText(q.tu, q.choices).text, i => this.set({ text: showWords(this.w, i, this.starts) }), window)
    } else window()
  }
  /** Adds points to a player (or the bot) and to the scoreboard. kind: tu = toss-up, neg = interrupt neg, bonus, pen = points received from the other side's neg. */
  award(who: 'me' | 'bot', kind: 'tu' | 'neg' | 'bonus' | 'pen', pts: number) {
    const i = who === 'me' ? 0 : 1,
      rows = this.v.board.map(r => ({ ...r })),
      r = rows[i]
    if (!r) return
    r.pts += pts
    if (kind === 'tu') r.tu++
    if (kind === 'neg') r.neg++
    if (kind === 'bonus') r.bonus += pts
    this.cur[who].push(kind === 'neg' && pts === 0 ? 'neg' : (pts >= 0 ? '+' : '−') + Math.abs(pts)) // a neg that costs no points (against a bot the other side just gets 4) is still marked in the log
    const sc = [...this.v.sc] as [number, number]
    sc[i] += pts
    this.set({ board: rows, sc })
  }
  mkData(): Mk {
    return {
      words: this.w,
      starts: this.starts,
      nq: this.nq,
      buzz: this.who === 'me' && !this.idk ? (this.intr ? this.bi : this.N) : null,
      ok: this.lastOk,
      early: this.ei,
      bot: this.mp ? undefined : this.simBot,
      botP: this.mp ? undefined : this.simBotP,
      botR: this.simBotR,
      botMcq: !!this.q?.choices,
      botBuzz: this.o.kind === 'bot' ? this.botAtIdx : undefined,
    }
  }
  noBuzz() {
    const q = this.q
    if (this.o.kind === 'place') {
      this.idk = true
      return this.placeGrade(false, null)
    } // thinking time ran out: counts like "I don't know"
    let e0 = 0,
      e1 = 0
    takeHids()
    this.o.mutate(P => {
      e0 = P.r[q.sub] ?? 5
      if (isRated(q)) upd(P, q.sub, q.d, 0, 0, { w: 0.4, mc: !!q.choices })
      topic(P, q.sub, q.topic, false)
      P.st.tu++
      e1 = P.r[q.sub] ?? 5
    })
    this.bump(false, false)
    this.record({
      ok: false,
      neg: false,
      given: null,
      e0,
      e1,
      pts: 0,
      rated: isRated(q),
      noBuzz: true,
      hid: takeHids(),
    })
    this.set({
      note: `No buzz · rating ${e0.toFixed(3)} → ${e1.toFixed(3)}${!isRated(q) ? ' (unrated question: rating unchanged)' : ''}`,
    })
    this.fin('No buzz. Answer: ' + ansText(q) + '.')
  }
  bump(ok: boolean, neg: boolean) {
    const s = this.v.ss
    this.set({ ss: { tu: s.tu + 1, ok: s.ok + +ok, neg: s.neg + +neg } })
  }
  grade(pick: string | null, okIn?: boolean) {
    const q = this.q,
      ok = okIn ?? pick === q.ans,
      frac = this.intr ? clamp(this.bi / Math.max(1, this.N), 0, 1) : 1,
      rel = this.intr ? this.relPos(this.bi) : 1
    const sp = this.intr ? 0.55 + 0.45 * (1 - clamp(rel, 0, 1)) : 0.4 * (1 - this.el / this.winSec),
      neg = !ok && this.intr && pick !== null // earlier buzz = higher speed score = more rating
    this.set({ correct: q.choices ? q.ans : null, pick: /^[WXYZ]$/.test(pick || '') ? pick : null })
    this.lastOk = ok
    if (this.o.kind === 'place') return this.placeGrade(ok, pick)
    let pts = 0
    let drillNote = ''
    if (this.o.drill === 'interrupt') {
      const d = interruptPoints(ok, this.intr, rel)
      this.drillPts += d
      drillNote = ` · drill ${d > 0 ? '+' : ''}${d} (total ${this.drillPts})`
    }
    if (this.o.drill === 'math') drillNote = ` · solved in ${this.buzzAt.toFixed(1)} s`
    if (neg) meme('neg')
    else if (ok && this.intr) meme(rel < 0.3 ? 'fast' : 'interrupt')
    const oppPen = this.o.kind === 'bot'
    if (ok) pts = 4
    else if (neg) pts = oppPen ? 0 : -4 // against a bot a wrong interrupt gives the bot 4 points instead of costing you any
    let e0 = 0,
      e1 = 0
    takeHids()
    this.o.mutate(P => {
      P.st.tu++
      P.st.tm += sp
      if (ok) P.st.ok++
      if (neg) P.st.neg++
      topic(P, q.sub, q.topic, ok)
      e0 = P.r[q.sub] ?? 5
      if (isRated(q)) {
        const n = P.n[q.sub] || 0
        const k = 0.6 / (1 + n / 18)
        if (ok) upd(P, q.sub, q.d, 0.55 + 0.45 * sp, k, { mc: !!q.choices })
        else upd(P, q.sub, q.d, 0, k, { mc: !!q.choices })
        P.confidence ||= {}
        P.confidence[q.sub] = confOf(P.n[q.sub] || 0)
      }
      e1 = P.r[q.sub] ?? 5
    })
    const sb = ok && isRated(q) ? 0.6 * 0.45 * (sp - 0.6) : 0 // the part of the rating change that came from buzzing faster (or slower) than a steady buzz
    const lg = this.lagSec(),
      lgTxt = lg === undefined ? '' : `${lg < 0 ? '−' : '+'}${Math.abs(lg).toFixed(1)} s`
    this.set({
      note: `${ok ? this.tierOf(rel, true, this.intr) : this.intr ? 'Wrong early buzz' : 'Wrong answer'}${drillNote} · buzzed at ${lgTxt || '—'} relative to the earliest realistic buzz point (${Math.round(frac * 100)}% of the question, including the choices)${sb ? ` · speed ${sb >= 0 ? '+' : ''}${sb.toFixed(3)}` : ''} · rating ${e0.toFixed(3)} → ${e1.toFixed(3)}${!isRated(q) ? ' (unrated question: rating unchanged)' : ''}`,
    })
    this.bump(ok, neg)
    this.record({ ok, neg, given: pick, e0, e1, pts, rated: isRated(q), sp: +sb.toFixed(3), hid: takeHids() })
    if (ok) this.award('me', 'tu', 4)
    else if (neg) {
      this.award('me', 'neg', oppPen ? 0 : -4)
      if (this.o.kind === 'bot') this.award('bot', 'pen', 4)
    } // the neg is counted on YOUR row; against a bot the bot also gets 4
    if (!ok) {
      const base =
        (pick ? 'Incorrect. ' : 'Time. ') +
        (pick && !/^[WXYZ]$/.test(pick) ? `You said “${pick}”. ` : '') +
        (neg ? (this.o.kind === 'bot' ? 'Wrong interrupt: the bot gets 4 points. ' : 'Neg (−4). ') : '')
      if (this.o.kind === 'bot' && !this.second) return void this.botSecond(neg, base, pick) // the question isn't over: the bot gets its turn
      return void this.fin(base + 'Answer: ' + ansText(q) + '.')
    }
    if (!q.bn) return void this.fin('Correct! +' + pts)
    this.set({ msg: `✅ Correct! The answer is ${ansText(q)}. +${pts}. Bonus (10 pts):` }) // the result stays up for a couple of seconds before the bonus starts
    setTimeout(
      () =>
        this.bonus(this.me2, k => {
          if (k) this.award('me', 'bonus', 10)
          // Bonus rating change depends only on right/wrong (never on how long it took) and is a bit smaller than a toss-up's.
          let be0: number | undefined,
            be1: number | undefined,
            br = false
          let bh: string[] = []
          if (q.bt)
            this.o.mutate(P => {
              topic(P, q.sub, q.bt!, !!k)
            })
          if (isRated(q)) {
            takeHids()
            this.o.mutate(P => {
              be0 = P.r[q.sub] ?? 5
              upd(P, q.sub, bonusD(q), k ? 1 : 0, 0, { w: 0.6, mc: !!bonusChoices(q) })
              be1 = P.r[q.sub]
              br = true
            })
            bh = takeHids()
          }
          const last = this.game.qs[this.game.qs.length - 1]
          if (last) {
            last.bonus = {
              ok: k,
              given: this.lastBonusPick,
              ba: q.ba!,
              bn: q.bn!,
              choices: bonusChoices(q),
              e0: be0,
              e1: be1,
              rated: br,
              hid: bh,
            }
            this.persist()
          }
          const dr =
            br && be0 !== undefined && be1 !== undefined ? ` · rating ${be0.toFixed(3)} → ${be1.toFixed(3)}` : ''
          this.fin((k ? 'Bonus correct! +10' : 'Bonus missed. Answer: ' + bAns(q) + '.') + dr, true)
        }),
      2200
    )
  }
  get me2() {
    return ''
  }
  /** Shared bonus: read it and its choices, THEN start the 20 s clock. Multiple choice: click a choice. Short answer: press Submit answer within 20 s, then type within 5 s. `done(ok)` is called once. */
  bonus(_who: string, done: (ok: boolean) => void, answering = true, label = '') {
    const q = this.q,
      ch = bonusChoices(q),
      rt = readText(q.bn!, ch || q.bitems || null)
    this.ph = 'bonus'
    this.set({
      phase: 'bonus',
      canBuzz: false,
      choices: null,
      correct: null,
      pick: null,
      text: '',
      typing: null,
      sa: false,
      status: label || 'Reading bonus…',
    })
    this.read(
      rt.text,
      i => this.set({ text: showWords(rt.words, i, rt.starts) }),
      () => {
        this.set({
          text: showWords(rt.words, rt.words.length, rt.starts),
          status: answering ? (ch ? '20 seconds to answer…' : '') : label,
        })
        if (!answering) return
        if (ch)
          this.ask(ch, 20, k => {
            this.lastBonusPick = k
            this.set({ correct: q.ba!, pick: k })
            done(k === q.ba)
          })
        else this.startSA(q, done)
      },
      rt.starts
    )
  }
  startSA(q: Question, done: (ok: boolean) => void) {
    const accepts = [q.ba!, ...(q.bx || [])]
    const finish = async (t: string | null) => {
      let ok = false
      this.lastBonusPick = t
      if (t) {
        let r = rejectsBareNumber(q.bn!, t)
          ? false
          : (gradeList(q.bn!, t, accepts, q.bnx) ?? quickGrade(t, accepts, null, '', q.bnx))
        if (r === null) {
          this.set({ status: 'Checking your answer…' })
          const j = await judgeSaid(q.bn!, accepts, t, q.bnx || [])
          r = j.ok
          this.offline = j.offline
        }
        ok = r
      }
      done(ok)
    }
    this.set({
      sa: true,
      status:
        'Press “Submit answer” within 20 seconds. Then you get a few more seconds to type (longer for long answers).',
    })
    this.timer(20, null, () => {
      this.saGo = null
      this.set({ sa: false })
      finish(null)
    })
    this.saGo = () => {
      this.set({ sa: false, status: '' })
      const ts = typeSecs(5, accepts)
      this.askType(`Type your answer (${ts} seconds)`, ts, finish)
    }
  }
  async fin(msg: string, b = false) {
    this.stop()
    this.ph = 'done'
    const q = this.q
    if (this.o.kind !== 'place' && this.o.kind !== 'mp')
      this.set({
        log: [
          ...this.v.log,
          {
            n: this.n,
            sub: q.sub,
            cells: this.v.board.map((_, i) => (i ? this.cur.bot : this.cur.me).join(' ') || '–'),
          },
        ],
      })
    this.set({
      off: this.offline,
      mk: this.o.kind === 'mp' ? null : this.mkData(),
      phase: 'done',
      text: listed(b ? q.bn! : q.tu),
      msg,
      pct: 0,
      status: '',
      canBuzz: false,
      canNext: !this.mp || !!this.o.host,
      choices: b ? bonusChoices(q) : q.choices || null,
      typing: null,
      sa: false,
      correct: this.v.correct || (b ? (bonusChoices(q) ? q.ba! : null) : q.choices ? q.ans : null),
      ex: this.o.kind === 'place' ? '' : 'Explaining…',
      exq: undefined,
    })
    if (this.o.kind === 'place') {
      if (this.n >= 20 || (this.n >= 10 && this.ab!.sd < 0.4)) {
        this.finishPlace()
        return
      }
      this.set({ canNext: false, status: 'Preparing your next question…' })
      this.pool!.next(clamp(this.ab!.mean + 0.3, 0, 10))
        .then(qn => {
          this.queuedPlace = qn
          if (this.v.phase === 'done')
            this.set({
              canNext: true,
              status: qn
                ? 'Next question ready.'
                : 'Could not prepare the next question. Click Next question to retry.',
            })
        })
        .catch(() => {
          if (this.v.phase === 'done')
            this.set({ canNext: true, status: 'Could not prepare the next question. Click Next question to retry.' })
        })
      return
    }
    const exKey = 'bl-ex2:' + qkey(q) + (b ? ':b' : ''),
      saved = lsGet(exKey)
    const key = exArgs(b ? q.bn! : q.tu, b ? bonusChoices(q) : q.choices, String(b ? q.ba : q.ans)),
      at = this.n
    if (saved) {
      this.set({ ex: saved, exq: key })
      this.keepEx(b, saved)
      return
    }
    const shared = await exApi.get(...key)
    if (this.n !== at || this.v.phase !== 'done') return // the player has already moved on
    if (shared) {
      this.set({ ex: shared, exq: key })
      this.keepEx(b, shared)
      lsSet(exKey, shared)
      return
    }
    if (!API && !hasKeys()) {
      this.set({ ex: q.ex || 'Add an AI key in Settings to get step-by-step explanations.' })
      return
    }
    try {
      await coach(
        `Explain to a high-school Science Bowl student how to solve this ${q.sub} question, step by step. Use short numbered steps, then add, each on its own line: the clue that first makes the answer certain; the most tempting wrong answer and why it is wrong; a tip for solving it faster under time pressure; and one related fact likely to be asked next. Write ALL math, chemistry and physics (every equation, formula, and number with its units) in LaTeX inside $...$, and put the key equations on their own line in $$...$$. Everything else is plain text. Write LaTeX with ordinary single backslashes (\\frac, not \\\\frac) and never put LaTeX outside $...$. Under 280 words.\nQuestion: ${b ? q.bn : q.tu}\nChoices: ${choiceLines(b ? q.bc : q.choices)}\nCorrect: ${b ? q.ba : q.ans}\nReference solution: ${q.ex || ''}`,
        t => this.set({ ex: t })
      ).then(t => {
        this.keepEx(b, t)
        if (t?.trim()) {
          lsSet(exKey, t)
          exApi.put(...key, t)
          if (this.n === at) this.set({ exq: key })
        }
      })
    } catch {
      this.set({ ex: q.ex || '' })
    }
  }
  /** Keeps the AI's explanation with this question in the saved game, so it can be read again in History. */
  keepEx(bonus: boolean, t: string) {
    const rec = this.game?.qs?.[this.game.qs.length - 1]
    if (!rec || !t?.trim()) return
    if (bonus) {
      if (rec.bonus) rec.bonus.ex = t
    } else rec.ex = t
    this.persist()
  }
  // ---- multiplayer (host decides who buzzed first and scores) ----
  async mpRound() {
    this.n++
    this.set({ phase: 'loading', status: 'Loading…', choices: null, msg: '', ex: '', canNext: false })
    let q: Question | undefined
    try {
      q = await this.nextQ(this.pickSub())
    } catch {
      /* handled below */
    }
    if (!q) return void this.set({ status: 'Couldn’t get a question — press Next to retry.', canNext: true })
    const d = { q, n: this.n }
    this.o.room!.emit('q', d)
    this.mpQ(d)
  }
  mpQ(d: { q: Question; n: number }) {
    this.stop()
    this.n = d.n
    this.present(d.q, () => {
      if (this.o.host && this.ph === 'win') this.hostEnd('No buzz. Answer: ' + this.q.ans + '.')
    })
  }
  mpBuzz() {
    if (!['read', 'win'].includes(this.ph) || this.outs.has(this.me)) return
    this.set({ canBuzz: false })
    this.o.host ? this.hostBuzz(this.me) : this.o.room!.emit('buzz')
  }
  hostBuzz(p: string) {
    if (this.lockedBy || this.outs.has(p) || !['read', 'win'].includes(this.ph)) return
    const d = { p, intr: this.ph === 'read', i: this.i }
    this.o.room!.emit('lock', d)
    this.onLock(d)
  }
  onLock(d: any) {
    this.rd++
    clearInterval(this.tm)
    this.ph = 'ans'
    this.lk = d
    this.lockedBy = d.p
    this.done1 = false
    this.set({ phase: 'ans', canBuzz: false })
    if (d.p === this.me) {
      this.set({ status: 'Answer! 5 seconds' })
      this.ask(this.q.choices, 5, k => (this.o.host ? this.hostAns(this.me, k) : this.o.room!.emit('ans', { k })))
    } else {
      this.set({ status: this.nm(d.p) + ' buzzed…' })
      if (this.o.host) this.at = setTimeout(() => this.hostAns(d.p, null), 6500)
    }
  }
  hostAns(p: string, k: string | null) {
    if (this.lockedBy !== p || this.done1) return
    clearTimeout(this.at)
    this.done1 = true
    const q = this.q,
      lk = this.lk,
      ok = k === q.ans,
      neg = lk.intr && k !== null
    const pts = ok ? 4 : 0 // a neg costs nothing; the other side gets its 4 when it answers
    this.mpSc[p] = (this.mpSc[p] || 0) + pts
    const d = { p, ok, k, neg, pts, sc: this.mpSc }
    this.o.room!.emit('res', d)
    this.onRes(d)
    setTimeout(() => {
      if (ok) {
        if (!q.bn) return this.hostEnd('Correct! Answer: ' + q.ans + '.')
        const b = { p }
        this.o.room!.emit('bonus', b)
        this.onBonus(b)
      } else {
        this.outs.add(p)
        if (this.outs.size >= this.o.room!.peers().length)
          this.hostEnd('Everyone is locked out. Answer: ' + q.ans + '.')
        else {
          const u = { outs: [...this.outs] }
          this.o.room!.emit('unlock', u)
          this.onUnlock(u)
        }
      }
    }, 1500)
  }
  onRes(d: any) {
    this.mpSc = d.sc
    this.scoreboard()
    const q = this.q
    this.set({
      correct: q.ans,
      pick: d.k,
      msg: `${this.nm(d.p)}: ${d.ok ? 'correct +' + d.pts : d.neg ? 'neg (no points lost)' : 'no answer'}`,
    })
    if (d.p === this.me) {
      const lk = this.lk,
        sp = lk.intr ? 0.5 + 0.5 * (1 - clamp(this.relPos(lk.i), 0, 1)) : 0.2
      this.o.mutate(P => {
        P.st.tu++
        noteDay(P, d.ok)
        if (d.ok) P.st.ok++
        if (d.neg) P.st.neg++
        topic(P, q.sub, q.topic, d.ok)
        if (isRated(q)) {
          const k = 0.6 / (1 + (P.n[q.sub] || 0) / 18)
          if (d.ok) upd(P, q.sub, q.d, 0.65 + 0.35 * sp, k, { mc: !!q.choices })
          else upd(P, q.sub, q.d, 0, k, { mc: !!q.choices })
          P.confidence ||= {}
          P.confidence[q.sub] = confOf(P.n[q.sub] || 0)
        }
      })
    }
  }
  onUnlock(d: any) {
    this.outs = new Set(d.outs)
    this.lockedBy = ''
    this.ph = 'win'
    this.cb = null
    this.set({
      phase: 'win',
      choices: null,
      correct: null,
      msg: '',
      canBuzz: !this.outs.has(this.me),
      status: 'Rebound: 5 seconds to buzz…',
    })
    this.timer(5, null, () => {
      if (this.o.host && this.ph === 'win') this.hostEnd('No buzz. Answer: ' + this.q.ans + '.')
    })
  }
  hostEnd(msg: string) {
    this.o.room!.emit('end', { msg })
    this.fin(msg)
  }
  onBonus(d: { p: string }) {
    const mine = d.p === this.me
    this.bonus(
      d.p,
      ok => (this.o.host ? this.hostBres(this.me, ok) : this.o.room!.emit('bres', { ok })),
      mine,
      `${this.nm(d.p)} is answering the bonus…`
    )
  }
  hostBres(p: string, ok: boolean) {
    if (ok) this.mpSc[p] = (this.mpSc[p] || 0) + 10
    const d = { p, ok, sc: this.mpSc }
    this.o.room!.emit('bres', d)
    this.onBres(d)
  }
  onBres(d: any) {
    this.mpSc = d.sc
    this.scoreboard()
    this.fin(`${this.nm(d.p)}: bonus ${d.ok ? 'correct +10' : 'missed'}. Answer: ${this.q.ba}.`, true)
  }
}
