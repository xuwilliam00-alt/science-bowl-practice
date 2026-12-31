// Background AI check of reported questions, run on a moderator's device. It may fix FORMATTING (LaTeX, units, spacing, choice layout)
// and the ANSWER KEY / accepted answers. It may never change the wording: any reply whose words differ from the original is thrown away.
import { aiJson, store, isMod } from './platform'
import { addRepLog, getDriveLink, isModAccount, listReports, recoverFromDrive } from './account'
import { qMeta } from './read'
import { qkey } from './read'
import type { Question } from './types'

const ON = 'bl-autofix-on',
  NOTES = 'bl-autofix-notes',
  DONE = 'bl-autofix-done'
/** Moderators can switch the background AI review of reports on or off (kept in this browser; on by default). */
export const autoFixOn = (): boolean => {
  try {
    return localStorage.getItem(ON) !== '0'
  } catch {
    return true
  }
}
export const setAutoFixOn = (on: boolean) => {
  try {
    localStorage.setItem(ON, on ? '1' : '0')
  } catch {
    /* optional */
  }
}
export interface AfNote {
  fixed: boolean
  why: string
  at: number
}
/** What the AI decided for each report (a short reason when it did not fix anything). */
export const afNotes = (): Record<string, AfNote> => {
  try {
    return JSON.parse(localStorage.getItem(NOTES) || '{}')
  } catch {
    return {}
  }
}
const setNote = (id: string, n: AfNote) => {
  try {
    const d = afNotes()
    d[id] = n
    const ks = Object.keys(d)
    if (ks.length > 600) for (const k of ks.slice(0, 100)) delete d[k]
    localStorage.setItem(NOTES, JSON.stringify(d))
  } catch {
    /* optional */
  }
}
/** The id a report has in the moderator list, the same everywhere. */
export const reportId = (r: any, i: number, server: boolean) =>
  server ? 's' + r.id : 'l' + (r.at || i) + (r.key || '')
