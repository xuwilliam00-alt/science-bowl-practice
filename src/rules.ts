import { subName, type Question } from './types'
// Keep this module Worker-safe: importing engine pulls browser platform/dialog code.
const NSB_HS_SAMPLE = 'NSB High School Sample'
const sourceGroup = (src: string) => /^HS Set(?:\s|$)/i.test(src.trim()) ? NSB_HS_SAMPLE : src
const sourceMatches = (src: string, selected: string) => selected === NSB_HS_SAMPLE ? sourceGroup(src) === NSB_HS_SAMPLE : src === selected
/** Question rules for team games. Shared by the client and the Worker so both sanitize and compare them the same way. */
export interface Rules { mode: 'both' | 'bank' | 'ai'; subs: string[]; srcs: string[]; ys: string[]; rounds: string[]; dMin: number; dMax: number }
export const DEFAULT_RULES: Rules = { mode: 'both', subs: [], srcs: [], ys: [], rounds: [], dMin: 1, dMax: 10 }
export const MODES: [Rules['mode'], string][] = [['both', 'AI + uploaded packets'], ['bank', 'Uploaded packets only'], ['ai', 'AI only']]
const KNOWN = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
const strs = (v: any): string[] => Array.isArray(v) ? [...new Set(v.map((x: any) => String(x ?? '').trim().slice(0, 40)).filter(Boolean))].sort().slice(0, 30) : []
const num = (v: any, d: number) => Math.min(10, Math.max(1, Math.round(+v || d)))
/** Always returns a valid, canonical (sorted) Rules object, whatever it is given. */
export function cleanRules(r: any): Rules {
  const o = r || {}, a = num(o.dMin, 1), b = num(o.dMax, 10)
  return { mode: o.mode === 'bank' || o.mode === 'ai' ? o.mode : 'both', subs: strs(o.subs).filter(s => KNOWN.includes(s)), srcs: strs(o.srcs), ys: strs(o.ys), rounds: strs(o.rounds), dMin: Math.min(a, b), dMax: Math.max(a, b) }
}
export const sameRules = (a: any, b: any) => JSON.stringify(cleanRules(a)) === JSON.stringify(cleanRules(b))
/** True when the captains asked for specific packets, so the AI should only be a last resort. */
export const picksPackets = (r: Rules) => !!(r.srcs.length || r.ys.length || r.rounds.length)
export const ysOf = (m: { year?: string; set?: string }) => [m.year, m.set].filter(Boolean).join(' ') || 'Unknown'
export function rulesText(r0: any): string {
  const r = cleanRules(r0), any = (a: string[], all: string) => a.length ? a.join(', ') : all
  return [MODES.find(m => m[0] === r.mode)![1], any(r.subs.map(subName), 'host’s subjects'), 'source: ' + any(r.srcs, 'any'), 'year/set: ' + any(r.ys, 'any'), 'round: ' + any(r.rounds, 'any'), `difficulty ${r.dMin}–${r.dMax}`].join(' · ')
}

/** First question in the bank that fits the rules, trying subjects in `order`. With specific packets chosen it plays them in packet order; otherwise it picks at random.
 *  `rep` (a replacement request) ignores the difficulty range and instead wants the same difficulty ±1.5, a different question, and a bonus if a bonus is being replaced. */
export function selectFromBank(R: Rules, bank: Question[], order: string[], used: Set<string>, meta: (q: Question) => { src: string; year?: string; set?: string; rnd?: string }, rep?: { kind: string; d: number; tu: string }): Question | undefined {
  for (const sub of order) {
    const c = bank.filter(q => { const m = meta(q); return q.sub === sub && !used.has(q.tu)
      && (rep ? q.tu !== rep.tu && !!q.dr && Math.abs(q.d - rep.d) <= 1.5 && (rep.kind === 'tu' || !!q.bn) : q.dr ? q.d >= R.dMin && q.d <= R.dMax : R.dMin <= 1 && R.dMax >= 10)
      && (!R.srcs.length || R.srcs.some(s => sourceMatches(m.src, s))) && (!R.ys.length || R.ys.includes(ysOf(m))) && (!R.rounds.length || R.rounds.includes(m.rnd || '')) })
    if (!c.length) continue
    if (rep) return c.sort((a, b) => Math.abs(a.d - rep.d) - Math.abs(b.d - rep.d))[0]
    return picksPackets(R) ? c.sort((a, b) => (a.pk || '').localeCompare(b.pk || '') || (a.ord || 0) - (b.ord || 0))[0] : c[Math.floor(Math.random() * c.length)]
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
