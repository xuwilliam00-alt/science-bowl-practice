// Team statistics, lineups and coaching. Everything here is worked out in code from saved match records, so each
// figure can be traced back to its count. The AI (when used) only explains these figures.
export const SUBS = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
/** Below this many buzzes (or attempts) the coach says the sample is too small and gives no advice. */
export const MIN_N = 10
/** Answers in a subject before a rating in it is trusted. */
export const TRUSTED = 5

export type Side = 'A' | 'B'
export interface TuEv {
  s: Side
  who: string
  ok: boolean
  neg: boolean
  intr: boolean
  /** share of the question read at the buzz; 1 = after the read */ at: number
}
export interface MQ {
  n: number
  half: number
  sub: string
  topic: string
  ev: TuEv[]
  bonus: { s: Side; ok: boolean; said?: boolean } | null
  /** who was in for the toss-up */ inn: string[]
  /** points before the question, [A, B] */ before: [number, number]
  tu?: string
  ans?: string
  bn?: string
  ba?: string
}
export interface MatchRec {
  id?: number
  ts: number
  side: Side
  /** set when the opponent was a moderator-built AI team */ aiId: number | null
  /** true when nobody on the other side was a person */ bots: boolean
  names: { A: string; B: string }
  score: { A: number; B: number }
  /** seat players by side, as account names where signed in */ players: { A: string[]; B: string[] }
  np: number
  /** game-clock minutes played; missing from matches saved before v10.3 */ mins?: number
  qs: MQ[]
}

const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null)
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
export const us = (m: MatchRec) => m.score[m.side]
export const them = (m: MatchRec) => m.score[other(m.side)]
export const oppName = (m: MatchRec) => m.names[other(m.side)]

/** Minutes of game clock in a match. Matches saved before v10.3 did not record it, so it is estimated: the standard
 *  8-minute periods (plus 2 per overtime) if the last period was reached, otherwise about 35 seconds a question. */
export const matchMins = (m: { mins?: number; np?: number; qs: { half?: number }[] }): number => {
  if (m.mins && m.mins > 0) return m.mins
  const np = m.np || 2,
    last = Math.max(0, ...m.qs.map(q => q.half || 0))
  return last >= np ? np * 8 + (last - np) * 2 : (m.qs.length * 35) / 60
}
/** Points scaled to a 16-minute match ("points per match"), to the nearest tenth; null with no time played. */
export const per16 = (pts: number, mins: number): number | null =>
  mins > 0 ? Math.round((pts / mins) * 160) / 10 || 0 : null

export interface PlayerStat {
  name: string
  /** matches this player was in */ games: number
  /** net toss-up points per 16 minutes played */ ppg: number | null
  /** negs per toss-up heard, percent */ negRate: number | null
  heard: number
  tu: number
  negs: number
  net: number
  p6: number | null
  buzzes: number
  right: number | null
  point: number | null
  interrupts: number
  /** P6 counting only that subject’s toss-ups */ p6Sub: Record<string, number | null>
}
export interface SubStat {
  sub: string
  heard: number
  won: number
  wonPct: number | null
  negs: number
  bonusN: number
  bonusOk: number
  bonusPct: number | null
  lead: string | null
  theirPct: number | null
}

export interface TeamStats {
  matches: number
  wins: number
  losses: number
  ties: number
  lastWon: boolean | null
  heard: number
  forAvg: number | null
  againstAvg: number | null
  won: number
  wonPct: number | null
  bonusN: number
  bonusOk: number
  bonusPct: number | null
  perBonus: number | null
  negs: number
  negPct: number | null
  bouncePct: number | null
  bounceN: number
  deadPct: number | null
  buzzPoint: number | null
  bySub: SubStat[]
  byPlayer: PlayerStat[]
  state: { label: string; value: string; n: number }[]
  topics: { sub: string; topic: string; right: number; n: number }[]
  timing: { label: string; right: number; n: number }[]
  chart: { us: number; them: number }[]
}

