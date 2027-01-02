// Moderator tools > Usage & limits: how close the AI keys and the Cloudflare free plan are to their limits.
import { useEffect, useState } from 'react'
import { limitsApi, useModAccount } from './account'
import { API, localUse, type LocalUse } from './platform'
import type { CfRow, KeyUsage } from '../worker/usage'

type Limits = Record<string, { rpm?: number; rpd?: number; tpm?: number }>
interface Data {
  keys: KeyUsage[]
  limits: Limits
  cf: { linked: boolean; rows: CfRow[]; errors: string[]; since: string }
}
const num = (n: number) => n.toLocaleString('en-US')
const size = (b: number) =>
  b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' kB'

/** A used-of-limit line. Amber from 70%, red from 90%. */
export function Meter({
  label,
  used,
  limit,
  fmt = num,
  note,
}: {
  label: string
  used: number | null
  limit?: number
  fmt?: (n: number) => string
  note?: string
}) {
  const f = used != null && limit ? Math.min(1, used / limit) : 0,
    color = f >= 0.9 ? 'var(--bad)' : f >= 0.7 ? 'var(--warn)' : 'var(--ok)'
  return (
    <div style={{ margin: '8px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span>{label}</span>
        <span className="mu">
          {used == null ? 'not measured' : fmt(used)}
          {limit ? ` of ${fmt(limit)}` : ''}
          {used != null && limit ? ` · ${((used / limit) * 100).toFixed(used / limit < 0.1 ? 1 : 0)}%` : ''}
        </span>
      </div>
      {used != null && !!limit && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          style={{ height: 6, borderRadius: 9, background: 'var(--line, #ddd)', marginTop: 3 }}
        >
          <div style={{ width: f * 100 + '%', height: '100%', borderRadius: 9, background: color }} />
        </div>
      )}
      {note && (
        <div className="mu" style={{ fontSize: 12.5 }}>
          {note}
        </div>
      )}
    </div>
  )
}

function GeminiLimits({ models, limits, save }: { models: string[]; limits: Limits; save: (l: Limits) => void }) {
  const [v, setV] = useState<Limits>(limits)
  useEffect(() => setV(limits), [JSON.stringify(limits)])
  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        save(v)
      }}
    >
      <div className="mu">
        Google does not send Gemini’s limits with its replies. Copy them from{' '}
        <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noreferrer">
          AI Studio’s rate limit page
        </a>{' '}
        to see how close each key is.
      </div>
      {models.map(m => (
        <div key={m} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 6 }}>
          <b style={{ minWidth: 180 }}>{m}</b>
          {(
            [
              ['rpm', 'Requests / min'],
              ['rpd', 'Requests / day'],
              ['tpm', 'Tokens / min'],
            ] as const
          ).map(([f, l]) => (
            <label key={f} className="mu">
              {l}{' '}
              <input
                type="number"
                min={0}
                style={{ width: 100 }}
                value={v[m]?.[f] ?? ''}
                onChange={e =>
                  setV({ ...v, [m]: { ...v[m], [f]: e.target.value === '' ? undefined : +e.target.value } })
                }
              />
            </label>
          ))}
        </div>
      ))}
      <button style={{ marginTop: 8 }}>Save limits</button>
    </form>
  )
}

