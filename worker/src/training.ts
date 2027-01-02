/** Training logic built from your own saved history: spaced review, the daily set, drills and the mistake coach. No AI and no server needed. */
import type { GameRec, Question, QRec, Sub } from './types'

export const DAY = 86400000
/** A missed question comes back after 1 day, then 3, then 10. Three correct reviews in a row retire it; another miss starts over. */
export const STEPS = [1, 3, 10]
export interface ReviewItem {
  tu: string
  sub: Sub
  due: number
  step: number
}

/** `games` = saved history; `added` = questions you put on the list yourself ({question text: time added}). */
export function reviewQueue(games: GameRec[], added: Record<string, number> = {}, now = Date.now()): ReviewItem[] {
  const ev: { tu: string; sub?: Sub; ts: number; ok: boolean; reported?: boolean }[] = []
  for (const g of games)
    for (const r of g.qs) ev.push({ tu: r.tu, sub: r.sub, ts: g.ts, ok: r.ok, reported: r.reported })
  for (const [tu, ts] of Object.entries(added)) ev.push({ tu, ts, ok: false })
  ev.sort((a, b) => a.ts - b.ts)
  const m = new Map<string, ReviewItem>()
  for (const e of ev) {
    const cur = m.get(e.tu)
    if (e.reported) {
      m.delete(e.tu)
      continue
    } // a disputed question is not drilled until a moderator has looked at it
    if (!e.ok) m.set(e.tu, { tu: e.tu, sub: e.sub || cur?.sub || '', step: 0, due: e.ts + STEPS[0] * DAY })
    else if (cur && e.ts >= cur.due) {
      // getting it right before it is due proves little, so it only counts once the gap has passed
      const step = cur.step + 1
      if (step >= STEPS.length) m.delete(e.tu)
      else m.set(e.tu, { ...cur, step, due: e.ts + STEPS[step] * DAY })
    }
  }
  return [...m.values()].filter(x => x.due <= now + 1e12).sort((a, b) => a.due - b.due)
}

export type Mistake = 'early' | 'calculation' | 'spelling' | 'outbuzzed' | 'nobuzz' | 'knowledge'
export const MISTAKES: Record<Mistake, [string, string]> = {
  early: ['Buzzed too early', 'Wait for the clue that rules out the other answers before you buzz.'],
  calculation: ['Calculation', 'Start working as soon as the numbers are read. The math sprint trains this.'],
  spelling: ['Wording or spelling', 'You were close. Say the full standard term.'],
  outbuzzed: ['Outbuzzed', 'You knew too late. The interrupt drill trains earlier, safe buzzes.'],
  nobuzz: ['Did not buzz', 'After a complete read, a guess costs nothing.'],
  knowledge: ['Content gap', 'Put these topics in your next drill.'],
}
/** Edit distance, stopping early once it is clearly large. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 9
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
export const isCalc = (sub: string, tu: string) =>
  /^(math|physics|chemistry)$/.test(sub) &&
  /\d|\$/.test(tu) &&
  /\b(?:what is|find|calculate|compute|solve|evaluate|determine|how (?:many|much|far|long|fast))\b/i.test(tu)
/** Why a toss-up was missed; null when it wasn't. Decided by plain rules from the saved record. */
export function classify(r: QRec): Mistake | null {
  if (r.ok) return null
  if (r.botWon) return 'outbuzzed'
  if (r.noBuzz) return 'nobuzz'
  const given = String(r.given || '')
      .toLowerCase()
      .trim(),
    right = String(r.choices ? r.choices[r.ans] : r.ans)
      .toLowerCase()
      .trim()
  if (given && !r.choices && right.length >= 5 && distance(given, right) <= 2) return 'spelling'
  if (r.neg && (r.rel === undefined || r.rel < 0.5)) return 'early'
  if (isCalc(r.sub, r.tu)) return 'calculation'
  return 'knowledge'
}
export function mistakeMix(qs: QRec[]): { k: Mistake; n: number }[] {
  const m = new Map<Mistake, number>()
  for (const r of qs) {
    const k = classify(r)
    if (k) m.set(k, (m.get(k) || 0) + 1)
  }
  return [...m].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n)
}
/** Up to three concrete things to work on after a match. */
export function threeFixes(qs: QRec[]): { title: string; text: string }[] {
  const out: { title: string; text: string }[] = []
  const negs = qs.filter(q => q.neg)
  if (negs.length)
    out.push({ title: `${negs.length} neg${negs.length > 1 ? 's' : ''} on early buzzes`, text: MISTAKES.early[1] })
  const bon = new Map<string, [number, number]>()
  for (const q of qs)
    if (q.bonus) {
      const v = bon.get(q.sub) || [0, 0]
      v[0] += +q.bonus.ok
      v[1]++
      bon.set(q.sub, v)
    }
  const worst = [...bon]
    .filter(([, [ok, n]]) => n >= 2 && ok / n < 0.5)
    .sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1])[0]
  if (worst)
    out.push({
      title: `${worst[0]} bonuses: ${worst[1][0]} of ${worst[1][1]}`,
      text: 'Talk through the whole bonus before you answer.',
    })
  for (const { k, n } of mistakeMix(qs.filter(q => !q.neg))) {
    if (out.length >= 3) break
    const subs = [...new Set(qs.filter(q => classify(q) === k).map(q => q.sub))]
    out.push({ title: `${MISTAKES[k][0]}: ${n} (${subs.slice(0, 2).join(', ')})`, text: MISTAKES[k][1] })
  }
  return out.slice(0, 3)
}