export function teamStats(ms: MatchRec[], roster: string[] = []): TeamStats {
  const sorted = [...ms].sort((a, b) => a.ts - b.ts)
  const subs = Object.fromEntries(
    SUBS.map(s => [
      s,
      { heard: 0, won: 0, negs: 0, bonusN: 0, bonusOk: 0, theirs: 0, by: {} as Record<string, number> },
    ])
  )
  const pl: Record<
    string,
    {
      heard: number
      tu: number
      negs: number
      buzzes: number
      ok: number
      at: number[]
      interrupts: number
      sh: Record<string, number>
      sn: Record<string, number>
    }
  > = {}
  const P = (n: string) =>
    (pl[n] ||= { heard: 0, tu: 0, negs: 0, buzzes: 0, ok: 0, at: [], interrupts: 0, sh: {}, sn: {} })
  roster.forEach(P)
  const games: Record<string, number> = {}
  for (const m of sorted)
    for (const id of new Set(m.qs.flatMap(q => q.inn)))
      if (m.players[m.side].includes(id)) games[id] = (games[id] || 0) + 1
  const topics: Record<string, { sub: string; topic: string; right: number; n: number }> = {}
  const timing = [
    ['First third', 0, 0],
    ['Middle third', 0, 0],
    ['Last third', 0, 0],
    ['After the read', 0, 0],
  ] as [string, number, number][]
  let heard = 0,
    won = 0,
    bonusN = 0,
    bonusOk = 0,
    negs = 0,
    bounceN = 0,
    bounce = 0,
    dead = 0,
    wins = 0,
    losses = 0,
    ties = 0,
    leadHalf = 0,
    leadHalfWon = 0
  const ats: number[] = [],
    half = { h1: 0, w1: 0, h2: 0, w2: 0 },
    st = { leadH: 0, leadN: 0, backH: 0, backN: 0 }
  const mins: Record<string, number> = {} // minutes of game clock each player was in for
  for (const m of sorted) {
    const me = m.side
    for (const n of m.players[me]) {
      const inFor = m.qs.filter(q => q.inn.includes(n)).length
      if (inFor) mins[n] = (mins[n] || 0) + (matchMins(m) * inFor) / m.qs.length
    }
    if (us(m) > them(m)) wins++
    else if (us(m) < them(m)) losses++
    else ties++
    const mid = m.qs.find(q => q.half > Math.ceil(m.np / 2))
    if (mid && mid.before[me === 'A' ? 0 : 1] > mid.before[me === 'A' ? 1 : 0]) {
      leadHalf++
      if (us(m) > them(m)) leadHalfWon++
    }
    for (const q of m.qs) {
      const S = subs[q.sub]
      if (!S) continue
      heard++
      S.heard++
      for (const id of q.inn)
        if (m.players[me].includes(id)) {
          const p = P(id)
          p.heard++
          p.sh[q.sub] = (p.sh[q.sub] || 0) + 1
        }
      const mine = q.ev.filter(e => e.s === me),
        theirs = q.ev.filter(e => e.s !== me),
        got = mine.find(e => e.ok),
        lead = q.before[me === 'A' ? 0 : 1] - q.before[me === 'A' ? 1 : 0]
      const second = q.half > Math.ceil(m.np / 2)
      if (second) half.h2++
      else half.h1++
      if (got) {
        won++
        S.won++
        if (second) half.w2++
        else half.w1++
        S.by[got.who] = (S.by[got.who] || 0) + 1
      }
      if (theirs.some(e => e.ok)) S.theirs++
      if (!q.ev.some(e => e.ok)) dead++
      // a chance to bounce back: the other side answered first and missed
      const first = q.ev[0]
      if (first && first.s !== me && !first.ok) {
        bounceN++
        if (got) bounce++
      }
      if (lead > 0) st.leadH++
      if (lead <= -20) st.backH++
      for (const e of mine) {
        const p = P(e.who)
        p.buzzes++
        if (e.ok) {
          p.ok++
          p.tu++
        }
        if (e.neg) {
          p.negs++
          negs++
          S.negs++
          if (lead > 0) st.leadN++
          if (lead <= -20) st.backN++
        }
        if (e.intr) p.interrupts++
        if (e.ok || e.neg) p.sn[q.sub] = (p.sn[q.sub] || 0) + (e.ok ? 4 : -4)
        p.at.push(e.at)
        ats.push(e.at)
        const b = timing[!e.intr || e.at >= 1 ? 3 : e.at < 1 / 3 ? 0 : e.at < 2 / 3 ? 1 : 2]
        b[2]++
        if (e.ok) b[1]++
        if (q.topic) {
          const t = (topics[q.sub + ':' + q.topic] ||= { sub: q.sub, topic: q.topic, right: 0, n: 0 })
          t.n++
          if (e.ok) t.right++
        }
      }
      if (q.bonus && q.bonus.s === me) {
        bonusN++
        S.bonusN++
        if (q.bonus.ok) {
          bonusOk++
          S.bonusOk++
        }
      }
    }
  }
  const byPlayer = Object.entries(pl)
    .map(([name, p]) => ({
      name,
      games: games[name] || 0,
      ppg: per16(4 * p.tu - 4 * p.negs, mins[name] || 0),
      negRate: pct(p.negs, p.heard),
      heard: p.heard,
      tu: p.tu,
      negs: p.negs,
      net: 4 * p.tu - 4 * p.negs,
      p6: p.heard ? ((4 * p.tu - 4 * p.negs) / p.heard) * 6 : null,
      buzzes: p.buzzes,
      right: pct(p.ok, p.buzzes),
      point: p.at.length ? Math.round(avg(p.at)! * 100) : null,
      interrupts: p.interrupts,
      p6Sub: Object.fromEntries(SUBS.map(s => [s, p.sh[s] ? ((p.sn[s] || 0) / p.sh[s]) * 6 : null])),
    }))
    .sort((a, b) => b.net - a.net || b.tu - a.tu || a.name.localeCompare(b.name))
  const bySub = SUBS.map(sub => {
    const S = subs[sub],
      lead = Object.entries(S.by).sort((a, b) => b[1] - a[1])[0]
    return {
      sub,
      heard: S.heard,
      won: S.won,
      wonPct: pct(S.won, S.heard),
      negs: S.negs,
      bonusN: S.bonusN,
      bonusOk: S.bonusOk,
      bonusPct: pct(S.bonusOk, S.bonusN),
      lead: lead ? lead[0] : null,
      theirPct: pct(S.theirs, S.heard),
    }
  })
  const last = sorted[sorted.length - 1]
  const state = [
    { label: 'Toss-ups won, first half', value: half.h1 ? pct(half.w1, half.h1) + '%' : '—', n: half.h1 },
    { label: 'Toss-ups won, second half', value: half.h2 ? pct(half.w2, half.h2) + '%' : '—', n: half.h2 },
    { label: 'Neg rate when leading', value: st.leadH ? pct(st.leadN, st.leadH) + '%' : '—', n: st.leadH },
    { label: 'Neg rate when 20+ behind', value: st.backH ? pct(st.backN, st.backH) + '%' : '—', n: st.backH },
    { label: 'Win rate when leading at half', value: leadHalf ? `${leadHalfWon} of ${leadHalf}` : '—', n: leadHalf },
  ]
  return {
    matches: sorted.length,
    wins,
    losses,
    ties,
    lastWon: last ? us(last) > them(last) : null,
    heard,
    forAvg: per16(sum(sorted.map(us)), sum(sorted.map(matchMins))),
    againstAvg: per16(sum(sorted.map(them)), sum(sorted.map(matchMins))),
    won,
    wonPct: pct(won, heard),
    bonusN,
    bonusOk,
    bonusPct: pct(bonusOk, bonusN),
    perBonus: bonusN ? (bonusOk * 10) / bonusN : null,
    negs,
    negPct: pct(negs, heard),
    bouncePct: pct(bounce, bounceN),
    bounceN,
    deadPct: pct(dead, heard),
    buzzPoint: ats.length ? Math.round(avg(ats)! * 100) : null,
    bySub,
    byPlayer,
    state,
    topics: Object.values(topics)
      .filter(t => t.n >= 3 && t.right / t.n < 0.6)
      .sort((a, b) => a.right / a.n - b.right / b.n || b.n - a.n)
      .slice(0, 6),
    timing: timing.map(([label, right, n]) => ({ label, right, n })),
    chart: sorted.slice(-10).map(m => ({ us: us(m), them: them(m) })),
  }
}

