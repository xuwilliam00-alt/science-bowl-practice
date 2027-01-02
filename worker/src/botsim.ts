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

/**
 * On multiple choice nobody sensibly buzzes in the stem: the choices are whole phrases and what they say, or what order
 * they come in, can't be guessed. The floor is the first choice almost read (all of it, when it is only a few words).
 * Returns 0 for a question without choices.
 */
export function choiceFloor(q: { choices?: unknown }, words: string[], nq: number): number {
  if (!q.choices) return 0
  const marks: number[] = []
  words.forEach((w, i) => {
    if (i >= nq && /^[WXYZ]\)$/.test(w)) marks.push(i)
  })
  if (marks.length < 2) return 0
  const long = marks[1] - marks[0] - 1
  return long >= 4 ? marks[1] - 1 : marks[1]
}
/** How willing a bot is to jump in, going by how its rating compares with the question: a question well below it is
 *  fair game, one around its level gets about half the nerve, and one above it very little. */
export const nerveFor = (gap: number) => Math.max(0.15, Math.min(1.15, 0.5 + 0.32 * gap))

export interface BotPlan {
  mode: 'know' | 'gamble' | 'none'
  at: number
  winT: number
  correct: boolean
  earliest: number
  guess?: string
  /** What the bot does instead if a teammate is the one jumping in early. */
  calm?: Pick<BotPlan, 'mode' | 'at' | 'winT' | 'correct'>
}
export type BotStyle = 'balanced' | 'aggressive' | 'patient' | 'specialist'
/** What the bot knows about the game when it decides. `lead` = its points minus the other side's; `left` = toss-ups still to come (undefined in an open match). */
export interface BotCtx {
  style?: BotStyle
  lead?: number
  left?: number
  /** 0-1: decides whether the bot knows this one (below `acc` = knows). Bots in one game are given related rolls, so a
   *  hard question is hard for all of them. */ roll?: number
  /** how many bots share this side, so a full team doesn't gamble five times as often as one bot */ mates?: number
}
const clamp1 = (x: number) => Math.max(-1, Math.min(1, x))
/** A bot is not equally good at everything: every topic is a little stronger or weaker for it, and stays that way, so an opponent can learn where to attack. Between -0.4 and +0.4 rating points, averaging zero, so a bot still plays like its rating. */
export function topicEdge(seed: string, sub: string, topic?: string): number {
  const t = `${seed}|${sub}|${(topic || '').toLowerCase()}`
  let h = 2166136261
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  h ^= h >>> 13
  return +(((h >>> 0) / 4294967295) * 0.8 - 0.4).toFixed(3)
}
/** Rolls for several bots on one question. They are tied together (`share` of each is common to all), because players find
 *  the same questions hard: five bots are not five independent chances. Each roll on its own is still uniform on 0-1. */
