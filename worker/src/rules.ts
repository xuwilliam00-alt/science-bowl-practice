import { subName, type Question } from './types'
import { longTopic, shortTopic } from './read'
// Keep this module Worker-safe: importing engine pulls browser platform/dialog code.
const NSB_HS_SAMPLE = 'NSB High School Sample'
const sourceGroup = (src: string) => (/^HS Set(?:\s|$)/i.test(src.trim()) ? NSB_HS_SAMPLE : src)
export const sourceMatches = (src: string, selected: string) =>
  selected === NSB_HS_SAMPLE ? sourceGroup(src) === NSB_HS_SAMPLE : src === selected
/** Question rules for team games. Shared by the client and the Worker so both sanitize and compare them the same way. */
export interface Rules {
  mode: 'both' | 'bank' | 'ai'
  subs: string[]
  srcs: string[]
  ys: string[]
  rounds: string[]
  tps: string[]
  dMin: number
  dMax: number
  sd: Record<string, [number, number]>
  mix: Record<string, number>
  ino: boolean
  pk: string[]
  po: boolean
  to: boolean
} // po: only toss-ups that come with a bonus; ino: play the queued packets (pk, in that order) one after another, each in its own question order; sd: a difficulty range for one subject (replaces dMin/dMax there); mix: relative share of each subject (0-100)
export const DEFAULT_RULES: Rules = {
  mode: 'bank',
  subs: [],
  srcs: [],
  ys: [],
  rounds: [],
  tps: [],
  dMin: 1,
  dMax: 10,
  sd: {},
  mix: {},
  ino: false,
  pk: [],
  po: false,
  to: false,
}
export const MODES: [Rules['mode'], string][] = [
  ['both', 'AI + uploaded packets'],
  ['bank', 'Uploaded packets only'],
  ['ai', 'AI only'],
]
const KNOWN = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
const strs = (v: any): string[] =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .map((x: any) =>
              String(x ?? '')
                .trim()
                .slice(0, 40)
            )
            .filter(Boolean)
        ),
      ]
        .sort()
        .slice(0, 30)
    : []
/** Subtopic keys look like "biology:Genetics" (the subject keeps same-named subtopics of different subjects apart). */
const tpKeys = (v: any): string[] =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .map((x: any) =>
              String(x ?? '')
                .trim()
                .slice(0, 64)
            )
            .filter(x => KNOWN.includes(x.split(':')[0]) && x.length > x.indexOf(':') + 1 && x.includes(':'))
        ),
      ]
        .sort()
        .slice(0, 300)
    : []
