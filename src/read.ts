import type { Question } from './types'
/** Deterministic word-reveal schedule (ms from start for each word). Shared by the client and the Worker so both agree on where a buzz landed. */
/** Splits text into spoken "words"; a $...$ LaTeX formula stays in one piece so it is never shown half-drawn. */
export const tokenize = (s: string): string[] => String(s ?? '').match(/(?:\$[^$]*\$|\S)+/g) || []
/** Rough spoken length of a word (LaTeX commands count for less than their characters). */
export const spoken = (w: string) =>
  w.includes('$') ? Math.max(3, w.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}$\\^_]/g, '').length * 0.7) : w.length
/** A subtle breath before each answer choice (W) X) Y) Z)), so the choices don't run together. */
export const CHOICE_PAUSE = 380
export function readTimes(text: string, wpm: number): number[] {
  let t = 400
  return tokenize(text).map(w => {
    t +=
      (/^[WXYZ]\)$/.test(w) ? CHOICE_PAUSE : 0) +
      (60000 / wpm) * (1 + spoken(w) / 25) +
      (/[.?!]$/.test(w) ? 260 : /[,;:]$/.test(w) ? 130 : 0)
    return t
  })
}

export type Choices = Record<string, string>
/** Older packet imports also carry the W/X/Y/Z choices inside the stem; this drops that copy so they are shown and read once. */
export const stemOnly = (stem: string, choices?: Choices | null) => {
  if (!choices) return String(stem)
  const k0 = Object.keys(choices)[0] || 'W'
  return String(stem)
    .replace(/\u200b/g, ' ')
    .replace(new RegExp('\\s+' + k0 + '\\)\\s[\\s\\S]*$', 'i'), '')
    .trim()
}
/** What is read aloud: the stem, then each choice as "W) ...", all at the same pace. `nq` = words in the stem; `starts` = where each choice begins. */
export function readText(stem: string, choices?: Choices | null) {
  choices = choices || splitList(stem) // numbered statements are read and shown one per line, like options
  const cleanStem = stemOnly(stem, choices)
  const w = tokenize(cleanStem),
    words = [...w],
    starts: number[] = []
  if (choices)
    for (const [k, v] of Object.entries(choices)) {
      starts.push(words.length)
      words.push(k + ')', ...tokenize(String(v)))
    }
  return { words, nq: w.length, starts, text: words.join(' ') }
}
/** The first n words, with each choice on its own line. */
export const showWords = (w: string[], n: number, starts: number[]) =>
  w
    .slice(0, n)
    .map((x, i) => (starts.includes(i) ? '\n' : i ? ' ' : '') + x)
    .join('')
/** A bonus is multiple choice if it has its own choices (older data: a letter answer that uses the toss-up's choices). null = short answer. */
export const bonusChoices = (q: any): Choices | null =>
  q.bc || (/^[WXYZ]$/i.test(String(q.ba || '').trim()) ? q.choices || null : null)