function Key({ k, lim }: { k: KeyUsage; lim?: Limits[string] }) {
  const h = k.headers || {},
    n = (x?: string) => (x == null ? null : Number(x)),
    used = k.today.ok + k.today.limited + k.today.failed
  const lr = n(h['x-ratelimit-limit-requests']),
    rr = n(h['x-ratelimit-remaining-requests']),
    lt = n(h['x-ratelimit-limit-tokens']),
    rt = n(h['x-ratelimit-remaining-tokens'])
  return (
    <div className="card" style={{ margin: 0 }}>
      <b>
        {k.provider === 'gemini' ? 'Gemini' : 'Groq'} key {k.slot}
      </b>{' '}
      <span className="mu">
        {k.hint} · {k.model}
      </span>
      <div className="mu">
        Today: {num(k.today.ok)} answered, {num(k.today.limited)} rate-limited, {num(k.today.failed)} failed ·{' '}
        {num(k.today.tokens)} tokens · {num(k.week)} calls in 7 days
      </div>
      {lr != null && rr != null ? (
        <Meter label="Requests today (reported by Groq)" used={lr - rr} limit={lr} />
      ) : (
        <Meter label="Requests today (counted here)" used={used} limit={lim?.rpd} />
      )}
      {lt != null && rt != null ? (
        <Meter label="Tokens a minute (at the last call, reported by Groq)" used={lt - rt} limit={lt} />
      ) : (
        <Meter label="Tokens in the last minute" used={k.minute.tokens} limit={lim?.tpm} />
      )}
      <Meter label="Requests in the last minute" used={k.minute.n} limit={lim?.rpm} />
      {k.limitedAt && (
        <div className="mu" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>
          Last rate limit: {new Date(k.limitedAt).toLocaleString()}
          {k.quota ? ` · ${k.quota}` : k.why ? ` · ${k.why}` : ''}
        </div>
      )}
    </div>
  )
}

/** One key saved in this browser. Groq reports its limits with each reply; Gemini does not, so only the counts are shown. */
function LocalKey({ id, u }: { id: string; u: LocalUse }) {
  const [p, hint, model] = id.split('|'),
    h = u.headers || {},
    n = (x?: string) => (x == null ? null : Number(x))
  const lr = n(h['x-ratelimit-limit-requests']),
    rr = n(h['x-ratelimit-remaining-requests']),
    lt = n(h['x-ratelimit-limit-tokens']),
    rt = n(h['x-ratelimit-remaining-tokens'])
  return (
    <div style={{ marginTop: 10 }}>
      <b>{p === 'gemini' ? 'Gemini' : 'Groq'}</b>{' '}
      <span className="mu">
        {hint} · {model}
      </span>
      <div className="mu">
        {u.day}: {num(u.ok)} answered, {num(u.limited)} rate-limited, {num(u.failed)} failed ·{' '}
        {num((u.recent || []).filter(t => Date.now() - t < 60000).length)} in the last minute
      </div>
      {lr != null && rr != null && <Meter label="Requests today" used={lr - rr} limit={lr} />}
      {lt != null && rt != null && <Meter label="Tokens a minute, at the last call" used={lt - rt} limit={lt} />}
    </div>
  )
}

const FREE_PLAN = [
  ['Worker requests a day', '100,000'],
  ['Durable Object requests a day', '100,000'],
  ['Durable Object duration a day', '13,000 GB-s'],
  ['Database rows read a day', '5,000,000'],
  ['Database rows written a day', '100,000'],
  ['Stored data', '5 GB'],
]