/** Buzzing figures for one slice of history. Returns null below `min` toss-ups: small samples are noise. */
export function buzzStats(qs: QRec[], min = 20) {
  if (qs.length < min) return null
  const buzzed = qs.filter(q => !q.noBuzz && !q.botWon && !q.idk),
    inter = buzzed.filter(q => (q.wi ?? 0) < (q.nw ?? 0))
  const lags = buzzed.map(q => q.lag).filter((x): x is number => x !== undefined),
    pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null)
  return {
    interruptRate: pct(inter.length, qs.length),
    interruptOk: pct(inter.filter(q => q.ok).length, inter.length),
    negRate: pct(qs.filter(q => q.neg).length, qs.length),
    lag: lags.length ? +(lags.reduce((a, b) => a + b, 0) / lags.length).toFixed(2) : null,
    points: +(qs.reduce((a, q) => a + q.pts, 0) / qs.length).toFixed(2),
  }
}

const shuffle = <T>(a: T[]) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
/** `n` questions near your rating in each subject, taken in turn so the set is mixed. */
export function nearPool(
  bank: Question[],
  subs: Sub[],
  r: Record<string, number>,
  n: number,
  keep: (q: Question) => boolean = () => true,
  skip = new Set<string>()
): Question[] {
  const per = subs.map(s => {
    const all = bank.filter(q => q.sub === s && !skip.has(q.tu) && keep(q)),
      gap = (q: Question) => Math.abs(q.d - (r[s] ?? 5))
    let band = all.filter(q => gap(q) <= 0.6)
    if (band.length < n) band = all.filter(q => gap(q) <= 1.2)
    if (band.length < n) band = all.sort((a, b) => gap(a) - gap(b)).slice(0, n * 3)
    return shuffle(band.slice())
  })
  const out: Question[] = []
  for (let i = 0; out.length < n && per.some(p => p.length > i); i++)
    for (const p of per) if (p[i] && out.length < n) out.push(p[i])
  return out
}
/** Today's set: due reviews first (up to half), then your weakest topics that have enough data, then questions near your level. */
export function dailySet(
  bank: Question[],
  due: ReviewItem[],
  topics: Record<string, { a: number; c: number }>,
  subs: Sub[],
  r: Record<string, number>,
  n = 12
): Question[] {
  const byTu = new Map(bank.map(q => [q.tu, q]))
  const out = due
    .map(d => byTu.get(d.tu))
    .filter((q): q is Question => !!q && subs.includes(q.sub))
    .slice(0, Math.floor(n / 2))
  const used = new Set(out.map(q => q.tu))
  const weak = Object.entries(topics)
    .filter(([k, v]) => v.a >= 4 && v.c < v.a && subs.includes(k.slice(0, k.indexOf(':'))))
    .sort((a, b) => (a[1].c + 1) / (a[1].a + 2) - (b[1].c + 1) / (b[1].a + 2))
    .slice(0, 4)
  for (const [k] of weak) {
    const i = k.indexOf(':'),
      sub = k.slice(0, i),
      name = k.slice(i + 1)
    for (const q of nearPool(bank, [sub], r, Math.min(2, n - out.length), x => x.topic === name, used)) {
      out.push(q)
      used.add(q.tu)
    }
  }
  out.push(...nearPool(bank, subs, r, n - out.length, () => true, used))
  return out
}
/** A drill uses toss-ups only. */
export const tossupsOnly = (qs: Question[]) => qs.map(q => ({ ...q, bn: undefined, ba: undefined, bc: undefined }))
/** Interrupt drill points: the earlier a correct buzz after the earliest safe point, the more; a wrong early buzz costs 2. */
export const interruptPoints = (ok: boolean, interrupted: boolean, rel: number) =>
  !interrupted ? 0 : !ok ? -2 : rel <= 0.25 ? 3 : rel < 0.5 ? 2 : 1
