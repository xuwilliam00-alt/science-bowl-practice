import type { Question } from "./types"
/** Deterministic word-reveal schedule (ms from start for each word). Shared by the client and the Worker so both agree on where a buzz landed. */
/** Splits text into spoken "words"; a $...$ LaTeX formula stays in one piece so it is never shown half-drawn. */
export const tokenize = (s: string): string[] => String(s ?? '').match(/(?:\$[^$]*\$|\S)+/g) || []
/** Rough spoken length of a word (LaTeX commands count for less than their characters). */
export const spoken = (w: string) => w.includes('$') ? Math.max(3, w.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}$\\^_]/g, '').length * .7) : w.length
/** A subtle breath before each answer choice (W) X) Y) Z)), so the choices don't run together. */
export const CHOICE_PAUSE = 380
export function readTimes(text: string, wpm: number): number[] {
  let t = 400
  return tokenize(text).map(w => { t += (/^[WXYZ]\)$/.test(w) ? CHOICE_PAUSE : 0) + 60000 / wpm * (1 + spoken(w) / 25) + (/[.?!]$/.test(w) ? 260 : /[,;:]$/.test(w) ? 130 : 0); return t })
}

export type Choices = Record<string, string>
/** What is read aloud: the stem, then each choice as "W) ...", all at the same pace. `nq` = words in the stem; `starts` = where each choice begins. */
export function readText(stem: string, choices?: Choices | null) {
  // Older packet imports embed W/X/Y/Z choices in the stem as well as in the choices object.
  // Strip that embedded tail so the choices are read exactly once from the structured choices.
  const k0 = choices ? Object.keys(choices)[0] : '', cleanStem = choices ? String(stem).replace(/\u200b/g, ' ').replace(new RegExp('\\s+' + (k0 || 'W') + '\\)\\s[\\s\\S]*$', 'i'), '').trim() : stem
  const w = tokenize(cleanStem), words = [...w], starts: number[] = []
  if (choices) for (const [k, v] of Object.entries(choices)) { starts.push(words.length); words.push(k + ')', ...tokenize(String(v))) }
  return { words, nq: w.length, starts, text: words.join(' ') }
}
/** The first n words, with each choice on its own line. */
export const showWords = (w: string[], n: number, starts: number[]) => w.slice(0, n).map((x, i) => (starts.includes(i) ? '\n' : i ? ' ' : '') + x).join('')
/** A bonus is multiple choice if it has its own choices (older data: a letter answer that uses the toss-up's choices). null = short answer. */
export const bonusChoices = (q: any): Choices | null => q.bc || (/^[WXYZ]$/i.test(String(q.ba || '').trim()) ? q.choices || null : null)
/** Normalize common LaTeX answer notation into keyboard-friendly equivalents before grading. */
export const answerPlain = (s: string) => String(s ?? '').replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2').replace(/\\(?:sqrt)\s*\{([^{}]*)\}/g, 'sqrt($1)').replace(/\\(?:mathrm|text|operatorname|ce)\s*\{([^{}]*)\}/g, '$1').replace(/\\times/g, '*').replace(/\\cdot/g, '*').replace(/\\div/g, '/').replace(/\\pi/g, 'pi').replace(/\\degree/g, ' deg ').replace(/\\pm/g, '+/-').replace(/\\([a-zA-Z]+)(?![a-zA-Z])/g, '$1').replace(/[{}]/g, '').replace(/\\/g, '').replace(/\$+/g, '').replace(/\s+/g, ' ').trim()
export const norm = (s: string) => answerPlain(s).toLowerCase().replace(/\s+and\s+/g, ', ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9.+\-/^*() ]/g, ' ').replace(/\b(the|a|an)\b/g, ' ').replace(/\s+/g, ' ').trim()
/** Forgiving comparison used when the AI judge is unavailable. */
export const loose = (typed: string, accepts: string[]) => { const t = norm(typed); return !!t && accepts.some(a => { const n = norm(a); return n === t || (t.length >= 4 && n.length >= 4 && (n.includes(t) || t.includes(n)) && Math.min(n.length, t.length) / Math.max(n.length, t.length) > .6) }) }
/** true/false when the answer is obvious (letter, exact text, or a different choice); null when an AI judge should decide. */
export function quickGrade(typed: string, accepts: string[], choices: Choices | null, key: string, rejects: string[] = []): boolean | null {
  const t = typed.trim(); if (!t) return false
  if (choices && /^[wxyz]\)?$/i.test(t)) return t[0].toUpperCase() === key
  const n = norm(t); if (!n) return false
  if (rejects.some(r => norm(r) === n)) return false
  if (accepts.some(a => norm(a) === n)) return true
  if (choices && Object.entries(choices).some(([k, v]) => k !== key && norm(v) === n)) return false
  return null
}

