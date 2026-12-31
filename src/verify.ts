// A second, separate solve of every AI-written question. The solver never sees the answer key;
// a question whose key it does not reach is thrown away before anyone is scored on it.
import { bonusChoices, gradeList, quickGrade } from './read'
import type { Question } from './types'

export interface Item {
  id: string
  stem: string
  choices: Record<string, string> | null
}
export type Solve = (items: Item[]) => Promise<Record<string, string>>
/** Asked only when the text rules cannot say whether two short answers mean the same thing. */
export type Same = (stem: string, accepts: string[], typed: string, rejects: string[]) => Promise<boolean>

async function agrees(
  stem: string,
  choices: Record<string, string> | null,
  key: string,
  extra: string[],
  rejects: string[],
  solved: string,
  same: Same
): Promise<boolean> {
  const s = solved.trim()
  if (!s) return false
  if (choices) {
    const letter = /^\(?([WXYZ])\b/i.exec(s)?.[1]?.toUpperCase()
    return letter
      ? letter === key
      : s.toLowerCase() ===
          String(choices[key] || '')
            .trim()
            .toLowerCase()
  }
  const accepts = [key, ...extra]
  return (
    gradeList(stem, s, accepts, rejects) ??
    quickGrade(s, accepts, null, key, rejects) ??
    (await same(stem, accepts, s, rejects))
  )
}

/** Keeps the questions whose key the solver reaches. A disputed bonus is removed on its own. If the solver
 *  cannot be reached nothing is dropped, and nothing is marked as checked. */
export async function verify(qs: Question[], solve: Solve, same: Same): Promise<Question[]> {
  if (!qs.length) return qs
  const items: Item[] = []
  qs.forEach((q, i) => {
    items.push({ id: `${i}`, stem: q.tu, choices: q.choices || null })
    if (q.bn && q.ba) items.push({ id: `${i}b`, stem: q.bn, choices: bonusChoices(q) || null })
  })
  let got: Record<string, string>
  try {
    got = await solve(items)
  } catch {
    return qs
  }
  const out: Question[] = []
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i],
      a = got[`${i}`],
      b = got[`${i}b`]
    if (a === undefined) {
      out.push(q)
      continue
    } // the solver skipped it: keep, unmarked
    if (!(await agrees(q.tu, q.choices || null, String(q.ans), q.ax || [], q.nx || [], String(a), same))) continue
    if (q.bn && q.ba) {
      if (b === undefined) {
        out.push(q)
        continue
      }
      if (
        !(await agrees(
          q.bn,
          bonusChoices(q) || null,
          String(q.ba),
          (q.bx || []).map(String),
          q.bnx || [],
          String(b),
          same
        ))
      ) {
        out.push({
          ...q,
          bn: undefined,
          bc: undefined,
          ba: undefined,
          bx: undefined,
          bnx: undefined,
          qtype: 'tu',
          checked: true,
        })
        continue
      }
    }
    out.push({ ...q, checked: true })
  }
  return out
}