// ---- lineup advisor ----
export interface Member {
  name: string
  captain?: boolean
  r: Record<string, number>
  n: Record<string, number>
}
export type Mode = 'balanced' | 'safe' | 'aggressive'
export interface Lineup {
  sitting: string | null
  four: string[]
  points: number
  lo: number
  hi: number
  played: number
}
const know = (r: number, d: number) => 1 / (1 + Math.exp(-(r - d) / 1.5))
const rate = (m: Member, sub: string) => ((m.n[sub] || 0) > 0 ? (m.r[sub] ?? 5) : 4)
/** How strong a group is in one subject: mostly its best player, helped by the second. */
const strength = (four: Member[], sub: string) => {
  const v = four.map(m => rate(m, sub)).sort((a, b) => b - a)
  return 0.75 * (v[0] ?? 4) + 0.25 * (v[1] ?? v[0] ?? 4)
}
export const TOSSUPS_PER_MATCH = 23

/** Expected points for one group of players: from their subject ratings, blended with what that exact group has scored as matches build up. */
export function estimate(
  four: Member[],
  ms: MatchRec[],
  st: TeamStats,
  mode: Mode = 'balanced',
  oppLevel = 5
): { points: number; spread: number; played: number } {
  let pts = 0
  for (const sub of SUBS) {
    const s = strength(four, sub),
      k = know(s, 5),
      o = know(oppLevel, 5),
      p = k * (1 - o) + 0.5 * k * o + 0.1 * (1 - k) * (1 - o)
    pts += (TOSSUPS_PER_MATCH / SUBS.length) * p * (4 + 10 * know(s, 5.5))
  }
  // points lost to negs, from each player's own record
  const negCost = four.reduce((a, m) => {
    const p = st.byPlayer.find(x => x.name === m.name)
    return a + (p && p.heard ? (p.negs / p.heard) * 4 : 0) * TOSSUPS_PER_MATCH
  }, 0)
  pts -= negCost * (mode === 'safe' ? 2 : mode === 'aggressive' ? 0.5 : 1)
  if (mode === 'aggressive')
    pts += four.reduce((a, m) => {
      const p = st.byPlayer.find(x => x.name === m.name)
      return a + (p && p.point != null && p.buzzes >= MIN_N ? Math.max(0, 80 - p.point) * 0.15 : 0)
    }, 0)
  const names = new Set(four.map(m => m.name))
  const same = ms.filter(m => {
    const mine = m.players[m.side]
    return mine.length === names.size && mine.every(n => names.has(n))
  })
  if (same.length) pts = (pts * 5 + same.reduce((a, m) => a + us(m), 0)) / (5 + same.length)
  const unsure = avg(four.flatMap(m => SUBS.map(s => 1 / Math.sqrt(1 + (m.n[s] || 0) / 4)))) ?? 1
  const spread =
    ((8 + 18 * unsure) / Math.sqrt(1 + same.length / 3)) * (mode === 'safe' ? 0.85 : mode === 'aggressive' ? 1.25 : 1)
  return { points: pts, spread, played: same.length }
}
/** Every way to sit one player (or the only lineup when there are four or fewer), best first. */
export function lineups(members: Member[], ms: MatchRec[], mode: Mode = 'balanced', oppLevel = 5): Lineup[] {
  const st = teamStats(ms)
  const make = (sitting: Member | null): Lineup => {
    const four = members.filter(m => m !== sitting).slice(0, 4),
      e = estimate(four, ms, st, mode, oppLevel)
    return {
      sitting: sitting?.name ?? null,
      four: four.map(m => m.name),
      points: Math.round(e.points),
      lo: Math.max(0, Math.round(e.points - e.spread)),
      hi: Math.round(e.points + e.spread),
      played: e.played,
    }
  }
  return (members.length > 4 ? members.map(make) : [make(null)]).sort((a, b) => b.points - a.points)
}
/** Is the second lineup too close to the best to call? */
export const tooClose = (a: Lineup, b: Lineup) => a.points - b.points < (a.hi - a.lo) / 4
/** When the alternate should come in: the starter who negs most, if they neg enough to matter. */
export function halftimeRule(
  four: string[],
  alt: string | null,
  st: TeamStats
): { out: string; negs: number; in: string } | null {
  if (!alt) return null
  const p = st.byPlayer
    .filter(x => four.includes(x.name) && x.heard >= MIN_N && x.negs / x.heard >= 0.08)
    .sort((a, b) => b.negs / b.heard - a.negs / a.heard)[0]
  return p ? { out: p.name, negs: 2, in: alt } : null
}

