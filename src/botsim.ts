import { prefixCount } from './read'
import type { Question } from './types'

const NUMBER_WORDS = new Set('zero two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion half third quarter double triple twice'.split(' '))
/** A word that carries a quantity: a digit, a formula, or a number word. */
const isQuant = (w: string) => /\d/.test(w) || w.includes('$') || w.toLowerCase().split(/[-\s]/).some(p => NUMBER_WORDS.has(p.replace(/[^a-z]/g, '')))
/** The stem points at the choices ("which of the following"), so it cannot be answered until they have been read. */
const NEEDS_CHOICES = /\b(?:of the following|of these|select|choose|which one of|which\s+(?:statement|equation|expression|formula|graph|diagram|compound|molecule|element|option|choice)s?)\b/i

const ALL_STATEMENTS = /identify\s+all\s+(?:of\s+)?the\s+following(?:\s+\w+){0,2}\s+statements?/i
/**
 * The earliest point (as a count of words read) at which a realistic competitor could buzz:
 *  - choice-based questions ("which of the following"): only once the choices have been read,
 *  - questions with numbers: only once the last number or formula has been given (they may buzz before the "what is…" at the end),
 *  - otherwise: after enough of the stem to know what is being described (earlier for easy, stock questions).
 */
export function earliestIndex(q: Pick<Question, 'tu' | 'd' | 'dr' | 'ai' | 'eb' | 'ebi' | 'ans' | 'choices' | 'items'>, words: string[], nq: number): { at: number; needsChoices: boolean } {
  const total = words.length, stem = words.slice(0, nq), rated = !!(q.dr || q.ai), d = rated ? Number(q.d) : 5
  if (typeof (q as any).ebi === 'number' && (q as any).ebi >= 0) { const at = Math.max(0, Math.min(total, Math.round((q as any).ebi))); return { at, needsChoices: at > nq } } // a moderator placed it by hand
  const stemText = stem.join(' ')
  if (ALL_STATEMENTS.test(stemText)) return { at: total, needsChoices: total > nq } // "Identify all of the following three statements": only once everything has been read
  if (total > nq) { // multiple choice: it depends on which choice is the answer. W -> after W is read, X -> after X, Y or Z -> right after Y (always before Z is read)
    const marks: number[] = []; words.forEach((w, i) => { if (i >= nq && /^[WXYZ]\)$/.test(w)) marks.push(i) })
    if (!q.choices) return { at: total, needsChoices: true } // a short answer that lists items (order / identify all): every item is needed
    const idx = ({ W: 1, X: 2, Y: 3, Z: 3 } as Record<string, number>)[String(q.ans || '').toUpperCase()]
    if (idx !== undefined && marks[idx] !== undefined) return { at: marks[idx], needsChoices: true }
    return { at: Math.max(1, (marks[3] ?? total) ), needsChoices: true }
  }
  if (ALL_STATEMENTS.test(stemText)) return { at: nq, needsChoices: false }
  const easy = rated && d <= 2.5, hard = rated && d >= 6
  let last = -1; stem.forEach((w, i) => { if (isQuant(w)) last = i })
  const k = prefixCount(q.tu, q.eb) // the AI's own estimate of the earliest buzz point; never allowed before the last number
  if (k > 0) return { at: Math.min(nq, Math.max(k, last + 1, 1)), needsChoices: false }
  const frac = last >= 0 ? (easy ? .3 : hard ? .8 : .6) : (easy ? .35 : hard ? .85 : .65) // how much of the stem is needed even after the numbers
  const at = Math.max(last + 1, Math.ceil(frac * nq), 1)
  return { at: Math.min(at, nq), needsChoices: false }
}

export interface BotPlan { mode: 'know' | 'gamble' | 'none'; at: number; winT: number; correct: boolean; earliest: number; guess?: string }
/**
 * Decides, once per question, what the bot does.
 *  - Knowledge decides whether it can answer at all (`acc` = chance it knows this question).
 *  - A bot that knows buzzes somewhere between the earliest realistic point and the end of the stem; the stronger it is, the closer to the earliest point.
 *  - A bot that doesn't know usually stays quiet, but weaker bots sometimes gamble late and usually neg.
 */
export function planBot(q: Pick<Question, 'tu' | 'd' | 'dr' | 'ai' | 'eb' | 'ebi' | 'ans' | 'choices' | 'items'>, elo: number, acc: number, words: string[], nq: number): BotPlan {
  const { at: earliest, needsChoices } = earliestIndex(q, words, nq), total = words.length
  const d = q.dr || q.ai ? Number(q.d) : 5, adv = Math.max(-1, Math.min(1, (elo - d) / 3)) // how far the bot's rating is above (+) or below (-) the question: it decides how likely, how early and how boldly the bot buzzes
  const knows = Math.random() < acc, gamble = !knows && Math.random() < Math.max(.02, .06 + .06 * (1 - adv) * (1 - elo / 12))
  if (!knows && !gamble) return { mode: 'none', at: Infinity, winT: Infinity, correct: false, earliest }
  const end = needsChoices ? total : nq
  const u = knows ? Math.pow(Math.random(), 1.5 * Math.exp(1.1 * adv)) : .55 + .45 * Math.random() // 0 = right at the earliest point, 1 = at the end; a bot far above the question buzzes almost at the earliest point, one far below only after most of it has been read
  let at = Math.round(earliest + (end - earliest) * u)
  const waits = knows && Math.random() < Math.min(.6, Math.max(0, .35 * (1 - adv))) // cautious bots sometimes wait until everything has been read
  if (at >= end || waits) return { mode: knows ? 'know' : 'gamble', at: Infinity, winT: .4 + Math.random() * 2.6 * (.7 - .3 * adv), correct: knows || Math.random() < .15, earliest }
  at = Math.max(at, earliest)
  return { mode: knows ? 'know' : 'gamble', at, winT: Infinity, correct: knows || Math.random() < .15, earliest }
}

