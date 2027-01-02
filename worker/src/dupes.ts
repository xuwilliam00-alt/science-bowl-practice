import { qkey } from './read'
import { isMisc, type Question } from './types'

/** Finding and merging near-identical questions (Moderator tools > Duplicates). */

/** Lower-case words and numbers only: punctuation, spacing and LaTeX braces never make two questions "different". */
export const words = (s: string): string[] =>
  String(s ?? '')
    .toLowerCase()
    .replace(/\\[a-z]+/g, ' ')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
/** The words a question is compared by. For multiple choice the choices are put in alphabetical order (each kept whole), so a copy with the same choices in another order still matches. */
export const simTokens = (q: Question): string[] => {
  if (!q.choices) return words(q.tu)
  const i = q.tu.search(/(?:^|\s)W\)\s/),
    stem = words(i >= 0 ? q.tu.slice(0, i) : q.tu)
  return [
    ...stem,
    ...Object.values(q.choices)
      .map(c => words(String(c)).join(' '))
      .sort()
      .flatMap(c => ['|', ...c.split(' ')]),
  ]
}
const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
/** Every pair of neighbouring words, hashed. Two questions with the same wording share almost all of them. */
const grams = (w: string[]): Set<number> => {
  const g = new Set<number>()
  if (w.length === 1) g.add(hash(w[0]))
  for (let i = 0; i + 1 < w.length; i++) g.add(hash(w[i] + ' ' + w[i + 1]))
  return g
}
const dice = (a: Set<number>, b: Set<number>) => {
  if (!a.size || !b.size) return 0
  let n = 0
  const [s, l] = a.size < b.size ? [a, b] : [b, a]
  for (const x of s) if (l.has(x)) n++
  return (2 * n) / (a.size + b.size)
}
const nums = (w: string[]) =>
  w
    .filter(x => /\d/.test(x))
    .sort()
    .join(',')

/** The correct answer(s) of a toss-up as normalised strings: for multiple choice the TEXT of the right choice (letters can be reshuffled between copies), for short answer the answer plus its accepted alternatives. */
export const answerSet = (q: Question): string[] => {
  const out = q.choices ? [q.choices[q.ans] ?? q.ans] : [q.ans, ...(q.ax || [])]
  return out.map(x => words(String(x)).join(' ')).filter(Boolean)
}
/** Same answer: equal after normalising, or (short answer only) one answer's words all appear in the other ("30" and "30 feet"). */
export const sameAnswer = (a: Question, b: Question): boolean => {
  const x = answerSet(a),
    y = answerSet(b)
  if (!x.length || !y.length) return false
  if (x.some(s => y.includes(s))) return true
  if (a.choices || b.choices) return false
  return x.some(s =>
    y.some(t => {
      const u = s.split(' '),
        v = t.split(' '),
        [sm, lg] = u.length <= v.length ? [u, v] : [v, u]
      return sm.every(w => lg.includes(w))
    })
  )
}

export interface DupeOpts {
  threshold: number
  sameAnswer: boolean
}
export interface DupeGroup {
  id: string
  members: Question[]
  min: number
  keys: string[]
}
/** Which question to keep by default: rated, not AI-written, has a bonus, longer text. */
export const suggestKeeper = (m: Question[]): number => {
  const score = (q: Question) =>
    (q.dr && !isMisc(q) ? 1000 : 0) +
    (q.ai ? 0 : 500) +
    (q.bn ? 100 : 0) +
    Math.min(99, (q.ex ? 20 : 0) + (q.ax?.length || 0) + Math.floor(q.tu.length / 40))
  return m.reduce((b, q, i) => (score(q) > score(m[b]) ? i : b), 0)
}
export const groupSig = (m: Question[]) => m.map(qkey).sort().join('|')