const doneSet = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(DONE) || '{}')
  } catch {
    return {}
  }
}
const mark = (id: string) => {
  try {
    const d = doneSet()
    d[id] = Date.now()
    const ks = Object.keys(d)
    if (ks.length > 800) for (const k of ks.slice(0, 200)) delete d[k]
    localStorage.setItem(DONE, JSON.stringify(d))
  } catch {
    /* optional */
  }
}
/** Only the words: LaTeX markup, dollar signs, spacing, punctuation and case are ignored, so formatting fixes pass and rewording does not. */
export const wordsOf = (s: unknown): string =>
  String(s ?? '')
    .replace(/\\(?:text|mathrm|mathbf|textbf|textit|emph|mathit)\b/g, '')
    .replace(/\\[a-zA-Z]+/g, m => m.toLowerCase())
    .replace(/[$\\{}^_~]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()
const FIELDS = ['tu', 'choices', 'ans', 'ax', 'bn', 'bc', 'ba', 'bx'] as const
const sameWords = (a: any, b: any): boolean => {
  if (a == null && b == null) return true
  if (typeof a === 'object' || typeof b === 'object') {
    if (!a || !b) return !a && !b
    const ks = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const k of ks) if (wordsOf(a[k]) !== wordsOf(b[k])) return false
    return true
  }
  return wordsOf(a) === wordsOf(b)
}
/** Returns whether a fix was applied and, when not, the reason. */
export async function autoFixOne(
  q: Question,
  note: string,
  part: 'tu' | 'bn' = 'tu'
): Promise<{ fixed: boolean; why: string }> {
  const cur: any = {}
  for (const k of FIELDS) if ((q as any)[k] !== undefined) cur[k] = (q as any)[k]
  const reason = String(note || '')
    .trim()
    .slice(0, 600)
  const prompt = `You repair a reported Science Bowl question. THE REPORTER'S REASON IS THE MOST IMPORTANT INPUT: read it carefully and act on exactly what it says. Do not ignore it, do not fix something else instead, and do not give a generic answer.
Report about the ${part === 'bn' ? 'bonus' : 'toss-up'}. The reporter wrote: "${reason || '(no reason given)'}"
${reason ? '' : 'No reason was given, so say so in "why", then check the question for formatting and answer-key mistakes.\n'}Step 1: restate in "claim" what the reporter says is wrong (a few words).
Step 2: check that claim against the question yourself (solve it, read the choices, compare the key). Set "claimTrue" to true only if the question really has that problem; if the claim is wrong or you cannot tell, set it to false.
Step 3: only if the claim is true AND the problem is something you are allowed to fix, fix it. Your "why" must answer the reporter's reason directly (say what was wrong and what you did, or why the claim does not hold, or why it cannot be fixed by you).
You may ONLY (1) fix formatting: LaTeX (wrap math in $...$, valid KaTeX), units, subscripts/superscripts, spacing, line breaks, how the choices are laid out; and (2) correct the ANSWER KEY (ans / ba) and the accepted alternatives (ax / bx) if they are wrong or missing a clearly correct form.
You must NOT change, add, remove or reorder any WORD of the question text or of the choice texts. Keep every word exactly as it is.
If the question is missing something a solver truly needs (a number, a unit, a figure, a table, a choice, text that is cut off) you cannot supply it: NEVER make it up. Return changed:false and say in "why" exactly what is missing.
Current question (JSON):
${JSON.stringify(cur)}
Return ONLY JSON: {"claim":"what the reporter says is wrong","claimTrue":true|false,"changed":true|false,"fixed":{<the same fields, corrected; include only fields you changed>},"why":"one or two plain sentences that respond to the reporter's reason: what you fixed, or why you could not or did not fix it"}.`
  let r: any
  try {
    r = await aiJson<any>(prompt, 'medium', 0.1)
  } catch {
    return { fixed: false, why: 'The AI could not be reached, so the report has not been reviewed.' }
  }
  const why = String(r?.why || '').slice(0, 300)
  if (r?.claimTrue === false)
    return {
      fixed: false,
      why:
        'The AI checked the reported problem' +
        (r.claim ? ` (“${String(r.claim).slice(0, 120)}”)` : '') +
        ' and did not find it. ' +
        why,
    }
  if (!r?.changed || !r.fixed || typeof r.fixed !== 'object')
    return {
      fixed: false,
      why: why || 'The AI found nothing it was allowed to fix (formatting and the answer key look right).',
    }
  const patch: any = {}
  for (const k of FIELDS) {
    const v = r.fixed[k]
    if (v === undefined || v === null) continue
    if (k === 'ans' || k === 'ba') {
      if (q.choices || (k === 'ba' && (q as any).bc)) {
        const ch = k === 'ans' ? q.choices : (q as any).bc
        if (ch && !(String(v) in ch)) continue
      }
      patch[k] = String(v)
      continue
    }
    if (k === 'ax' || k === 'bx') {
      if (Array.isArray(v)) patch[k] = v.map(String).filter(Boolean).slice(0, 12)
      continue
    }
    if (!sameWords((q as any)[k], v))
      return {
        fixed: false,
        why: 'The fix would have changed the wording of the question, which the AI may not do. ' + why,
      } // any change of wording voids the whole fix
    patch[k] = v
  }
  if (!Object.keys(patch).length) return { fixed: false, why: why || 'Nothing in the proposed fix could be applied.' }
  const key = qkey(q)
  store.fix({ [key]: { ...(store.fixed()[key] || {}), ...patch, af: Date.now() } })
  return { fixed: true, why: why || 'Fixed.' }
}
let running = false
/** Writes what was recovered from the source PDF into the question (moderator fixes). Returns the question's previous text for the log. */
export function applyRecovered(q: Question, x: any): string {
  const patch: any = {}
  for (const k of ['tu', 'choices', 'ans', 'bn', 'bc', 'ba'] as const)
    if (x[k] !== undefined && x[k] !== null && x[k] !== '') patch[k] = k === 'ans' || k === 'ba' ? String(x[k]) : x[k]
  const key = qkey(q)
  store.fix({ [key]: { ...(store.fixed()[key] || {}), ...patch, rv: Date.now() } })
  return String(q.tu || '').slice(0, 200)
}
/** Asks the source folder for the original question. Applies it when it was found. Returns a note, or null when there is no source link. */
export async function tryRecover(q: Question, note: string, rid: string): Promise<AfNote | null> {
  let link = ''
  try {
    link = await getDriveLink()
  } catch {
    return null
  }
  if (!link) return null
  try {
    const m = qMeta(q),
      res = await recoverFromDrive(
        '',
        { sub: q.sub, tu: q.tu, choices: q.choices, ans: q.ans, bn: q.bn, bc: (q as any).bc, ba: q.ba },
        note,
        { src: m.src, year: m.year, set: m.set, rnd: m.rnd }
      )
    if (res?.found && String(res.tu || '').trim()) {
      const before = applyRecovered(q, res)
      addRepLog(
        'recovered',
        rid,
        `Recovered from ${res.file || 'the source'}${res.page ? ' p.' + res.page : ''}: ${String(res.tu).slice(0, 160)} (was: ${before})`
      )
      return {
        fixed: true,
        why: `Recovered from the source PDF (${res.file || 'linked file'}${res.page ? ', page ' + res.page : ''}). ${res.why || ''}`.trim(),
        at: Date.now(),
      }
    }
    addRepLog('not-found', rid, `Not found in the source folder: ${String(res?.why || '').slice(0, 200)}`)
    return { fixed: false, why: 'Not found in the source folder. ' + String(res?.why || ''), at: Date.now() }
  } catch (e: any) {
    addRepLog('recover-error', rid, String(e?.message || 'error').slice(0, 200))
    return {
      fixed: false,
      why: 'The source folder could not be used: ' + String(e?.message || 'error'),
      at: Date.now(),
    }
  }
}
/** Review of one report: the AI formatting/answer-key fix first; when that does not fix it, a try at recovering the original from the source folder. */
export async function reviewOne(r: any, q: Question): Promise<AfNote> {
  const res = await autoFixOne(q, r.note, r.part === 'bn' ? 'bn' : 'tu')
  addRepLog(res.fixed ? 'ai-fixed' : 'ai-no-fix', r.id, res.why)
  if (res.fixed) return { ...res, at: Date.now() }
  const rec = await tryRecover(q, r.note || '', r.id)
  return rec
    ? { fixed: rec.fixed, why: rec.fixed ? rec.why : res.why + ' · ' + rec.why, at: Date.now() }
    : { ...res, at: Date.now() }
}
const findQ = (r: any) => {
  const bank = store.all()
  return (
    (r.key && bank.find(x => qkey(x) === r.key)) ||
    bank.find(x => x.tu === r.tu || x.tu === r.question) ||
    bank.find(x => qkey({ sub: r.sub, tu: r.question } as any) === qkey(x))
  )
}
const allReports = async () => {
  const local: any[] = (() => {
    try {
      return JSON.parse(localStorage.getItem('bl-question-reports') || '[]')
    } catch {
      return []
    }
  })()
  let srv: any[] = []
  try {
    srv = await listReports()
  } catch {
    /* offline */
  }
  return [
    ...srv.map(x => ({ ...x, id: reportId(x, 0, true) })),
    ...local.map((x, i) => ({ ...x, id: reportId(x, i, false) })),
  ]
}
/** Checks every report this moderator can see that has not been checked yet (does nothing while the moderator has switched the AI review off). Safe to call often. */
export async function autoFixReports(): Promise<number> {
  if (running || !autoFixOn() || !isMod() || !isModAccount()) return 0
  running = true
  let n = 0
  try {
    const done = doneSet()
    for (const r of await allReports()) {
      if (!autoFixOn()) break
      if (done[r.id]) continue
      const q = findQ(r)
      if (!q) {
        setNote(r.id, { fixed: false, why: 'This question is no longer in the bank.', at: Date.now() })
        mark(r.id)
        continue
      }
      const res = await reviewOne(r, q)
      if (res.fixed) n++
      setNote(r.id, res)
      mark(r.id)
    }
  } finally {
    running = false
  }
  return n
}
/** Reviews every report again and rewrites the reason for each one the AI did not fix. Reports it already fixed are left alone. Returns [fixed now, still unfixed]. */
export async function reviewAllReports(progress?: (done: number, total: number) => void): Promise<[number, number]> {
  if (running) return [0, 0]
  running = true
  let fixed = 0,
    left = 0
  try {
    const list = await allReports(),
      notes = afNotes()
    for (let i = 0; i < list.length; i++) {
      const r = list[i]
      progress?.(i, list.length)
      if (notes[r.id]?.fixed) continue
      const q = findQ(r)
      if (!q) {
        setNote(r.id, { fixed: false, why: 'This question is no longer in the bank.', at: Date.now() })
        left++
        continue
      }
      const res = await reviewOne(r, q)
      if (res.fixed) fixed++
      else left++
      setNote(r.id, res)
      mark(r.id)
    }
    progress?.(list.length, list.length)
  } finally {
    running = false
  }
  return [fixed, left]
}
