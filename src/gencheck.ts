// gen() from the engine, followed by the independent answer check in verify.ts.
import { gen, judge } from './engine'
import { aiJson } from './platform'
import { verify, type Solve } from './verify'
import type { Question, Sub } from './types'

const solve: Solve = async items => {
  const o = await aiJson<{ answers: Record<string, string> }>(`Solve each Science Bowl question below yourself, carefully, working out any calculation before answering. For a multiple-choice item answer with the letter only. For a short answer give just the answer, with no explanation. If an item has no correct answer, or more than one, answer "none".\nReturn only JSON: {"answers":{"<id>":"<answer>"}}\n${JSON.stringify(items.map(x => ({ id: x.id, question: x.stem, ...(x.choices ? { choices: x.choices } : {}) })))}`, 'medium', .1)
  if (!o?.answers || typeof o.answers !== 'object') throw new Error('No answers')
  return o.answers
}

export async function genChecked(sub: Sub, diffs: number[], tp?: string): Promise<Question[]> {
  for (let go = 0; go < 2; go++) { const good = await verify(await gen(sub, diffs, tp), solve, judge); if (good.length) return good }
  throw new Error('The AI-written questions did not pass the answer check. Try again, or play from the question bank.')
}