// ---- coach ----
export interface Advice {
  key: string
  kind: 'cost' | 'pattern' | 'gain'
  strength: 'Strong' | 'Moderate'
  n: number
  unit: string
  title: string
  evidence: string
  action: string
  who?: string
  sub?: string
  value: number
}
const strengthOf = (n: number, gap: number): 'Strong' | 'Moderate' =>
  n >= MIN_N && gap >= 0.25 ? 'Strong' : 'Moderate'

/** Priorities, biggest first. Each needs at least MIN_N of whatever it counts. */
export function priorities(
  ms: MatchRec[],
  nameOfSub: (s: string) => string,
  who: (n: string) => string = n => n
): Advice[] {
  const st = teamStats(ms),
    out: Advice[] = []
  for (const sub of SUBS) {
    const ev = ms.flatMap(m => m.qs.filter(q => q.sub === sub).flatMap(q => q.ev.filter(e => e.s === m.side && e.intr)))
    const bad = ev.filter(e => e.neg),
      good = ev.filter(e => e.ok)
    if (ev.length >= MIN_N && bad.length / ev.length >= 0.35) {
      const names: Record<string, number> = {}
      for (const e of bad) names[e.who] = (names[e.who] || 0) + 1
      const [w, c] = Object.entries(names).sort((a, b) => b[1] - a[1])[0]
      out.push({
        key: 'early:' + sub,
        kind: 'cost',
        strength: strengthOf(ev.length, bad.length / ev.length - 0.2),
        n: ev.length,
        unit: 'interrupts',
        sub,
        who: w,
        value: bad.length * 8,
        title: `${nameOfSub(sub)} interrupts are too early`,
        evidence: `${bad.length} negs in ${ev.length} interrupts, ${bad.length * 4} points to opponents. Wrong buzzes came at ${Math.round(avg(bad.map(e => e.at))! * 100)}% of the question${good.length ? `, right ones at ${Math.round(avg(good.map(e => e.at))! * 100)}%` : ''}.`,
        action: `${c > bad.length / 2 ? who(w) : 'Everyone'} waits for one more clue. Recheck after 2 matches.`,
      })
    }
  }
  const lead = st.state[2],
    back = st.state[3]
  if (back.n >= MIN_N && lead.n >= MIN_N && parseInt(back.value) >= Math.max(10, parseInt(lead.value) * 1.6))
    out.push({
      key: 'trail',
      kind: 'pattern',
      strength: strengthOf(back.n, (parseInt(back.value) - parseInt(lead.value)) / 50),
      n: back.n,
      unit: 'toss-ups behind',
      value: (parseInt(back.value) / 100) * back.n * 4,
      title: 'Negs rise when you trail by 20 or more',
      evidence: `${back.value} neg rate when 20+ behind, ${lead.value} when ahead.`,
      action: 'Captain calls a “clean buzz” reset at a 20-point gap.',
    })
  for (const s of st.bySub)
    if (s.heard >= MIN_N && s.wonPct != null && st.wonPct != null && s.wonPct <= st.wonPct - 12)
      out.push({
        key: 'weak:' + s.sub,
        kind: 'cost',
        strength: strengthOf(s.heard, (st.wonPct - s.wonPct) / 50),
        n: s.heard,
        unit: 'toss-ups',
        sub: s.sub,
        who: s.lead || undefined,
        value: ((st.wonPct - s.wonPct) / 100) * s.heard * 8,
        title: `${nameOfSub(s.sub)} is your weakest ground`,
        evidence: `${s.wonPct}% of ${nameOfSub(s.sub)} toss-ups won, against ${st.wonPct}% overall.`,
        action: `${s.lead ? who(s.lead) : 'One player'} takes it as their subject and drills it this week.`,
      })
  const best = st.bySub.filter(s => s.bonusN >= MIN_N && s.bonusPct! >= 60).sort((a, b) => b.bonusPct! - a.bonusPct!)[0]
  if (best) {
    const p = best.lead ? st.byPlayer.find(x => x.name === best.lead) : undefined
    out.push({
      key: 'bonus:' + best.sub,
      kind: 'gain',
      strength: strengthOf(best.bonusN, best.bonusPct! / 100 - 0.4),
      n: best.bonusN,
      unit: 'bonuses',
      sub: best.sub,
      who: best.lead || undefined,
      value: best.bonusN,
      title: `${nameOfSub(best.sub)} bonuses are your best return`,
      evidence: `${best.bonusPct}% conversion${p?.right != null && p.buzzes >= MIN_N ? `, and ${who(p.name)} is right on ${p.right}% of buzzes` : ''}.`,
      action: `${best.lead ? who(best.lead) + ' buzzes' : 'Buzz'} one clue earlier on ${nameOfSub(best.sub)} only.`,
    })
  }
  if (st.heard >= MIN_N && st.deadPct! >= 20)
    out.push({
      key: 'dead',
      kind: 'gain',
      strength: strengthOf(st.heard, st.deadPct! / 100),
      n: st.heard,
      unit: 'toss-ups',
      value: (st.deadPct! / 100) * st.heard * 4,
      title: 'Too many toss-ups go unanswered',
      evidence: `${st.deadPct}% were answered correctly by nobody.`,
      action: 'After the full read, the player who owns the subject guesses: it cannot neg.',
    })
  return out.sort((a, b) => b.value - a.value).slice(0, 5)
}
/** Us against one opponent, by subject, from the matches between you. */
export function matchPlan(ms: MatchRec[], opp: string, nameOfSub: (s: string) => string) {
  const vs = ms.filter(m => oppName(m) === opp),
    st = teamStats(vs)
  const rows = st.bySub
    .filter(s => s.heard > 0)
    .map(s => ({ sub: s.sub, heard: s.heard, us: s.wonPct!, them: s.theirPct! }))
  const notes: string[] = []
  const ok = rows.filter(r => r.heard >= 3)
  const up = [...ok].sort((a, b) => b.us - b.them - (a.us - a.them))[0],
    down = [...ok].sort((a, b) => a.us - a.them - (b.us - b.them))[0]
  if (up && up.us > up.them) notes.push(`Take early chances in ${nameOfSub(up.sub)}`)
  if (down && down.them > down.us) notes.push(`Hear one more clue in ${nameOfSub(down.sub)}`)
  let chances = 0,
    took = 0
  for (const m of vs)
    for (const q of m.qs)
      if (q.ev[0]?.s === m.side && !q.ev[0].ok) {
        chances++
        if (q.ev.some(e => e.s !== m.side && e.ok)) took++
      }
  if (chances >= 4 && took / chances >= 0.6) notes.push('Their bounce-back rate is high: do not guess early')
  return { matches: vs.length, rows, notes }
}
/** The turning point and the points left behind in one match. */
export function matchReview(m: MatchRec) {
  let best = { len: 0, from: 0, to: 0, s: m.side as Side },
    run = { len: 0, from: 0, s: m.side as Side }
  for (const q of m.qs) {
    const got = q.ev.find(e => e.ok)
    if (!got) {
      run = { len: 0, from: 0, s: run.s }
      continue
    }
    run = got.s === run.s && run.len ? { ...run, len: run.len + 1 } : { len: 1, from: q.n, s: got.s }
    if (run.len > best.len) best = { len: run.len, from: run.from, to: q.n, s: run.s }
  }
  const left = m.qs.filter(q => q.bonus && q.bonus.s === m.side && !q.bonus.ok && q.bonus.said)
  const negd = m.qs.filter(q => q.ev.some(e => e.s === m.side && e.neg))
  return { streak: best.len >= 3 ? best : null, left, negd, replay: [...new Set([...left, ...negd])] }
}

