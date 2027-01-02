import { useState } from 'react'
import { MIN_ANALYSIS, coachPrompt, type Analysis } from './analysis'
import { coach } from './platform'

/** Observations from the figures (always available), and on request a longer AI analysis of the same figures. */
export function Advice({ a, what, title = 'Analysis' }: { a: Analysis; what: string; title?: string }) {
  const [ai, setAi] = useState(''),
    [busy, setBusy] = useState(false)
  const ask = async () => {
    setBusy(true)
    setAi('Analyzing…')
    try {
      await coach(coachPrompt(a, what), setAi)
    } catch {
      setAi(
        'The AI analysis is unavailable right now. The observations above come from your own figures and need no AI.'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card advice">
      <b>{title}</b>
      {a.n < MIN_ANALYSIS && (
        <p className="mu">
          Observations appear after {MIN_ANALYSIS} toss-ups. So far: {a.n}.
        </p>
      )}
      {a.notes.map(n => (
        <div key={n.title} className="fix">
          <b>{n.title}</b>
          <div>{n.evidence}</div>
          <div className="mu">Likely cause: {n.cause}</div>
          <div className="mu">Drill: {n.drill}</div>
        </div>
      ))}
      {a.n >= MIN_ANALYSIS && !a.notes.length && (
        <p className="mu">Nothing stands out yet: no weakness is large enough to single out.</p>
      )}
      {a.facts.length > 0 && (
        <details>
          <summary>The figures behind this</summary>
          <ul>
            {a.facts.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </details>
      )}
      {a.n > 0 && (
        <button disabled={busy} onClick={ask}>
          {ai && !busy ? 'Analyze again' : 'Detailed AI analysis'}
        </button>
      )}
      {ai && (
        <div className="ex" style={{ whiteSpace: 'pre-wrap', marginTop: 8 }} aria-live="polite">
          {ai}
        </div>
      )}
    </div>
  )
}