const TK = new WeakMap<object, string>()
/** The subtopic a question belongs to: its topic when that is a short name, else the first few meaningful words (cached per question: this runs over thousands of questions). */
export function tpKey(q: { sub: string; topic?: string }): string {
  let k = TK.get(q)
  if (k === undefined) {
    const t = String(q.topic ?? '').trim()
    k = q.sub + ':' + (longTopic(t) ? shortTopic(t) : t || 'General')
    TK.set(q, k)
  }
  return k
}
/** Relative share of each subject in `subs`. With no mix every subject counts the same. When some subjects have a percentage and others are left blank, the blank ones split what is left of 100% equally (nothing, if the percentages already add up to 100 or more). */
export function subWeights(r: Rules, subs: string[]): number[] {
  const mix = r.mix || {},
    set = subs.filter(s => mix[s] !== undefined),
    used = set.reduce((a, s) => a + Math.max(0, mix[s]), 0),
    blank = subs.length - set.length
  if (!set.length) return subs.map(() => 1)
  const rest = blank ? Math.max(0, 100 - used) / blank : 0,
    w = subs.map(s => (mix[s] !== undefined ? Math.max(0, mix[s]) : rest))
  return w.some(x => x > 0) ? w : subs.map(() => 1)
}
/** The subjects that can come up: the chosen ones (all of them if none were chosen), never more. Subjects at 0% never come up. Subtopics narrow the subjects further, but never add one that was not chosen. Packets played in order bring whatever subjects those packets hold. */
export function ruleSubs(r: Rules): string[] {
  if (r.ino && r.pk.length) return KNOWN
  const base0 = r.subs.length ? r.subs : KNOWN,
    w = subWeights(r, base0),
    pos = base0.filter((_, i) => w[i] > 0),
    base = pos.length ? pos : base0
  if (!r.tps.length) return base
  const from = new Set(r.tps.map(k => k.split(':')[0])),
    out = base.filter(s => from.has(s))
  return out.length ? out : base
}
const num = (v: any, d: number) => Math.min(10, Math.max(1, Math.round((+v || d) * 2) / 2)) // difficulty ranges move in steps of 0.5
const cleanSd = (v: any): Record<string, [number, number]> => {
  const out: Record<string, [number, number]> = {}
  if (v && typeof v === 'object')
    for (const k of KNOWN) {
      const x = v[k]
      if (Array.isArray(x) && x.length === 2) {
        const a = num(x[0], 1),
          b = num(x[1], 10)
        out[k] = [Math.min(a, b), Math.max(a, b)]
      }
    }
  return out
}
const cleanMix = (v: any): Record<string, number> => {
  const out: Record<string, number> = {}
  if (v && typeof v === 'object')
    for (const k of KNOWN)
      if (v[k] !== undefined && v[k] !== null && v[k] !== '' && Number.isFinite(+v[k]))
        out[k] = Math.min(100, Math.max(0, Math.round(+v[k])))
  return out
}
/** The difficulty range for a subject: its own range if one was set, else the general one. */
export const dRange = (R: Rules, sub: string): [number, number] => R.sd?.[sub] || [R.dMin, R.dMax]
/** Picks the subject of the next toss-up at random, weighted by the mix (equal weights when none was set). */
export function weightedSub(R: Rules, subs: string[]): string {
  const w = subWeights(R, subs),
    t = w.reduce((a, b) => a + b, 0)
  if (!(t > 0)) return subs[Math.floor(Math.random() * subs.length)]
  let x = Math.random() * t
  for (let i = 0; i < subs.length; i++) {
    x -= w[i]
    if (x < 0) return subs[i]
  }
  return subs[subs.length - 1]
}
/** Always returns a valid, canonical (sorted) Rules object, whatever it is given. */
export function cleanRules(r: any): Rules {
  const o = r || {},
    a = num(o.dMin, 1),
    b = num(o.dMax, 10)
  return {
    mode: o.mode === 'bank' || o.mode === 'ai' ? o.mode : 'both',
    subs: strs(o.subs).filter(s => KNOWN.includes(s)),
    srcs: strs(o.srcs),
    ys: strs(o.ys),
    rounds: strs(o.rounds),
    tps: tpKeys(o.tps).filter(
      k => !strs(o.subs).filter(x => KNOWN.includes(x)).length || strs(o.subs).includes(k.split(':')[0])
    ),
    dMin: Math.min(a, b),
    dMax: Math.max(a, b),
    po: o.po === true,
    to: o.to === true,
    sd: cleanSd(o.sd),
    mix: cleanMix(o.mix),
    ino: o.ino === true,
    pk: Array.isArray(o.pk)
      ? ([...new Set(o.pk.map((x: any) => String(x ?? '').slice(0, 120)).filter(Boolean))].slice(0, 80) as string[])
      : [],
  }
}
export const sameRules = (a: any, b: any) => JSON.stringify(cleanRules(a)) === JSON.stringify(cleanRules(b))
/** True when the captains asked for specific packets, so the AI should only be a last resort. */
export const picksPackets = (r: Rules) =>
  !!((r.ino && r.pk.length) || r.srcs.length || r.ys.length || r.rounds.length || r.tps.length)