/** Normalize common LaTeX answer notation into keyboard-friendly equivalents before grading. */
export const answerPlain = (s: string) =>
  String(s ?? '')
    .replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\(?:sqrt)\s*\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\(?:mathrm|text|operatorname|ce)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\times/g, '*')
    .replace(/\\cdot/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\\pi/g, 'pi')
    .replace(/\\degree/g, ' deg ')
    .replace(/\\pm/g, '+/-')
    .replace(/\\([a-zA-Z]+)(?![a-zA-Z])/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\\/g, '')
    .replace(/\$+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
export const norm = (s: string) =>
  answerPlain(s)
    .toLowerCase()
    .replace(/\s+and\s+/g, ', ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.+\-/^*() ]/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
/** Number words, simple fractions and singular/plural spellings compare as equal. */
const WORDNUM: Record<string, string> = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
}
const singular = (w: string) =>
  w
    .replace(/ria$/, 'rion')
    .replace(/(s|x|ch|sh)es$/, '$1')
    .replace(/ies$/, 'y')
    .replace(/([^su])s$/, '$1')
const canon = (s: string) =>
  norm(s)
    .replace(/\b(one half|half)\b/g, '1/2')
    .replace(/\b[a-z]+\b/g, w => WORDNUM[w] ?? singular(w))
const value = (s: string) => {
  const m = s.replace(/\s/g, '').match(/^(-?\d*\.?\d+)(?:\/(\d*\.?\d+))?$/)
  return m ? Number(m[1]) / (m[2] ? Number(m[2]) : 1) : null
}
const negated = (s: string) => /\b(not|no|isn t|never)\b/.test(norm(s))
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const tens = (s: string) =>
  s.replace(
    new RegExp(`\\b(${TENS.join('|')})(?:[ -](one|two|three|four|five|six|seven|eight|nine))?\\b`, 'gi'),
    (_, t, o) => String((TENS.indexOf(t.toLowerCase()) + 2) * 10 + (o ? Number(WORDNUM[o.toLowerCase()]) : 0))
  )
/** Latin plurals: nuclei = nucleus, bacteria = bacterium, larvae = larva. */
const latin = (a: string, b: string) =>
  [
    ['i', 'us'],
    ['a', 'um'],
    ['ae', 'a'],
  ].some(([p, q]) =>
    [
      [a, b],
      [b, a],
    ].some(([x, y]) => x.length > 4 && x.endsWith(p) && y === x.slice(0, -p.length) + q)
  )
/** Forgiving comparison used when the AI judge is unavailable. */
export const loose = (typed: string, accepts: string[]) => {
  const t = canon(tens(typed))
  return (
    !!t &&
    accepts.some(a => {
      const n = canon(tens(a)),
        x = value(t),
        y = value(n)
      if (negated(typed) !== negated(a)) return false
      if (x !== null || y !== null) return x !== null && y !== null && Math.abs(x - y) < 1e-9
      return (
        n === t ||
        latin(norm(typed), norm(a)) ||
        (n.length >= 7 && smallTypo(t, n)) ||
        (!['a', 'an', 'un', 'in', 'non'].some(p => t === p + n || n === p + t) &&
          t.length >= 4 &&
          n.length >= 4 &&
          (n.includes(t) || t.includes(n)) &&
          Math.min(n.length, t.length) / Math.max(n.length, t.length) > 0.6)
      )
    })
  )
}

// ---- typed answers to multiple-choice questions: the letter or the choice's own words; only a small typo is forgiven. Never sent to the AI. ----
/** Keeps what changes meaning (digits, decimal points, minus signs, + / ^ =); drops capitals, spaces, punctuation and a leading "the". */
const exactForm = (s: string) =>
  answerPlain(s)
    .toLowerCase()
    .replace(/[−–]/g, '-')
    .trim()
    .replace(/^the\s+/, '')
    .replace(/(^|[\s(=])-(?=\.?\d)/g, '$1~')
    .replace(/(\d)\.(?=\d)/g, '$1·')
    .replace(/[\s.,;:!?'"`’“”‘()\[\]{}$\\*_-]+/g, '')
/** Edits between two strings (a swap of neighbouring letters counts as one). */
function edits(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i || j ? (i && j ? 0 : i + j) : 0))
  )
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  return d[a.length][b.length]
}
/** Word parts that are a letter or two apart but mean different things. */
const LOOKALIKE = [
  ['anol', 'anal'],
  ['ate', 'ite'],
  ['ate', 'ide'],
  ['ite', 'ide'],
  ['ane', 'ene'],
  ['ane', 'yne'],
  ['ene', 'yne'],
  ['ine', 'ene'],
  ['hyper', 'hypo'],
  ['endo', 'exo'],
  ['inter', 'intra'],
  ['mitosis', 'meiosis'],
  ['ileum', 'ilium'],
  ['molar', 'molal'],
  ['afferent', 'efferent'],
  ['abduct', 'adduct'],
  ['absorp', 'adsorp'],
  ['increas', 'decreas'],
]
function smallTypo(t: string, r: string) {
  if (r.length < 5 || /[\d+=^/~·]/.test(r + t)) return false // short answers, numbers and formulas must be exact
  if (t === r + 's' || r === t + 's' || t === r + 'es' || r === t + 'es') return false // singular for plural
  if (
    [
      ['a', 'on'],
      ['a', 'um'],
      ['i', 'us'],
      ['ae', 'a'],
      ['es', 'is'],
      ['ices', 'ix'],
      ['ices', 'ex'],
      ['y', 'ies'],
    ].some(([p, q]) =>
      [
        [p, q],
        [q, p],
      ].some(([x, y]) => t.endsWith(x) && r.endsWith(y) && t.slice(0, -x.length) === r.slice(0, -y.length))
    )
  )
    return false // Latin and -y plurals
  if (['a', 'an', 'un', 'in', 'non'].some(p => t === p + r || r === p + t)) return false // "symmetric" is not "asymmetric"
  if (
    LOOKALIKE.some(([x, y]) =>
      [
        [x, y],
        [y, x],
      ].some(([p, q]) => t.includes(p) && !r.includes(p) && r.includes(q) && !t.includes(q))
    )
  )
    return false
  return edits(t, r) <= (r.length >= 12 ? 2 : 1)
}
/** The one rule for a typed multiple-choice answer (team games, vs bot, solo, placement). */
export function mcGrade(typed: string, ch: Choices, ans: string): boolean {
  const t = typed.trim(),
    right = exactForm(String(ch[ans] ?? ''))
  if (/^\(?[WXYZ]\)?[.:]?$/i.test(t)) return t.replace(/[^A-Za-z]/g, '').toUpperCase() === ans // just the letter
  const m = t.match(/^\(?([WXYZ])(?:[).:]\s*|\s+)(.+)$/i) // "W) the wording": the letter and the wording must agree
  if (m && m[1].toUpperCase() !== ans && exactForm(t) !== right) return false
  const got = exactForm(m && exactForm(t) !== right ? m[2] : t)
  if (!got || !right) return false
  if (got === right) return true
  const others = Object.entries(ch)
    .filter(([k]) => k !== ans)
    .map(([, v]) => exactForm(String(v)))
  return !others.includes(got) && smallTypo(got, right) && others.every(o => edits(got, o) > edits(got, right))
}
/** true/false when the answer is obvious (letter, exact text, or a different choice); null when an AI judge should decide. */
export function quickGrade(
  typed: string,
  accepts: string[],
  choices: Choices | null,
  key: string,
  rejects: string[] = []
): boolean | null {
  const t = typed.trim()
  if (!t) return false
  if (choices && /^[wxyz]\)?$/i.test(t)) return t[0].toUpperCase() === key
  const n = norm(t)
  if (!n) return false
  if (rejects.some(r => norm(r) === n)) return false
  if (accepts.some(a => norm(a) === n)) return true
  if (choices && Object.entries(choices).some(([k, v]) => k !== key && norm(v) === n)) return false
  return null
}

