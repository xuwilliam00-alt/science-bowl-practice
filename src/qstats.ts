// Sends anonymous counts (and, when signed in, right/wrong per question) to the server in small batches.
import { statApi } from './account'
import { API } from './platform'

type Metric = { m: 'visit' | 'first' | 'session' | 'review' | 'neg' | 'lag' | AiMetric; v?: number }
/** How the AI's questions fare on the way to a player: written, thrown out as repeats or off the asked level, failing the answer check. */
export type AiMetric = 'ai_written' | 'ai_dup' | 'ai_level' | 'ai_bonus' | 'ai_checked' | 'ai_wrong'
export type Answered = { k: string; d: number; r: number; s: number; mc?: number }
let metrics: Metric[] = [],
  answers: Answered[] = [],
  timer: any

export function flushStats() {
  clearTimeout(timer)
  timer = 0
  if (!API || (!metrics.length && !answers.length)) return
  const body = { metrics: metrics.splice(0, 60), answers: answers.splice(0, 60) }
  statApi(body).catch(() => {
    /* counts are a nicety */
  })
}
const later = () => {
  if (metrics.length + answers.length >= 30) flushStats()
  else timer ||= setTimeout(flushStats, 45000)
}
if (typeof addEventListener === 'function') addEventListener('pagehide', flushStats)

export function count(m: Metric['m'], v = 1) {
  if (!API) return
  metrics.push({ m, v })
  later()
}
export function answered(a: Answered) {
  if (!API) return
  answers.push(a)
  later()
}
/** A browser that has never played counts as one new visitor; only those can later count as "answered a first question". */
export function countVisit(isNew: boolean) {
  if (!isNew) return
  try {
    if (localStorage.getItem('bl-new') === null) {
      localStorage.setItem('bl-new', '1')
      count('visit')
    }
  } catch {
    /* private window */
  }
}
export function countFirst() {
  try {
    if (localStorage.getItem('bl-new') === '1') {
      localStorage.setItem('bl-new', '0')
      count('first')
    }
  } catch {
    /* private window */
  }
}
/** Counts `name` once per browser (`once`) or once per day. */
export function countOnce(name: 'visit' | 'first' | 'session', once = false) {
  try {
    const key = 'bl-counted-' + name,
      mark = once ? '1' : new Date().toISOString().slice(0, 10)
    if (localStorage.getItem(key) === mark) return
    localStorage.setItem(key, mark)
    count(name)
  } catch {
    /* private window */
  }
}