export const ysOf = (m: { year?: string; set?: string }) => [m.year, m.set].filter(Boolean).join(' ') || 'Unknown'
export function rulesText(r0: any): string {
  const r = cleanRules(r0),
    any = (a: string[], all: string) => (a.length ? a.join(', ') : all)
  if (r.ino && r.pk.length)
    return (
      'Packets in order: ' +
      r.pk.length +
      (r.pk.length === 1 ? ' packet' : ' packets') +
      ' (names hidden)' +
      (r.po ? ' · toss-up + bonus pairs only' : '') +
      (r.to ? ' · toss-ups only, no bonuses' : '')
    )
  return [
    MODES.find(m => m[0] === r.mode)![1],
    ...(r.po ? ['toss-up + bonus pairs only'] : []),
    ...(r.to ? ['toss-ups only, no bonuses'] : []),
    any(r.subs.map(subName), 'all subjects'),
    'source: ' + any(r.srcs, 'any'),
    'year/set: ' + any(r.ys, 'any'),
    'round: ' + any(r.rounds, 'any'),
    ...(Object.keys(r.sd).length
      ? [
          'own difficulty ranges: ' +
            Object.entries(r.sd)
              .map(([k, v]) => subName(k) + ' ' + v[0] + '–' + v[1])
              .join(', '),
        ]
      : []),
    ...(Object.keys(r.mix).length
      ? [
          'mix: ' +
            Object.entries(r.mix)
              .map(([k, v]) => subName(k) + ' ' + v + '%')
              .join(', '),
        ]
      : []),
    ...(r.tps.length
      ? [
          'subtopics: ' +
            (r.tps.length <= 4 ? r.tps.map(k => k.slice(k.indexOf(':') + 1)).join(', ') : r.tps.length + ' selected'),
        ]
      : []),
    `difficulty ${r.dMin}–${r.dMax}`,
  ].join(' · ')
}

/** First question in the bank that fits the rules, trying subjects in `order`. With specific packets chosen it plays them in packet order; otherwise it picks at random.
 *  `rep` (a replacement request) ignores the difficulty range and instead wants the same difficulty ±1.5, a different question, and a bonus if a bonus is being replaced. */
/** How many unused bank questions still fit the filters (all the chosen subjects together). */
export function remainingInBank(
  R: Rules,
  bank: Question[],
  subs: string[],
  used: Set<string>,
  meta: (q: Question) => { src: string; year?: string; set?: string; rnd?: string }
): number {
  if (R.ino && R.pk.length)
    return bank.filter(q => R.pk.includes(q.pk || '') && !used.has(q.tu) && (!R.po || !!q.bn)).length
  let n = 0
  for (const sub of subs) {
    for (const q of bank) {
      if (q.sub !== sub || used.has(q.tu)) continue
      if (R.tps.length && !R.tps.includes(tpKey(q))) continue
      if (R.po && !q.bn) continue
      if (!(rg => (q.dr ? q.d >= rg[0] && q.d <= rg[1] : rg[0] <= 1 && rg[1] >= 10))(dRange(R, sub))) continue
      if (
        (R.srcs.length || R.ys.length || R.rounds.length) &&
        !(m =>
          (!R.srcs.length || R.srcs.some(x => sourceMatches(m.src, x))) &&
          (!R.ys.length || R.ys.includes(ysOf(m))) &&
          (!R.rounds.length || R.rounds.includes(m.rnd || '')))(meta(q))
      )
        continue
      n++
    }
  }
  return n
}
/** What is left in the queued packets (toss-ups not yet drawn), for win probability and projected score: how many,
 *  their average difficulty, and the share that come with a bonus. Null unless packets are being played in order. */