/** Finds groups of questions whose wording is at least `threshold` (0-1) alike. Only questions of the same subject and kind (multiple choice / short answer, miscellaneous or not) are compared; numbers must match exactly, and so must the answer unless that check is switched off. */
export async function findDupes(
  qs: Question[],
  o: DupeOpts,
  onProgress?: (done: number, total: number) => void
): Promise<DupeGroup[]> {
  const W = qs.map(simTokens),
    G = W.map(grams),
    N = W.map(nums)
  const kind = qs.map(q => q.sub + '|' + (q.choices ? 'mc' : 'sa') + '|' + (isMisc(q) ? 'm' : ''))
  const post = new Map<number, number[]>()
  for (let i = 0; i < qs.length; i++)
    for (const g of G[i]) {
      const a = post.get(g)
      if (a) a.push(i)
      else post.set(g, [i])
    }
  const parent = qs.map((_, i) => i),
    find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])))
  const sim = new Map<number, number>() // lowest pair similarity inside each group, by root, filled after unions
  const pairs: [number, number, number][] = []
  for (let i = 0; i < qs.length; i++) {
    if (i % 400 === 0) {
      onProgress?.(i, qs.length)
      await new Promise(r => setTimeout(r))
    }
    if (W[i].length < 4) continue // too short to say anything about
    const cnt = new Map<number, number>()
    for (const g of G[i]) {
      const a = post.get(g)!
      if (a.length > 400) continue
      for (const j of a) if (j > i) cnt.set(j, (cnt.get(j) || 0) + 1)
    }
    for (const [j, c] of cnt) {
      if (kind[j] !== kind[i] || N[j] !== N[i] || c < 0.4 * Math.min(G[i].size, G[j].size)) continue
      const s = dice(G[i], G[j])
      if (s + 1e-9 < o.threshold) continue
      if (o.sameAnswer && !sameAnswer(qs[i], qs[j])) continue
      pairs.push([i, j, s])
      const a = find(i),
        b = find(j)
      if (a !== b) parent[a] = b
    }
  }
  onProgress?.(qs.length, qs.length)
  for (const [i, , s] of pairs) {
    const r = find(i)
    sim.set(r, Math.min(sim.get(r) ?? 1, s))
  }
  const by = new Map<number, number[]>()
  for (const [i, j] of pairs)
    for (const x of [i, j]) {
      const r = find(x),
        a = by.get(r) || []
      if (!a.includes(x)) a.push(x)
      by.set(r, a)
    }
  const out: DupeGroup[] = []
  for (const [r, ids] of by) {
    const members = ids.sort((a, b) => a - b).map(i => qs[i])
    out.push({ id: groupSig(members), members, min: sim.get(r) ?? o.threshold, keys: members.map(qkey) })
  }
  return out.sort((a, b) => b.min - a.min || b.members.length - a.members.length)
}

/** Percent likeness of two questions' wording (what the group was found with). */
export const likeness = (a: Question, b: Question) => dice(grams(simTokens(a)), grams(simTokens(b)))