const STOP = new Set('the a an of and or to in on for with by from at as is are was were be been this that these those which what who whom whose when where why how it its into than then their there here will would can could may might must shall should have has had do does did not no yes if each any all both either neither one two following question answer give name identify describe given called known'.split(' '))
const perturbNumber = (a: string): string | null => {
  const m = /-?\d+(?:\.\d+)?/.exec(a); if (!m) return null; const v = parseFloat(m[0]), opts = [v * 2, v / 2, v + 1, v - 1, v * 10, -v].filter(x => Number.isFinite(x) && x !== v)
  const x = opts[Math.floor(Math.random() * opts.length)], t = Number.isInteger(x) ? String(x) : String(+x.toFixed(2)); return a.replace(m[0], t)
}
/** What a bot says when it is wrong: for multiple choice a wrong letter (with its text); for short answer a near-miss, either the right number changed, or a term from the question itself (students often blurt out a word they just heard). The room later swaps in an AI-written plausible miss when one arrives in time. */
export function botGuess(q: { tu: string; ans: string; ax?: string[]; choices?: Record<string, string> | null }): { k: string; text: string } {
  if (q.choices) { const w = Object.keys(q.choices).filter(x => x !== q.ans); const k = w[Math.floor(Math.random() * w.length)] || 'W'; return { k, text: `${k}) ${q.choices[k] ?? ''}`.trim() } }
  const ans = String(q.ans ?? ''), num = perturbNumber(ans); if (num && Math.random() < .8) return { k: num, text: num }
  const have = new Set([ans, ...(q.ax || [])].join(' ').toLowerCase().split(/[^a-z0-9]+/)), seen = new Set<string>(), terms: string[] = []
  for (const w0 of String(q.tu ?? '').replace(/\$[^$]*\$/g, ' ').split(/\s+/)) { const w = w0.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9-]+$/g, ''), l = w.toLowerCase(); if (w.length >= 5 && !STOP.has(l) && !have.has(l) && !/\d/.test(w) && !seen.has(l)) { seen.add(l); terms.push(w) } }
  const g = terms.length ? terms[Math.floor(Math.random() * terms.length)] : 'I’m not sure'; return { k: g, text: g }
}

// ---- bots that work the actual question: the AI plays each bot's level; the probability plan above is only the fallback ----
export interface Brain { buzz: number; answer: string; ok: boolean; bonusOk?: boolean }
export const brainPrompt = (q: Question, words: string[], levels: number[], style = '') => `Simulate Science Bowl players on this exact question.${style === 'patient' ? ' Every player is patient: they wait until they are sure and rarely interrupt wrongly.' : style === 'aggressive' ? ' Every player is aggressive: they buzz at the first plausible clue, even at the risk of being wrong.' : ''} Levels are 0-10 ratings (3 = beginner high-school team, 5 = solid regional, 7 = strong nationals, 9 = elite).
For each level, work through the question as that player would: which knowledge or calculation it really needs, whether they have it, which clue first makes the answer clear to them, and what mistake they would realistically make if not.
Toss-up, each word numbered: ${words.map((w, i) => `${i + 1}:${w}`).join(' ')}
Official answer: ${q.ans}${q.bn ? `\nBonus: ${q.bn} ${q.choices ? '' : ''}${JSON.stringify((q as any).bchoices || '')}\nBonus answer: ${q.ba}` : ''}
Levels: ${levels.join(', ')}
Return ONLY JSON {"bots":[{"buzz":number of the last word heard when they buzz (0 = they never buzz),"answer":"what they say (just the letter for multiple choice)","ok":true if that answer is correct${q.bn ? ',"bonusOk":true if they would get the bonus' : ''}}]} with one entry per level, in order. Do not let them use the official answer to know more than their level would.`
/** Replaces the random plan with what the AI says this player would do. `heard` = words already read (a bot can't buzz in the past). */
export function applyBrain(pl: BotPlan & { bonusOk?: boolean }, b: Brain, q: Question, words: string[], nq: number, heard: number) {
  if (!b || typeof b.ok !== 'boolean') return false
  const n = Math.round(Number(b.buzz) || 0), letter = String(b.answer || '').trim().charAt(0).toUpperCase()
  const ok = q.choices ? letter === q.ans : b.ok, end = earliestIndex(q, words, nq).needsChoices ? words.length : nq
  pl.bonusOk = !!b.bonusOk; pl.correct = ok; pl.mode = n <= 0 ? 'none' : ok ? 'know' : 'gamble'
  pl.guess = ok ? undefined : q.choices ? (q.choices[letter] ? letter : undefined) : String(b.answer || '').slice(0, 80) || undefined
  const at = Math.max(n, pl.earliest, heard + 1)
  pl.at = n > 0 && at < end ? at : Infinity; pl.winT = n > 0 && at >= end ? .5 + Math.random() * 1.5 : Infinity
  return true
}

/** Moves the fallback plan's buzz later (patient) or earlier (aggressive), never before the earliest fair point. */
export function styled(pl: BotPlan, style: string, end: number) {
  if (pl.at !== Infinity && style === 'patient') pl.at = Math.round(pl.at + (end - pl.at) * .5)
  if (pl.at !== Infinity && style === 'aggressive') pl.at = Math.max(pl.earliest, Math.round(pl.earliest + (pl.at - pl.earliest) * .4))
  return pl
}