/** Settings > Rate limits and usage. Moderators also get the server's keys and live Cloudflare figures. */
export function MyLimits() {
  const mod = useModAccount(),
    local = Object.entries(localUse())
  return (
    <div style={{ marginTop: 8 }}>
      {local.length > 0 && (
        <>
          <b>Keys saved in this browser</b>
          {local.map(([k, u]) => (
            <LocalKey key={k} id={k} u={u} />
          ))}
          <div className="mu" style={{ marginTop: 6 }}>
            Gemini does not send its limits with replies: see{' '}
            <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noreferrer">
              AI Studio’s rate limit page
            </a>
            .
          </div>
        </>
      )}
      {mod ? (
        <div style={{ marginTop: 10 }}>
          <ModLimits />
        </div>
      ) : (
        <>
          {!local.length && (
            <p className="mu">
              No calls made with a key saved in this browser. Usage of the server’s keys is visible to moderators.
            </p>
          )}
          {API && (
            <>
              <b style={{ display: 'block', marginTop: 10 }}>Server limits (Cloudflare free plan)</b>
              {FREE_PLAN.map(([l, v]) => (
                <div key={l} className="olist">
                  <span>{l}</span>
                  <span className="mu">{v}</span>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </div>
  )
}

export function ModLimits() {
  const [d, setD] = useState<Data | null>(null),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false)
  const load = async (set?: Limits) => {
    if (!API) return
    setBusy(true)
    setErr('')
    try {
      setD(await limitsApi<Data>(set ? { set } : {}))
    } catch (e: any) {
      setErr(
        e?.message === 'Not found'
          ? 'The server does not have this yet. Redeploy the Worker (npx wrangler deploy).'
          : e?.message || 'Could not load the figures.'
      )
    }
    setBusy(false)
  }
  useEffect(() => {
    void load()
  }, [])
  const local = Object.entries(localUse())
  const gem = [
    ...new Set([
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      ...(d?.keys || []).filter(k => k.provider === 'gemini').map(k => k.model),
    ]),
  ]
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {API && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button onClick={() => void load()} disabled={busy}>
            {busy ? 'Loading…' : 'Refresh'}
          </button>
          {err && (
            <span role="alert" style={{ color: 'var(--bad)' }}>
              {err} {/sign/i.test(err) ? 'Sign in with a moderator account.' : ''}
            </span>
          )}
        </div>
      )}
      {d && (
        <>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>AI keys on the server</h2>
            <div className="mu">
              Gemini counts limits per Google project, so keys from the same project share them. Gemini’s day restarts
              at midnight Pacific time. Calls made before this version was deployed are not counted.
            </div>
            {!d.keys.length && <p>No AI calls recorded yet. Use AI &gt; Test all keys to make one for each key.</p>}
            <div
              style={{
                display: 'grid',
                gap: 8,
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                marginTop: 8,
              }}
            >
              {d.keys.map(k => (
                <Key key={k.k} k={k} lim={d.limits[k.model]} />
              ))}
            </div>
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Gemini limits</h2>
            <GeminiLimits models={gem} limits={d.limits} save={l => void load(l)} />
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Cloudflare free plan</h2>
            <div className="mu">
              Daily allowances restart at 00:00 UTC. On the free plan, requests fail once an allowance is used up.
              Figures cover your whole Cloudflare account and can lag by a few minutes.
            </div>
            {d.cf.rows.map(r => (
              <Meter
                key={r.id}
                label={r.label}
                used={r.used}
                limit={r.limit}
                fmt={r.id === 'storageBytes' ? size : x => num(Math.round(x))}
                note={r.note}
              />
            ))}
            {!d.cf.linked && (
              <div className="mu">
                To see live figures, give the Worker two secrets, then redeploy:{' '}
                <code>npx wrangler secret put CF_API_TOKEN</code> (an API token with “Account Analytics: Read”) and{' '}
                <code>npx wrangler secret put CF_ACCOUNT_ID</code>.
              </div>
            )}
            {d.cf.errors.map(e => (
              <div key={e} role="alert" style={{ color: 'var(--bad)', overflowWrap: 'anywhere' }}>
                {e}
              </div>
            ))}
          </section>
        </>
      )}
      {(!API || local.length > 0) && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Keys saved in this browser</h2>
          {!local.length && <p className="mu">No calls recorded yet.</p>}
          {local.map(([k, u]) => {
            const [p, hint, model] = k.split('|'),
              h = u.headers || {}
            return (
              <div key={k} className="olist">
                <span>
                  <b>{p === 'gemini' ? 'Gemini' : 'Groq'}</b>{' '}
                  <span className="mu">
                    {hint} · {model}
                  </span>
                </span>
                <span className="mu">
                  {u.day}: {u.ok} answered, {u.limited} rate-limited, {u.failed} failed
                  {h['x-ratelimit-remaining-requests']
                    ? ` · ${h['x-ratelimit-remaining-requests']} of ${h['x-ratelimit-limit-requests']} requests left`
                    : ''}
                </span>
              </div>
            )
          })}
        </section>
      )}
    </div>
  )
}