/** A game with teammates on both sides. It is kept apart from team records: the team neither won nor lost it. */
export interface VsRec {
  id?: number
  ts: number
  score: { A: number; B: number }
  players: { A: string[]; B: string[] }
  mins?: number
  np?: number
  qs: (Pick<MQ, 'sub' | 'ev' | 'inn'> & Partial<Pick<MQ, 'half'>>)[]
}
export interface Line {
  games: number
  heard: number
  tu: number
  negs: number
  net: number
  /** minutes of game clock while in */ mins: number
}
const emptyLine = (): Line => ({ games: 0, heard: 0, tu: 0, negs: 0, net: 0, mins: 0 })
/** Adds one player's toss-ups from one game to a line. */
function addGameLine(line: Line, qs: Pick<MQ, 'ev' | 'inn'>[], name: string, mins: number) {
  const inGame = qs.filter(q => q.inn.includes(name))
  if (!inGame.length) return
  line.games++
  line.heard += inGame.length
  line.mins += (mins * inGame.length) / qs.length // only the share of the game this player was in for
  for (const q of inGame)
    for (const e of q.ev)
      if (e.who === name) {
        if (e.ok) {
          line.tu++
          line.net += 4
        }
        if (e.neg) {
          line.negs++
          line.net -= 4
        }
      }
}

