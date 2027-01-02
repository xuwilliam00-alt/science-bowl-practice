// Shared explanations that players have flagged.
import { useEffect, useState } from 'react'
import { exApi } from './account'
import { Tex } from './tex'

type Row = Awaited<ReturnType<typeof exApi.mod>>['flagged'][number]
export function ModExplanations() {
  const [rows, setRows] = useState<Row[] | null>(null),
    [total, setTotal] = useState(0),
    [err, setErr] = useState('')
  const run = (op?: string, k?: string) =>
    exApi
      .mod(op, k)
      .then(r => {
        setRows(r.flagged)
        setTotal(r.total)
        setErr('')
      })
      .catch(e => setErr(e.message))
  useEffect(() => {
    void run()
  }, [])
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Flagged explanations</h3>
      <p className="mu">
        {total} shared explanation{total === 1 ? '' : 's'} stored. Two flags hide one from players; keeping it clears
        its flags.
      </p>
      {err && <p className="mu">{err}</p>}
      {rows && !rows.length && <p>Nothing is flagged.</p>}
      {rows?.map(r => (
        <div key={r.k} className="card" style={{ marginBottom: 8 }}>
          <b>
            <Tex s={r.stem} />
          </b>
          <div className="mu">
            Answer: <Tex s={r.ans} /> · written for @{r.by} · flagged by {r.flags.join(', ')}
            {r.hidden ? ' · hidden' : ''}
          </div>
          <div style={{ margin: '6px 0' }}>
            <Tex s={r.text} auto />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => void run('keep', r.k)}>Keep it</button>
            <button onClick={() => void run('delete', r.k)}>Delete it</button>
          </div>
        </div>
      ))}
    </div>
  )
}
