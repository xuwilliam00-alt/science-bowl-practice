import { subName, type Question } from './types'
import { longTopic, shortTopic } from './read'
// Keep this module Worker-safe: importing engine pulls browser platform/dialog code.
const NSB_HS_SAMPLE = 'NSB High School Sample'
const sourceGroup = (src: string) => /^HS Set(?:\s|$)/i.test(src.trim()) ? NSB_HS_SAMPLE : src
const sourceMatches = (src: string, selected: string) => selected === NSB_HS_SAMPLE ? sourceGroup(src) === NSB_HS_SAMPLE : src === selected
/** Question rules for team games. Shared by the client and the Worker so both sanitize and compare them the same way. */
export interface Rules { mode: 'both' | 'bank' | 'ai'; subs: string[]; srcs: string[]; ys: string[]; rounds: string[]; tps: string[]; dMin: number; dMax: number }
export const DEFAULT_RULES: Rules = { mode: 'both', subs: [], srcs: [], ys: [], rounds: [], tps: [], dMin: 1, dMax: 10 }
export const MODES: [Rules['mode'], string][] = [['both', 'AI + uploaded packets'], ['bank', 'Uploaded packets only'], ['ai', 'AI only']]
const KNOWN = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
const strs = (v: any): string[] => Array.isArray(v) ? [...new Set(v.map((x: any) => String(x ?? '').trim().slice(0, 40)).filter(Boolean))].sort().slice(0, 30) : []
/** Subtopic keys look like "biology:Genetics" (the subject keeps same-named subtopics of different subjects apart). */
const tpKeys = (v: any): string[] => Array.isArray(v) ? [...new Set(v.map((x: any) => String(x ?? '').trim().slice(0, 64)).filter(x => KNOWN.includes(x.split(':')[0]) && x.length > x.indexOf(':') + 1 && x.includes(':')))].sort().slice(0, 300) : []
const TK = new WeakMap<object, string>()
/** The subtopic a question belongs to: its topic when that is a short name, else the first few meaningful words (cached per question: this runs over thousands of questions). */
export function tpKey(q: { sub: string; topic?: string }): string {
  let k = TK.get(q); if (k === undefined) { const t = String(q.topic ?? '').trim(); k = q.sub + ':' + (longTopic(t) ? shortTopic(t) : t || 'General'); TK.set(q, k) } return k
}
/** The subjects that can come up: the chosen ones, or, when subtopics are chosen, only the subjects those subtopics belong to (within the chosen subjects, if any). */
export function ruleSubs(r: Rules): string[] {
  const all = KNOWN, base = r.subs.length ? r.subs : all
  if (!r.tps.length) return base
  const from = new Set(r.tps.map(k => k.split(':')[0])); const out = base.filter(s => from.has(s)); return out.length ? out : [...from]
}
const num = (v: any, d: number) => Math.min(10, Math.max(1, Math.round((+v || d) * 2) / 2)) // difficulty ranges move in steps of 0.5
/** Always returns a valid, canonical (sorted) Rules object, whatever it is given. */
export function cleanRules(r: any): Rules {
  const o = r || {}, a = num(o.dMin, 1), b = num(o.dMax, 10)
  return { mode: o.mode === 'bank' || o.mode === 'ai' ? o.mode : 'both', subs: strs(o.subs).filter(s => KNOWN.includes(s)), srcs: strs(o.srcs), ys: strs(o.ys), rounds: strs(o.rounds), tps: tpKeys(o.tps), dMin: Math.min(a, b), dMax: Math.max(a, b) }
}
export const sameRules = (a: any, b: any) => JSON.stringify(cleanRules(a)) === JSON.stringify(cleanRules(b))
/** True when the captains asked for specific packets, so the AI should only be a last resort. */
export const picksPackets = (r: Rules) => !!(r.srcs.length || r.ys.length || r.rounds.length || r.tps.length)
export const ysOf = (m: { year?: string; set?: string }) => [m.year, m.set].filter(Boolean).join(' ') || 'Unknown'
export function rulesText(r0: any): string {
  const r = cleanRules(r0), any = (a: string[], all: string) => a.length ? a.join(', ') : all
  return [MODES.find(m => m[0] === r.mode)![1], any(r.subs.map(subName), 'all subjects'), 'source: ' + any(r.srcs, 'any'), 'year/set: ' + any(r.ys, 'any'), 'round: ' + any(r.rounds, 'any'), ...(r.tps.length ? ['subtopics: ' + (r.tps.length <= 4 ? r.tps.map(k => k.slice(k.indexOf(':') + 1)).join(', ') : r.tps.length + ' selected')] : []), `difficulty ${r.dMin}–${r.dMax}`].join(' · ')
}

/** First question in the bank that fits the rules, trying subjects in `order`. With specific packets chosen it plays them in packet order; otherwise it picks at random.
 *  `rep` (a replacement request) ignores the difficulty range and instead wants the same difficulty ±1.5, a different question, and a bonus if a bonus is being replaced. */