export interface Rivalry {
  a: string
  b: string
  games: number
  aWins: number
  bWins: number
  ties: number
  aLine: Line
  bLine: Line
  /** toss-ups won by each, by subject */ bySub: Record<string, [number, number]>
}
/** Every pair of teammates who have been on opposite sides. */
export function rivalries(recs: VsRec[], roster: string[]): Rivalry[] {
  const out: Rivalry[] = []
  roster.forEach((a, i) =>
    roster.slice(i + 1).forEach(b => {
      const r: Rivalry = {
        a,
        b,
        games: 0,
        aWins: 0,
        bWins: 0,
        ties: 0,
        aLine: emptyLine(),
        bLine: emptyLine(),
        bySub: {},
      }
      for (const m of recs) {
        const sa: Side | null = m.players.A.includes(a) ? 'A' : m.players.B.includes(a) ? 'B' : null
        if (!sa || !m.players[other(sa)].includes(b)) continue
        r.games++
        const d = m.score[sa] - m.score[other(sa)]
        if (d > 0) r.aWins++
        else if (d < 0) r.bWins++
        else r.ties++
        addGameLine(r.aLine, m.qs, a, matchMins(m))
        addGameLine(r.bLine, m.qs, b, matchMins(m))
        for (const q of m.qs)
          for (const e of q.ev)
            if (e.ok && (e.who === a || e.who === b)) (r.bySub[q.sub] ||= [0, 0])[e.who === a ? 0 : 1]++
      }
      if (r.games) out.push(r)
    })
  )
  return out.sort((x, y) => y.games - x.games)
}

