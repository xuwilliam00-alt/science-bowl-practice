// Usage meter for moderators: how many AI calls each server key has made, what the providers said about their limits,
// and how much of the Cloudflare free plan has been used.
import type { Accounts } from './accounts'

export interface AiUse {
  provider: 'gemini' | 'groq'
  slot: number
  model: string
  hint: string
  status: number
  tokens?: number
  headers?: Record<string, string>
  quota?: string
  msg?: string
}
export const USAGE_TABLES = [
  `CREATE TABLE IF NOT EXISTS ai_use(day TEXT, k TEXT, ok INTEGER, limited INTEGER, failed INTEGER, tokens INTEGER, PRIMARY KEY(day, k))`,
  `CREATE TABLE IF NOT EXISTS ai_recent(ts INTEGER, k TEXT, tokens INTEGER)`,
  `CREATE TABLE IF NOT EXISTS ai_last(k TEXT PRIMARY KEY, data TEXT)`,
]
const KEEP_DAYS = 14
/** Gemini's daily quota resets at midnight Pacific time; everything else is counted by UTC day. */
export const dayOf = (provider: string, t = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: provider === 'gemini' ? 'America/Los_Angeles' : 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(t)
export const keyId = (u: { provider: string; slot: number; model: string }) => `${u.provider}|${u.slot}|${u.model}`

export function addUse(A: Accounts, u: AiUse) {
  if (!u || (u.provider !== 'gemini' && u.provider !== 'groq')) return
  const k = keyId(u).slice(0, 100),
    day = dayOf(u.provider),
    now = Date.now(),
    tokens = Math.max(0, Math.round(u.tokens || 0))
  const ok = u.status === 200 ? 1 : 0,
    lim = u.status === 429 ? 1 : 0,
    bad = ok || lim ? 0 : 1
  A.run(
    'INSERT INTO ai_use VALUES(?,?,?,?,?,?) ON CONFLICT(day, k) DO UPDATE SET ok = ok + ?, limited = limited + ?, failed = failed + ?, tokens = tokens + ?',
    day,
    k,
    ok,
    lim,
    bad,
    tokens,
    ok,
    lim,
    bad,
    tokens
  )
  A.run('DELETE FROM ai_recent WHERE ts < ?', now - 60000)
  A.run('INSERT INTO ai_recent VALUES(?,?,?)', now, k, tokens)
  const old = readLast(A, k)
  A.run(
    'INSERT OR REPLACE INTO ai_last VALUES(?,?)',
    k,
    JSON.stringify({
      ...old,
      hint: u.hint,
      at: now,
      ...(u.headers && Object.keys(u.headers).length ? { headers: u.headers, headersAt: now } : {}),
      ...(lim ? { limitedAt: now, quota: u.quota || '', why: String(u.msg || '').slice(0, 220) } : {}),
    })
  )
  if (Math.random() < 0.02) A.run('DELETE FROM ai_use WHERE day < ?', dayOf('utc', now - KEEP_DAYS * 864e5))
}
const readLast = (A: Accounts, k: string): any => {
  try {
    return JSON.parse(A.one('SELECT data FROM ai_last WHERE k = ?', k)?.data || '{}')
  } catch {
    return {}
  }
}

export interface KeyUsage {
  k: string
  provider: string
  slot: number
  model: string
  hint: string
  today: { ok: number; limited: number; failed: number; tokens: number }
  minute: { n: number; tokens: number }
  week: number
  headers?: Record<string, string>
  headersAt?: number
  limitedAt?: number
  quota?: string
  why?: string
}
export function aiUsage(A: Accounts): KeyUsage[] {
  const now = Date.now()
  return A.rows('SELECT k, data FROM ai_last ORDER BY k').map((r: any): KeyUsage => {
    const [provider, slot, model] = String(r.k).split('|'),
      d = readLast(A, r.k)
    const t = A.one('SELECT ok, limited, failed, tokens FROM ai_use WHERE day = ? AND k = ?', dayOf(provider), r.k) || {
      ok: 0,
      limited: 0,
      failed: 0,
      tokens: 0,
    }
    const m = A.one(
      'SELECT COUNT(*) AS n, COALESCE(SUM(tokens), 0) AS tokens FROM ai_recent WHERE k = ? AND ts >= ?',
      r.k,
      now - 60000
    )
    const w = A.one(
      'SELECT COALESCE(SUM(ok + limited + failed), 0) AS n FROM ai_use WHERE k = ? AND day >= ?',
      r.k,
      dayOf(provider, now - 6 * 864e5)
    )
    return {
      k: r.k,
      provider,
      slot: +slot,
      model,
      hint: d.hint || '',
      today: { ok: t.ok, limited: t.limited, failed: t.failed, tokens: t.tokens },
      minute: { n: m.n, tokens: m.tokens },
      week: w.n,
      headers: d.headers,
      headersAt: d.headersAt,
      limitedAt: d.limitedAt,
      quota: d.quota,
      why: d.why,
    }
  })
}

/** Workers Free plan allowances (developers.cloudflare.com, checked December 2026). Daily ones reset at 00:00 UTC. */
export const CF_FREE = {
  workerRequests: 100_000,
  doRequests: 100_000,
  doDurationGBs: 13_000,
  rowsRead: 5_000_000,
  rowsWritten: 100_000,
  storageBytes: 5e9,
}
export interface CfRow {
  id: string
  label: string
  used: number | null
  limit: number
  unit: string
  note?: string
}

async function gql(env: any, query: string, vars: any): Promise<any> {
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + String(env.CF_API_TOKEN).trim() },
    body: JSON.stringify({ query, variables: vars }),
  })
  const j: any = await r.json().catch(() => null)
  if (!r.ok || j?.errors?.length) throw new Error(String(j?.errors?.[0]?.message || 'HTTP ' + r.status).slice(0, 200))
  return j?.data?.viewer?.accounts?.[0] || {}
}
const total = (rows: any[] | undefined, f: string) => (rows || []).reduce((a, x) => a + (Number(x?.sum?.[f]) || 0), 0)

