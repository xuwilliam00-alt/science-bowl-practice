// Moderator tools > Calibration & measures: difficulty checked against real answers, and the audit's measures of success.
import { useEffect, useMemo, useState } from 'react'
import { modStatsApi } from './account'
import { confirmBox, toast } from './dialog'
import { API, store } from './platform'
import { qkey } from './read'
import { Tex } from './tex'

interface Data {
  changes: { k: string; n: number; right: number; expected: number; d0: number; d: number }[]
  bands: { band: string; n: number; expected: number; right: number }[]
  metrics: Record<string, { n: number; total: number }>
  weeks: { wk: string; players: number; sessions: number }[]
  reports: { open: number; upheld: number }
}
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + '%' : '—')

export function ModCalibration() {
  const [d, setD] = useState<Data | null>(null),
    [err, setErr] = useState(''),
    [ver, setVer] = useState(0)
  useEffect(() => {
    if (API)
      modStatsApi<Data>()
        .then(setD)
        .catch(e =>
          setErr(
            e?.message === 'Not found'
              ? 'Redeploy the Worker (npx wrangler deploy) first.'
              : e?.message || 'Could not load.'
          )
        )
  }, [])
  const byKey = useMemo(() => new Map(store.all().map(q => [qkey(q), q])), [ver])
  if (!API) return <div className="card">Calibration needs the server, because it pools answers from every player.</div>
  if (err)
    return (
      <div className="card" role="alert">
        {err}
      </div>
    )
  if (!d) return <div className="mu">Loading…</div>
  const rows = d.changes.filter(c => {
      const q = byKey.get(c.k)
      return q && Math.abs(q.d - c.d) >= 0.5
    }),
    m = (k: string) => d.metrics[k] || { n: 0, total: 0 }
  const apply = async () => {
    if (
      !(await confirmBox(
        `Change ${rows.length} difficulty ratings?`,
        'They are saved in this browser. Publish to share them.',
        'Apply'
      ))
    )
      return
    store.rate(Object.fromEntries(rows.map(c => [c.k, { d: c.d }])))
    setVer(ver + 1)
    toast('Applied. Go to Publish to share them.')
  }
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Difficulty from real answers</h2>
        <div className="mu">
          A question appears here once 8 different signed-in players have answered it and their results put it 0.5 or
          more away from its rating. Figures come from players’ browsers.
        </div>
        {rows.length ? (
          <>
            <button className="p" onClick={apply}>
              Apply all {rows.length}
            </button>
            <div className="oscroll" style={{ maxHeight: 360 }}>
              <table className="otable">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th>Answers</th>
                    <th>Right</th>
                    <th>Expected</th>
                    <th>Now</th>
                    <th>Suggested</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 100).map(c => (
                    <tr key={c.k}>
                      <td>
                        <Tex s={byKey.get(c.k)!.tu.slice(0, 90)} />
                      </td>
                      <td>{c.n}</td>
                      <td>{c.right}</td>
                      <td>{c.expected}</td>
                      <td>{byKey.get(c.k)!.d}</td>
                      <td>
                        <b>{c.d}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="mu">Nothing to change yet.</p>
        )}
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Predicted against observed accuracy</h2>
        <table className="otable">
          <thead>
            <tr>
              <th>Difficulty</th>
              <th>Answers</th>
              <th>Predicted right</th>
              <th>Actually right</th>
            </tr>
          </thead>
          <tbody>
            {d.bands.map(b => (
              <tr key={b.band}>
                <td>{b.band}</td>
                <td>{b.n}</td>
                <td>{pct(b.expected, b.n)}</td>
                <td>{pct(b.right, b.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Measures of success (last 30 days)</h2>
        <table className="otable">
          <tbody>
            <tr>
              <td>New visitors who answered a first question</td>
              <td>{m('visit').n ? `${pct(m('first').n, m('visit').n)} (${m('first').n} of ${m('visit').n})` : '—'}</td>
            </tr>
            {d.weeks.map(w => (
              <tr key={w.wk}>
                <td>Sessions per signed-in player, week of {w.wk}</td>
                <td>
                  {(w.sessions / w.players).toFixed(1)} ({w.players} player{w.players === 1 ? '' : 's'})
                </td>
              </tr>
            ))}
            <tr>
              <td>Accuracy on questions missed 7 or more days earlier</td>
              <td>
                {pct(m('review').total, m('review').n)} of {m('review').n}
              </td>
            </tr>
            <tr>
              <td>Neg rate on early buzzes</td>
              <td>
                {pct(m('neg').total, m('neg').n)} of {m('neg').n}
              </td>
            </tr>
            <tr>
              <td>Average time after the fair buzz point (right answers)</td>
              <td>{m('lag').n ? (m('lag').total / m('lag').n).toFixed(2) + ' s' : '—'}</td>
            </tr>
            <tr>
              <td>Reports: waiting, and upheld so far</td>
              <td>
                {d.reports.open} waiting · {d.reports.upheld} upheld
              </td>
            </tr>
          </tbody>
        </table>
        <div className="mu">A “session” is a day on which a player finished at least one question.</div>
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>AI-written questions (last 30 days)</h2>
        {m('ai_written').total ? (
          <table className="otable">
            <tbody>
              <tr>
                <td>Written by the AI</td>
                <td>{m('ai_written').total}</td>
              </tr>
              <tr>
                <td>Thrown out as near-repeats of recent ones (repetition)</td>
                <td>
                  {pct(m('ai_dup').total, m('ai_written').total)} ({m('ai_dup').total})
                </td>
              </tr>
              <tr>
                <td>Thrown out as too easy or too hard for the level asked</td>
                <td>
                  {pct(m('ai_level').total, m('ai_written').total)} ({m('ai_level').total})
                </td>
              </tr>
              <tr>
                <td>Bonuses removed because they could not stand alone</td>
                <td>{m('ai_bonus').total}</td>
              </tr>
              <tr>
                <td>Failed the second-solve answer check</td>
                <td>
                  {m('ai_checked').total
                    ? `${pct(m('ai_wrong').total, m('ai_checked').total)} (${m('ai_wrong').total} of ${m('ai_checked').total} checked)`
                    : '—'}
                </td>
              </tr>
              <tr>
                <td>Reported by players</td>
                <td>{m('ai_report').total}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="mu">
            No AI-written questions counted yet. Players’ browsers report them as they are generated.
          </p>
        )}
      </section>
    </div>
  )
}
