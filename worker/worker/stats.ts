// Two things moderators can read from real play: how hard each question actually is, and the audit's measures of success.
// Only totals and per-question (rating, right or wrong) pairs are kept; nobody's answers are stored by name.
import type { Accounts } from './accounts'
import { expected } from './rating'

export const STAT_TABLES = [
  `CREATE TABLE IF NOT EXISTS qstat(k TEXT PRIMARY KEY, d0 REAL, n INTEGER, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS qseen(k TEXT, who TEXT, PRIMARY KEY(k, who))`,
  `CREATE TABLE IF NOT EXISTS metric(day TEXT, k TEXT, n INTEGER, total REAL, PRIMARY KEY(day, k))`,
  `CREATE TABLE IF NOT EXISTS active(wk TEXT, who TEXT, sessions INTEGER, PRIMARY KEY(wk, who))`,
]
export const MIN_ANSWERS = 8
const PER_Q = 200
export interface Answered {
  k: string
  d: number
  r: number
  s: number
  mc?: number
}
const num = (v: any, lo: number, hi: number) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : null)
const day = () => new Date().toISOString().slice(0, 10)
/** Monday of this week, used to group "sessions per week". */
export const week = (t = Date.now()) => {
  const d = new Date(t)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/** One answer per person per question counts, so nobody can steer a difficulty by repeating it. */
export function addAnswer(A: Accounts, who: string, x: Answered) {
  const k = String(x?.k || '').slice(0, 24),
    r = num(x?.r, 0, 10),
    d = num(x?.d, 0, 10)
  if (!k || r == null || d == null || A.one('SELECT 1 AS x FROM qseen WHERE k = ? AND who = ?', k, who)) return
  const row = A.one('SELECT d0, n, data FROM qstat WHERE k = ?', k)
  let list: number[][] = []
  try {
    list = JSON.parse(row?.data || '[]')
  } catch {
    /* start over */
  }
  list.push([+r.toFixed(2), x.s ? 1 : 0, x.mc ? 1 : 0])
  if (list.length > PER_Q) list.shift()
  A.run('INSERT OR REPLACE INTO qstat VALUES(?,?,?,?)', k, row?.d0 ?? +d.toFixed(2), list.length, JSON.stringify(list))
  A.run('INSERT INTO qseen VALUES(?,?)', k, who)
}
export const bump = (A: Accounts, k: string, v: number) =>
  A.run(
    'INSERT INTO metric VALUES(?,?,1,?) ON CONFLICT(day, k) DO UPDATE SET n = n + 1, total = total + ?',
    day(),
    k,
    v,
    v
  )
const METRICS: Record<string, number> = {
  visit: 1,
  first: 1,
  review: 1,
  neg: 1,
  lag: 60,
  ai_written: 60,
  ai_dup: 60,
  ai_level: 60,
  ai_bonus: 60,
  ai_checked: 60,
  ai_wrong: 60,
}
/** Counters from a browser. `who` is '' for signed-out players. */
export function addStats(A: Accounts, who: string, b: any) {
  for (const m of (Array.isArray(b?.metrics) ? b.metrics : []).slice(0, 60)) {
    if (m?.m === 'session') {
      if (who)
        A.run(
          'INSERT INTO active VALUES(?,?,1) ON CONFLICT(wk, who) DO UPDATE SET sessions = MIN(sessions + 1, 50)',
          week(),
          who
        )
      continue
    }
    const max = Object.prototype.hasOwnProperty.call(METRICS, m?.m) ? METRICS[m.m] : 0,
      v = num(m?.v ?? 1, -max, max)
    if (max && v != null) bump(A, m.m, v)
  }
  if (who) for (const a of (Array.isArray(b?.answers) ? b.answers : []).slice(0, 60)) addAnswer(A, who, a)
}

/** The difficulty that best explains the answers, pulled toward the starting rating while there are few of them. */
export function fitDifficulty(d0: number, list: number[][]): number {
  let best = d0,
    top = -Infinity
  for (let d = 0; d <= 10.0001; d += 0.05) {
    let v = (-0.5 * (d - d0) ** 2) / (1.2 * 1.2)
    for (const [r, s, mc] of list) {
      const e = expected(r, d),
        p = Math.min(0.999, Math.max(0.001, mc ? 0.25 + 0.75 * e : e))
      v += s ? Math.log(p) : Math.log(1 - p)
    }
    if (v > top) {
      top = v
      best = d
    }
  }
  return +best.toFixed(2)
}

export function measures(A: Accounts) {
  const changes: { k: string; n: number; right: number; expected: number; d0: number; d: number }[] = []
  const bands = Array.from({ length: 5 }, (_, i) => ({ band: `${i * 2} to ${i * 2 + 2}`, n: 0, expected: 0, right: 0 }))
  for (const row of A.rows('SELECT k, d0, n, data FROM qstat ORDER BY n DESC LIMIT 3000')) {
    let list: number[][] = []
    try {
      list = JSON.parse(row.data)
    } catch {
      continue
    }
    let right = 0,
      exp = 0
    for (const [r, s, mc] of list) {
      const e = expected(r, row.d0),
        p = mc ? 0.25 + 0.75 * e : e
      right += s
      exp += p
      const b = bands[Math.min(4, Math.floor(row.d0 / 2))]
      b.n++
      b.right += s
      b.expected += p
    }
    if (list.length >= MIN_ANSWERS) {
      const d = fitDifficulty(row.d0, list)
      if (Math.abs(d - row.d0) >= 0.5)
        changes.push({ k: row.k, n: list.length, right, expected: +exp.toFixed(1), d0: row.d0, d })
    }
  }
  const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10),
    m: Record<string, { n: number; total: number }> = {}
  for (const r of A.rows('SELECT k, SUM(n) AS n, SUM(total) AS total FROM metric WHERE day >= ? GROUP BY k', since))
    m[r.k] = { n: r.n, total: r.total }
  const weeks = A.rows(
    'SELECT wk, COUNT(*) AS players, SUM(sessions) AS sessions FROM active WHERE wk >= ? GROUP BY wk ORDER BY wk DESC',
    week(Date.now() - 28 * 864e5)
  )
  const reports = A.one('SELECT COUNT(*) AS n FROM reports')?.n || 0,
    upheld = A.one('SELECT COUNT(*) AS n FROM upheld')?.n || 0
  return {
    changes: changes.sort((a, b) => Math.abs(b.d - b.d0) - Math.abs(a.d - a.d0)).slice(0, 500),
    bands,
    metrics: m,
    weeks,
    reports: { open: reports, upheld },
  }
}
