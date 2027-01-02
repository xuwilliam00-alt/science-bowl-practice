import { RUBRIC } from './engine'
import { aiJson, isRateLimit, store } from './platform'
import { hasPlainDigits, prefixCount, qkey } from './read'
import type { Question } from './types'

export interface RJob {
  running: boolean
  total: number
  done: number
  rated: number
  failed: number
  pauseUntil: number
  msg: string
}
export type RMode = 'unrated' | 'all' | 'eb' | 'chem' | 'topic' | 'bonus'
/** A toss-up + bonus pair that has no rating of its own for the bonus (older banks only stored one number). */
export const bonusTodo = (q: Question) => !!q.bn && !(typeof q.bd === 'number' && Number.isFinite(q.bd))
let S: RJob = { running: false, total: 0, done: 0, rated: 0, failed: 0, pauseUntil: 0, msg: '' }
const L = new Set<() => void>()
let stopped = false,
  pausedUntil = 0
const set = (p: Partial<RJob>) => {
  S = { ...S, ...p }
  L.forEach(f => f())
}
export const rjGet = () => S
export const rjSub = (f: () => void) => {
  L.add(f)
  return () => {
    L.delete(f)
  }
}
export const stopRerate = () => {
  stopped = true
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const BATCH = 20,
  PAR = 3

const brief = (q: Question, i: number) => ({
  i,
  subject: q.sub,
  topic: q.topic,
  question: q.tu.slice(0, 700),
  ...(q.bn ? { bonus: q.bn.slice(0, 500), bonusAnswer: q.bc ? `${q.ba}) ${q.bc[q.ba || ''] ?? ''}` : q.ba } : {}),
  answer: q.choices ? `${q.ans}) ${q.choices[q.ans]}` : q.ans,
  ...(q.choices ? { choices: Object.values(q.choices).join(' | ').slice(0, 300) } : {}),
})
type Out = { d?: number; bd?: number; eb?: string; m?: boolean }
const textOf = (q: Question) => [q.tu, q.bn, ...Object.values(q.choices || {}), ...Object.values(q.bc || {})]
/** Chemistry questions where a letter is still glued to a digit (H2SO4, Ca2+, x2): the AI has not yet decided subscript or exponent. */
export const chemTodo = (q: Question) =>
  q.sub === 'chemistry' && !store.fixed()[qkey(q)] && textOf(q).some(hasPlainDigits)
const core = (s: string) => s.replace(/\\[a-zA-Z]+/g, '').replace(/[$^_{}\\\s]/g, '')
/** The AI may only add LaTeX: if the letters, digits and symbols differ from the original it reworded the question, and the change is thrown away. */
const same = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && core(a) === core(b)

async function fixBatch(b: Question[]): Promise<Record<string, any>> {
  const items = b.map((q, i) => ({
    i,
    tu: q.tu,
    ...(q.eb ? { eb: q.eb } : {}),
    ...(q.choices ? { choices: q.choices } : {}),
    ...(q.bn ? { bn: q.bn } : {}),
    ...(q.bc ? { bc: q.bc } : {}),
  }))
  const prompt = `These Science Bowl CHEMISTRY questions were copied from PDFs, which lost subscripts and superscripts, so formulas appear as H2SO4, Ca2+, 6.02x1023, x2 or 10-3. Rewrite only the text that needs it as LaTeX inside $...$. Decide from the chemistry context whether each digit is a subscript (H2O: $\\ce{H2O}$), an ion charge (Ca2+: $\\ce{Ca^2+}$), or an exponent (a squared term or 10-3: $10^{-3}$, $k[\\ce{A}]^{2}$). Do not change, add, reorder or remove any word, number or punctuation, and leave anything already inside $...$ alone. "eb" is the opening words of "tu": rewrite it the same way so it is still the start of "tu". Because the reply is JSON, double every backslash. Items: ${JSON.stringify(items)}. Return ONLY a JSON array with one object per item: {"i":index and the same fields it was given, rewritten}.`
  let tries = 0,
    limited = 0
  for (;;) {
    while (Date.now() < pausedUntil) await sleep(500)
    try {
      const a = await aiJson<any[]>(prompt),
        out: Record<string, any> = {}
      for (const x of Array.isArray(a) ? a : []) {
        const q = b[+x?.i]
        if (!q) continue
        const o: any = {}
        let bad = !same(x.tu, q.tu)
        if (!bad) {
          o.tu = x.tu
          if (q.eb && same(x.eb, q.eb) && prefixCount(x.tu, x.eb) > 0) o.eb = x.eb
          if (q.bn) {
            if (same(x.bn, q.bn)) o.bn = x.bn
            else bad = true
          }
          for (const f of ['choices', 'bc'] as const)
            if (q[f]) {
              const n = x[f],
                old = q[f]!
              if (n && typeof n === 'object' && Object.keys(old).every(k => same(n[k], old[k])))
                o[f] = Object.fromEntries(Object.keys(old).map(k => [k, n[k]]))
              else bad = true
            }
        }
        if (!bad) out[qkey(q)] = o
      }
      if (!Object.keys(out).length) throw new Error('no usable rewrites in the reply')
      return out
    } catch (e: any) {
      if (isRateLimit(e)) {
        if (++limited > 5) throw e
        if (Date.now() >= pausedUntil) {
          pausedUntil = Date.now() + 60_000
          set({ pauseUntil: pausedUntil })
          setTimeout(() => set({ pauseUntil: 0 }), 60_500)
        }
        continue
      }
      if (++tries > 2) throw e
      await sleep(2000 * 3 ** (tries - 1))
    }
  }
}

/** Questions whose stored subtopic is a long sentence (5+ words) and has not been renamed yet. */
export const topicTodo = (q: Question) => !!(q as any).topic0 || !!(q.bn && !q.bt)
/** The AI gives each question a short subtopic name (1-3 words, like "Linear algebra"). */
async function topicBatch(b: Question[]): Promise<Record<string, { t?: string; bt?: string }>> {
  const items = b.map((q, i) => ({
    i,
    subject: q.sub,
    question: q.tu.slice(0, 350),
    answer: q.choices ? q.choices[q.ans] : q.ans,
    ...(q.bn ? { bonus: q.bn.slice(0, 300) } : {}),
  }))
  const prompt = `Give each Science Bowl question a short SUBTOPIC name of 1 to 3 words (never more than 4) that names the specific area of ${'the subject'} it tests, like \"Linear algebra\", \"Cellular respiration\", \"Kinematics\", \"Plate tectonics\", \"Acid-base chemistry\". Do not copy the question text. Questions that have a "bonus" also get a separate \"bonusTopic\" for the bonus (it may differ from the toss-up's). Return ONLY JSON: [{\"i\":0,\"topic\":\"...\",\"bonusTopic\":\"...\"}, ...] for these questions: ${JSON.stringify(items)}`
  let tries = 0,
    limited = 0
  for (;;) {
    while (Date.now() < pausedUntil) await sleep(500)
    try {
      const a = await aiJson<any[]>(prompt),
        out: Record<string, { t?: string; bt?: string }> = {}
      for (const x of Array.isArray(a) ? a : []) {
        const q = b[+x?.i],
          t = String(x?.topic ?? '')
            .replace(/[$\\{}]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
        const ok = (s: string) => !!s && s.length <= 32 && s.split(' ').length <= 4,
          cap = (s: string) => s[0].toUpperCase() + s.slice(1),
          bt = String(x?.bonusTopic ?? '')
            .replace(/[$\\{}]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
        if (q) {
          const o: { t?: string; bt?: string } = {}
          if ((q as any).topic0 && ok(t)) o.t = cap(t)
          if (q.bn && !q.bt && ok(bt)) o.bt = cap(bt)
          if (o.t || o.bt) out[qkey(q)] = o
        }
      }
      if (!Object.keys(out).length) throw new Error('no usable subtopics in the reply')
      return out
    } catch (e: any) {
      if (isRateLimit(e)) {
        if (++limited > 5) throw e
        if (Date.now() >= pausedUntil) {
          pausedUntil = Date.now() + 60_000
          set({ pauseUntil: pausedUntil })
          setTimeout(() => set({ pauseUntil: 0 }), 60_500)
        }
        continue
      }
      if (++tries > 2) throw e
      await sleep(2000 * 3 ** (tries - 1))
    }
  }
}

async function rateBatch(b: Question[]): Promise<Record<string, Out>> {
  const prompt = `You are rating Science Bowl toss-up questions using ONLY the current calibrated scale below. ${RUBRIC}. The score bands and example anchors in this rubric are authoritative: do not use any older scale, and do not assume an average Regionals question sits at any particular number other than what the bands say (standard Regents-level questions are 4.0-4.9; median NSB Nationals is 6.0-6.9). Rate the actual knowledge and reasoning required to answer correctly, not question length, writing style, or how difficult the question sounds. For skill-based subjects, concept level matters even if the calculation is short; for knowledge-based subjects, judge how obscure or specialized the required fact is. Do not anchor on any previous rating. For each question give (1) "d": how hard it is to ANSWER CORRECTLY for competitors, as a number from 1.0 to 10.0 rounded to the nearest tenth (e.g. 3.5, 4.2, 7.8), using all tenths .0-.9 naturally. Store that tenth-value; it is displayed with three decimal places (e.g. 4.200). Never use finer rating distinctions than one tenth. Compare the questions in the batch against each other so the ratings stay consistent. (2) "eb": the exact words of the question text copied from its very beginning, up to and including the first word at which a strong competitor could realistically buzz: after ALL the numbers and information needed to determine the answer have been given (they may buzz before a closing "what is…" or "name this…" phrase), and never earlier unless it is a stock, easy question whose answer is clear from the opening clue. If the question cannot be answered until its choices are heard, give the whole question text. Math and chemistry may contain LaTeX in $...$. (3) "m": true ONLY for a Miscellaneous question: General Science, or one that genuinely fits none of the subjects (it spans several or tests general scientific knowledge). Be conservative: a question that clearly belongs to its subject is never Miscellaneous. Miscellaneous questions get no "d" and no "eb". Questions: ${JSON.stringify(b.map(brief))}. Rate the toss-up ("d") and, for questions that include a "bonus", rate that bonus separately ("bd"): it is read on its own and can be easier or harder than its toss-up. Return ONLY a JSON array of {"i":index,"d":number 1.0-10.0 with one decimal (e.g. 4.3),"bd":bonus difficulty with one decimal (only if there is a bonus),"eb":"exact opening words"} or {"i":index,"m":true}, one entry per question.`
  let tries = 0,
    limited = 0
  for (;;) {
    while (Date.now() < pausedUntil) await sleep(500)
    try {
      const a = await aiJson<any[]>(prompt),
        out: Record<string, Out> = {}
      for (const x of Array.isArray(a) ? a : []) {
        const q = b[+x?.i]
        if (!q) continue
        const d = +x?.d,
          o: Out = {}
        if (x?.m === true) {
          out[qkey(q)] = { m: true }
          continue
        }
        if (Number.isFinite(d)) o.d = Math.round(Math.min(10, Math.max(0, d)) * 10) / 10
        const bdv = +x?.bd
        if (q.bn && Number.isFinite(bdv)) o.bd = Math.round(Math.min(10, Math.max(0, bdv)) * 10) / 10
        if (typeof x?.eb === 'string' && prefixCount(q.tu, x.eb) > 0) o.eb = x.eb // only kept if it really is the start of the question
        if (o.d !== undefined || o.eb || o.bd !== undefined) out[qkey(q)] = o
      }
      if (!Object.keys(out).length) throw new Error('no usable ratings in the reply')
      return out
    } catch (e: any) {
      if (isRateLimit(e)) {
        if (++limited > 5) throw e
        if (Date.now() >= pausedUntil) {
          pausedUntil = Date.now() + 60_000
          set({ pauseUntil: pausedUntil })
          setTimeout(() => set({ pauseUntil: 0 }), 60_500)
        }
        continue
      } // Gemini's limit: wait a minute, then run the same batch again
      if (++tries > 2) throw e
      await sleep(2000 * 3 ** (tries - 1))
    }
  }
}

/** Rates difficulty AND marks the earliest realistic buzz point, 20 questions at a time, saving as it goes. 'unrated' = questions without a rating, 'eb' = questions without a buzz point, 'all' = everything. Safe to stop and restart. */
export async function startRerate(mode: RMode) {
  if (S.running) return
  const todo = store
    .bank()
    .filter(q =>
      mode === 'topic'
        ? topicTodo(q)
        : mode === 'chem'
          ? chemTodo(q)
          : mode === 'bonus'
            ? bonusTodo(q)
            : mode === 'all' || (mode === 'unrated' ? !q.dr : !q.eb)
    )
  if (!todo.length) return void set({ msg: 'Nothing left to do.' })
  stopped = false
  pausedUntil = 0
  const batches: Question[][] = []
  const size = mode === 'chem' ? 8 : mode === 'topic' ? 30 : BATCH
  for (let i = 0; i < todo.length; i += size) batches.push(todo.slice(i, i + size))
  set({ running: true, total: todo.length, done: 0, rated: 0, failed: 0, pauseUntil: 0, msg: '' })
  let next = 0
  const worker = async () => {
    while (!stopped && next < batches.length) {
      const b = batches[next++],
        by = new Map(b.map(q => [qkey(q), q]))
      try {
        if (mode === 'topic') {
          const r = await topicBatch(b)
          store.rate(r as any)
          set({ rated: S.rated + Object.keys(r).length, done: S.done + b.length })
          continue
        }
        if (mode === 'chem') {
          const r = await fixBatch(b)
          store.fix(r)
          set({ rated: S.rated + Object.keys(r).length, done: S.done + b.length })
          continue
        }
        const r = await rateBatch(b),
          save: Record<string, Out> = {}
        for (const [k, v] of Object.entries(r))
          save[k] = v.m
            ? { m: true }
            : {
                ...(v.d !== undefined && mode !== 'bonus' && (mode === 'all' || !by.get(k)?.dr) ? { d: v.d } : {}),
                ...(v.bd !== undefined && (mode === 'all' || mode === 'bonus' || by.get(k)?.bd === undefined)
                  ? { bd: v.bd }
                  : {}),
                ...(v.eb ? { eb: v.eb } : {}),
              }
        store.rate(save)
        set({ rated: S.rated + Object.keys(r).length, done: S.done + b.length })
      } catch {
        set({ failed: S.failed + b.length, done: S.done + b.length })
      }
    }
  }
  await Promise.all(Array.from({ length: PAR }, worker))
  set({
    running: false,
    pauseUntil: 0,
    msg: stopped
      ? `Stopped. ${S.rated.toLocaleString()} done so far; press the button again to continue with the rest.`
      : `Finished: ${S.rated.toLocaleString()} done${S.failed ? `, ${S.failed.toLocaleString()} failed (run it again to retry just those)` : ''}.`,
  })
}
