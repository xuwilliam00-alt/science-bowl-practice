// Small single-series charts used by Progress and History. One measure per chart, so none needs a legend.
import { useState, type PointerEvent } from 'react'
import { ratingLines, subjectLines, p6Of, type GamePoint } from './trends'
import { subName, type GameRec, type Sub } from './types'
import './charts.css'

export interface Dot {
  v: number
  tip: string
}
export const signed = (v: number | null, d = 3) => (v === null ? '—' : (v < 0 ? '−' : '+') + Math.abs(v).toFixed(d))
export const pct = (v: number | null) => (v === null ? '—' : Math.round(v * 100) + '%')
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
const ROLL = 5

/** Dots for each value and a line for the average of the last few, with the hovered value written underneath. */
export function Trend({
  title,
  note,
  dots,
  fmt,
  roll = true,
  lo,
  hi,
}: {
  title: string
  note?: string
  dots: Dot[]
  fmt: (v: number) => string
  roll?: boolean
  lo?: number
  hi?: number
}) {
  const [hov, setHov] = useState<number | null>(null)
  const W = 420,
    H = 130,
    L = 40,
    R = 10,
    T = 8,
    B = 8
  if (dots.length < 2)
    return (
      <div className="card chart">
        <b>{title}</b>
        <p className="mu">Appears after two games.</p>
      </div>
    )
  const vals = dots.map(d => d.v)
  let min = lo ?? Math.min(...vals),
    max = hi ?? Math.max(...vals)
  if (max === min) {
    max += 1
    min -= 1
  }
  const x = (i: number) => L + (i / (dots.length - 1)) * (W - L - R),
    y = (v: number) => T + (1 - (v - min) / (max - min)) * (H - T - B)
  const line = vals.map((v, i) => (roll ? mean(vals.slice(Math.max(0, i - ROLL + 1), i + 1)) : v))
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(),
      px = ((e.clientX - r.left) / r.width) * W
    setHov(Math.max(0, Math.min(dots.length - 1, Math.round(((px - L) / (W - L - R)) * (dots.length - 1)))))
  }
  const k = hov ?? dots.length - 1
  return (
    <div className="card chart">
      <div className="chart-h">
        <b>{title}</b>
        <b className="chart-now">{fmt(line[line.length - 1])}</b>
      </div>
      {note && <div className="mu chart-note">{note}</div>}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${title}: from ${fmt(line[0])} to ${fmt(line[line.length - 1])} over ${dots.length} points`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setHov(null)}
      >
        {[min, (min + max) / 2, max].map((v, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="chart-grid" />
            <text x={L - 5} y={y(v) + 3} className="chart-axis">
              {fmt(v)}
            </text>
          </g>
        ))}
        {roll &&
          dots.length <= 60 &&
          dots.map((d, i) => <circle key={i} cx={x(i)} cy={y(d.v)} r="2.5" className="chart-dot" />)}
        <polyline className="chart-line" points={line.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        <circle cx={x(k)} cy={y(dots[k].v)} r="4.5" className="chart-mark" />
      </svg>
      <div className="mu chart-read">
        {dots[k].tip}: {fmt(dots[k].v)}
      </div>
    </div>
  )
}

/** How each game went, over time. */
export function GameTrends({
  points,
  only,
}: {
  points: GamePoint[]
  only?: ('p6' | 'accuracy' | 'buzz' | 'negRate')[]
}) {
  const show = (k: 'p6' | 'accuracy' | 'buzz' | 'negRate') => !only || only.includes(k)
  const of = (key: 'p6' | 'accuracy' | 'buzz' | 'negRate') =>
    points.filter(p => p[key] !== null).map(p => ({ v: p[key] as number, tip: `${day(p.ts)} · ${p.label}` }))
  return (
    <div className="chart-grid2">
      {show('p6') && (
        <Trend
          title="P6 per game"
          note={`Net toss-up points per 6 heard. The line averages your last ${ROLL} games.`}
          dots={of('p6')}
          fmt={v => v.toFixed(3)}
        />
      )}
      {show('accuracy') && (
        <Trend title="Accuracy when you buzz" dots={of('accuracy')} fmt={v => pct(v)} lo={0} hi={1} />
      )}
      {show('buzz') && (
        <Trend
          title="Where you buzz"
          note="Share of the question read. Lower is earlier."
          dots={of('buzz')}
          fmt={v => pct(v)}
          lo={0}
          hi={1}
        />
      )}
      {show('negRate') && (
        <Trend title="Neg rate" note="Negs per toss-up heard." dots={of('negRate')} fmt={v => pct(v)} lo={0} />
      )}
    </div>
  )
}

export function RatingTrends({ games }: { games: GameRec[] }) {
  const lines = ratingLines(games)
  if (!lines.length) return null
  return (
    <div className="chart-grid2">
      {lines.map(([sub, l]) => (
        <Trend
          key={sub}
          title={subName(sub as Sub) + ' rating'}
          roll={false}
          fmt={v => v.toFixed(3)}
          dots={l.map(p => ({ v: p.v, tip: day(p.ts) }))}
        />
      ))}
    </div>
  )
}

export function SubjectBreakdown({ games, ratings }: { games: GameRec[]; ratings?: Record<string, number> }) {
  const rows = subjectLines(games)
  if (!rows.length) return null
  return (
    <div className="card chart-tablewrap">
      <b>By subject</b>
      <table className="btable chart-table">
        <thead>
          <tr>
            <th>Subject</th>
            {ratings && <th>Rating</th>}
            <th>P6</th>
            <th>Accuracy</th>
            <th>Neg rate</th>
            <th>Heard</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.sub}>
              <td>{subName(r.sub as Sub)}</td>
              {ratings && <td>{ratings[r.sub]?.toFixed(3) ?? '—'}</td>}
              <td>
                <b>{r.p6 === null ? '—' : r.p6.toFixed(3)}</b>
              </td>
              <td>
                <span className="chart-meter">
                  <i style={{ width: pct(r.accuracy ?? 0) }} />
                </span>
                {pct(r.accuracy)}
              </td>
              <td>{pct(r.negRate)}</td>
              <td>{r.heard || r.asked}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Headline figures for a period, each with its change from the period before. */
export function Headlines({ now, before }: { now: GamePoint[]; before: GamePoint[] | null }) {
  const avg = (l: GamePoint[], k: 'accuracy' | 'buzz' | 'negRate') => {
    const v = l.map(p => p[k]).filter((x): x is number => x !== null)
    return v.length ? mean(v) : null
  }
  const tile = (
    label: string,
    v: number | null,
    old: number | null,
    fmt: (v: number) => string,
    step: (d: number) => string
  ) => {
    const d = v !== null && old !== null ? v - old : null
    return (
      <div className="card chart-tile" key={label}>
        <div className="mu">{label}</div>
        <b>{v === null ? '—' : fmt(v)}</b>
        <div className="mu">{d === null ? '\u00a0' : `${step(d)} from before`}</div>
      </div>
    )
  }
  const pts = (d: number) => (d < 0 ? '−' : '+') + Math.abs(Math.round(d * 100)) + ' pts'
  return (
    <div className="chart-tiles">
      <div className="card chart-tile">
        <div className="mu">Games</div>
        <b>{now.length}</b>
        <div className="mu">{before ? `${before.length} before` : '\u00a0'}</div>
      </div>
      {tile(
        'P6',
        p6Of(now),
        before && p6Of(before),
        v => v.toFixed(3),
        d => signed(d)
      )}
      {tile('Accuracy', avg(now, 'accuracy'), before && avg(before, 'accuracy'), v => pct(v), pts)}
      {tile('Neg rate', avg(now, 'negRate'), before && avg(before, 'negRate'), v => pct(v), pts)}
      {tile('Buzz point', avg(now, 'buzz'), before && avg(before, 'buzz'), v => pct(v), pts)}
    </div>
  )
}
