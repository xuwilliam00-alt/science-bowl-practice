/** Bank hygiene shared by the app and the site build: what counts as a repeat, which difficulty a repeated question gets, and what can't be played. */
import { sanitizeQ } from './read'

export const dupKey = (q: any): string =>
  q.sub +
  '|' +
  q.tu.toLowerCase().replace(/[^a-z0-9+\-=^<>/*.]+/g, '') +
  '|' +
  String(q.choices ? q.choices[q.ans] : q.ans)
    .toLowerCase()
    .replace(/\s+/g, '')
export const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1
  return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 1000) / 1000
}

/** Why a question can't be played as written, or '' if it can. Deliberately narrow: a false alarm hides a good question. */
export function brokenWhy(q: { tu: string }): string {
  if (
    /^\s*shown in the (image|figure|diagram|picture)\b|\b(figure|diagram|image|picture) (below|above)\b|\bshown in the (attached|following) (figure|diagram|image)\b/i.test(
      q.tu
    )
  )
    return 'refers to a picture that isn’t there'
  if (/\bANSWER\s*:|\bAnswer:\s/.test(q.tu)) return 'the answer line of another question is inside it'
  return ''
}

/** Removes exact repeats (and unreadable records) from a question file without rewriting the records it keeps, so question ids stay the same.
 *  The kept copy gets the median of the copies' difficulty ratings. */
export function cleanBank(records: any[]): { qs: any[]; repeats: number; unreadable: number } {
  const m = new Map<string, { raw: any; rated: boolean; d: number[] }>()
  let unreadable = 0,
    repeats = 0
  for (const raw of records) {
    const s = sanitizeQ({ ...raw })
    if (!s) {
      unreadable++
      continue
    }
    const k = dupKey(s)
    let e = m.get(k)
    if (!e) m.set(k, (e = { raw, rated: s.dr, d: [] }))
    else {
      repeats++
      if (s.dr && !e.rated) {
        e.raw = raw
        e.rated = true
      }
    }
    if (s.dr) e.d.push(s.d)
  }
  return {
    qs: [...m.values()].map(e => (e.d.length > 1 ? { ...e.raw, d: median(e.d), dr: true } : e.raw)),
    repeats,
    unreadable,
  }
}
