// Missed-question review (spaced at 1, 3 and 10 days) and the extra recap shown when a match or practice ends.
import { useState } from 'react'
import { loadHist } from './hist'
import { lsGet, lsSet } from './platform'
import { Tex } from './tex'
import type { QRec } from './types'

const DAY = 86400000, GAPS = [1, 3, 10]
type Mark = { stage: number; due: number }
const marks = (u: string): Record<string, Mark> => { try { return JSON.parse(lsGet('bl-review-' + u) || '{}') } catch { return {} } }
const answer = (q: QRec) => q.choices?.[q.ans] ? `${q.ans}) ${q.choices[q.ans]}` : q.ans
export function due(u: string): QRec[] {
  const m = marks(u), seen = new Map<string, QRec>()
  for (const g of loadHist(u)) for (const q of g.qs) if (!q.ok && !q.reported) seen.set(q.tu, q)
  return [...seen.values()].filter(q => (m[q.tu]?.stage ?? 0) < GAPS.length && (m[q.tu]?.due ?? q.at + DAY) <= Date.now())
}
export function Review({ user, exit }: { user: string; exit: () => void }) {
  const [list] = useState(() => due(user)), [i, setI] = useState(0), [shown, setShown] = useState(false), q = list[i]
  const rate = (knew: boolean) => {
    const m = marks(user), stage = knew ? (m[q.tu]?.stage ?? 0) + 1 : 0
    m[q.tu] = { stage, due: Date.now() + (GAPS[stage] ?? 0) * DAY }; lsSet('bl-review-' + user, JSON.stringify(m)); setShown(false); setI(i + 1)
  }
  return <div style={{ maxWidth: 640, margin: '0 auto' }}><h1>Review misses</h1>
    {!q ? <div className="card">Nothing is due. Missed questions come back after 1, 3 and 10 days. <button onClick={exit}>Home</button></div>
      : <div className="card"><div className="mu">{i + 1} of {list.length}</div><p className="qtext"><Tex s={q.tu} /></p>
        {q.choices && Object.entries(q.choices).map(([k, v]) => <div key={k}>{k}) <Tex s={v} /></div>)}
        {shown ? <><p aria-live="polite"><b>Answer: <Tex s={answer(q)} /></b></p><div className="row"><button className="p" onClick={() => rate(true)}>I knew it</button><button onClick={() => rate(false)}>Missed again</button></div></>
          : <button className="p" onClick={() => setShown(true)}>Show answer</button>}</div>}
  </div>
}
/** Points over the session and the questions to look at again. */
export function Recap({ qs }: { qs: QRec[] }) {
  if (!qs.length) return null
  let t = 0; const pts = [0, ...qs.map(q => t += q.pts)], lo = Math.min(...pts), span = Math.max(1, Math.max(...pts) - lo)
  const miss = qs.filter(q => !q.ok)
  return <><b>Your points by question</b>
    <svg viewBox="0 0 300 80" role="img" aria-label={`Points after each question, ending at ${t}`} style={{ width: '100%', display: 'block' }}><polyline fill="none" stroke="var(--tx)" strokeWidth="2" points={pts.map((p, i) => `${4 + i * 292 / qs.length},${74 - (p - lo) * 68 / span}`).join(' ')} /></svg>
    {miss.length > 0 && <details><summary>{miss.length} to review</summary>{miss.map((q, i) => <p key={i}><Tex s={q.tu} /><br /><b>Answer: <Tex s={answer(q)} /></b></p>)}</details>}</>
}