export function sharedRolls(n: number, share = 0.65): number[] {
  const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
  const phi = (x: number) => {
    const t = 1 / (1 + 0.2316419 * Math.abs(x)),
      tail =
        0.3989423 *
        Math.exp((-x * x) / 2) *
        t *
        (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
    return x > 0 ? 1 - tail : tail
  }
  const common = normal()
  return Array.from({ length: n }, () => phi(Math.sqrt(share) * common + Math.sqrt(1 - share) * normal()))
}
/** Chance this bot knows a question: the same curve as a player of its rating, with its own strong and weak topics. */
export const botKnows = (elo: number, d: number) => 0.05 + 0.9 / (1 + Math.exp(-(elo - d) / 1.5))
/** A bot's odds on a bonus, from how hard the bonus is for it. `unsure` = chance it says it doesn't know; `right` = chance the answer it does name is correct.
 *  The curve is steeper than for toss-ups, so bonus difficulty shows clearly. Two or more points above the bot, "no idea" is about an even bet and gets likelier. */
export function bonusOdds(level: number, d: number, choices: boolean): { unsure: number; right: number } {
  const gap = d - level,
    pk = botKnows(level, d)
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
 *  - A bot that knows still has to hear enough. Where that happens is spread along the clue: a stronger bot tends to get
 *    there sooner, but never reliably at the first chance, and close to its own level it often needs the whole question.
 *  - Buzzing before that point is a gamble, less likely to be right the earlier it is. Aggressive bots do it most of the
 *    time and early; patient ones hardly ever. A buzz during the reading that is wrong is a neg.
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
    gap = elo - d,
    adv = clamp1(gap / 3) // how far the bot's rating is above (+) or below (-) the question
  const style = ctx.style || 'balanced',
    aggressive = style === 'aggressive',
    patient = style === 'patient',
    urge = urgency(ctx),
    end = needsChoices ? total : nq,
    floor = choiceFloor(q, words, nq),
    bold = nerveFor(gap)
  const knows = (ctx.roll ?? Math.random()) < acc
  const calc =
    /^(math|physics|chemistry)$/.test(q.sub || '') &&
    words.slice(0, nq).some(isQuant) &&
    /\b(?:what is|find|calculate|compute|solve|evaluate|determine|how (?:many|much|far|long|fast))\b/i.test(
      words.slice(0, nq).join(' ')
    )
  /** A word before the question can fairly be answered; on multiple choice, never before the floor. */
  const jumpAt = (from: number, to: number) => {
    const r = from + (to - from) * Math.random()
    if (!floor) return Math.max(3, Math.round(earliest * r))
    // between the floor and the point where the answer's own choice has been heard
    return Math.round(floor + Math.max(0, earliest - floor) * Math.max(0, (r - 0.35) * 1.4))
  }

  if (!knows) {
    const none: BotPlan = { mode: 'none', at: Infinity, winT: Infinity, correct: false, earliest }
    const nerve = 1.3 - (0.6 * elo) / 10, // weaker players misjudge what they know more often
      share = 2 / ((ctx.mates ?? 1) + 1)
    // an aggressive bot's nerve isn't shared out: the room already lets only one bot a side jump in early
    const risk = (aggressive ? 0.6 : (patient ? 0.07 : 0.3) * nerve * share) * bold + 0.25 * urge * share
    if (Math.random() < risk) {
      const early = Math.random() < (aggressive ? 0.85 : patient ? 0.15 : 0.4)
      const at = early
        ? jumpAt(0.35, 0.85)
        : Math.max(earliest, floor, Math.round(earliest + (end - earliest) * (0.05 + 0.5 * Math.random())))
      if (at < end)
        return { mode: 'gamble', at, winT: Infinity, correct: Math.random() < (q.choices ? 0.2 : 0.08), earliest }
    }
    // Nobody has answered and the time is almost gone: a wrong multiple-choice guess costs nothing now, so take it.
    if (q.choices && Math.random() < 0.2 + (0.6 * elo) / 10)
      return { mode: 'gamble', at: Infinity, winT: 3.8 + Math.random(), correct: Math.random() < 0.25, earliest }
    return none
  }
  // How far past the earliest point this bot needs to hear: 0 = right there, 1 or more = the whole question.
  let need = 0.8 - 0.1 * gap + (Math.random() - 0.5) * 0.8
  need += patient ? 0.08 : aggressive ? -0.2 * Math.min(1, bold) : 0
  need -= 0.3 * urge
  if (calc) need += 0.35 * (1 - adv) // still working it out while the question is read
  need = Math.max(0, need)
  const reaction = Math.random() < 0.5 - elo / 20 ? 1 : 0 // weaker bots are sometimes a word slower
  const solid = Math.round(earliest + (end - earliest) * Math.min(1, need)) + reaction
  const slip = 0.03 + 0.006 * (10 - elo)
  const think = 0.15 + Math.random() * 1.4 * (0.7 - 0.3 * adv) + (calc ? 0.6 * (1 - adv) : 0)
  const calm: BotPlan =
    need >= 1 || solid >= end
      ? { mode: 'know', at: Infinity, winT: Math.min(4.6, think), correct: Math.random() >= slip, earliest }
      : { mode: 'know', at: Math.max(solid, earliest, floor), winT: Infinity, correct: Math.random() >= slip, earliest }
  const jump = (aggressive ? 0.85 : patient ? 0.04 : 0.22) * bold + 0.3 * Math.max(0, urge)
  // when the answer is a later choice, even a bold player mostly waits to hear it
  const blind = floor && earliest > floor + 3 ? 0.55 : 1
  if (Math.random() < jump * blind) {
    const at = aggressive ? jumpAt(0.35, 0.85) : jumpAt(0.7, 0.98),
      heard = Math.min(1, at / Math.max(1, calm.at === Infinity ? end : calm.at))
    if (at < calm.at && at < end)
      return {
        mode: 'know',
        at,
        winT: Infinity,
        // on multiple choice, a buzz before the right choice has been read has little to go on
        correct:
          Math.random() <
          (floor && at < earliest
            ? Math.min(0.65, Math.max(0.1, 0.3 + 0.06 * gap))
            : Math.min(0.92, Math.max(0.1, Math.pow(heard, 1.2) + 0.08 * gap))),
        earliest,
        calm,
      }
  }
  return calm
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