export function packetRest(
  R: Rules,
  bank: Question[],
  used: Set<string>
): { left: number; d: number; bq: number } | null {
  if (!R.ino || !R.pk.length) return null
  const rest = bank.filter(q => q.pk && R.pk.includes(q.pk) && !used.has(q.tu) && (!R.po || !!q.bn)),
    rated = rest.filter(q => q.dr)
  return {
    left: rest.length,
    d: rated.length ? rated.reduce((a, q) => a + q.d, 0) / rated.length : 0,
    bq: rest.length ? rest.filter(q => q.bn).length / rest.length : 1,
  }
}
export function selectFromBank(
  R: Rules,
  bank: Question[],
  order: string[],
  used: Set<string>,
  meta: (q: Question) => { src: string; year?: string; set?: string; rnd?: string },
  rep?: { kind: string; d: number; tu: string }
): Question | undefined {
  // a replacement keeps the subject and stays as close to the original difficulty as it can: first within 1, then 2, then 3
  if (rep && (rep as any).tol === undefined) {
    for (const tol of [1, 2, 3]) {
      const h = selectFromBank(R, bank, order, used, meta, { ...rep, tol } as any)
      if (h) return h
    }
    return undefined
  }
  if (R.ino && R.pk.length && !rep) {
    for (const k of R.pk) {
      const c = bank
        .filter(q => q.pk === k && !used.has(q.tu) && (!R.po || !!q.bn))
        .sort((a, b) => (a.ord || 0) - (b.ord || 0))
      if (c.length) return c[0]
    }
    return undefined
  } // the queued packets, one after another, each in its own order
  for (const sub of order) {
    const c = bank.filter(
      q =>
        q.sub === sub &&
        !used.has(q.tu) &&
        (!R.po || !!q.bn) &&
        (!R.tps.length || R.tps.includes(tpKey(q))) &&
        (rep
          ? q.tu !== rep.tu && !!q.dr && Math.abs(q.d - rep.d) <= (rep as any).tol && (rep.kind === 'tu' || !!q.bn)
          : (rg => (q.dr ? q.d >= rg[0] && q.d <= rg[1] : rg[0] <= 1 && rg[1] >= 10))(dRange(R, sub))) &&
        (!(R.srcs.length || R.ys.length || R.rounds.length) ||
          (m =>
            (!R.srcs.length || R.srcs.some(s => sourceMatches(m.src, s))) &&
            (!R.ys.length || R.ys.includes(ysOf(m))) &&
            (!R.rounds.length || R.rounds.includes(m.rnd || '')))(meta(q)))
    )
    if (!c.length) continue
    if (rep) return c.sort((a, b) => Math.abs(a.d - rep.d) - Math.abs(b.d - rep.d))[0]
    return c[Math.floor(Math.random() * c.length)] // always random within the filters, so games don't start with the same questions
  }
}

/** Game timing that the two captains agree on (all in seconds). Shared by the client and the Worker. */
export interface Timing {
  gap: number
  bgap: number
  bonus: number
  win: number
  brk: number
}
export const DEFAULT_TIMING: Timing = { gap: 10, bgap: 5, bonus: 20, win: 5, brk: 120 }
/** [key, label, min, max, step, help] for the timing editor. */
export const TIMING_FIELDS: [keyof Timing, string, number, number, number, string][] = [
  [
    'gap',
    'Between questions',
    3,
    30,
    1,
    'Pause after a question ends (answer shown, challenges allowed) before the next toss-up.',
  ],
  ['bgap', 'Toss-up → bonus', 2, 15, 1, 'Pause between a correct toss-up and its bonus.'],
  ['bonus', 'Bonus answer time', 5, 60, 5, 'Time the captain has to answer after the bonus has been read.'],
  ['win', 'Buzz window', 3, 15, 1, 'Time to buzz after the toss-up has been read completely.'],
  ['brk', 'Break between periods', 30, 600, 30, 'Length of the break between halves / thirds / quarters.'],
]
export function cleanTiming(t: any): Timing {
  const o = t || {},
    out: any = {}
  for (const [k, , a, b] of TIMING_FIELDS) out[k] = Math.min(b, Math.max(a, Math.round(+o[k] || DEFAULT_TIMING[k])))
  return out as Timing
}
export const sameTiming = (a: any, b: any) => JSON.stringify(cleanTiming(a)) === JSON.stringify(cleanTiming(b))
export const timingText = (t0: any) => {
  const t = cleanTiming(t0)
  return `between questions ${t.gap}s · toss-up → bonus ${t.bgap}s · bonus ${t.bonus}s · buzz window ${t.win}s · break ${t.brk >= 60 && t.brk % 60 === 0 ? t.brk / 60 + ' min' : t.brk + 's'}`
}
/** Names for the periods of a game: 2 = halves, 3 = thirds, 4 = quarters, … */
export const periodName = (np: number, plural = false) =>
  np === 2
    ? plural
      ? 'halves'
      : 'half'
    : np === 3
      ? plural
        ? 'thirds'
        : 'third'
      : np === 4
        ? plural
          ? 'quarters'
          : 'quarter'
        : plural
          ? 'periods'
          : 'period'
export const periodLabel = (np: number, i: number) =>
  i > np
    ? `OT${i - np}`
    : np === 2
      ? i === 1
        ? 'First half'
        : 'Second half'
      : np === 3
        ? ['First', 'Second', 'Third'][i - 1] + ' third'
        : np === 4
          ? ['First', 'Second', 'Third', 'Fourth'][i - 1] + ' quarter'
          : `Period ${i}`