const ANN = /\s*[\(\[]?\s*(?:do not accept|don'?t accept|also accept|accept|either order|prompt on|prompt)\b[^\)\]]*(?:[\)\]]|$)/gi
/** Splits "ANSWER (also accept: X or Y) (do not accept: Z)" into the answer, extra accepted answers and rejected answers. */
export function splitAnswer(raw: string) {
  const ax: string[] = [], nx: string[] = []
  const ans = String(raw ?? '').replace(ANN, m => {
    const t = m.replace(/^[\s\(\[]+|[\)\]\s]+$/g, ''), kind = (t.match(/^(do not accept|don'?t accept|also accept|accept|either order|prompt on|prompt)/i) || [''])[0].toLowerCase()
    const list = t.slice(kind.length).replace(/^[\s:,-]+/, '').split(/\s+or\s+|;|,/i).map(s => s.trim()).filter(Boolean)
    if (/^(do not|don)/.test(kind)) nx.push(...list); else if (/accept/.test(kind)) ax.push(...list)
    return ''
  }).replace(/\s+/g, ' ').trim()
  return { ans, ax, nx }
}
const pickLetter = (a: string, ch: Choices) => {
  const m = a.match(/^([WXYZ])\s*[\)\.:]/i) || a.match(/^([WXYZ])$/i), L = m && m[1].toUpperCase(); if (L && ch[L] !== undefined) return L
  const body = norm(a.replace(/^[WXYZ]\s*[\)\.:]\s*/i, '')), hit = Object.entries(ch).find(([, v]) => norm(String(v)) === body); return hit ? hit[0] : null
}
/** A model that forgot to double its backslashes in JSON turns "\frac" into a form feed + "rac". Put those back. */
export const fixTex = (s: string) => s.replace(/\f/g, '\\f').replace(/\x08/g, '\\b').replace(/\v/g, '\\v')
/** Makes any stored question safe to use (or returns null if it can't be): fixes answers like "X) 5", splits "(do not accept …)" notes, keeps short-answer toss-ups and bonuses. */
/** Splits "... W) a X) b Y) c Z) d" into its four choices (or null). */
export function splitEmbedded(text: string): Choices | null {
  const re = /(?:^|\s)([WXYZ])\)\s/g, pos: { k: string; at: number; end: number }[] = []; let m: RegExpExecArray | null
  while ((m = re.exec(text))) pos.push({ k: m[1], at: m.index, end: m.index + m[0].length })
  const i = pos.findIndex((p, j) => p.k === 'W' && pos.slice(j, j + 4).map(x => x.k).join('') === 'WXYZ'); if (i < 0) return null
  const out: Choices = {}; for (let j = 0; j < 4; j++) { const a = pos[i + j], end = j < 3 ? pos[i + j + 1].at : text.length; out[a.k] = text.slice(a.end, end).trim(); if (!out[a.k]) return null }
  return out
}
/** Questions that ask for the COORDINATES of an intercept need an ordered pair, so a bare number such as "5" is rejected outright. */
export function rejectsBareNumber(question: string, typed: string): boolean {
  const q = String(question ?? '').replace(/\$/g, ' ').replace(/\b[xyz][-\u2010-\u2015\s]+coordinates?\b/gi, ' ') // "the y-coordinate of the y-intercept" asks for a single number
  if (!(/\bcoordinates?\b[^.?]*\bintercepts?\b/i.test(q) || /\bintercepts?\b[^.?]*\b(?:coordinates?|ordered pairs?)\b/i.test(q))) return false
  const t = String(typed ?? '').trim(); if (!t) return false
  return !(/[,;]/.test(t) || /\band\b/i.test(t) || /\(\s*[-+\w./]+\s+[-+\w./]+\s*\)/.test(t)) // no pair: a single number or "x = 3"
}
/** A short-answer question that lists items to work with ("Order the following ...: 1) a; 2) b; 3) c", "Identify all of the following ..."). Returns the items keyed "1", "2", ... or null. */
export function splitList(text: string): Choices | null {
  const t = String(text ?? '').replace(/\u200b/g, ' '), pos: { k: string; at: number; end: number }[] = []; let m: RegExpExecArray | null
  const re2 = /(?:(?<=[\s:;,.])|^)(\d)\)\s*/g
  while ((m = re2.exec(t))) pos.push({ k: m[1], at: m.index, end: m.index + m[0].length })
  const first = pos.findIndex(p => p.k === '1'); if (first < 0) return null
  const before = t.slice(0, pos[first].at).trimEnd(); if (!/[:.?!—–-]$/.test(before)) return null // the list must follow a sentence or colon, otherwise it's maths like (x + 1) 2
  const seq: typeof pos = []; for (const p of pos.slice(first)) if (+p.k === seq.length + 1) seq.push(p)
  if (seq.length < 2) return null
  const out: Choices = {}
  for (let j = 0; j < seq.length; j++) { const end = j + 1 < seq.length ? seq[j + 1].at : t.length; const v = t.slice(seq[j].end, end).trim().replace(/[;,]\s*$/, '').replace(/\.\s*$/, ''); if (!/[A-Za-z]{3}/.test(v) && !/\$/.test(v)) return null; out[seq[j].k] = v }
  return out
}
/** Multiple-choice questions whose choices only exist inside the text (no choices list) are given their choices, so they are never treated as short answer. */
function letterOf(ans: string, e: Choices): string | null {
  const l = pickLetter(ans, e); if (l) return l
  const m = /^\s*([WXYZ])\s*[).]/i.exec(ans); return m ? m[1].toUpperCase() : null // "X) $\\ce{...}$": the letter is enough
}
function withChoices(q: any): any {
  if (!q || typeof q.tu !== 'string') return q
  let o = q
  if (!(q.choices && typeof q.choices === 'object' && Object.keys(q.choices).length >= 2)) {
    const e = splitEmbedded(q.tu), ans = String(q.ans ?? '').trim(), l = e ? letterOf(ans, e) : null
    if (e && l) o = { ...o, choices: e, ans: l }
    else { const it = splitList(q.tu); if (it) o = { ...o, items: it } } // short answer with listed items: shown like choices, answered by typing
  }
  if (o.bn && !(o.bc && typeof o.bc === 'object' && Object.keys(o.bc).length >= 2)) {
    const e = splitEmbedded(String(o.bn)), ba = String(o.ba ?? '').trim(), l = e ? letterOf(ba, e) : null
    if (e && l) o = { ...o, bc: e, ba: l }
    else { const it = splitList(String(o.bn)); if (it) o = { ...o, bitems: it } }
  }
  return o
}
/** Difficulty of the bonus: its own rating when it has one, otherwise the toss-up's. */
export const bonusD = (q: { d: number; bd?: number }) => (typeof q.bd === 'number' && Number.isFinite(q.bd) ? q.bd : q.d)
/** Every question is either a toss-up only or a toss-up + bonus pair (the `qtype` field in the bank, 'tu' or 'pair'; worked out from the bonus when a question has none). Both kinds are rated the same way. */
export const qtypeOf = (q: { qtype?: string; bn?: string }): 'tu' | 'pair' => q.bn || q.qtype === 'pair' ? 'pair' : 'tu'
export const qtypeLabel = (q: { qtype?: string; bn?: string }) => qtypeOf(q) === 'pair' ? 'Toss-up + bonus' : 'Toss-up only'
/** Packet category labels that are one of the six subjects (not miscellaneous). Anything else a packet calls a category (General Science, X-Risk, Longtermism, Current Events...) is miscellaneous. */
export const CAT_SUBJECT: Record<string, string> = { 'math': 'math', 'mathematics': 'math', 'maths': 'math', 'physics': 'physics', 'biology': 'biology', 'life science': 'biology', 'chemistry': 'chemistry', 'earth and space': 'earth-space', 'earth & space': 'earth-space', 'earth science': 'earth-space', 'earth and space science': 'earth-space', 'earth-space': 'earth-space', 'astronomy': 'earth-space', 'energy': 'energy' }
export const catKey = (c: any) => String(c ?? '').trim().toLowerCase().replace(/[^a-z& -]+/g, ' ').replace(/\s+/g, ' ').trim()
export const catIsMisc = (c: any) => { const k = catKey(c); return !!k && !CAT_SUBJECT[k] && !/^(none|n\/a|na|unknown|subject|tossup|toss-up|bonus)$/.test(k) }
export function sanitizeQ(q: any): any | null {
  q = withChoices(q)
  if (q && typeof q === 'object') { // friendlier spellings of the earliest realistic buzz point: a number = words read before it, text = the opening words
    const e = q.earliest ?? q.earliestBuzz ?? q.earliest_buzz
    if (e !== undefined && e !== null && e !== '') { q = { ...q }; if (typeof e === 'number' || /^\s*\d+\s*$/.test(String(e))) q.ebi = Number(e); else q.eb = String(e) }
    if (typeof q.ebi === 'string') q = { ...q, ebi: /^\s*\d+\s*$/.test(q.ebi) ? Number(q.ebi) : undefined }
  }
  if (!q || typeof q.tu !== 'string' || !q.tu.trim() || !['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy'].includes(q.sub)) return null
  const dn = Number(q.d), o: any = { ...q, energy: undefined, tu: fixTex(q.tu.trim()), dr: q.dr === true, d: Number.isFinite(dn) ? Math.round(Math.min(10, Math.max(0, dn)) * 1000) / 1000 : 5, bd: Number.isFinite(Number(q.bd)) && q.bd !== null && q.bd !== '' && String(q.bn || '').trim() ? Math.round(Math.min(10, Math.max(0, Number(q.bd))) * 1000) / 1000 : undefined }, rawAns = fixTex(String(q.ans ?? '').trim()); if (!rawAns) return null
  const ch: Choices | null = q.choices && typeof q.choices === 'object' && Object.keys(q.choices).length >= 2 ? q.choices : null
  if (ch) { const L = pickLetter(rawAns, ch); if (!L) return null; o.ans = L; delete o.ax; delete o.nx; o.choices = Object.fromEntries(Object.entries(ch).map(([k, v]) => [k, fixTex(String(v))])) }
  else { delete o.choices; const s = splitAnswer(rawAns); if (!s.ans) return null; o.ans = s.ans; const ax = [...(Array.isArray(q.ax) ? q.ax : []), ...s.ax].map(x => fixTex(String(x))), nx = [...(Array.isArray(q.nx) ? q.nx : []), ...s.nx].map(x => fixTex(String(x))); if (ax.length) o.ax = ax; else delete o.ax; if (nx.length) o.nx = nx; else delete o.nx }
  if (o.bn) {
    o.bn = fixTex(String(o.bn)); const ba = fixTex(String(q.ba ?? '').trim()), bch: Choices | null = q.bc && typeof q.bc === 'object' && Object.keys(q.bc).length >= 2 ? q.bc : null
    if (bch) { const L = pickLetter(ba, bch); if (L) { o.ba = L; o.bc = Object.fromEntries(Object.entries(bch).map(([k, v]) => [k, fixTex(String(v))])); delete o.bx; delete o.bnx } else { delete o.bn; delete o.bc; delete o.ba; delete o.bx; delete o.bnx } }
    else if (ch && /^[WXYZ]$/i.test(ba)) { o.ba = ba.toUpperCase(); delete o.bc; delete o.bx; delete o.bnx } // older data: a letter answer on the toss-up's own choices
    else { const s = splitAnswer(ba); if (s.ans) { o.ba = s.ans; delete o.bc; o.bx = [...(Array.isArray(q.bx) ? q.bx : []), ...s.ax].map(x => fixTex(String(x))).slice(0, 8); o.bnx = [...(Array.isArray(q.bnx) ? q.bnx : []), ...s.nx].map(x => fixTex(String(x))).slice(0, 8) } else { delete o.bn; delete o.bc; delete o.ba; delete o.bx; delete o.bnx } }
  } else { delete o.bc; delete o.ba; delete o.bx; delete o.bnx }
  // A packet category that is itself one of the six subjects (e.g. "EARTH AND SPACE") is not miscellaneous, whatever flagged it; real misc categories (X-Risk, Longtermism, General Science...) keep their own name in origSub.
  const osub = CAT_SUBJECT[catKey(q.origSub)]
  if (osub && q.gs !== true && q.misc === true) { delete o.misc; o.sub = osub; o.dr = q.dr === true; if (o.sub !== q.sub) o.k = q.k || qkey({ sub: q.sub, tu: o.tu }) }
  else if (q.misc === true || q.gs === true || (!osub && catIsMisc(q.origSub) && q.ai !== true)) { o.misc = true; o.dr = false; o.ai = false } else delete o.misc // miscellaneous = no rating; `sub` stays the original subject
  if (o.sub !== 'chemistry') { // PDFs lose superscripts: a variable like x2 or w2 means x squared. The id stays that of the original text so saved ratings still match.
    const tu = fixExp(o.tu); if (tu !== o.tu) { o.k = q.k || qkey({ sub: o.sub, tu: o.tu }); o.tu = tu }
    if (o.bn) o.bn = fixExp(o.bn)
    for (const f of ['choices', 'bc']) if (o[f]) o[f] = Object.fromEntries(Object.entries(o[f]).map(([k, v]) => [k, fixExp(String(v))]))
  }
  { const bt = String(q.bt ?? '').replace(/[$\\{}]/g, '').replace(/\s+/g, ' ').trim(); if (o.bn && bt) o.bt = longTopic(bt) ? shortTopic(bt) : bt; else delete o.bt }
  o.qtype = o.bn ? 'pair' : 'tu'
  return o
}
const MATHRE = /(\$\$[\s\S]+?\$\$|\$[^$]*\$)/g
/** In text outside $...$, a lone lowercase variable followed by a digit 2-9 (x2, w2, y2) becomes an exponent ($x^{2}$). Not used for chemistry, where H2O-style digits are subscripts (see rerate.ts). */
export const fixExp = (s: string): string => String(s ?? '').split(MATHRE).map((p, i) => i % 2 ? p : p.replace(/(^|[^A-Za-z0-9\\^_{}])([a-z])([2-9])(?![0-9A-Za-z]|\.\d)/g, (_m, pre, l, d) => `${pre}$${l}^{${d}}$`)).join('')
/** True if text outside $...$ still has a letter glued to a digit (H2SO4, x2, Ca2+): lost sub/superscripts. */
export const hasPlainDigits = (s?: string | null): boolean => !!s && s.split(MATHRE).some((p, i) => i % 2 === 0 && /[A-Za-z][0-9]/.test(p))

export interface Meta { src: string; year: string; set: string; rnd: string }
/** Best-effort guess from a file name like NSB_2024_Regionals_Round1.pdf */
export function metaFromName(name: string): Meta {
  const t = name.replace(/\.[^.]+$/, '').split(/[\s_\-.]+/).filter(Boolean)
  const yi = t.findIndex(x => /^(19|20)\d{2}$/.test(x)), ri = t.findIndex(x => /^(r|rd|round)\d+$/i.test(x) || /^round$/i.test(x)), bare = ri >= 0 && /^round$/i.test(t[ri])
  const rnd = ri < 0 ? '' : (bare ? 'Round ' + (t[ri + 1] || '') : 'Round ' + t[ri].replace(/\D/g, '')).trim()
  return { src: t[0] || 'Unknown', year: yi >= 0 ? t[yi] : '', set: t.filter((_, i) => i !== 0 && i !== yi && i !== ri && !(bare && i === ri + 1)).join(' '), rnd }
}
/** Source / year / set / round of a stored question (older uploads fall back to the packet's file name). */
export const qMeta = (q: Question): Meta => q.src ? { src: q.src, year: q.year || '', set: q.set || '', rnd: q.rnd || '' } : metaFromName(q.pk || 'Unknown')

/** Short stable id for a question (subject + text). Ratings are attached to questions by this id. */
export function qkey(q: { sub: string; tu: string; k?: string }): string {
  if (q.k) return q.k
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57; const s = q.sub + '|' + q.tu
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677) }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** How many opening words of `tu` the AI's "earliest buzz" prefix `eb` covers (0 if it doesn't match the question text). */
export function prefixCount(tu: string, eb?: string): number {
  if (!eb) return 0
  const a = tokenize(tu), b = tokenize(eb), n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ''); let m = 0
  while (m < b.length && m < a.length && n(a[m]) === n(b[m])) m++
  return m >= Math.max(1, Math.floor(b.length * .8)) ? m : 0
}

/** Subtopics must be short names (under 5 words), like "Linear algebra". */
export const topicWords = (t: unknown) => String(t ?? '').replace(/\$[^$]*\$/g, ' ').split(/\s+/).filter(Boolean).length
export const longTopic = (t: unknown) => topicWords(t) >= 5
const TSTOP = new Set('a an the of to in on at for from by with and or as is are was were be been which what who whom whose when where why how that this these those following according give given find select choose identify name best most main one all both each following: following, w) x) y) z) its their his her it into than then also about during under over'.split(' '))
/** Offline fallback used until the AI has given a question a proper subtopic: the first few meaningful words of the old text. */
export function shortTopic(t: unknown): string {
  const w = String(t ?? '').replace(/\$[^$]*\$/g, ' ').replace(/[^A-Za-z0-9' -]+/g, ' ').split(/\s+/).filter(x => x && !TSTOP.has(x.toLowerCase()))
  const out = w.slice(0, 3).join(' '); return out ? out[0].toUpperCase() + out.slice(1) : 'General'
}