export function selectFromBank(R: Rules, bank: Question[], order: string[], used: Set<string>, meta: (q: Question) => { src: string; year?: string; set?: string; rnd?: string }, rep?: { kind: string; d: number; tu: string }): Question | undefined {
  for (const sub of order) {
    const c = bank.filter(q => q.sub === sub && !used.has(q.tu)
      && (!R.tps.length || R.tps.includes(tpKey(q)))
      && (rep ? q.tu !== rep.tu && !!q.dr && Math.abs(q.d - rep.d) <= 1.5 && (rep.kind === 'tu' || !!q.bn) : q.dr ? q.d >= R.dMin && q.d <= R.dMax : R.dMin <= 1 && R.dMax >= 10)
      && (!(R.srcs.length || R.ys.length || R.rounds.length) || (m => (!R.srcs.length || R.srcs.some(s => sourceMatches(m.src, s))) && (!R.ys.length || R.ys.includes(ysOf(m))) && (!R.rounds.length || R.rounds.includes(m.rnd || '')))(meta(q))))
    if (!c.length) continue
    if (rep) return c.sort((a, b) => Math.abs(a.d - rep.d) - Math.abs(b.d - rep.d))[0]
    return (R.srcs.length || R.ys.length || R.rounds.length) ? c.sort((a, b) => (a.pk || '').localeCompare(b.pk || '') || (a.ord || 0) - (b.ord || 0))[0] : c[Math.floor(Math.random() * c.length)]
  }
}

/** Game timing that the two captains agree on (all in seconds). Shared by the client and the Worker. */
export interface Timing { gap: number; bgap: number; bonus: number; win: number; brk: number }
export const DEFAULT_TIMING: Timing = { gap: 10, bgap: 5, bonus: 20, win: 5, brk: 120 }
/** [key, label, min, max, step, help] for the timing editor. */
export const TIMING_FIELDS: [keyof Timing, string, number, number, number, string][] = [
  ['gap', 'Between questions', 3, 30, 1, 'Pause after a question ends (answer shown, challenges allowed) before the next toss-up.'],
  ['bgap', 'Toss-up → bonus', 2, 15, 1, 'Pause between a correct toss-up and its bonus.'],
  ['bonus', 'Bonus answer time', 5, 60, 5, 'Time the captain has to answer after the bonus has been read.'],
  ['win', 'Buzz window', 3, 15, 1, 'Time to buzz after the toss-up has been read completely.'],
  ['brk', 'Break between periods', 30, 600, 30, 'Length of the break between halves / thirds / quarters.'],
]
export function cleanTiming(t: any): Timing {
  const o = t || {}, out: any = {}
  for (const [k, , a, b] of TIMING_FIELDS) out[k] = Math.min(b, Math.max(a, Math.round(+o[k] || DEFAULT_TIMING[k])))
  return out as Timing
}
export const sameTiming = (a: any, b: any) => JSON.stringify(cleanTiming(a)) === JSON.stringify(cleanTiming(b))
export const timingText = (t0: any) => { const t = cleanTiming(t0); return `between questions ${t.gap}s · toss-up → bonus ${t.bgap}s · bonus ${t.bonus}s · buzz window ${t.win}s · break ${t.brk >= 60 && t.brk % 60 === 0 ? t.brk / 60 + ' min' : t.brk + 's'}` }
/** Names for the periods of a game: 2 = halves, 3 = thirds, 4 = quarters, … */
export const periodName = (np: number, plural = false) => np === 2 ? (plural ? 'halves' : 'half') : np === 3 ? (plural ? 'thirds' : 'third') : np === 4 ? (plural ? 'quarters' : 'quarter') : (plural ? 'periods' : 'period')
export const periodLabel = (np: number, i: number) => np === 2 ? (i === 1 ? 'First half' : 'Second half') : np === 3 ? ['First', 'Second', 'Third'][i - 1] + ' third' : np === 4 ? ['First', 'Second', 'Third', 'Fourth'][i - 1] + ' quarter' : `Period ${i}`
export const PERIOD_OPTS: [number, string][] = [[2, 'Halves (2)'], [3, 'Thirds (3)'], [4, 'Quarters (4)'], [5, 'Fifths (5)'], [6, 'Sixths (6)']]
/** Below this much time left in a period the clock no longer runs between questions. */
export const GAP_STOP_MS = 120000

/** Periods in which the clock stops after each question once less than 2:00 remains: every period in halves or thirds, the last period of each half otherwise (quarters 2 and 4, fifths 3 and 5, sixths 3 and 6). Everywhere else the clock never stops between questions. */
export const stopPeriods = (np: number): number[] => np <= 3 ? Array.from({ length: np }, (_, i) => i + 1) : np === 4 ? [2, 4] : np === 5 ? [3, 5] : np === 6 ? [3, 6] : [np]
export const gapStops = (np: number, period: number) => stopPeriods(np).includes(period)
export const clockRuleText = (np: number) => {
  const n = periodName(np), pl = periodName(np, true), sp = stopPeriods(np)
  return np <= 3 ? `The clock keeps running between questions. Once less than 2:00 remains in a ${n}, it stops after each question.`
    : `The clock keeps running between questions all game, except in ${pl} ${sp.join(' and ')} (the end of each half), where it stops after each question once less than 2:00 remains.`
}
