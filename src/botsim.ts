import { shortMiss, tempting } from './distractors'
import { prefixCount } from './read'
import type { Question } from './types'

const NUMBER_WORDS = new Set(
  'zero two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion half third quarter double triple twice'.split(
    ' '
  )
)
/** A word that carries a quantity: a digit, a formula, or a number word. */
const isQuant = (w: string) =>
  /\d/.test(w) ||
  w.includes('$') ||
  w
    .toLowerCase()
    .split(/[-\s]/)
    .some(p => NUMBER_WORDS.has(p.replace(/[^a-z]/g, '')))
/** The stem points at the choices ("which of the following"), so it cannot be answered until they have been read. */
const NEEDS_CHOICES =
  /\b(?:of the following|of these|select|choose|which one of|which\s+(?:statement|equation|expression|formula|graph|diagram|compound|molecule|element|option|choice)s?)\b/i

const ALL_STATEMENTS = /identify\s+all\s+(?:of\s+)?the\s+following(?:\s+\w+){0,2}\s+statements?/i
/**
 * The earliest point (as a count of words read) at which a realistic competitor could buzz:
 *  - choice-based questions ("which of the following"): only once the choices have been read,
 *  - questions with numbers: only once the last number or formula has been given (they may buzz before the "what is…" at the end),
 *  - otherwise: after enough of the stem to know what is being described (earlier for easy, stock questions).
 */
export function earliestIndex(
  q: Pick<Question, 'tu' | 'd' | 'dr' | 'ai' | 'eb' | 'ebi' | 'ans' | 'choices' | 'items'>,
  words: string[],
  nq: number
): { at: number; needsChoices: boolean } {
  const total = words.length,
    stem = words.slice(0, nq),
    rated = !!(q.dr || q.ai),
    d = rated ? Number(q.d) : 5
  if (typeof (q as any).ebi === 'number' && (q as any).ebi >= 0) {
    const at = Math.max(0, Math.min(total, Math.round((q as any).ebi)))
    return { at, needsChoices: at > nq }
  } // a moderator placed it by hand
  const stemText = stem.join(' ')
  if (ALL_STATEMENTS.test(stemText)) return { at: total, needsChoices: total > nq } // "Identify all of the following three statements": only once everything has been read
  if (total > nq) {
    // multiple choice: it depends on which choice is the answer. W -> after W is read, X -> after X, Y or Z -> right after Y (always before Z is read)
    const marks: number[] = []
    words.forEach((w, i) => {
      if (i >= nq && /^[WXYZ]\)$/.test(w)) marks.push(i)
    })
    if (!q.choices) return { at: total, needsChoices: true } // a short answer that lists items (order / identify all): every item is needed
    const idx = ({ W: 1, X: 2, Y: 3, Z: 3 } as Record<string, number>)[String(q.ans || '').toUpperCase()]
    if (idx !== undefined && marks[idx] !== undefined) return { at: marks[idx], needsChoices: true }
    return { at: Math.max(1, marks[3] ?? total), needsChoices: true }
  }
  if (ALL_STATEMENTS.test(stemText)) return { at: nq, needsChoices: false }
  const easy = rated && d <= 2.5,
    hard = rated && d >= 6
  let last = -1
  stem.forEach((w, i) => {
    if (isQuant(w)) last = i
  })
  const k = prefixCount(q.tu, q.eb) // the AI's own estimate of the earliest buzz point; never allowed before the last number
  if (k > 0) return { at: Math.min(nq, Math.max(k, last + 1, 1)), needsChoices: false }
  const frac = last >= 0 ? (easy ? 0.3 : hard ? 0.8 : 0.6) : easy ? 0.35 : hard ? 0.85 : 0.65 // how much of the stem is needed even after the numbers
  const at = Math.max(last + 1, Math.ceil(frac * nq), 1)
  return { at: Math.min(at, nq), needsChoices: false }
}