const ANN =
  /\s*[\(\[]?\s*(?:do not accept|don'?t accept|also accept|accept|either order|prompt on|prompt)\b[^\)\]]*(?:[\)\]]|$)/gi
/** Splits "ANSWER (also accept: X or Y) (do not accept: Z)" into the answer, extra accepted answers and rejected answers. */
export function splitAnswer(raw: string) {
  const ax: string[] = [],
    nx: string[] = []
  const ans = String(raw ?? '')
    .replace(ANN, m => {
      const t = m.replace(/^[\s\(\[]+|[\)\]\s]+$/g, ''),
        kind = (t.match(/^(do not accept|don'?t accept|also accept|accept|either order|prompt on|prompt)/i) || [
          '',
        ])[0].toLowerCase()
      const list = t
        .slice(kind.length)
        .replace(/^[\s:,-]+/, '')
        .split(/\s+or\s+|;|,/i)
        .map(s => s.trim())
        .filter(Boolean)
      if (/^(do not|don)/.test(kind)) nx.push(...list)
      else if (/accept/.test(kind)) ax.push(...list)
      return ''
    })
    .replace(/\s+/g, ' ')
    .trim()
  return { ans, ax, nx }
}
const pickLetter = (a: string, ch: Choices) => {
  const m = a.match(/^([WXYZ])\s*[\)\.:]/i) || a.match(/^([WXYZ])$/i),
    L = m && m[1].toUpperCase()
  if (L && ch[L] !== undefined) return L
  const body = norm(a.replace(/^[WXYZ]\s*[\)\.:]\s*/i, '')),
    hit = Object.entries(ch).find(([, v]) => norm(String(v)) === body)
  return hit ? hit[0] : null
}
/** A model that forgot to double its backslashes in JSON turns "\frac" into a form feed + "rac". Put those back. */
export const fixTex = (s: string) => s.replace(/\f/g, '\\f').replace(/\x08/g, '\\b').replace(/\v/g, '\\v')
/** Makes any stored question safe to use (or returns null if it can't be): fixes answers like "X) 5", splits "(do not accept …)" notes, keeps short-answer toss-ups and bonuses. */
/** Splits "... W) a X) b Y) c Z) d" into its four choices (or null). */
export function splitEmbedded(text: string): Choices | null {
  const re = /(?:^|\s)([WXYZ])\)\s/g,
    pos: { k: string; at: number; end: number }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) pos.push({ k: m[1], at: m.index, end: m.index + m[0].length })
  const i = pos.findIndex(
    (p, j) =>
      p.k === 'W' &&
      pos
        .slice(j, j + 4)
        .map(x => x.k)
        .join('') === 'WXYZ'
  )
  if (i < 0) return null
  const out: Choices = {}
  for (let j = 0; j < 4; j++) {
    const a = pos[i + j],
      end = j < 3 ? pos[i + j + 1].at : text.length
    out[a.k] = text.slice(a.end, end).trim()
    if (!out[a.k]) return null
  }
  return out
}
/** Questions that ask for the COORDINATES of an intercept need an ordered pair, so a bare number such as "5" is rejected outright. */
export function rejectsBareNumber(question: string, typed: string): boolean {
  const q = String(question ?? '')
    .replace(/\$/g, ' ')
    .replace(/\b[xyz][-\u2010-\u2015\s]+coordinates?\b/gi, ' ') // "the y-coordinate of the y-intercept" asks for a single number
  if (!(
    /\bcoordinates?\b[^.?]*\bintercepts?\b/i.test(q) ||
    /\bintercepts?\b[^.?]*\b(?:coordinates?|ordered pairs?)\b/i.test(q)
  ))
    return false
  const t = String(typed ?? '').trim()
  if (!t) return false
  return !(/[,;]/.test(t) || /\band\b/i.test(t) || /\(\s*[-+\w./]+\s+[-+\w./]+\s*\)/.test(t)) // no pair: a single number or "x = 3"
}
/** A short-answer question that lists items to work with ("Order the following ...: 1) a; 2) b; 3) c", "Identify all of the following ..."). Returns the items keyed "1", "2", ... or null. */
export function splitList(text: string): Choices | null {
  const t = String(text ?? '').replace(/\u200b/g, ' '),
    pos: { k: string; at: number; end: number }[] = []
  let m: RegExpExecArray | null
  const re2 = /(?:(?<=[\s:;,.])|^)(\d)\)\s*/g
  while ((m = re2.exec(t))) pos.push({ k: m[1], at: m.index, end: m.index + m[0].length })
  const first = pos.findIndex(p => p.k === '1')
  if (first < 0) return null
  const before = t.slice(0, pos[first].at).trimEnd()
  if (!/[:.?!—–-]$/.test(before)) return null // the list must follow a sentence or colon, otherwise it's maths like (x + 1) 2
  const seq: typeof pos = []
  for (const p of pos.slice(first)) if (+p.k === seq.length + 1) seq.push(p)
  if (seq.length < 2) return null
  const out: Choices = {}
  for (let j = 0; j < seq.length; j++) {
    const end = j + 1 < seq.length ? seq[j + 1].at : t.length
    const v = t
      .slice(seq[j].end, end)
      .trim()
      .replace(/[;,]\s*$/, '')
      .replace(/\.\s*$/, '')
    if (!v || (!/[A-Za-z]{3}/.test(v) && !/\$/.test(v) && !/\b(following|these)\b/i.test(before))) return null
    out[seq[j].k] = v
  }
  return out
}
// ---- questions with numbered statements: "Identify all of the following ... 1) ...; 2) ...; 3) ..." ----
const listCount = (stem: string) => {
  let n = 0
  while (n < 9 && new RegExp('(?:^|[\\s:;,.])\\(?' + (n + 1) + '\\)').test(String(stem ?? ''))) n++
  return n >= 2 ? n : 0
}
/** Stem with each listed statement on its own line, like multiple-choice options. */
export function listed(stem: string): string {
  if (!splitList(stem)) return stem
  const r = readText(stem)
  return showWords(r.words, r.words.length, r.starts)
}
const NUM: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  first: '1',
  second: '2',
  third: '3',
  fourth: '4',
  fifth: '5',
  sixth: '6',
  '1st': '1',
  '2nd': '2',
  '3rd': '3',
  '4th': '4',
  '5th': '5',
  '6th': '6',
}
const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6' }
/** The statement numbers an answer picks ("all" = every one), or null if it can't be read that way. `isKey` also removes PDF scanning leftovers from official answers. */
function picks(raw: string, n: number, items: Choices | null, isKey: boolean): number[] | 'all' | null {
  let s = String(raw ?? '')
    .toLowerCase()
    .replace(/\$/g, ' ')
    .trim()
  if (isKey && /(^|[\s,;])\d\)\s*\S/.test(s)) return null // a matching key such as "1) green, 2) purple"
  if (isKey) {
    const inner = /\(([\d\s,&]*(?:and\s*)?\d)\s*\)/.exec(s)
    s = inner ? inner[1] : s.replace(/\s*\[[^\]]*\].*$/, '')
  }
  s = s.replace(/[.!]+$/, '').trim()
  if (
    /^(all|all of (them|these|those|the above)|all (of )?(the )?(two|three|four|five|six|2|3|4|5|6)( (statements|choices|of them))?|all (statements|choices)|every one|everything)$/.test(
      s
    )
  )
    return 'all'
  if (/^(none|none of (them|these|those|the above|the (statements|choices))|neither|zero|0)$/.test(s)) return []
  let t = s
    .replace(/^all[\s:,]+(?=\d)/, '')
    .replace(/->|\bthen\b|\band\b|[<,;&+#\-–—]/g, ' ')
    .replace(/\b(only|just|statements?|numbers?|choices?|options?|items?|the)\b/g, ' ')
    .replace(/(\w)[.)](?=\s|$)/g, '$1')
    .replace(/[()]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(w => NUM[w] || w)
  if (t.length && t.every(w => w in ROMAN)) t = t.map(w => ROMAN[w])
  if (t.length && t.every(w => /^\d+$/.test(w))) {
    // a page number stuck onto the last entry of a printed key: "2, 3, 12" means 2, 3, 1
    if (isKey && t.length > 1 && t[t.length - 1].length > 1 && t.slice(0, -1).every(w => w.length === 1))
      t = [...t.slice(0, -1), t[t.length - 1][0]]
    const out: number[] = []
    for (const w of t) {
      const d = w.length > 1 && w.length <= n ? [...w].map(Number) : [Number(w)]
      if (d.some(x => x < 1 || x > n)) return words(s, items)
      out.push(...d)
    }
    return out
  }
  return words(s, items)
}
/** An answer that names the statements in words instead of numbers. */
function words(s: string, items: Choices | null): number[] | null {
  if (!items || />(?!=)/.test(s.replace(/->/g, ''))) return null
  const vals = Object.entries(items).map(([k, v]) => [Number(k), norm(v)] as const),
    whole = vals.find(([, v]) => v === norm(s))
  if (whole) return [whole[0]]
  const out: number[] = []
  for (const part of s
    .split(/,|;|\band\b|\bthen\b|->|<|&/)
    .map(norm)
    .filter(Boolean)) {
    let hit = vals.filter(([, v]) => v === part)
    if (!hit.length && part.length >= 3) hit = vals.filter(([, v]) => (' ' + v + ' ').includes(' ' + part + ' '))
    if (hit.length !== 1) return null
    out.push(hit[0][0])
  }
  return out.length ? out : null
}
/** Grades an answer to a numbered-statement question without the AI: numbers, number words, "all"/"none" or the statements' own words. null = leave it to the AI. */
export function gradeList(stem: string, typed: string, accepts: string[], rejects: string[] = []): boolean | null {
  const n = listCount(stem)
  if (!n || /\bhow many\b/i.test(stem)) return null
  if (rejects.some(r => norm(r) === norm(typed))) return false
  const items = splitList(stem),
    got = picks(typed, n, items, false),
    keys = accepts.map(a => picks(a, n, items, true)).filter(k => k !== null) as (number[] | 'all')[]
  if (got === null || !keys.length) return null
  const ordered =
    /\b(rank|ranking|arrange|order (?:the|these)|in (?:order|increasing|decreasing|ascending|descending)|match|respectively|chronolog\w*|sequence them|in what order)\b/i.test(
      stem
    )
  const anyOrder = !ordered && /\b(identify|name|select|choose|indicate|which|list)\b/i.test(stem)
  const every = Array.from({ length: n }, (_, i) => i + 1),
    set = (a: number[]) => [...new Set(a)].sort().join()
  let unsure = false
  for (const k of keys) {
    if (ordered && (k === 'all' || got === 'all')) {
      if (k === got) return true
      continue
    }
    const a = got === 'all' ? every : got,
      b = k === 'all' ? every : k
    if (ordered) {
      if (a.join() === b.join()) return true
    } else if (set(a) === set(b)) {
      if (anyOrder || a.join() === b.join() || got === 'all' || k === 'all') return true
      unsure = true
    }
  }
  return unsure ? null : false
}
/** Shows an official list answer cleanly ("2, 3, 12" from a scanned packet becomes "2, 3, 1"). Other answers are returned unchanged. */
export function cleanListKey(stem: string, ans: string): string {
  const n = listCount(stem)
  if (!n || !/^\s*\d[\d\s,;&]*(and\s+\d+)?[\d\s,;]*(only\s*)?(\[.*)?$/i.test(ans)) return ans
  const k = picks(ans, n, null, true)
  if (!Array.isArray(k) || !k.length) return ans
  const junk = /\[/.test(ans) || (ans.match(/\d+/g) || []).some(d => d.length > 1)
  return junk ? k.join(', ') : ans
}
/** Told to every AI grader. */
export const LIST_RULE =
  'If the question lists numbered statements or items, a response may name them by number ("1 and 3", "13", "one, three", "first and third", "all", "none") or by their words: match each to the numbered list. Where the question asks to identify or choose, order does not matter but the set must be exactly right (none missing, none extra); where it asks to order, rank or match, the sequence must be exactly right.'
/** Multiple-choice questions whose choices only exist inside the text (no choices list) are given their choices, so they are never treated as short answer. */
function letterOf(ans: string, e: Choices): string | null {
  const l = pickLetter(ans, e)
  if (l) return l
  const m = /^\s*([WXYZ])\s*[).]/i.exec(ans)
  return m ? m[1].toUpperCase() : null // "X) $\\ce{...}$": the letter is enough
}
function withChoices(q: any): any {
  if (!q || typeof q.tu !== 'string') return q
  let o = q
  if (!(q.choices && typeof q.choices === 'object' && Object.keys(q.choices).length >= 2)) {
    const e = splitEmbedded(q.tu),
      ans = String(q.ans ?? '').trim(),
      l = e ? letterOf(ans, e) : null
    if (e && l) o = { ...o, choices: e, ans: l }
    else {
      const it = splitList(q.tu)
      if (it) o = { ...o, items: it }
    } // short answer with listed items: shown like choices, answered by typing
  }
  if (o.bn && !(o.bc && typeof o.bc === 'object' && Object.keys(o.bc).length >= 2)) {
    const e = splitEmbedded(String(o.bn)),
      ba = String(o.ba ?? '').trim(),
      l = e ? letterOf(ba, e) : null
    if (e && l) o = { ...o, bc: e, ba: l }
    else {
      const it = splitList(String(o.bn))
      if (it) o = { ...o, bitems: it }
    }
  }
  return o
}
/** Difficulty of the bonus: its own rating when it has one, otherwise the toss-up's. */
export const bonusD = (q: { d: number; bd?: number }) =>
  typeof q.bd === 'number' && Number.isFinite(q.bd) ? q.bd : q.d
/** Every question is either a toss-up only or a toss-up + bonus pair (the `qtype` field in the bank, 'tu' or 'pair'; worked out from the bonus when a question has none). Both kinds are rated the same way. */
export const qtypeOf = (q: { qtype?: string; bn?: string }): 'tu' | 'pair' =>
  q.bn || q.qtype === 'pair' ? 'pair' : 'tu'
export const qtypeLabel = (q: { qtype?: string; bn?: string }) =>
  qtypeOf(q) === 'pair' ? 'Toss-up + bonus' : 'Toss-up only'
/** Packet category labels that are one of the six subjects (not miscellaneous). Anything else a packet calls a category (General Science, X-Risk, Longtermism, Current Events...) is miscellaneous. */
export const CAT_SUBJECT: Record<string, string> = {
  math: 'math',
  mathematics: 'math',
  maths: 'math',
  physics: 'physics',
  biology: 'biology',
  'life science': 'biology',
  chemistry: 'chemistry',
  'earth and space': 'earth-space',
  'earth & space': 'earth-space',
  'earth science': 'earth-space',
  'earth and space science': 'earth-space',
  'earth-space': 'earth-space',
  astronomy: 'earth-space',
  energy: 'energy',
}
export const catKey = (c: any) =>
  String(c ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z& -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
export const catIsMisc = (c: any) => {
  const k = catKey(c)
  return !!k && !CAT_SUBJECT[k] && !/^(none|n\/a|na|unknown|subject|tossup|toss-up|bonus)$/.test(k)
}
/** Packet writers and checkers who signed answers, and the topic labels they added. */
const WRITERS = new Set(
  'AC MW DL NS DC ML AS GW KO AKa LY BZ DJ RSS ND JH SL JY MS SS ZZ YN YL HJ AlX PA CL SO SH SP YC WC RG EB RE SF DS ChatGPT ChatGPT/AE BZ/DJ ThS JS KW AT RuA RoA AdM EdH AnA ss'
    .split(' ')
    .concat(['Abhinav Senthil', 'Lishan Prado', 'Edwin He', 'Carl Liu', 'Adhrit'])
)
const TOPIC_TAG =
  /^(?:\d,\s*)?(?:space|geo|meteo|thrm|thry|thermo|astrophys|stellar|hydro|quantum|mech|mechanics|fluids?|relativity|optics(?:\/waves)?|geometric optics|solar system|solid|particle|gases|algebra|alg|nuclear|periodic|cosmo|cosmology|calc(?: i{1,3})?|astro|geometry|number theory|statistics|combinatorics|orbitals|acid\/base|galatic|metaphysics|equilibrum|solutions|kinetics|stoich|stock|topology|e&m|electro|math|modern|wave\/part\. dual\.|kinetic theory|gravitation|rotat\. dynamics|momentum|energy|temperature|stress and strain|particle physics|linear algebra|bonding|r&m|\d [A-Z]{2}|idk topic|[A-Z]{2} MDE)(?:,\s*(?:\d|CT|GW))?$/i
const isTag = (x: string) =>
  /\bW:/.test(x) ||
  /^[A-Z]{2};[^\]]*\b[A-Za-z]+-[A-Z]+$/.test(x) ||
  TOPIC_TAG.test(x) ||
  x.split(/[,;]/).some(p => WRITERS.has(p.trim()))
/** Takes packet-writer tags ("[W: JW, E: EB; Finals]", "[LY, python]") and pronunciation guides ("[al-BEE-doh]") out of an official answer. Brackets that are part of the answer (intervals, matrices, concentrations, complex ions, electron configurations) stay. */
export const cleanAnswer = (s: string) => {
  let t = String(s ?? '')
  // a writer tag ends the answer: whatever follows it is the writer's name or a repeat of the answer
  for (const m of t.matchAll(/\[([^\[\]]*(?:\$[^$]*\$[^\[\]]*)?)\]/g)) {
    const before = t.slice(0, m.index)
    if (!before.trim() || (!/[\s$\]]$/.test(before) && !/^\s*W:|^(?:EB|RE);|^(?:AdM|RoA|RuA)$/.test(m[1]))) continue
    if ((before.split('$').length - 1) % 2) continue // inside maths
    if (isTag(m[1].trim())) {
      t = before
      break
    }
  }
  t = t
    .replace(/(?<=\S)\s*\$\\ce\{\[(?:KO|YN|ArK|NS|SP|YC|SO|WC|SS|KF|ThS)\][^$]*\}.*$/, '')
    .replace(/\s*\[(?:read(?: as)?: )?[A-Za-z’']+(?:-[A-Za-z’']+)+(?: [A-Za-z’'-]+)*\]/gi, '')
    .replace(/\s*\[[A-Za-z’']+(?:-[A-Za-z’']+)*(?:[ -][A-Z]{2,}[A-Za-z’'-]*)+\]/g, '')
    .replace(/\s*\[(?=[^\]]*[A-Z]{2})[A-Za-z’']+(?:[- ][A-Za-z’']+)+\]/g, '')
    .trim()
  return t || String(s ?? '').trim()
}
export function sanitizeQ(q: any): any | null {
  if (q && typeof q === 'object')
    q = {
      ...q,
      ...(typeof q.ans === 'string' ? { ans: cleanAnswer(q.ans) } : {}),
      ...(typeof q.ba === 'string' ? { ba: cleanAnswer(q.ba) } : {}),
    }
  q = withChoices(q)
  if (q && typeof q === 'object') {
    // friendlier spellings of the earliest realistic buzz point: a number = words read before it, text = the opening words
    const e = q.earliest ?? q.earliestBuzz ?? q.earliest_buzz
    if (e !== undefined && e !== null && e !== '') {
      q = { ...q }
      if (typeof e === 'number' || /^\s*\d+\s*$/.test(String(e))) q.ebi = Number(e)
      else q.eb = String(e)
    }
    if (typeof q.ebi === 'string') q = { ...q, ebi: /^\s*\d+\s*$/.test(q.ebi) ? Number(q.ebi) : undefined }
  }
  if (
    !q ||
    typeof q.tu !== 'string' ||
    !q.tu.trim() ||
    !['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy'].includes(q.sub)
  )
    return null
  const dn = Number(q.d),
    o: any = {
      ...q,
      energy: undefined,
      tu: fixTex(q.tu.trim()),
      dr: q.dr === true,
      d: Number.isFinite(dn) ? Math.round(Math.min(10, Math.max(0, dn)) * 1000) / 1000 : 5,
      bd:
        Number.isFinite(Number(q.bd)) && q.bd !== null && q.bd !== '' && String(q.bn || '').trim()
          ? Math.round(Math.min(10, Math.max(0, Number(q.bd))) * 1000) / 1000
          : undefined,
    },
    rawAns = fixTex(String(q.ans ?? '').trim())
  if (!rawAns) return null
  const ch: Choices | null =
    q.choices && typeof q.choices === 'object' && Object.keys(q.choices).length >= 2 ? q.choices : null
  if (ch) {
    const L = pickLetter(rawAns, ch)
    if (!L) return null
    o.ans = L
    delete o.ax
    delete o.nx
    o.choices = Object.fromEntries(Object.entries(ch).map(([k, v]) => [k, fixTex(String(v))]))
  } else {
    delete o.choices
    const s = splitAnswer(rawAns)
    if (!s.ans) return null
    o.ans = cleanListKey(o.tu, s.ans)
    const ax = [...(Array.isArray(q.ax) ? q.ax : []), ...s.ax].map(x => fixTex(String(x))),
      nx = [...(Array.isArray(q.nx) ? q.nx : []), ...s.nx].map(x => fixTex(String(x)))
    if (ax.length) o.ax = ax
    else delete o.ax
    if (nx.length) o.nx = nx
    else delete o.nx
  }
  if (o.bn) {
    o.bn = fixTex(String(o.bn))
    const ba = fixTex(String(q.ba ?? '').trim()),
      bch: Choices | null = q.bc && typeof q.bc === 'object' && Object.keys(q.bc).length >= 2 ? q.bc : null
    if (bch) {
      const L = pickLetter(ba, bch)
      if (L) {
        o.ba = L
        o.bc = Object.fromEntries(Object.entries(bch).map(([k, v]) => [k, fixTex(String(v))]))
        delete o.bx
        delete o.bnx
      } else {
        delete o.bn
        delete o.bc
        delete o.ba
        delete o.bx
        delete o.bnx
      }
    } else if (ch && /^[WXYZ]$/i.test(ba)) {
      o.ba = ba.toUpperCase()
      delete o.bc
      delete o.bx
      delete o.bnx
    } // older data: a letter answer on the toss-up's own choices
    else {
      const s = splitAnswer(ba)
      if (s.ans) {
        o.ba = cleanListKey(o.bn, s.ans)
        delete o.bc
        o.bx = [...(Array.isArray(q.bx) ? q.bx : []), ...s.ax].map(x => fixTex(String(x))).slice(0, 8)
        o.bnx = [...(Array.isArray(q.bnx) ? q.bnx : []), ...s.nx].map(x => fixTex(String(x))).slice(0, 8)
      } else {
        delete o.bn
        delete o.bc
        delete o.ba
        delete o.bx
        delete o.bnx
      }
    }
  } else {
    delete o.bc
    delete o.ba
    delete o.bx
    delete o.bnx
  }
  // A packet category that is itself one of the six subjects (e.g. "EARTH AND SPACE") is not miscellaneous, whatever flagged it; real misc categories (X-Risk, Longtermism, General Science...) keep their own name in origSub.
  const osub = CAT_SUBJECT[catKey(q.origSub)]
  if (osub && q.gs !== true && q.misc === true) {
    delete o.misc
    o.sub = osub
    o.dr = q.dr === true
    if (o.sub !== q.sub) o.k = q.k || qkey({ sub: q.sub, tu: o.tu })
  } else if (q.misc === true || q.gs === true || (!osub && catIsMisc(q.origSub) && q.ai !== true)) {
    o.misc = true
    o.dr = false
    o.ai = false
  } else delete o.misc // miscellaneous = no rating; `sub` stays the original subject
  if (o.sub !== 'chemistry') {
    // PDFs lose superscripts: a variable like x2 or w2 means x squared. The id stays that of the original text so saved ratings still match.
    const tu = fixExp(o.tu)
    if (tu !== o.tu) {
      o.k = q.k || qkey({ sub: o.sub, tu: o.tu })
      o.tu = tu
    }
    if (o.bn) o.bn = fixExp(o.bn)
    for (const f of ['choices', 'bc'])
      if (o[f]) o[f] = Object.fromEntries(Object.entries(o[f]).map(([k, v]) => [k, fixExp(String(v))]))
  }
  {
    const bt = String(q.bt ?? '')
      .replace(/[$\\{}]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (o.bn && bt) o.bt = longTopic(bt) ? shortTopic(bt) : bt
    else delete o.bt
  }
  o.qtype = o.bn ? 'pair' : 'tu'
  return o
}
const MATHRE = /(\$\$[\s\S]+?\$\$|\$[^$]*\$)/g
/** In text outside $...$, a lone lowercase variable followed by a digit 2-9 (x2, w2, y2) becomes an exponent ($x^{2}$). Not used for chemistry, where H2O-style digits are subscripts (see rerate.ts). */
export const fixExp = (s: string): string =>
  String(s ?? '')
    .split(MATHRE)
    .map((p, i) =>
      i % 2
        ? p
        : p.replace(
            /(^|[^A-Za-z0-9\\^_{}])([a-z])([2-9])(?![0-9A-Za-z]|\.\d)/g,
            (_m, pre, l, d) => `${pre}$${l}^{${d}}$`
          )
    )
    .join('')
/** True if text outside $...$ still has a letter glued to a digit (H2SO4, x2, Ca2+): lost sub/superscripts. */
export const hasPlainDigits = (s?: string | null): boolean =>
  !!s && s.split(MATHRE).some((p, i) => i % 2 === 0 && /[A-Za-z][0-9]/.test(p))

export interface Meta {
  src: string
  year: string
  set: string
  rnd: string
}
/** Best-effort guess from a file name like NSB_2024_Regionals_Round1.pdf */
export function metaFromName(name: string): Meta {
  const t = name
    .replace(/\.[^.]+$/, '')
    .split(/[\s_\-.]+/)
    .filter(Boolean)
  const yi = t.findIndex(x => /^(19|20)\d{2}$/.test(x)),
    ri = t.findIndex(x => /^(r|rd|round)\d+$/i.test(x) || /^round$/i.test(x)),
    bare = ri >= 0 && /^round$/i.test(t[ri])
  const rnd = ri < 0 ? '' : (bare ? 'Round ' + (t[ri + 1] || '') : 'Round ' + t[ri].replace(/\D/g, '')).trim()
  return {
    src: t[0] || 'Unknown',
    year: yi >= 0 ? t[yi] : '',
    set: t.filter((_, i) => i !== 0 && i !== yi && i !== ri && !(bare && i === ri + 1)).join(' '),
    rnd,
  }
}
/** Source / year / set / round of a stored question (older uploads fall back to the packet's file name). */
export const qMeta = (q: Question): Meta =>
  q.src ? { src: q.src, year: q.year || '', set: q.set || '', rnd: q.rnd || '' } : metaFromName(q.pk || 'Unknown')

/** Short stable id for a question (subject + text). Ratings are attached to questions by this id. */
export function qkey(q: { sub: string; tu: string; k?: string }): string {
  if (q.k) return q.k
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57
  const s = q.sub + '|' + q.tu
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** How many opening words of `tu` the AI's "earliest buzz" prefix `eb` covers (0 if it doesn't match the question text). */
export function prefixCount(tu: string, eb?: string): number {
  if (!eb) return 0
  const a = tokenize(tu),
    b = tokenize(eb),
    n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  let m = 0
  while (m < b.length && m < a.length && n(a[m]) === n(b[m])) m++
  return m >= Math.max(1, Math.floor(b.length * 0.8)) ? m : 0
}

/** Subtopics must be short names (under 5 words), like "Linear algebra". */
export const topicWords = (t: unknown) =>
  String(t ?? '')
    .replace(/\$[^$]*\$/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length
export const longTopic = (t: unknown) => topicWords(t) >= 5
const TSTOP = new Set(
  'a an the of to in on at for from by with and or as is are was were be been which what who whom whose when where why how that this these those following according give given find select choose identify name best most main one all both each following: following, w) x) y) z) its their his her it into than then also about during under over'.split(
    ' '
  )
)
/** Offline fallback used until the AI has given a question a proper subtopic: the first few meaningful words of the old text. */
export function shortTopic(t: unknown): string {
  const w = String(t ?? '')
    .replace(/\$[^$]*\$/g, ' ')
    .replace(/[^A-Za-z0-9' -]+/g, ' ')
    .split(/\s+/)
    .filter(x => x && !TSTOP.has(x.toLowerCase()))
  const out = w.slice(0, 3).join(' ')
  return out ? out[0].toUpperCase() + out.slice(1) : 'General'
}

/** What identifies an explanation: the question as printed, choices included, and its official answer. */
export function exArgs(
  stem: string,
  choices: Record<string, string> | null | undefined,
  ans: string
): [string, string] {
  const c = choices
    ? Object.entries(choices)
        .map(([k, v]) => `${k}) ${v}`)
        .join(' ')
    : ''
  return [c ? `${stem} ${c}` : stem, choices && choices[ans] ? `${ans}) ${choices[ans]}` : String(ans)]
}