export async function cfUsage(
  A: Accounts
): Promise<{ linked: boolean; rows: CfRow[]; errors: string[]; since: string }> {
  const env = A.env,
    linked = !!(env.CF_API_TOKEN && env.CF_ACCOUNT_ID),
    errors: string[] = [],
    since = new Date().toISOString().slice(0, 10) + 'T00:00:00Z'
  const v: Record<string, number | null> = {
    workerRequests: null,
    doRequests: null,
    doDurationGBs: null,
    rowsRead: null,
    rowsWritten: null,
  }
  if (linked) {
    const vars = {
      a: String(env.CF_ACCOUNT_ID).trim(),
      from: since,
      to: new Date().toISOString(),
      day: since.slice(0, 10),
    }
    const ask = async (name: string, q: string, take: (acc: any) => void) => {
      try {
        take(await gql(env, q, vars))
      } catch (e: any) {
        errors.push(name + ': ' + String(e?.message || e))
      }
    }
    const wrap = (params: string, body: string) =>
      `query(${params}) { viewer { accounts(filter: { accountTag: $a }) { ${body} } } }`
    await Promise.all([
      ask(
        'Worker requests',
        wrap(
          '$a: String!, $from: Time!, $to: Time!',
          'workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests } }'
        ),
        x => {
          v.workerRequests = total(x.workersInvocationsAdaptive, 'requests')
        }
      ),
      ask(
        'Durable Object requests',
        wrap(
          '$a: String!, $day: Date!',
          'durableObjectsInvocationsAdaptiveGroups(limit: 10000, filter: { date_geq: $day }) { sum { requests } }'
        ),
        x => {
          v.doRequests = total(x.durableObjectsInvocationsAdaptiveGroups, 'requests')
        }
      ),
      ask(
        'Durable Object time and rows',
        wrap(
          '$a: String!, $day: Date!',
          'durableObjectsPeriodicGroups(limit: 10000, filter: { date_geq: $day }) { sum { duration rowsRead rowsWritten } }'
        ),
        x => {
          const g = x.durableObjectsPeriodicGroups
          v.doDurationGBs = total(g, 'duration')
          v.rowsRead = total(g, 'rowsRead')
          v.rowsWritten = total(g, 'rowsWritten')
        }
      ),
    ])
  }
  const size = Number(A.state.storage?.sql?.databaseSize)
  const row = (id: keyof typeof CF_FREE, label: string, unit: string, used: number | null, note?: string): CfRow => ({
    id,
    label,
    unit,
    limit: CF_FREE[id],
    used,
    note,
  })
  return {
    linked,
    errors,
    since,
    rows: [
      row('workerRequests', 'Worker requests', 'today', v.workerRequests),
      row('doRequests', 'Durable Object requests', 'today', v.doRequests, 'Team rooms and accounts.'),
      row('doDurationGBs', 'Durable Object compute (GB-s)', 'today', v.doDurationGBs),
      row('rowsRead', 'Database rows read', 'today', v.rowsRead),
      row('rowsWritten', 'Database rows written', 'today', v.rowsWritten),
      row(
        'storageBytes',
        'Stored data (bytes)',
        'total',
        Number.isFinite(size) ? size : null,
        'The accounts database only; team rooms keep very little.'
      ),
    ],
  }
}