export interface BotPlan {
  mode: 'know' | 'gamble' | 'none'
  at: number
  winT: number
  correct: boolean
  earliest: number
  guess?: string
}
export type BotStyle = 'balanced' | 'aggressive' | 'patient' | 'specialist'
/** What the bot knows about the game when it decides. `lead` = its points minus the other side's; `left` = toss-ups still to come (undefined in an open match). */
export interface BotCtx {
  style?: BotStyle
  lead?: number
  left?: number
  /** online play: bots take real interrupt risks and can neg */ live?: boolean
  /** how many bots share this side, so a full team doesn't gamble five times as often as one bot */ mates?: number
}
const clamp1 = (x: number) => Math.max(-1, Math.min(1, x))
/** A bot is not equally good at everything: every topic is a little stronger or weaker for it, and stays that way, so an opponent can learn where to attack. Between -0.8 and +0.8 rating points, averaging zero. */
export function topicEdge(seed: string, sub: string, topic?: string): number {
  const t = `${seed}|${sub}|${(topic || '').toLowerCase()}`
  let h = 2166136261
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  h ^= h >>> 13
  return +(((h >>> 0) / 4294967295) * 1.6 - 0.8).toFixed(3)
}
/** Chance this bot knows a question: the same curve as a player of its rating, with its own strong and weak topics. */
export const botKnows = (elo: number, d: number) => 0.05 + 0.9 / (1 + Math.exp(-(elo - d) / 1.5))
/** A bot's odds on a bonus, from how hard the bonus is for it. `unsure` = chance it says it doesn't know; `right` = chance the answer it does name is correct.
 *  The curve is steeper than for toss-ups, so bonus difficulty shows clearly. Two or more points above the bot, "no idea" is about an even bet and gets likelier. */
export function bonusOdds(level: number, d: number, choices: boolean): { unsure: number; right: number } {
  const gap = d - level,
    pk = 0.05 + 0.9 / (1 + Math.exp(gap))
  return {
    unsure: gap >= 2 ? Math.min(0.85, 0.5 + (gap - 2) * 0.15) : Math.max(0, gap - 1) * 0.35,
    right: choices ? 0.25 + 0.75 * pk : pk,
  }
}
/** How urgently the bot should play: +1 = behind with little time left (take chances), -1 = ahead with little time left (protect the lead). */
export function urgency(c: BotCtx = {}): number {
  const lead = c.lead ?? 0,
    late = c.left === undefined ? 0.5 : c.left <= 3 ? 1 : c.left <= 7 ? 0.7 : 0.35
  return clamp1(-lead / 20) * late
}
/**
 * Decides, once per question, what the bot does.
 *  - Knowledge decides whether it can answer at all (`acc` = chance it knows this question).
 *  - A bot that knows buzzes once it has heard enough: the stronger it is, the closer to the earliest realistic point. A lead makes it wait; falling behind makes it hurry.
 *  - On calculation questions it needs time to work the answer out: weaker bots finish after the reading does.
 *  - A bot that doesn't know never risks a neg while ahead. It gambles mostly when behind, and on multiple choice it guesses at the last moment, when a guess costs nothing.
 */
