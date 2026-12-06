import { bonusChoices, loose, qkey, quickGrade, readText, readTimes } from '../src/read'
import { earliestIndex, planBot, type BotPlan } from '../src/botsim'
import { ruleSubs, cleanRules, cleanTiming, DEFAULT_RULES, DEFAULT_TIMING, GAP_STOP_MS, gapStops, periodLabel, periodName, rulesText, sameRules, sameTiming, timingText, type Rules, type Timing } from '../src/rules'
type T = 'A' | 'B'
const other = (t: T): T => (t === 'A' ? 'B' : 'A')
const RUN = ['read', 'win', 'ans', 'bgap', 'bonus']
const cl = (v: any, a: number, b: number) => Math.min(b, Math.max(a, Math.round(+v || a)))
interface Pl { id: string; name: string; seat: string | null; ws: any; elo: number | null; bot?: { level: number } }

/** One Durable Object per room code. It owns the game: seats, clocks, buzz order, scoring, pause/break rules, chat. */
/** Seconds a player gets to answer after buzzing, based on how long the answer is (never under 2). Plain numbers in math/physics: 2 s and up. Other typed answers: about 2.4 s for a one-character answer up to 10 s for a long one (+2 s for formulas). Picking a lettered choice: 2 to 5 s. */
/** Multiple choice typed in: correct only if it is the right letter or exactly the wording of the right choice (capitals, spaces and punctuation don't matter). */
const squash = (x: string) => x.toLowerCase().replace(/[\s.,;:!?'"`’“”‘()\[\]{}$\\*_-]+/g, '')
const strictChoice = (typed: string, ch: Record<string, string>, ans: string) => {
  const t = typed.trim(), right = squash(String(ch[ans] ?? ''))
  if (/^\(?[WXYZwxyz]\)?[.:]?$/.test(t)) return t.replace(/[^A-Za-z]/g, '').toUpperCase() === ans // just the letter
  if (right && squash(t) === right) return true // the exact wording
  const m = t.match(/^\(?([WXYZwxyz])(?:[).:]\s*|\s+)(.+)$/) // "W) the wording": the letter and the wording must agree
  return !!(m && right && m[1].toUpperCase() === ans && squash(m[2]) === right)
}
const NUM = /^[-+−–]?\d[\d,]*(\.\d+)?(\/\d+)?$/ // a plain number or simple fraction
const answerSecs = (answers: (string | undefined)[], typed: boolean, sub?: string) => {
  const a = answers.filter(Boolean).map(x => String(x).replace(/\$/g, '')), p = a.map(x => x.replace(/\s/g, ''))
  // a plain number in math or physics is quick to type: 2 seconds for a digit or two, a little more for longer numbers
  if (typed && (sub === 'math' || sub === 'physics') && p.length && p.every(x => NUM.test(x))) return Math.round(Math.max(2, 1.2 + Math.max(...p.map(x => x.replace(/[-+−–,]/g, '').length)) * .35) * 2) / 2
  const len = Math.max(1, a.length ? Math.round((a[0].length + Math.max(...a.map(x => x.length))) / 2) : 1), formula = a.some(x => /[\^=\\/]|\d\s*[a-z(]/i.test(x))
  const t = typed ? 2 + len * .4 + (formula ? 2 : 0) : 2 + len * .15
  return Math.round(Math.max(2, Math.min(typed ? 10 : 5, t)) * 2) / 2
}
export class Room {
  pl = new Map<string, Pl>(); host = ''; cfg = { sizeA: 5, sizeB: 5, perMin: 8, np: 2, wpm: 160 }
  phase = 'lobby'; half = 1; clock = 0; st = 'idle'; score = { A: 0, B: 0 }; qn = 0; note = ''
  q: any = null; ts = 0; rt: number[] = []; readEnd = 0; dl = 0; locked = new Set<T>(); buzzer = ''; turn: T | null = null; intr = false; cut = false; bi = 0; won: T | null = null
  paused = false; pauseAt = 0; req: Record<string, Set<T>> = { pause: new Set(), resume: new Set(), proceed: new Set(), start: new Set(), brk: new Set(), endsec: new Set(), endgame: new Set() }; endReq: 'sec' | 'game' | null = null
  chHold: { t: T; until: number } | null = null; bplan: Record<string, BotPlan & { ws?: number; wd?: number }> = {}; botAt = 0; botBonusAt = 0; gr = 0; ei = 0; nw = 0; nqw = 0
  last = Date.now(); iv: any = null; tickN = 0; dirty = true
  ev: any[] = []; tuD = { A: 0, B: 0 }; bnD = { A: 0, B: 0 }; chFail = { A: 0, B: 0 }; reviewing = false; rq: Record<string, string | null> = { A: null, B: null }; repl: any = null
  asec = 5; nq = 0; typed = false; bsa = false; btyping = false; judging = false; ps: Record<string, { tu: number; neg: number; pts: number }> = {}; bp = { A: 0, B: 0 }; reread = false
  rules: Rules = { ...DEFAULT_RULES }; prop: { by: T; rules: Rules } | null = null
  names: Record<T, string> = { A: 'Team A', B: 'Team B' }; timing: Timing = { ...DEFAULT_TIMING }; tprop: { by: T; timing: Timing } | null = null
  qlog: any[] = []; gid = 0; tmo: { kind: 'tu' | 'bn'; pid?: string; team?: T }[] = []; bzAt = 0; finalQ = 0; psnap: { A: number; B: number }[] = []
  constructor(public state: any, public env: any) {}

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 })
    const pair = new (globalThis as any).WebSocketPair(), [c, s] = Object.values(pair) as any[]
    this.attach(s, new URL(req.url).searchParams.get('n') || 'Player')
    return new Response(null, { status: 101, webSocket: c } as any)
  }
  send(p: Pl, m: any) { if (!p.ws) return; try { p.ws.send(JSON.stringify(m)) } catch { /* closed */ } }
  humans() { return [...this.pl.values()].filter(p => !p.bot) }
  bots() { return [...this.pl.values()].filter(p => p.bot) }
  all(m: any, f?: (p: Pl) => boolean) { for (const p of this.pl.values()) if (!f || f(p)) this.send(p, m) }
  sys(text: string) { this.all({ t: 'chat', scope: 'main', sys: true, text }) }
  team(p: Pl): T | null { return p.seat ? (p.seat[0] as T) : null }
  cap(t: T) { return [...this.pl.values()].find(p => p.seat === t + '-C') }
  seated(t: T) { return [...this.pl.values()].some(p => p.seat?.[0] === t) }
  size(t: T) { return t === 'A' ? this.cfg.sizeA : this.cfg.sizeB }
  elapsed() { return (this.paused ? this.pauseAt : Date.now()) - this.ts }
  name(id: string) { return this.pl.get(id)?.name || 'Someone' }

  attach(ws: any, name: string) {
    ws.accept(); const id = crypto.randomUUID().slice(0, 8), p: Pl = { id, name: name.slice(0, 20) || 'Player', seat: null, ws, elo: null }; this.pl.set(id, p)
    if (!this.host || !this.pl.has(this.host)) this.setHost(id)
    this.send(p, { t: 'hello', id }); this.send(p, { t: 'logs', list: this.qlog.map(e => this.pub(e)) }); this.sys(`${p.name} joined.`); this.dirty = true
    if (!this.iv) this.iv = setInterval(() => this.tick(), 250)
    ws.addEventListener('message', (e: any) => { try { this.msg(p, JSON.parse(e.data)) } catch { /* ignore bad message */ } })
    ws.addEventListener('close', () => this.drop(p)); ws.addEventListener('error', () => this.drop(p))
  }
  drop(p: Pl) {
    if (!this.pl.delete(p.id)) return
    this.sys(`${p.name} left.`); if (this.host === p.id) { const n = this.humans()[0]?.id; if (n) this.setHost(n) }
    this.req.start.clear()
    if (!this.humans().length) { for (const b of this.bots()) this.pl.delete(b.id); clearInterval(this.iv); this.iv = null } this.dirty = true
  }
  setHost(id: string) { this.host = id; if (this.st === 'load') this.need() }
  /** The subject of the next toss-up, chosen HERE so it is exact: a shuffled bag of the subjects the captains selected (all six if none), so each comes up equally often and nothing else ever does. */
  subBag: string[] = []; subBagKey = ''; badQ = 0
  nextSub(): string {
    const subs = ruleSubs(this.rules), key = subs.join(',')
    if (this.subBagKey !== key || !this.subBag.length) { this.subBagKey = key; this.subBag = [...subs].sort(() => Math.random() - .5) }
    return this.subBag.pop()!
  }
  need(extra?: any) { const h = this.pl.get(this.host); if (h) this.send(h, { t: 'need', rules: this.rules, ...(extra?.replace ? {} : { sub: this.nextSub() }), ...extra }) }
  tn(t: T) { return this.names[t] }
  /** True while the game clock is running: during questions, and between them while more than 2 minutes remain in the period. It stops for pauses, challenge reviews and replacement searches. */
  runs() { if (this.paused || this.reviewing || this.repl || this.chHold || this.phase !== 'play') return false; return RUN.includes(this.st) || ((this.st === 'gap' || this.st === 'load') && (this.clock >= GAP_STOP_MS || !gapStops(this.cfg.np, this.half))) }
  /** What a client may see of a finished question. */
  pub(e: any) { const q = e.q; return { qn: e.qn, per: e.per, clk: e.clk, sub: q.sub, topic: q.topic, ai: !!q.ai, dr: !!q.dr, d: q.d, bd: q.bd, tu: q.tu, choices: q.choices || null, ans: q.ans, bn: q.bn || null, bc: bonusChoices(q), ba: q.ba ?? null, won: e.won, msg: e.msg, bto: !!e.bto, score: e.score, tuD: e.tuD, bnD: e.bnD, ei: e.ei, nw: e.nw, nq: e.nqw, ev: e.ev.map((x: any) => ({ id: x.id, kind: x.kind, team: x.team, name: x.name, pid: x.pid, k: x.k, ok: x.ok, neg: x.neg, ch: x.ch || null, intr: x.intr, wi: x.wi, rel: x.rel })) } }
  logQ(msg: string) {
    const rec = { qn: this.qn, per: this.half, clk: this.clock, q: this.q, ei: this.ei, nw: this.nw, nqw: this.nqw, won: this.won, msg, ev: this.ev, tuD: this.tuD, bnD: this.bnD, bto: this.tmo.some(x => x.kind === 'bn'), score: { ...this.score } }
    const i = this.qlog.findIndex(x => x.qn === this.qn); if (i >= 0) this.qlog[i] = rec; else this.qlog.push(rec)
    this.all({ t: 'log', e: this.pub(rec) })
  }
  touchLog() { const e = this.qlog.find(x => x.qn === this.qn); if (!e) return; e.won = this.won; e.score = { ...this.score }; e.bto = this.tmo.some(x => x.kind === 'bn'); this.all({ t: 'log', e: this.pub(e) }) }
  /** Keeps the per-player table right when a challenge changes a toss-up ruling. */
  psFix(e: any, dtu: number, dpts: number, dneg = 0) { const s = e.kind === 'tu' && e.pid ? this.ps[e.pid] : null; if (s) { s.tu += dtu; s.pts += dpts; s.neg = Math.max(0, s.neg + dneg) } }
  add(kind: 'tu' | 'bn', t: T, pts: number) { this.score[t] += pts; (kind === 'tu' ? this.tuD : this.bnD)[t] += pts }

  msg(p: Pl, m: any) {
    const t = this.team(p), isCap = !!p.seat && p.seat.endsWith('-C'), host = p.id === this.host
    switch (m.t) {
      case 'ping': return this.send(p, { t: 'pong', c: m.c })
      case 'seat': {
        const [tm, r] = String(m.seat).split('-'); if ((tm !== 'A' && tm !== 'B') || !/^[C1-4]$/.test(r)) return
        if ((r === 'C' ? 0 : +r) >= this.size(tm as T) || [...this.pl.values()].some(x => x.seat === m.seat)) return
        p.seat = m.seat; this.req.start.clear(); this.dirty = true; return
      }
      case 'up': p.seat = null; this.req.start.clear(); this.dirty = true; return
      case 'addbot': { // a captain (or the host) puts a computer player in an open seat, in the lobby
        if (!(host || isCap) || this.phase !== 'lobby') return
        const [tm, r] = String(m.seat).split('-'); if ((tm !== 'A' && tm !== 'B') || !/^[C1-4]$/.test(r)) return
        if ((r === 'C' ? 0 : +r) >= this.size(tm as T) || [...this.pl.values()].some(x => x.seat === m.seat)) return this.send(p, { t: 'err', text: 'That seat is taken.' })
        const level = Math.round(Math.min(10, Math.max(1, +m.level || 5)) * 2) / 2, id = 'bot' + crypto.randomUUID().slice(0, 5)
        this.pl.set(id, { id, name: `🤖 Bot ${level.toFixed(1)}`, seat: m.seat, ws: null, elo: level, bot: { level } }); this.req.start.clear(); this.sys(`A level ${level.toFixed(1)} bot took seat ${m.seat.replace('-C', '-Captain')}.`); this.dirty = true; return
      }
      case 'rmbot': {
        if (!(host || isCap) || this.phase !== 'lobby') return
        const b = [...this.pl.values()].find(x => x.bot && x.seat === m.seat); if (!b) return
        this.pl.delete(b.id); this.req.start.clear(); this.sys(`${b.name} left.`); this.dirty = true; return
      }
      case 'cfg': {
        if (!host || this.phase !== 'lobby') return; const c = m.cfg || {}
        this.cfg = { sizeA: cl(c.sizeA, 1, 5), sizeB: cl(c.sizeB, 1, 5), perMin: cl(c.perMin, 1, 30), np: cl(c.np, 2, 6), wpm: cl(c.wpm, 80, 320) }
        for (const x of [...this.pl.values()]) if (x.seat && (x.seat[2] === 'C' ? 0 : +x.seat[2]) >= this.size(x.seat[0] as T)) { if (x.bot) this.pl.delete(x.id); else x.seat = null }
        this.req.start.clear(); this.dirty = true; return
      }
      case 'start': { // BOTH captains must press Ready; pressing again takes it back
        if (!isCap || this.phase !== 'lobby') return
        if (!this.cap('A') || !this.cap('B')) return this.send(p, { t: 'err', text: 'Both teams need a captain seated first.' })
        if (this.req.start.has(t!)) { this.req.start.delete(t!); this.sys(`${this.tn(t!)} captain is no longer ready.`) } else { this.req.start.add(t!); this.sys(`${this.tn(t!)} captain is ready to start.`) }
        this.maybeStart(); this.dirty = true; return
      }
      case 'q': {
        if (!(host && this.st === 'load' && m.q?.tu)) return
        // only the subjects the captains chose are ever played
        if (!ruleSubs(this.rules).includes(m.q.sub)) { if (++this.badQ > 6) { this.badQ = 0; return this.send(p, { t: 'err', text: 'Couldn’t find a question in the selected subjects. Check the question rules.' }) } return this.need() }
        this.badQ = 0; this.q = m.q; this.begin(); return
      }
      case 'again': { // host takes everyone back to the lobby after a finished game (seats and settings stay)
        if (!host || this.phase !== 'over') return
        this.phase = 'lobby'; this.st = 'idle'; this.q = null; this.score = { A: 0, B: 0 }; this.qn = 0; this.ps = {}; this.bp = { A: 0, B: 0 }; this.qlog = []; this.psnap = []; this.half = 1; this.paused = false; this.ts = 0; this.dl = 0; this.req.start.clear(); this.clearEnd(); this.chHold = null
        this.all({ t: 'reset' }); this.sys('Back in the lobby. Change the settings and start again!'); this.dirty = true; return
      }
      case 'elo': p.elo = m.v == null || !Number.isFinite(+m.v) ? null : Math.round(Math.min(10, Math.max(0, +m.v)) * 100) / 100; this.dirty = true; return
      case 'tname': { // a captain names their own team, any time
        if (!isCap) return
        const n = String(m.name || '').replace(/\s+/g, ' ').trim().slice(0, 24) || (t === 'A' ? 'Team A' : 'Team B'), old = this.tn(t!)
        if (n.toLowerCase() === this.tn(other(t!)).toLowerCase()) return this.send(p, { t: 'err', text: 'The two teams need different names.' })
        if (n !== old) { this.names[t!] = n; this.sys(`${old} is now called ${n}.`) } this.dirty = true; return
      }
      case 'timing': { // captains agree on the pauses and answer times: one proposes, the other accepts (or both propose the same thing)
        if (!isCap || !(this.phase === 'lobby' || this.phase === 'break' || this.paused)) return
        const tm = cleanTiming(m.timing)
        if (m.do === 'accept') { if (this.tprop && this.tprop.by !== t) { this.timing = this.tprop.timing; this.tprop = null; this.sys('Both captains agreed on timing: ' + timingText(this.timing)) } }
        else if (m.do === 'decline') { if (this.tprop) { this.sys(`${this.tn(t!)} captain ${this.tprop.by === t ? 'withdrew' : 'declined'} the proposed timing.`); this.tprop = null } }
        else if (sameTiming(tm, this.timing)) return
        else if (this.tprop && this.tprop.by !== t && sameTiming(this.tprop.timing, tm)) { this.timing = tm; this.tprop = null; this.sys('Both captains agreed on timing: ' + timingText(tm)) }
        else { this.tprop = { by: t!, timing: tm }; this.sys(`${this.tn(t!)} captain proposes timing: ${timingText(tm)}`) }
        this.dirty = true; return
      }
      case 'rep': { // any player can report the toss-up (or, once the question is over, the bonus) of the current or an earlier question
        const w = m.w === 'bn' ? 'bn' : 'tu', qn = Math.round(+m.qn || 0); let q: any = null
        if (qn === this.qn && this.q) { if (w === 'tu' ? ['bgap', 'bonus', 'gap'].includes(this.st) : this.st === 'gap') q = this.q }
        else q = this.qlog.find(x => x.qn === qn)?.q
        if (!q || (w === 'bn' && !q.bn)) return this.send(p, { t: 'err', text: 'That question can’t be reported right now (the answer must be revealed first).' })
        const ch = w === 'tu' ? q.choices : bonusChoices(q), key = w === 'tu' ? q.ans : q.ba, note = String(m.note || '').slice(0, 800)
        return this.send(p, { t: 'repq', qn, w, rep: { key: qkey(q), question: (w === 'bn' ? '[Bonus] ' : '') + (w === 'tu' ? q.tu : q.bn), answer: ch && ch[key] ? `${key}) ${ch[key]}` : String(key ?? ''), source: q.pk || q.src || '', sub: q.sub, difficulty: w === 'tu' ? q.d : q.bd ?? q.d, at: Date.now(), note, gameId: 'online-room', ratingReversed: 0, tu: q.tu, part: w } })
      }
      case 'ex': if (host) this.all({ t: 'ex', text: String(m.text || '').slice(0, 2500) }); return
      case 'buzz': return this.buzz(p)
      case 'ans': if (this.st === 'ans' && p.id === this.buzzer) this.answer(m); return
      case 'bans': if (this.st === 'bonus' && isCap && t === this.won && !this.bsa && !this.judging && Date.now() >= this.readEnd) this.bonusAns(typeof m.k === 'string' ? m.k : null); return
      case 'bsub': if (this.st === 'bonus' && isCap && t === this.won && this.bsa && !this.btyping && Date.now() >= this.readEnd) { this.btyping = true; this.asec = answerSecs([this.q.ba, ...(this.q.bx || [])], true, this.q.sub); this.gr = 1000; this.dl = Date.now() + this.asec * 1000 + this.gr; this.dirty = true } return
      case 'btxt': if (this.st === 'bonus' && isCap && t === this.won && this.bsa && this.btyping) this.bonusText(String(m.txt || '')); return
      case 'proceed':
        if (!isCap || this.reviewing || this.repl || this.chHold) return
        if (this.st === 'bgap' && t === this.won) this.startBonus()
        else if (this.st === 'gap') { this.req.proceed.add(t!); if (this.req.proceed.size === 2 || this.clock < 60000) this.afterGap(); else this.sys(`${this.tn(t!)} captain is ready to move on.`) }
        this.dirty = true; return
      case 'pause':
        if (!isCap || this.paused || this.phase !== 'play') return
        this.req.pause.add(t!); this.sys(`${this.tn(t!)} captain asks to pause.`)
        if (this.req.pause.size === 2) { this.paused = true; this.pauseAt = Date.now(); this.req.pause.clear(); this.sys('Game paused. Both captains must agree to resume.') }
        this.dirty = true; return
      case 'resume':
        if (!isCap || !this.paused) return
        this.req.resume.add(t!); this.sys(`${this.tn(t!)} captain is ready to resume.`)
        if (this.req.resume.size === 2) { const d = Date.now() - this.pauseAt; this.ts += d; this.readEnd += d; this.dl += d; this.paused = false; this.req.resume.clear(); this.sys('Game resumed.') }
        this.dirty = true; return
      case 'brk': { // both captains must agree to end the break early
        if (!isCap || this.phase !== 'break') return
        if (this.req.brk.has(t!)) { this.req.brk.delete(t!); this.sys(`${this.tn(t!)} captain wants to keep waiting.`) } else { this.req.brk.add(t!); this.sys(`${this.tn(t!)} captain is ready to end the break.`) }
        if (this.req.brk.size === 2) this.startHalf(); this.dirty = true; return
      }
      case 'endearly': { // both captains must agree to end the current period, or the whole game, early
        if (!isCap || this.phase !== 'play' || (m.kind !== 'sec' && m.kind !== 'game')) return
        this.endVote(t!, m.kind); this.dirty = true; return
      }
      case 'chopen': { // the challenge button was clicked: the clock and the countdown wait while the captain writes the challenge
        if (!isCap || this.st !== 'gap' || this.reviewing || this.repl) return
        this.chHold = { t: t!, until: Date.now() + 90000 }; this.dirty = true; return
      }
      case 'chclose': if (this.chHold?.t === t) { this.chHold = null; this.dirty = true } return
      case 'challenge': this.challenge(p, m); return
      case 'replace': {
        if (!isCap || this.st !== 'gap' || this.reviewing || this.repl || this.chHold) return
        const kind = m.kind === 'bonus' ? 'bonus' : 'tu'; if (kind === 'bonus' && (!this.won || !this.q?.bn)) return
        this.askReplace(t!, kind); return
      }
      case 'rules': { // captains agree on where questions come from: one proposes, the other accepts (or both propose the same thing)
        if (!isCap || !(this.phase === 'lobby' || this.phase === 'break' || this.paused)) return
        const r = cleanRules(m.rules)
        if (m.do === 'accept') { if (this.prop && this.prop.by !== t) { this.rules = this.prop.rules; this.prop = null; this.sys('Both captains agreed on question rules: ' + rulesText(this.rules)) } }
        else if (m.do === 'decline') { if (this.prop) { this.sys(`${this.tn(t!)} captain ${this.prop.by === t ? 'withdrew' : 'declined'} the proposed question rules.`); this.prop = null } }
        else if (sameRules(r, this.rules)) return
        else if (this.prop && this.prop.by !== t && sameRules(this.prop.rules, r)) { this.rules = r; this.prop = null; this.sys('Both captains agreed on question rules: ' + rulesText(r)) }
        else { this.prop = { by: t!, rules: r }; this.sys(`${this.tn(t!)} captain proposes question rules: ${rulesText(r)}`) }
        this.dirty = true; return
      }
      case 'rq': if (host && this.repl && m.q?.tu) this.applyRepl(m.q); return
      case 'chat': {
        const text = String(m.text || '').slice(0, 300).trim(); if (!text) return
        const scope = m.scope === 'team' ? 'team' : 'main', out = { t: 'chat', scope, from: p.name, seat: p.seat, team: t, text }
        if (scope === 'team') { if (t) this.all(out, x => this.team(x) === t) } else this.all(out)
      }
    }
  }
  /** The game begins once both captains (a bot captain counts as always ready) have said they are ready. */
  maybeStart() {
    if (this.phase !== 'lobby' || !this.cap('A') || !this.cap('B')) return
    for (const T of ['A', 'B'] as T[]) if (this.cap(T)?.bot) this.req.start.add(T)
    if (this.req.start.size < 2) return
    this.req.start.clear(); this.clearEnd(); this.phase = 'play'; this.half = 1; this.clock = this.cfg.perMin * 60000; this.score = { A: 0, B: 0 }; this.qn = 0; this.ps = {}; this.bp = { A: 0, B: 0 }; this.chFail = { A: 0, B: 0 }; this.qlog = []; this.psnap = []; this.finalQ = 0; this.gid++; this.all({ t: 'logs', list: [] }); this.sys(`Game started. ${periodLabel(this.cfg.np, 1)}!`); this.next()
  }
  askReplace(t: T, kind: 'tu' | 'bonus') {
    this.rq[t] = kind; this.sys(`${this.tn(t)} captain requests a replacement ${kind === 'tu' ? 'toss-up' : 'bonus'}.`)
    if (this.rq.A && this.rq.A === this.rq.B) { this.repl = { kind, until: Date.now() + 45000 }; this.sys('Both captains agreed. Finding a replacement…'); this.need({ replace: { kind, sub: this.q.sub, d: this.q.d, tu: this.q.tu } }) }
    this.dirty = true
  }
  // ---- flow ----
  next() {
    if (!this.cap('A') || !this.cap('B')) { this.st = 'wait'; this.note = 'Waiting for both captains to be seated…'; this.dirty = true; return }
    this.st = 'load'; this.note = 'Loading question…'; this.dirty = true; this.need()
  }
  begin() {
    this.qn++; this.reread = false; this.ev = []; this.tmo = []; this.tuD = { A: 0, B: 0 }; this.bnD = { A: 0, B: 0 }; this.rq = { A: null, B: null }; this.locked = new Set(); this.turn = null; this.buzzer = ''; this.won = null; this.note = ''; this.st = 'read'; this.ts = Date.now()
    const rx = readText(this.q.tu, this.q.choices); this.nq = rx.nq; this.typed = false; this.bsa = false; this.btyping = false; this.judging = false
    this.rt = readTimes(rx.text, this.cfg.wpm); this.readEnd = this.ts + (this.rt[this.rt.length - 1] || 0) + 300 // the choices are read after the stem, at the same pace
    this.nw = rx.words.length; this.nqw = rx.nq; this.ei = 0; this.botAt = 0
    try { this.ei = earliestIndex(this.q, rx.words, rx.nq).at; this.planBots() } catch { /* extras must never stop a question from being read */ }
    const { tu, choices, sub, topic, ai } = this.q; this.all({ t: 'read', kind: 'tu', q: { tu, choices, sub, topic, ai } }); this.dirty = true
  }
  startBonus() {
    const bc = bonusChoices(this.q), rx = readText(this.q.bn, bc)
    this.st = 'bonus'; this.bsa = !bc; this.btyping = false; this.judging = false; this.ts = Date.now(); this.rt = readTimes(rx.text, this.cfg.wpm); this.readEnd = this.ts + (this.rt[this.rt.length - 1] || 0) + 300
    this.dl = this.readEnd + this.timing.bonus * 1000 // the answer time starts only after the bonus and its choices have been read
    this.botBonusAt = this.cap(this.won!)?.bot ? this.readEnd + 2500 + Math.random() * 4500 : 0
    this.all({ t: 'read', kind: 'bonus', q: { tu: this.q.bn, choices: bc, sub: this.q.sub, topic: this.q.topic, ai: this.q.ai } }); this.dirty = true
  }
  buzz(p: Pl) {
    const t = this.team(p); if (!t || this.paused || !['read', 'win'].includes(this.st) || this.locked.has(t)) return
    this.bzAt = Date.now(); this.buzzer = p.id; this.turn = t
    // buzzing within the last 0.3 s of the reading is not an interrupt: no neg risk, and a multiple-choice question is answered by picking the choice
    // cut = the buzz landed before the end of the reading (first read OR reread); only a first-read cut is an interrupt that can neg
    const cut = this.st === 'read' && Date.now() < this.ts + (this.rt[this.rt.length - 1] || 0) - 300, early = cut && !this.reread
    this.cut = cut; this.intr = early; this.typed = this.st === 'read' ? cut || !this.q.choices : !this.q.choices; this.bi = cut ? this.rt.filter(x => x <= Date.now() - this.ts).length : this.nw
    this.asec = answerSecs(this.q.choices ? [this.q.choices[this.q.ans]] : [this.q.ans, ...(this.q.ax || [])], this.typed, this.q.sub); this.st = 'ans'; this.judging = false; this.gr = this.typed ? 1000 : 700; this.dl = Date.now() + this.asec * 1000 + this.gr; // the visible countdown is asec; the extra grace only covers network delay
    this.all({ t: 'lock', name: p.name, team: t, typed: this.typed }); this.dirty = true
  }
  grade(k: string | null, okIn?: boolean) {
    const t = this.turn!, who = this.name(this.buzzer), ok = okIn ?? k === this.q.ans, neg = !ok && this.intr // an interrupt that isn't right (a wrong answer or no answer at all) is a neg
    const N = Math.max(1, this.nw), early = this.intr ? this.bi / Math.max(1, this.q.tu.split(/\s+/).length) : 1, wf = this.intr ? 0 : Math.min(1, Math.max(0, (this.bzAt - this.readEnd) / (this.timing.win * 1000)))
    const wi = this.intr ? this.bi : N, rel = this.intr ? (wi - this.ei) / Math.max(1, N - this.ei) : 1
    const ans = ok ? (this.q.choices ? `${this.q.ans}) ${this.q.choices[this.q.ans]}` : String(this.q.ans)) : undefined
    this.all({ t: 'res', ok, k, neg, name: who, early, ans })
    const ev = { id: 'tu' + this.ev.length, kind: 'tu', team: t, name: who, pid: this.buzzer, early, wf, intr: this.intr, wi, rel, k, ok, neg }
    this.ev.push(ev) // every answer is logged (right, wrong, neg or no answer) so every ruling can be challenged
    if (ok) {
      this.add('tu', t, 4); this.pstat(this.buzzer, 'tu', 4); this.won = t; this.sys(`${who} (${this.tn(t)}) got the toss-up! +4`)
      if (!this.q.bn) return this.endQ('Correct!'); this.st = 'bgap'; this.dl = Date.now() + this.timing.bgap * 1000
    } else {
      // an interrupt neg gives the other team 4 points and counts as a neg for the player
      if (neg) { this.add('tu', other(t), 4); this.pstat(this.buzzer, 'neg', 0) }
      this.locked.add(t); this.sys(`${who} (${this.tn(t)}) ${k === null ? (neg ? 'interrupted and gave no answer (neg)' : 'ran out of time') : neg ? 'negged' : 'missed'}${neg ? `: ${this.tn(other(t))} +4` : ''}.`)
      if (this.seated(other(t)) && !this.locked.has(other(t))) { if (neg) this.restartRead(); else { this.buzzer = ''; this.st = 'win'; this.dl = Date.now() + this.timing.win * 1000 } } else return this.endQ('No correct answer.')
    }
    this.dirty = true
  }
  bonusAns(k: string | null, okIn?: boolean) { const ok = okIn ?? k === this.q.ba; if (ok) { this.add('bn', this.won!, 10); this.bp[this.won!] += 10 } if (k !== null) this.ev.push({ id: 'bn' + this.ev.length, kind: 'bn', team: this.won, name: this.cap(this.won!)?.name || 'Captain', pid: this.cap(this.won!)?.id, k, ok, neg: false }); else this.tmo.push({ kind: 'bn', pid: this.cap(this.won!)?.id, team: this.won! }); this.all({ t: 'bres', ok, k, name: this.cap(this.won!)?.name || 'Captain', ans: bonusChoices(this.q) ? `${this.q.ba}) ${bonusChoices(this.q)![this.q.ba]}` : String(this.q.ba) }); this.sys(`Bonus ${ok ? 'correct! +10' : 'missed.'}`); this.endQ(ok ? 'Bonus correct! +10' : 'Bonus missed.') }
  /** A toss-up answer typed because the buzz came before the choices were fully read. */
  async answer(m: any) {
    if (this.judging) return
    if (!this.typed) return this.grade(typeof m.k === 'string' ? m.k : null)
    const txt = String(m.txt ?? m.k ?? '').trim().slice(0, 120); if (!txt) return this.grade(null)
    this.judging = true; this.note = 'Checking the answer…'; this.dirty = true
    const ch = this.q.choices || null, acc = ch ? [ch[this.q.ans]] : [this.q.ans, ...(this.q.ax || [])]; let ok: boolean | null
    if (ch) ok = strictChoice(txt, ch, this.q.ans) // multiple choice: the letter, or the choice word for word. No AI leniency.
    else { ok = quickGrade(txt, acc, ch, this.q.ans, this.q.nx || []); if (ok === null) ok = await this.judgeAI(this.q.tu, acc, txt, this.q.nx || []) }
    this.judging = false; this.note = ''; if (this.st === 'ans') this.grade(txt, ok)
  }
  /** Short-answer bonus text from the captain. */
  async bonusText(raw: string) {
    if (this.judging) return; const txt = raw.trim().slice(0, 120); if (!txt) return this.bonusAns(null)
    this.judging = true; this.note = 'Checking the answer…'; this.dirty = true
    const acc = [this.q.ba, ...(this.q.bx || [])].map(String); let ok = quickGrade(txt, acc, null, '', this.q.bnx || []); if (ok === null) ok = await this.judgeAI(this.q.bn, acc, txt, this.q.bnx || [])
    this.judging = false; this.note = ''; if (this.st === 'bonus') this.bonusAns(txt, ok)
  }
  async judgeAI(stem: string, accepts: string[], typed: string, rejects: string[] = []): Promise<boolean> {
    try {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + this.env.GROQ_API_KEY },
        body: JSON.stringify({ model: this.env.GROQ_MODEL || 'openai/gpt-oss-120b', temperature: 0.1, max_completion_tokens: 1024, reasoning_effort: 'low', messages: [{ role: 'system', content: 'Reply with valid JSON only.' }, { role: 'user', content: `You are grading a Science Bowl response.\nQuestion: ${stem}\nOfficial answer(s): ${JSON.stringify(accepts)}${rejects.length ? '\nDo NOT accept: ' + JSON.stringify(rejects) : ''}\nStudent response: ${JSON.stringify(typed)}\nMark it correct only if it clearly means the same thing as an official answer (an equivalent form, synonym, equal number or expression, or a harmless spelling error). Be fair about spelling: a response with a small misspelling, typo or phonetic spelling that clearly reflects the true answer in the context of the question counts as CORRECT, for example "microtubuls" for "microtubules", "cubits" for "qubits" in a quantum computing question, or "mitocondria". Judge by meaning: it must sound the same or differ by a letter or two, AND (given the question) it must unmistakably point to the official answer and not to a different valid answer. Do not give leeway to answers that are only partly right, vague, merely related, or that name a different thing. Reject answers that are only partly right, vague, or merely related. Return ONLY JSON {"correct":true|false}.` }] }) })
      if (!r.ok) throw new Error('upstream')
      const j: any = await r.json(); return JSON.parse(((j.choices?.[0]?.message?.content || '').match(/\{[\s\S]*\}/) || ['{}'])[0]).correct === true
    } catch { return loose(typed, accepts) }
  }
  pstat(id: string, k: 'tu' | 'neg', pts: number) { const s = (this.ps[id] ||= { tu: 0, neg: 0, pts: 0 }); s[k]++; s.pts += pts }
  /** After an interrupt neg the whole question is read again for the other team (no neg possible on the reread), and they can still earn the bonus. */
  restartRead() {
    const rx = readText(this.q.tu, this.q.choices), { tu, choices, sub, topic, ai } = this.q
    this.buzzer = ''; this.reread = true; this.st = 'read'; this.ts = Date.now(); this.rt = readTimes(rx.text, this.cfg.wpm); this.readEnd = this.ts + (this.rt[this.rt.length - 1] || 0) + 300
    this.all({ t: 'read', kind: 'tu', reread: true, q: { tu, choices, sub, topic, ai } }); this.sys('The question is being reread for the other team.'); this.planBots(); this.botAt = 0; this.dirty = true
  }
  endQ(msg: string) { this.st = 'gap'; this.dl = Date.now() + this.timing.gap * 1000; this.req.proceed.clear(); this.logQ(msg); this.all({ t: 'reveal', q: this.q, msg, ei: this.ei, nw: this.nw, nq: this.nqw }); this.sendFinal(); this.dirty = true }
  /** Tells every player's browser the final ruling for the question that just finished (after challenges and replacements), so each can update their own rating. */
  sendFinal() {
    if (!this.q || !this.qn) return // sent when a question ends and again whenever a challenge changes the ruling; clients undo the earlier version first
    const { sub, topic, d, bd, ai, dr, tu } = this.q
    this.all({ t: 'final', gid: this.gid, qn: this.qn, q: { sub, topic, d, bd, ai, dr, tu }, ei: this.ei, nw: this.nw, nq: this.nqw, evs: this.ev.filter(e => e.ch !== 'voided').map(e => ({ kind: e.kind, k: e.k, pid: e.pid, ok: e.ok, neg: e.neg, early: e.early, wf: e.wf, intr: e.intr, wi: e.wi, rel: e.rel })), miss: this.tmo })
  }
  clearEnd() { this.endReq = null; this.req.endsec.clear(); this.req.endgame.clear() }
  /** A captain asks (or takes back the ask) to end the period or the game early; the other captain agreeing makes it happen. */
  endVote(t: T, kind: 'sec' | 'game') {
    const set = kind === 'sec' ? this.req.endsec : this.req.endgame, what = kind === 'sec' ? `the ${periodName(this.cfg.np)}` : 'the game'
    if (this.endReq === kind) { this.clearEnd(); this.sys(`${this.tn(t)} captain cancelled ending ${what} early.`); return }
    if (set.has(t)) { set.delete(t); this.sys(`${this.tn(t)} captain no longer wants to end ${what} early.`); return }
    set.add(t); this.sys(`${this.tn(t)} captain asks to end ${what} early.`)
    if (set.size < 2) return
    this.clearEnd()
    if (['gap', 'load', 'wait', 'idle'].includes(this.st) && !this.reviewing && !this.repl) this.endEarly(kind)
    else { this.endReq = kind; this.sys(`Both captains agreed: ${what} ends after this question.`) }
  }
  endEarly(kind: 'sec' | 'game') {
    this.clearEnd(); this.paused = false; this.req.pause.clear(); this.req.resume.clear(); this.req.proceed.clear(); this.chHold = null
    const np = this.cfg.np
    if (kind === 'sec') { this.sys(`Both captains agreed to end the ${periodName(np)} early.`); return this.endHalf() }
    this.st = 'idle'; this.psnap.push({ ...this.score }); this.phase = 'over'; this.dirty = true
    this.sys(`Both captains agreed to end the game early. Game over! ${this.tn('A')} ${this.score.A} – ${this.tn('B')} ${this.score.B}`)
  }
  afterGap() { if (this.endReq) return this.endEarly(this.endReq); if (this.clock <= 0) return this.endHalf(); this.next() }
  endHalf() {
    this.st = 'idle'; this.dirty = true; const np = this.cfg.np, sc = `${this.tn('A')} ${this.score.A} – ${this.tn('B')} ${this.score.B}`; this.psnap.push({ ...this.score })
    if (this.half < np) { this.phase = 'break'; this.dl = Date.now() + this.timing.brk * 1000; this.sys(`${periodLabel(np, this.half)} over. ${sc}. ${this.timing.brk >= 60 && this.timing.brk % 60 === 0 ? this.timing.brk / 60 + '-minute' : this.timing.brk + '-second'} break; a captain can end it early.`) }
    else { this.phase = 'over'; this.sys(`Game over! ${sc}`) }
  }
  startHalf() { this.req.brk.clear(); this.clearEnd(); this.half++; this.chFail = { A: 0, B: 0 }; this.phase = 'play'; this.clock = this.cfg.perMin * 60000; this.sys(`${periodLabel(this.cfg.np, this.half)}!`); this.next() }
  // ---- challenges & replacements ----
  async review(prompt: string): Promise<{ overturn: boolean; reason: string; err?: boolean }> {
    for (let attempt = 0; attempt < 2; attempt++) { // the model sometimes spends its whole budget thinking and returns nothing: ask again once before giving up
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 30000)
      try {
        const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + this.env.GROQ_API_KEY },
          body: JSON.stringify({ model: this.env.GROQ_MODEL || 'openai/gpt-oss-120b', temperature: 0.2, max_completion_tokens: 4096, reasoning_effort: attempt ? 'low' : 'medium', messages: [{ role: 'system', content: 'Reply with valid JSON only.' }, { role: 'user', content: prompt }] }) })
        if (!r.ok) throw new Error('upstream ' + r.status)
        const j: any = await r.json(), txt = j.choices?.[0]?.message?.content || '', m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('empty reply')
        const o = JSON.parse(m[0]); if (typeof o.overturn !== 'boolean') throw new Error('no ruling in the reply') // a missing ruling is an error, never silently "denied"
        return { overturn: o.overturn, reason: String(o.reason || 'No reason given.').slice(0, 300) }
      } catch { /* try again */ } finally { clearTimeout(to) }
    }
    return { overturn: false, reason: '', err: true }
  }
  async challenge(p: Pl, m: any) {
    const t = this.team(p)!, e = this.ev.find(x => x.id === m.id), no = (text: string) => { if (this.chHold?.t === t) this.chHold = null; this.dirty = true; this.send(p, { t: 'err', text }) }
    if (!p.seat?.endsWith('-C')) return no('Only a captain can challenge.')
    if (this.st !== 'gap') return no('Challenges can only be made while the answer is shown, before the next question starts.')
    if (this.reviewing || this.repl) return no('Another challenge or replacement is already being handled.')
    if (!e) return no('That answer can no longer be challenged.')
    if (e.ch) return no('That ruling was already challenged.')
    if (this.chFail[t] >= 2) return no('Your team has used both of its unsuccessful challenges this period.')
    if (!((e.team === t && !e.ok) || (e.team !== t && e.ok))) return no('You can challenge your own team’s incorrect answers or the other team’s correct ones.')
    this.chHold = null; this.reviewing = true; const t0 = Date.now(), tu = e.kind === 'tu', q = this.q, ch = tu ? q.choices || {} : bonusChoices(q) || {}, key = tu ? q.ans : q.ba
    this.sys(`${this.tn(t)} captain challenges ${e.name}'s ${tu ? 'toss-up' : 'bonus'} ruling (${e.ok ? 'marked correct' : 'marked incorrect'}). The AI is reviewing…`); this.dirty = true
    const r = await this.review(`You are a strict, fair Science Bowl moderator ruling on a challenge.
Question: ${tu ? q.tu : q.bn}
Choices: ${JSON.stringify(ch)}
Answer key: ${key}${tu && !q.choices && q.ax?.length ? ' (also accepted: ' + q.ax.join(', ') + ')' : ''}
Answer given: ${e.k === null ? '(no answer)' : ch[e.k] ? e.k + ' (' + ch[e.k] + ')' : e.k}, ruled ${e.ok ? 'CORRECT' : 'INCORRECT'}.
The ${this.tn(t)} captain challenges this ruling${m.reason ? ' and says: ' + String(m.reason).slice(0, 300) : ''}.
Overturn ONLY if the evidence shows the ruling was wrong: for an incorrect ruling, the given answer is also correct or the key is wrong; for a correct ruling, the given answer is actually not correct.
Be fair about spelling: a response with a small misspelling, typo or phonetic spelling that clearly reflects the true answer in the context of the question counts as CORRECT, for example "microtubuls" for "microtubules", "cubits" for "qubits" in a quantum computing question, or "mitocondria". Judge by meaning: it must sound the same or differ by a letter or two, AND (given the question) it must unmistakably point to the official answer and not to a different valid answer. Do not give leeway to answers that are only partly right, vague, merely related, or that name a different thing. A response ruled INCORRECT only because of such a spelling error should be overturned; a response ruled CORRECT despite such a spelling error should stand. Return ONLY JSON {"overturn":true|false,"reason":"one sentence"}.`)
    let bonusFor: T | null = null
    if (r.err) { this.sys('The AI review failed (no usable ruling). The ruling stands for now and this challenge does not count against you: you can challenge again.'); this.send(p, { t: 'err', text: 'The AI could not rule on that challenge. Try again.' }) }
    else if (r.overturn) {
      const kind = tu ? 'tu' : 'bn', win = tu ? 4 : 10
      if (!e.ok) { if (e.neg) this.add('tu', other(e.team), -4); this.add(kind, e.team, win); this.psFix(e, 1, 4, e.neg ? -1 : 0); e.ok = true; e.neg = false; if (tu) bonusFor = e.team }
      else { this.add(kind, e.team, -win); this.psFix(e, -1, -4); if (tu && this.ev.some(x => x.kind === 'bn' && x.team === e.team && x.ok)) this.add('bn', e.team, -10); e.ok = false }
      e.ch = 'sustained'; this.sys(`Challenge SUSTAINED: ${r.reason}`)
    } else {
      e.ch = 'denied'; this.chFail[t]++; const run = this.clock > 120000; if (run) this.clock = Math.max(0, this.clock - 10000)
      this.sys(`Challenge denied: ${r.reason} ${run ? '(10-second runoff.) ' : ''}Unsuccessful challenges this period: ${this.chFail[t]}/2.`)
    }
    this.reviewing = false; this.dirty = true; this.touchLog(); if (!bonusFor) this.sendFinal()
    if (bonusFor && q.bn) { // corrected toss-up: void the other team's credit and give this team the bonus
      for (const x of this.ev) { if (x.team !== bonusFor && x.ok && x.kind === 'tu') { this.add('tu', x.team, -4); this.psFix(x, -1, -4); x.ok = false; x.ch = 'voided' } if (x.team !== bonusFor && x.ok && x.kind === 'bn') { this.add('bn', x.team, -10); x.ok = false; x.ch = 'voided' } }
      this.won = bonusFor; this.sys(`${this.tn(bonusFor)} gets the bonus for the corrected toss-up!`); return this.startBonus()
    }
    this.dl = Math.max(this.dl + (Date.now() - t0), Date.now() + 3000)
  }
  // ---- computer players ----
  /** Decides, once per toss-up, what each bot does: when it buzzes (a word number in the stem, or a delay after the read) and whether it is right. Uses the same model as the solo bot. */
  planBots() {
    this.bplan = {}; if (!this.q) return
    const rx = readText(this.q.tu, this.q.choices), d = this.q.dr || this.q.ai ? Number(this.q.d) : 5
    for (const b of this.bots()) {
      const t = this.team(b); if (!t || this.locked.has(t)) continue
      const pk = 1 / (1 + Math.exp(-(b.bot!.level - d) / 1.5)), acc = this.q.choices ? .25 + .75 * pk : pk
      this.bplan[b.id] = planBot(this.q, b.bot!.level, acc, rx.words, rx.nq)
    }
  }
  botTick(now: number) {
    if (this.reviewing || this.repl || this.phase !== 'play' || !this.bots().length) return
    if (this.st === 'read') {
      const read = this.rt.filter(x => x <= now - this.ts).length
      for (const b of this.bots()) { const pl = this.bplan[b.id]; if (pl && pl.at !== Infinity && read >= pl.at) return void this.buzz(b) }
    } else if (this.st === 'win') {
      for (const b of this.bots()) {
        const pl = this.bplan[b.id], t = this.team(b); if (!pl || pl.mode === 'none' || !t || this.locked.has(t)) continue
        pl.ws ??= now; pl.wd ??= pl.winT !== Infinity ? pl.winT * 1000 : 700 + Math.random() * 2200
        if (now - pl.ws >= pl.wd) return void this.buzz(b)
      }
    } else if (this.st === 'ans') {
      const b = this.pl.get(this.buzzer); if (!b?.bot || this.judging) return
      if (!this.botAt) this.botAt = now + 1200 + Math.random() * 1800
      else if (now >= this.botAt) { this.botAt = 0; const ok = !!this.bplan[b.id]?.correct, q = this.q, wrong = q.choices ? Object.keys(q.choices).filter(x => x !== q.ans) : [], k = ok ? (q.choices ? q.ans : String(q.ans)) : q.choices ? wrong[Math.floor(Math.random() * wrong.length)] : 'a wrong guess'; this.grade(k, ok) }
    } else if (this.st === 'bonus' && this.botBonusAt && now >= this.botBonusAt && !this.judging) {
      const c = this.cap(this.won!); if (!c?.bot) return; this.botBonusAt = 0
      const q = this.q, bc = bonusChoices(q), d = q.bd ?? q.d ?? 5, pk = 1 / (1 + Math.exp(-(c.bot.level - d) / 1.5)), ok = Math.random() < (bc ? .25 + .75 * pk : pk), wrong = bc ? Object.keys(bc).filter(x => x !== q.ba) : []
      this.bonusAns(ok ? String(q.ba) : bc ? wrong[Math.floor(Math.random() * wrong.length)] : 'a wrong guess', ok)
    }
  }
  /** A bot captain agrees to whatever the other captain asks for (start, break, pause, resume, moving on, rule and timing proposals, replacements). */
  botAgree() {
    for (const T of ['A', 'B'] as T[]) {
      const c = this.cap(T); if (!c?.bot) continue; const o = other(T)
      if (this.phase === 'lobby') this.maybeStart()
      if (this.prop && this.prop.by === o) { this.rules = this.prop.rules; this.prop = null; this.sys('Both captains agreed on question rules: ' + rulesText(this.rules)); this.dirty = true }
      if (this.tprop && this.tprop.by === o) { this.timing = this.tprop.timing; this.tprop = null; this.sys('Both captains agreed on timing: ' + timingText(this.timing)); this.dirty = true }
      if (this.phase === 'break' && this.req.brk.has(o)) { this.req.brk.add(T); this.startHalf(); return }
      if (this.phase === 'play' && !this.paused && this.req.pause.has(o) && !this.req.pause.has(T)) { this.req.pause.add(T); this.paused = true; this.pauseAt = Date.now(); this.req.pause.clear(); this.sys('Game paused. Both captains must agree to resume.'); this.dirty = true }
      if (this.paused && this.req.resume.has(o) && !this.req.resume.has(T)) { const d = Date.now() - this.pauseAt; this.ts += d; this.readEnd += d; this.dl += d; this.paused = false; this.req.resume.clear(); this.sys('Game resumed.'); this.dirty = true }
      if (this.phase === 'play') for (const k of ['sec', 'game'] as const) { const set = k === 'sec' ? this.req.endsec : this.req.endgame; if (set.has(o) && !set.has(T) && this.endReq !== k) { this.endVote(T, k); this.dirty = true; return } }
      if (this.st === 'gap' && !this.reviewing && !this.repl && !this.chHold && this.req.proceed.has(o) && !this.req.proceed.has(T)) { this.req.proceed.add(T); this.afterGap(); return }
      if (this.st === 'gap' && !this.reviewing && !this.repl && this.rq[o] && !this.rq[T]) this.askReplace(T, this.rq[o] as any)
    }
  }
  applyRepl(q: any) {
    const kind = this.repl.kind; this.repl = null; this.rq = { A: null, B: null }
    if (kind === 'tu') { for (const T of ['A', 'B'] as T[]) this.score[T] -= this.tuD[T] + this.bnD[T]; for (const x of this.ev) this.psFix(x, x.ok ? -1 : 0, x.ok ? -4 : 0, x.neg ? -1 : 0); for (const T of ['A', 'B'] as T[]) this.bp[T] -= this.bnD[T]; this.qlog = this.qlog.filter(x => x.qn !== this.qn); this.all({ t: 'logdel', qn: this.qn }); this.all({ t: 'unfinal', qn: this.qn }); this.q = q; this.sys('Replacement toss-up! Results for the previous question are voided.'); this.begin() }
    else { for (const T of ['A', 'B'] as T[]) { this.score[T] -= this.bnD[T]; this.bp[T] -= this.bnD[T] } this.bnD = { A: 0, B: 0 }; this.ev = this.ev.filter(x => x.kind !== 'bn'); this.tmo = this.tmo.filter(x => x.kind !== 'bn'); this.q = { ...this.q, bn: q.bn || q.tu, bc: q.bn ? q.bc : q.choices, ba: q.bn ? q.ba : q.ans, bx: q.bn ? q.bx : undefined }; this.sys('Replacement bonus!'); this.startBonus() }
  }
  tick() {
    const now = Date.now(), dt = now - this.last; this.last = now; this.tickN++
    if (this.chHold && (now > this.chHold.until || this.st !== 'gap')) { this.chHold = null; this.dirty = true }
    if (this.chHold && this.st === 'gap') this.dl += dt // the gap countdown waits while a captain is writing a challenge
    if (this.repl && now > this.repl.until) { this.repl = null; this.rq = { A: null, B: null }; this.dl = now + 5000; this.sys('No replacement question was available.'); this.dirty = true }
    if (!this.paused) {
      if (this.runs()) this.clock = Math.max(0, this.clock - dt)
      if (this.st === 'wait' && this.cap('A') && this.cap('B')) this.next()
      else if (this.st === 'read' && now >= this.readEnd) { this.st = 'win'; this.dl = now + this.timing.win * 1000; this.dirty = true }
      else if (this.st === 'win' && now >= this.dl) this.endQ('No buzz.')
      else if (this.st === 'ans' && now >= this.dl && !this.judging) this.grade(null)
      else if (this.st === 'bgap' && now >= this.dl) this.startBonus()
      else if (this.st === 'bonus' && now >= this.dl && !this.judging) this.bonusAns(null)
      else if (this.st === 'gap' && !this.reviewing && !this.repl && now >= this.dl) this.afterGap()
      else if (this.phase === 'break' && now >= this.dl) this.startHalf()
      this.botTick(now)
    }
    this.botAgree()
    if (this.dirty || this.tickN % 4 === 0) { this.dirty = false; this.broadcast() }
  }
  broadcast() {
    const now = Date.now()
    this.all({ t: 'state', phase: this.phase, half: this.half, np: this.cfg.np, names: this.names, timing: this.timing, tprop: this.tprop, psnap: this.psnap, gid: this.gid, clock: this.clock, run: this.runs(), score: this.score, st: this.st, cfg: this.cfg, host: this.host, paused: this.paused, note: this.note, qn: this.qn, items: this.st === 'gap' ? this.ev.map(e => ({ id: e.id, kind: e.kind, team: e.team, name: e.name, ok: e.ok, ch: e.ch || null, sub: this.q?.sub })) : [], chFail: this.chFail, reviewing: this.reviewing, rq: this.rq, repl: !!this.repl, hold: !!this.chHold, holdBy: this.chHold?.t || null, ei: this.st === 'gap' || this.st === 'bgap' || this.st === 'bonus' ? this.ei : null, rules: this.rules, prop: this.prop,
      locked: [...this.locked], ps: this.ps, bp: this.bp, typed: this.typed, as: this.asec, gr: this.st === 'ans' || (this.st === 'bonus' && this.btyping) ? this.gr : 0, bsa: this.bsa, bt: this.btyping, judging: this.judging, rd: this.readEnd && this.ts ? this.readEnd - this.ts : 0, buzzer: this.buzzer, turn: this.turn, won: this.won, intr: this.intr, cut: this.cut, bi: this.bi, el: this.st === 'idle' || !this.ts ? 0 : this.elapsed(), rem: this.dl ? Math.max(0, (this.paused ? this.pauseAt : now) && this.dl - (this.paused ? this.pauseAt : now)) : 0,
      req: { pause: [...this.req.pause], resume: [...this.req.resume], proceed: [...this.req.proceed], start: [...this.req.start], brk: [...this.req.brk], endsec: [...this.req.endsec], endgame: [...this.req.endgame] }, endReq: this.endReq, players: [...this.pl.values()].map(p => ({ id: p.id, name: p.name, seat: p.seat, elo: p.elo, bot: !!p.bot })) })
  }
}