export interface Group {
  names: string[]
  games: number
  wins: number
  losses: number
  ties: number
  forAvg: number | null
  againstAvg: number | null
  line: Line
}
/** Every set of two or more teammates who have shared a side, with what they did together. */
export function groups(ms: MatchRec[], roster: string[]): Group[] {
  const by = new Map<string, Group & { pf: number; pa: number; mins: number }>()
  for (const m of ms) {
    const here = roster.filter(n => m.players[m.side].includes(n))
    for (let mask = 1; mask < 1 << here.length; mask++) {
      const names = here.filter((_, i) => mask & (1 << i))
      if (names.length < 2) continue
      const key = names.join('|')
      let g = by.get(key)
      if (!g)
        by.set(
          key,
          (g = {
            names,
            games: 0,
            wins: 0,
            losses: 0,
            ties: 0,
            forAvg: 0,
            againstAvg: 0,
            line: emptyLine(),
            pf: 0,
            pa: 0,
            mins: 0,
          })
        )
      g.games++
      g.mins += matchMins(m)
      g.pf += us(m)
      g.pa += them(m)
      if (us(m) > them(m)) g.wins++
      else if (us(m) < them(m)) g.losses++
      else g.ties++
      for (const n of names) {
        const l = emptyLine()
        addGameLine(l, m.qs, n, matchMins(m))
        g.line.heard += l.heard
        g.line.tu += l.tu
        g.line.negs += l.negs
        g.line.net += l.net
      }
    }
  }
  return [...by.values()]
    .map(({ pf, pa, mins, ...g }) => ({ ...g, forAvg: per16(pf, mins), againstAvg: per16(pa, mins) }))
    .sort((a, b) => a.names.length - b.names.length || b.games - a.games)
}
