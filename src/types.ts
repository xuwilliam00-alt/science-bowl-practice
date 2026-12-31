export type Sub = string
export const ALL_SUBJECTS: [string, string][] = [
  ['math', 'Math'],
  ['physics', 'Physics'],
  ['biology', 'Biology'],
  ['chemistry', 'Chemistry'],
  ['earth-space', 'Earth & Space'],
  ['energy', 'Energy'],
]
export const subName = (s: string) => ALL_SUBJECTS.find(x => x[0] === s)?.[1] || s
export interface Question {
  sub: Sub
  topic: string
  d: number
  tu: string
  ans: string
  choices?: Record<string, string> | null // absent = short-answer toss-up
  ax?: string[]
  nx?: string[] // other accepted answers / answers to reject (short answer)
  bn?: string
  bc?: Record<string, string>
  ba?: string
  bx?: string[]
  bnx?: string[] // bonus: choices (bc + letter) or short answer (ba text, bx accepted, bnx rejected)
  qtype?: 'tu' | 'pair' // 'tu' = a toss-up with no bonus, 'pair' = a toss-up with its bonus
  misc?: boolean // Miscellaneous: never rated, never played, only visible in the question database. `sub` keeps the original subject.
  gs?: boolean // the packet marked it General Science (reclassified into a normal subject)
  items?: Record<string, string> // short answer that lists items to work with ("Order the following: 1) ..."): shown like choices, answered by typing
  bitems?: Record<string, string>
  bt?: string // subtopic of the BONUS (short name). Missing = the bonus is counted under the toss-up's `topic`
  bd?: number // difficulty of the BONUS (0-10). Missing = same as the toss-up's d
  alts?: string[] // answers to other questions on the topic, added as it is played, for bots to guess wrongly with
  balts?: string[]
  ebi?: number // moderator-set earliest realistic buzz point: number of words (stem, then choices) read before it
  eb?: string // the exact opening words of the toss-up, up to the earliest point a strong competitor could realistically buzz
  checked?: boolean // AI-written and its key confirmed by a second solve
  ai?: boolean
  dr?: boolean // AI-written / difficulty rated on the current scale
  k?: string // stable id (kept when the text is later reformatted, so ratings stay attached)
  pk?: string
  ord?: number
  src?: string
  year?: string
  set?: string
  rnd?: string
  ex?: string
  fl?: { k: 'math' | 'format' | 'transcription' | 'source'; n: string }[] // scan notes for moderators: real math errors are kept apart from formatting / transcription / source-quality problems
}
/** One toss-up in a saved game. `e0`/`e1` = rating (or, in a placement test, the running estimate) before and after. */
export interface QRec {
  sub: Sub
  topic: string
  d: number | null
  ai?: boolean
  src?: string
  tu: string
  choices?: Record<string, string> | null
  ans: string
  given: string | null
  ok: boolean
  neg: boolean
  idk?: boolean
  noBuzz?: boolean
  botWon?: boolean
  ex?: string
  at: number
  frac: number
  tier: string
  e0: number
  e1: number
  speed: number
  pts: number
  rated: boolean
  hid?: string[]
  reported?: boolean
  wi?: number
  ei?: number
  nq?: number
  rel?: number
  nw?: number
  lag?: number
  mc?: boolean
  bonus?: {
    ex?: string
    ok: boolean
    given: string | null
    ba: string
    bn: string
    choices?: Record<string, string> | null
    e0?: number
    e1?: number
    rated?: boolean
    hid?: string[]
  }
}
export interface GameRec {
  id: string
  ts: number
  mode: 'place' | 'bot' | 'prac' | 'room'
  label: string
  subs: string[]
  qs: QRec[]
  /** online games: your own totals over every toss-up you were in for */ me?: {
    net: number
    heard: number
    sub: Record<string, [number, number]>
  }
  /** the whole match is stored, for its graphs */ snap?: boolean
  /** you only watched it */ watched?: boolean
  end?: { r: number; sd: number; conf?: number; est?: number; start?: number }
}
export interface Profile {
  name: string
  r: Record<string, number>
  n: Record<string, number>
  diag: Record<string, boolean>
  t: Record<string, { a: number; c: number }>
  confidence?: Record<string, number>
  hist?: Record<
    string,
    {
      r0: number
      ne: number
      last: number
      e: { i: string; d: number; s: number; w: number; m?: number; o?: number; p?: number }[]
      x?: string[]
    }
  > // past answers per subject; the rating is fitted from these
  rs?: Record<string, number> // when the player last reset each subject themselves
  mr?: Record<string, number> // when a moderator last reset each subject (so a stale copy can't undo it)
  st: { tu: number; ok: number; neg: number; en: number; tm: number }
  days?: Record<string, { n: number; ok: number }> // toss-ups per calendar day, for streaks and weekly targets
  bestStreak?: number
  p: {
    wpm: number
    subjs: string[]
    src: 'ai' | 'bank' | 'both'
    bot: string
    botElo: Record<string, number>
    mains?: string[]
    style?: 'balanced' | 'aggressive' | 'patient' | 'specialist'
    tuOnly?: boolean
  }
}
export const newProfile = (): Profile => ({
  name: '',
  r: { math: 5, physics: 5 },
  n: { math: 0, physics: 0 },
  diag: {},
  t: {},
  st: { tu: 0, ok: 0, neg: 0, en: 0, tm: 0 },
  confidence: {},
  p: { wpm: 160, subjs: [], src: 'bank', bot: 'medium', botElo: {} },
})

/** Miscellaneous questions (General Science, or fitting no subject) have no rating and appear only in the question database. */
export const isMisc = (q: { misc?: boolean; gs?: boolean }) => !!(q.misc || q.gs)