export const PERIOD_OPTS: [number, string][] = [
  [2, 'Halves (2)'],
  [3, 'Thirds (3)'],
  [4, 'Quarters (4)'],
  [5, 'Fifths (5)'],
  [6, 'Sixths (6)'],
]
/** Below this much time left in a period the clock no longer runs between questions. */
export const GAP_STOP_MS = 120000
/** Length of each overtime period, played while the score is tied. */
export const OT_MS = 120000

/** Periods in which the clock stops after each question once less than 2:00 remains: every period in halves or thirds, the last period of each half otherwise (quarters 2 and 4, fifths 3 and 5, sixths 3 and 6). Everywhere else the clock never stops between questions. */
export const stopPeriods = (np: number): number[] =>
  np <= 3
    ? Array.from({ length: np }, (_, i) => i + 1)
    : np === 4
      ? [2, 4]
      : np === 5
        ? [3, 5]
        : np === 6
          ? [3, 6]
          : [np]
export const gapStops = (np: number, period: number) => stopPeriods(np).includes(period)
export const clockRuleText = (np: number) => {
  const n = periodName(np),
    pl = periodName(np, true),
    sp = stopPeriods(np)
  const ot =
    ' A tie after the last ' +
    n +
    ' goes to 2:00 overtime periods (OT1, OT2, …) until someone leads; the clock stops after every overtime question.'
  return (
    (np <= 3
      ? `The clock keeps running between questions. Once less than 2:00 remains in a ${n}, it stops after each question.`
      : `The clock keeps running between questions all game, except in ${pl} ${sp.join(' and ')} (the end of each half), where it stops after each question once less than 2:00 remains.`) +
    ot
  )
}

/** A bot's rating in one subject: its own if it has subject ratings, else its overall level. */
export const botLvl = (b: { level: number; sr?: Record<string, number> }, sub: string): number => b.sr?.[sub] ?? b.level
const SIX = ['math', 'biology', 'chemistry', 'physics', 'energy', 'earth-space']
const overallOf = (v: number[]) => Math.cbrt(v.reduce((a, x) => a + Math.max(0, x) ** 3, 0) / v.length) // the same formula as a player's overall rating (equal confidence in every subject)
/** Picks six subject ratings at random that add up to the chosen overall rating. Every rating is between overall-4 and overall+2; each main subject (up to two) is at least 1.5 above every other subject (the gap shrinks only when the overall rating makes it impossible). Players never see these. */
export function botRatings(overall: number, mains: string[]): Record<string, number> {
  const mn = SIX.filter(x => mains.includes(x)).slice(0, 2),
    lo = Math.max(0, overall - 4),
    hi = Math.min(10, overall + 2),
    clampv = (x: number) => Math.min(hi, Math.max(lo, x))
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
  for (const gap of mn.length ? [1.5, 1.2, 0.9, 0.6, 0.3, 0] : [0])
    for (let t = 0; t < 300; t++) {
      const raw = SIX.map(k =>
        mn.includes(k) ? overall + gap + 0.4 + Math.random() * 1.2 : overall - (mn.length ? 0.8 : 0) + gauss() * 1.3
      )
      let a = -6,
        b = 6 // find the shift that lands the overall rating exactly on target
      for (let i = 0; i < 40; i++) {
        const m = (a + b) / 2
        if (overallOf(raw.map(x => clampv(x + m))) < overall) a = m
        else b = m
      }
      const v = raw.map(x => +clampv(x + (a + b) / 2).toFixed(2))
      if (Math.abs(overallOf(v) - overall) > 0.06) continue
      const mv = SIX.map((k, i) => (mn.includes(k) ? v[i] : null)).filter((x): x is number => x !== null),
        ov = SIX.map((k, i) => (mn.includes(k) ? null : v[i])).filter((x): x is number => x !== null)
      if (mv.length && Math.min(...mv) < Math.max(...ov) + gap - 1e-9) continue
      return Object.fromEntries(SIX.map((k, i) => [k, v[i]]))
    }
  return Object.fromEntries(SIX.map(k => [k, overall]))
}