export type RateMethod = 'mean' | 'median' | 'hardest' | 'easiest' | 'keeper' | 'custom'
export const METHODS: [RateMethod, string][] = [
  ['mean', 'Average of the ratings'],
  ['median', 'Median of the ratings'],
  ['hardest', 'Hardest rating'],
  ['easiest', 'Easiest rating'],
  ['keeper', 'The kept question’s own rating'],
  ['custom', 'A number I choose'],
]
const r1 = (x: number) => Math.round(Math.min(10, Math.max(0, x)) * 10) / 10 // ratings are stored to one decimal
const pick = (v: number[], m: RateMethod): number => {
  const s = [...v].sort((a, b) => a - b)
  return m === 'median'
    ? s.length % 2
      ? s[(s.length - 1) / 2]
      : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
    : m === 'hardest'
      ? s[s.length - 1]
      : m === 'easiest'
        ? s[0]
        : s.reduce((a, b) => a + b, 0) / s.length
}
const ratedD = (q: Question) => (q.dr && !isMisc(q) && Number.isFinite(Number(q.d)) ? Number(q.d) : null)
/** The rating a merged question gets. Only members that really have a rating count (unrated and AI-written questions are ignored). `d` is null when no member is rated; `bd` is the bonus difficulty (a bonus without its own rating uses its toss-up's). */
export function mergedRating(
  members: Question[],
  keeper: number,
  method: RateMethod,
  custom: number | null
): { d: number | null; bd: number | null } {
  const ds = members.map(ratedD).filter((x): x is number => x !== null)
  let d: number | null = null
  if (method === 'custom') d = custom === null || !Number.isFinite(custom) ? null : r1(custom)
  else if (method === 'keeper') {
    const k = ratedD(members[keeper])
    d = k !== null ? r1(k) : ds.length ? r1(pick(ds, 'mean')) : null
  } else d = ds.length ? r1(pick(ds, method)) : null
  const bs = members
    .filter(q => q.bn && ratedD(q) !== null)
    .map(q => (typeof q.bd === 'number' ? q.bd : (ratedD(q) as number)))
  const kb = members[keeper]
  let bd: number | null = null
  if (kb.bn && bs.length && method !== 'custom')
    bd = method === 'keeper' ? (typeof kb.bd === 'number' ? r1(kb.bd) : null) : r1(pick(bs, method))
  return { d, bd }
}

const uniq = (a: (string | undefined)[]) => {
  const seen = new Set<string>(),
    out: string[] = []
  for (const x of a) {
    const t = (x ?? '').trim(),
      k = words(t).join(' ')
    if (t && !seen.has(k)) {
      seen.add(k)
      out.push(t)
    }
  }
  return out
}
export interface MergeOpts {
  combineAnswers: boolean
  fillBonus: boolean
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/** The text fields the kept question changes: its own text stays; optionally the other copies' accepted / rejected answers are added, and a bonus it lacks is taken from another copy. Returns null when nothing about the kept question changes (then no edit needs saving). */
export function mergedPatch(members: Question[], keeper: number, o: MergeOpts): Record<string, any> | null {
  const k = members[keeper],
    others = members.filter((_, i) => i !== keeper),
    p: Record<string, any> = {}
  const own = words(k.ans).join(' '),
    set = (key: keyof Question, v: unknown) => {
      if (!same(v, k[key]) && !(Array.isArray(v) && !v.length && !(k[key] as unknown[] | undefined)?.length)) p[key] = v
    }
  if (o.combineAnswers && !k.choices) {
    set(
      'ax',
      uniq([
        ...(k.ax || []),
        ...others.flatMap(q => [...(q.ax || []), words(q.ans).join(' ') !== own ? q.ans : undefined]),
      ]).filter(x => words(x).join(' ') !== own)
    )
    set('nx', uniq([...(k.nx || []), ...others.flatMap(q => q.nx || [])]))
  }
  const src = !k.bn && o.fillBonus ? others.find(q => q.bn) : undefined
  if (src) {
    p.bn = src.bn
    if (src.bc) p.bc = src.bc
    if (src.ba !== undefined) p.ba = src.ba
    if (src.bx?.length) p.bx = src.bx
    if (src.bnx?.length) p.bnx = src.bnx
  } else if (k.bn && o.combineAnswers && !k.bc) {
    const bown = words(k.ba || '').join(' ')
    set(
      'bx',
      uniq([
        ...(k.bx || []),
        ...others.flatMap(q =>
          q.bn ? [...(q.bx || []), words(q.ba || '').join(' ') !== bown ? q.ba : undefined] : []
        ),
      ]).filter(x => words(x).join(' ') !== bown)
    )
    set('bnx', uniq([...(k.bnx || []), ...others.flatMap(q => q.bnx || [])]))
  }
  if (!Object.keys(p).length) return null
  const full: Record<string, any> = { tu: k.tu, ans: k.ans, ...p }
  if (k.choices) full.choices = k.choices
  if (full.bn === undefined && k.bn) {
    full.bn = k.bn
    if (k.bc) full.bc = k.bc
    if (k.ba !== undefined) full.ba = k.ba
  }
  return full
}