export function planBot(
  q: Pick<Question, 'tu' | 'd' | 'dr' | 'ai' | 'eb' | 'ebi' | 'ans' | 'choices' | 'items'> & { sub?: string },
  elo: number,
  acc: number,
  words: string[],
  nq: number,
  ctx: BotCtx = {}
): BotPlan {
  const { at: earliest, needsChoices } = earliestIndex(q, words, nq),
    total = words.length
  const d = q.dr || q.ai ? Number(q.d) : 5,
    adv = clamp1((elo - d) / 3) // how far the bot's rating is above (+) or below (-) the question
  const style = ctx.style || 'balanced',
    urge = urgency(ctx),
    end = needsChoices ? total : nq
  const knows = Math.random() < acc
  if (!knows) {
    // An interrupt that misses hands the other side 4 points and the whole question, so it is a rare, deliberate risk.
    const mood = style === 'aggressive' ? 3.4 : style === 'patient' ? 0.6 : 1.8,
      share = 2 / ((ctx.mates ?? 1) + 1)
    const risk = ctx.live
      ? Math.max(0, ((0.07 + 0.07 * (1 - elo / 10)) * mood + (urge > 0 ? 0.35 * urge : 0.16 * urge)) * share)
      : Math.max(0, (0.03 + 0.03 * (1 - elo / 10)) * mood + (urge > 0 ? 0.12 * urge : 0.1 * urge))
    if (Math.random() < risk) {
      const at = Math.max(earliest, Math.round(earliest + (end - earliest) * (0.55 + 0.45 * Math.random())))
      return {
        mode: 'gamble',
        at: at < end ? at : Infinity,
        winT: at < end ? Infinity : 1 + Math.random() * 2.5,
        correct: Math.random() < (q.choices ? 0.25 : 0.12),
        earliest,
      }
    }
    // Nobody has answered and the time is almost gone: a wrong multiple-choice guess costs nothing now, so take it.
    if (q.choices && Math.random() < 0.2 + (0.6 * elo) / 10)
      return { mode: 'gamble', at: Infinity, winT: 3.8 + Math.random(), correct: Math.random() < 0.25, earliest }
    return { mode: 'none', at: Infinity, winT: Infinity, correct: false, earliest }
  }
  const calc =
    /^(math|physics|chemistry)$/.test(q.sub || '') &&
    words.slice(0, nq).some(isQuant) &&
    /\b(?:what is|find|calculate|compute|solve|evaluate|determine|how (?:many|much|far|long|fast))\b/i.test(
      words.slice(0, nq).join(' ')
    )
  // 0 = right at the earliest point, 1 = only after everything has been read
  let u = Math.pow(Math.random(), 1.5 * Math.exp(1.1 * adv))
  u += (style === 'patient' ? 0.15 : style === 'aggressive' ? -0.45 : -0.2) - (ctx.live ? 0.45 : 0.2) * urge
  if (calc) u += 0.45 * (1 - adv) // still working it out while the question is read
  u = Math.max(0, u)
  const reaction = Math.round(Math.random() * Math.max(0, 3 - elo / 4)) // weaker bots are slower on the buzzer even once they know
  const at = Math.round(earliest + (end - earliest) * u) + reaction
  const waits =
    Math.random() <
    Math.min(0.6, Math.max(0, 0.25 * (1 - adv) - 0.3 * urge)) *
      (style === 'aggressive' ? 0.2 : style === 'patient' ? 1 : 0.5) // cautious bots sometimes wait until everything has been read
  if (at >= end || waits) {
    const think = 0.4 + Math.random() * 2.6 * (0.7 - 0.3 * adv) + (calc ? 0.8 * (1 - adv) : 0)
    return { mode: 'know', at: Infinity, winT: Math.min(4.6, think), correct: true, earliest }
  }
  if (!ctx.live) return { mode: 'know', at: Math.max(at, earliest), winT: Infinity, correct: true, earliest }
  // Online play: interrupting is a risk. A bot sometimes only thinks it knows, and one that is badly behind late in the game jumps before it safely can.
  if (urge > 0.4 && Math.random() < 0.55 * urge)
    return {
      mode: 'know',
      at: Math.max(3, Math.round(earliest * (0.65 + 0.3 * Math.random()))),
      winT: Infinity,
      correct: Math.random() < 0.5,
      earliest,
    }
  // Playing aggressively also means sometimes jumping just before it is safe, lead or no lead.
  if (Math.random() < (style === 'aggressive' ? 0.22 : style === 'patient' ? 0 : 0.08))
    return {
      mode: 'know',
      at: Math.max(3, Math.round(earliest * (0.75 + 0.2 * Math.random()))),
      winT: Infinity,
      correct: Math.random() < 0.6,
      earliest,
    }
  const slip = Math.max(
    0.02,
    (0.07 + 0.12 * (1 - elo / 10) - 0.05 * adv) *
      (style === 'aggressive' ? 1.6 : style === 'patient' ? 0.4 : 1) *
      (urge < 0 ? 1 + urge * 0.7 : 1)
  )
  return { mode: 'know', at: Math.max(at, earliest), winT: Infinity, correct: Math.random() >= slip, earliest }
}
/** The bot's turn after the other side has missed. It hears the whole question, so there is nothing to race and nothing to lose: it answers if it knows, and on multiple choice it rules out the choice just tried and guesses among the rest. */
export function secondTry(
  q: { ans: string; choices?: Record<string, string> | null },
  acc: number,
  theirs: string | null
): { answers: boolean; correct: boolean; guess?: string } {
  if (Math.random() < acc) return { answers: true, correct: true }
  if (!q.choices) return { answers: false, correct: false }
  const left = Object.keys(q.choices).filter(k => k !== theirs),
    k =
      left.includes(q.ans) && Math.random() < 1 / left.length
        ? q.ans
        : tempting(
            q.choices,
            q.ans,
            left.filter(x => x !== q.ans)
          )
  return { answers: true, correct: k === q.ans, guess: `${k}) ${q.choices[k] ?? ''}`.trim() }
}

/** What a bot says when it is wrong: for multiple choice a tempting wrong letter (with its text); for short answer a believable slip (see distractors.ts). The online room later swaps in an AI-written miss when one arrives in time. */
export function botGuess(
  q: { tu: string; ans: string; ax?: string[]; choices?: Record<string, string> | null; sub?: string; alts?: string[] },
  not: (string | null | undefined)[] = []
): { k: string; text: string } {
  if (q.choices) {
    const all = Object.keys(q.choices).filter(x => x !== q.ans),
      rest = all.filter(x => !not.includes(x))
    const k = tempting(q.choices, q.ans, rest.length ? rest : all)
    return { k, text: `${k}) ${q.choices[k] ?? ''}`.trim() }
  }
  const g = shortMiss(String(q.tu ?? ''), String(q.ans ?? ''), q.ax || [], q.sub || '', q.alts || [])
  return { k: g, text: g }
}
