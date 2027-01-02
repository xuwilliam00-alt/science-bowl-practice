import { Tex } from './tex'
import { useMemo, useState } from 'react'
import { botAcc, qMeta, sourceGroup, sourceMatches } from './engine'
import { planBot } from './botsim'
import { readText, readTimes } from './read'
import { store } from './platform'
import { subName, type Profile, type Question, type QRec } from './types'
import { loadHist } from './hist'

const COL: Record<string, string> = {
  math: '#3b82f6',
  physics: '#f59e0b',
  biology: '#22c55e',
  chemistry: '#a855f7',
  'earth-space': '#14b8a6',
  energy: '#ef4444',
}
const col = (s: string) => COL[s] || '#888'
const rated = (q: Question) => !!q.dr || !!q.ai
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const sd = (a: number[]) => {
  const m = mean(a)
  return m === null || a.length < 2 ? null : Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1))
}
const f3 = (x: number | null) => (x === null ? '–' : x.toFixed(3))
const BIN = 0.5,
  NB = 20

/** Horizontal bars: one per label. */
function Bars({
  rows,
  fmt,
}: {
  rows: { label: string; v: number; color: string; note?: string }[]
  fmt: (v: number) => string
}) {
  const max = Math.max(...rows.map(r => r.v), 1e-9)
  return (
    <div className="hbars">
      {rows.map(r => (
        <div key={r.label}>
          <span>{r.label}</span>
          <svg width="100%" height="14" role="img" aria-label={`${r.label} ${fmt(r.v)}`}>
            <rect rx="3" height="14" width={Math.max(2, (r.v / max) * 100) + '%'} fill={r.color} />
          </svg>
          <b>{fmt(r.v)}</b>
          <span className="mu">{r.note}</span>
        </div>
      ))}
    </div>
  )
}

/** Histogram of difficulty (0-10, half-point bins). `stack` = one colored segment per subject. */
function Hist({ qs, subs, stack }: { qs: Question[]; subs: string[]; stack: boolean }) {
  const W = 640,
    H = 190,
    L = 34,
    B = 22,
    T = 8,
    bw = (W - L - 6) / NB
  const bins = Array.from({ length: NB }, () => Object.fromEntries(subs.map(s => [s, 0])) as Record<string, number>)
  qs.forEach(q => {
    const i = Math.min(NB - 1, Math.floor(q.d / BIN))
    if (bins[i][q.sub] !== undefined) bins[i][q.sub]++
  })
  const tot = bins.map(b => Object.values(b).reduce((a, c) => a + c, 0)),
    mx = Math.max(...tot, 1),
    y = (n: number) => T + (H - T - B) * (1 - n / mx)
  return (
    <div style={{ overflowX: 'auto' }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        style={{ maxWidth: W, minWidth: 420 }}
        role="img"
        aria-label="difficulty histogram"
      >
        {[0, 0.5, 1].map(t => (
          <g key={t}>
            <line x1={L} x2={W - 4} y1={y(mx * t)} y2={y(mx * t)} stroke="var(--bd)" />
            <text x={L - 4} y={y(mx * t) + 4} textAnchor="end" fontSize="11" fill="currentColor">
              {Math.round(mx * t)}
            </text>
          </g>
        ))}
        {bins.map((b, i) => {
          let acc = 0
          return (
            <g key={i}>
              {(stack ? subs : ['all']).map(s => {
                const n = stack ? b[s] : tot[i]
                if (!n) return null
                const y0 = y(acc + n),
                  h = y(acc) - y0
                acc += n
                return (
                  <rect key={s} x={L + i * bw + 1} y={y0} width={bw - 2} height={h} fill={stack ? col(s) : 'var(--ac)'}>
                    <title>{`${(i * BIN).toFixed(1)}–${((i + 1) * BIN).toFixed(1)}: ${n}${stack ? ' ' + subName(s) : ''}`}</title>
                  </rect>
                )
              })}
            </g>
          )
        })}
        {[0, 2, 4, 6, 8, 10].map(t => (
          <text key={t} x={L + (t / BIN) * bw} y={H - 6} textAnchor="middle" fontSize="11" fill="currentColor">
            {t}
          </text>
        ))}
      </svg>
    </div>
  )
}

/** Fewer buzzes than this and a fitted line looks exact while meaning very little. */
const MIN_FIT = 5
/** Least squares y = a + b·x; null below MIN_FIT points or when x never varies. */
function ols(p: { x: number; y: number }[]) {
  if (p.length < MIN_FIT) return null
  const mx = mean(p.map(t => t.x)) as number,
    my = mean(p.map(t => t.y)) as number,
    sxx = p.reduce((a, t) => a + (t.x - mx) ** 2, 0),
    sxy = p.reduce((a, t) => a + (t.x - mx) * (t.y - my), 0),
    syy = p.reduce((a, t) => a + (t.y - my) ** 2, 0)
  if (sxx < 1e-9) return null
  const b = sxy / sxx
  const r2 = syy > 1e-9 ? (sxy * sxy) / (sxx * syy) : 0
  return { a: my - b * mx, b, r2, r: (b >= 0 ? 1 : -1) * Math.sqrt(r2) }
}

/** Least squares that ignores outliers: points whose residual lies outside Tukey's fences (1.5 x IQR beyond the quartiles of all residuals) are flagged, the line is refitted without them, and this repeats until the flagged set stops changing. Needs 5+ points to flag anything (and always keeps 3+ for the line). `out[i]` is true for a flagged point; `fit` uses only the others. */
function robustFit(p: { x: number; y: number }[]) {
  let keep = p.map(() => true),
    fit = ols(p)
  if (!fit || p.length < 5) return { fit, out: p.map(() => false) }
  const q = (a: number[], f: number) => {
    const i = (a.length - 1) * f,
      lo = Math.floor(i),
      hi = Math.ceil(i)
    return a[lo] + (a[hi] - a[lo]) * (i - lo)
  }
  for (let it = 0; it < 8; it++) {
    const res = p.map(t => t.y - (fit!.a + fit!.b * t.x)),
      sorted = [...res].sort((a, b) => a - b),
      q1 = q(sorted, 0.25),
      q3 = q(sorted, 0.75),
      iqr = q3 - q1
    const next = res.map(r => (iqr > 1e-9 ? r >= q1 - 1.5 * iqr && r <= q3 + 1.5 * iqr : true))
    if (next.filter(Boolean).length < 3 || next.every((v, i) => v === keep[i])) break
    const f2 = ols(p.filter((_, i) => next[i]))
    if (!f2) break
    keep = next
    fit = f2
  }
  return { fit, out: keep.map(k => !k) }
}

/** Your own toss-up buzzes: X = question difficulty, Y = seconds after the earliest realistic buzz point. Solid line = fitted to your data; dashed line = what a practice bot of any rating you type in would do. */
function LagScatter({
  user,
  subs,
  mine,
  wpm,
}: {
  user: string
  subs: string[]
  mine: Record<string, number>
  wpm: number
}) {
  const [sub, setSub] = useState('all'),
    [split, setSplit] = useState(false)
  const all = loadHist(user).flatMap(g => g.qs) as QRec[]
  const pts = all.filter(
    q => q.lag !== undefined && q.rated && q.d !== null && Number.isFinite(q.d) && (sub === 'all' || q.sub === sub)
  )
  const xy = (a: QRec[]) => a.map(q => ({ x: q.d as number, y: q.lag as number })),
    okPts = pts.filter(q => q.ok),
    badPts = pts.filter(q => !q.ok)
  const ownR = robustFit(xy(pts)),
    okR = robustFit(xy(okPts)),
    badR = robustFit(xy(badPts)),
    own = ownR.fit,
    okFit = okR.fit,
    badFit = badR.fit
  const outs = new Set<QRec>()
  const flag = (a: QRec[], r: { out: boolean[] }) => a.forEach((q, i) => r.out[i] && outs.add(q))
  if (split) {
    flag(okPts, okR)
    flag(badPts, badR)
  } else flag(pts, ownR) // outliers are decided within each fitted group
  const GOOD = '#2e9e5b',
    BAD = '#d6453d'
  const W = 640,
    H = 280,
    L = 44,
    Rm = 12,
    T = 12,
    B = 34,
    ys = pts.map(q => q.lag as number)
  const ymin = Math.floor(Math.min(-2, ...ys)),
    ymax = Math.ceil(Math.max(2, ...ys))
  const X = (x: number) => L + (x / 10) * (W - L - Rm),
    Y = (y: number) => T + ((ymax - y) / (ymax - ymin)) * (H - T - B)
  const clipY = (y: number) => Math.max(ymin, Math.min(ymax, y))
  const seg = (a: number, b: number, color: string, dash?: string) => {
    const f = (x: number) => a + b * x
    let x0 = 0,
      x1 = 10
    if (Math.abs(b) > 1e-9) {
      const xa = (ymin - a) / b,
        xb = (ymax - a) / b,
        lo = Math.min(xa, xb),
        hi = Math.max(xa, xb)
      x0 = Math.max(0, lo)
      x1 = Math.min(10, hi)
    } else if (f(0) < ymin || f(0) > ymax) return null
    if (x0 >= x1) return null
    return (
      <line
        x1={X(x0)}
        y1={Y(clipY(f(x0)))}
        x2={X(x1)}
        y2={Y(clipY(f(x1)))}
        stroke={color}
        strokeWidth="2.5"
        strokeDasharray={dash}
      />
    )
  }
  const yt: number[] = []
  const step = Math.max(1, Math.ceil((ymax - ymin) / 8))
  for (let v = ymin; v <= ymax; v += step) yt.push(v)
  return (
    <div className="card">
      <b>Buzz time vs question difficulty</b>
      <div className="mu" style={{ margin: '2px 0 8px' }}>
        Each dot is one of your toss-up buzzes in a rated question (tick the box to color and fit correct and incorrect
        buzzes separately). Outliers are drawn as × and are not counted in the regression line or its r and r². Up = you
        buzzed later after the earliest realistic buzz point (negative = you buzzed before it). Difficulty is on the
        1–10 rubric scale.
      </div>
      <div className="row" style={{ justifyContent: 'flex-start', gap: 12, marginBottom: 8 }}>
        <label className="mu">
          Subject{' '}
          <select value={sub} onChange={e => setSub(e.target.value)}>
            <option value="all">All subjects</option>
            {subs.map(s => (
              <option key={s} value={s}>
                {subName(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="mu">
          <input type="checkbox" checked={split} onChange={e => setSplit(e.target.checked)} /> Separate correct from
          incorrect buzzes
        </label>
      </div>
      {pts.length < 2 ? (
        <div className="mu">
          Play a few rated toss-ups first: this needs at least 2 buzzes on rated questions with a recorded earliest buzz
          point{sub !== 'all' ? ` in ${subName(sub)}` : ''}.
        </div>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              width="100%"
              style={{ maxWidth: W, minWidth: 420 }}
              role="img"
              aria-label="Buzz time after the earliest realistic buzz point versus question difficulty"
            >
              {yt.map(v => (
                <g key={v}>
                  <line x1={L} x2={W - Rm} y1={Y(v)} y2={Y(v)} stroke="var(--bd)" />
                  <text x={L - 6} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="currentColor">
                    {v}
                  </text>
                </g>
              ))}
              {ymin < 0 && ymax > 0 && (
                <line x1={L} x2={W - Rm} y1={Y(0)} y2={Y(0)} stroke="currentColor" strokeDasharray="4 4" />
              )}
              {[0, 2, 4, 6, 8, 10].map(t => (
                <text key={t} x={X(t)} y={H - 16} textAnchor="middle" fontSize="11" fill="currentColor">
                  {t}
                </text>
              ))}
              <text x={(L + W - Rm) / 2} y={H - 2} textAnchor="middle" fontSize="11" fill="currentColor">
                question difficulty
              </text>
              <text
                transform={`translate(11 ${(T + H - B) / 2}) rotate(-90)`}
                textAnchor="middle"
                fontSize="11"
                fill="currentColor"
              >
                seconds after earliest buzz point
              </text>
              {pts.map((q, i) => {
                const cx = X(q.d as number),
                  cy = Y(clipY(q.lag as number)),
                  col = split ? (q.ok ? GOOD : BAD) : 'var(--ac)',
                  tip = `${subName(q.sub)} · ${q.ok ? 'correct' : 'incorrect'} · difficulty ${(q.d as number).toFixed(3)} · ${(q.lag as number) >= 0 ? '+' : '−'}${Math.abs(q.lag as number).toFixed(2)} s`
                return outs.has(q) ? (
                  <g key={i} stroke={col} strokeWidth="2" strokeLinecap="round">
                    <title>{tip + ' · outlier (not used in the regression)'}</title>
                    <line x1={cx - 4} y1={cy - 4} x2={cx + 4} y2={cy + 4} />
                    <line x1={cx - 4} y1={cy + 4} x2={cx + 4} y2={cy - 4} />
                  </g>
                ) : (
                  <circle key={i} cx={cx} cy={cy} r="3.5" fill={col} fillOpacity=".75">
                    <title>{tip}</title>
                  </circle>
                )
              })}
              {!split && own && seg(own.a, own.b, 'currentColor')}
              {split && okFit && seg(okFit.a, okFit.b, GOOD)}
              {split && badFit && seg(badFit.a, badFit.b, BAD)}
            </svg>
          </div>
          <div className="mu" style={{ marginTop: 4 }}>
            {pts.length.toLocaleString()} buzzes
            {outs.size ? (
              <>
                {' '}
                · <b>{outs.size}</b> outlier{outs.size === 1 ? '' : 's'} marked with × and left out of the regression
                (more than 1.5 × IQR beyond the quartiles of the residuals)
              </>
            ) : (
              ' · no outliers'
            )}
            .
          </div>
          {(() => {
            const eq = (f: { a: number; b: number; r: number; r2: number }, name?: string) => (
              <div key={name || 'all'} style={{ marginTop: 6 }}>
                {name && (
                  <div className="mu" style={{ fontWeight: 600 }}>
                    {name}
                  </div>
                )}
                <div>
                  <Tex s={`$r = ${f.r.toFixed(3)},\\quad r^{2} = ${f.r2.toFixed(3)}$`} />
                </div>
                <div style={{ marginTop: 4, paddingTop: 6, lineHeight: 1.8 }}>
                  <Tex
                    s={`$\\rule{0pt}{2.4ex}\\widehat{\\text{buzz time}} = ${f.a.toFixed(3)} ${f.b >= 0 ? '+' : '-'} ${Math.abs(f.b).toFixed(3)}\\,[\\text{difficulty}]$`}
                  />
                </div>
              </div>
            )
            if (!split)
              return own ? (
                eq(own)
              ) : (
                <div className="mu">
                  A regression line appears once you have {MIN_FIT} buzzes at different difficulties.
                </div>
              )
            return (
              <>
                {okFit ? (
                  eq(okFit, `Correct buzzes (${okPts.length})`)
                ) : (
                  <div className="mu">Correct buzzes: a line needs {MIN_FIT} at different difficulties.</div>
                )}
                {badFit ? (
                  eq(badFit, `Incorrect buzzes (${badPts.length})`)
                ) : (
                  <div className="mu">Incorrect buzzes: a line needs {MIN_FIT} at different difficulties.</div>
                )}
              </>
            )
          })()}
        </>
      )}
    </div>
  )
}

/** Statistics about the question bank you have gathered: subject mix, difficulty spread, and mean difficulty, for all sources or one. */
export function Statistics({
  exit,
  user,
  mine,
  wpm,
  P,
}: {
  exit: () => void
  user: string
  mine: Record<string, number>
  wpm: number
  P: Profile
}) {
  const bank = store.bank(),
    [src, setSrc] = useState(''),
    [tab, setTab] = useState<'count' | 'dist' | 'bysub' | 'source' | 'speed'>('count')
  const rawSrc = (q: Question) => qMeta(q).src,
    srcOf = (q: Question) => sourceGroup(rawSrc(q)),
    srcs = [...new Set(bank.map(srcOf))].sort()
  const qs = bank.filter(q => !src || sourceMatches(rawSrc(q), src)),
    subs = store
      .allowed()
      .map(x => x[0])
      .filter(s => qs.some(q => q.sub === s))
  const rq = qs.filter(rated),
    unrated = qs.length - rq.length
  const per = subs.map(s => {
    const d = rq.filter(q => q.sub === s).map(q => q.d)
    return { s, n: qs.filter(q => q.sub === s).length, nr: d.length, m: mean(d), sd: sd(d) }
  })
  const all = rq.map(q => q.d)
  return (
    <>
      <div className="row">
        <button className="homeback" onClick={exit}>
          ← Home
        </button>
      </div>
      <h1>Statistics</h1>
      <div className="mu">
        About the questions you have gathered from packets (your game results are under History). Difficulty is on the
        1–10 rubric scale and only rated questions count in the difficulty graphs.
      </div>
      <div className="card">
        <label className="mu">
          Source
          <select style={{ width: '100%' }} value={src} onChange={e => setSrc(e.target.value)}>
            <option value="">All sources ({bank.length.toLocaleString()} questions)</option>
            {srcs.map(s => (
              <option key={s} value={s}>
                {s} ({bank.filter(q => sourceMatches(rawSrc(q), s)).length.toLocaleString()})
              </option>
            ))}
          </select>
        </label>
      </div>
      {!qs.length ? (
        <div className="card mu">
          No questions yet. Scan packets under Moderator tools, or add a published .json file to <code>public</code>.
        </div>
      ) : (
        <>
          <div className="ptabs" role="tablist" aria-label="Question statistics">
            {(
              [
                ['count', 'Subjects'],
                ['dist', 'Difficulty'],
                ['bysub', 'By subject'],
                ['source', 'By source'],
                ['speed', 'Your speed'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                className={tab === k ? 'on' : ''}
                onClick={() => setTab(k)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'count' && (
            <div className="statpair">
              <div className="card">
                <b>Questions by subject</b>
                <div className="mu" style={{ margin: '2px 0 6px' }}>
                  {qs.length.toLocaleString()} questions{src ? ` from ${src}` : ''}
                </div>
                <Bars
                  rows={per.map(p => ({
                    label: subName(p.s),
                    v: p.n,
                    color: col(p.s),
                    note: `(${Math.round((p.n / qs.length) * 100)}%)`,
                  }))}
                  fmt={v => v.toLocaleString()}
                />
              </div>
              <div className="card">
                <b>Mean difficulty by subject</b>
                <div className="mu" style={{ margin: '2px 0 6px' }}>
                  Higher = harder. “±” is the standard deviation.
                </div>
                <Bars
                  rows={per
                    .filter(p => p.m !== null)
                    .map(p => ({
                      label: subName(p.s),
                      v: p.m as number,
                      color: col(p.s),
                      note: `± ${f3(p.sd)} (${p.nr.toLocaleString()})`,
                    }))}
                  fmt={v => v.toFixed(3)}
                />
                {!per.some(p => p.m !== null) && (
                  <div className="mu">
                    No rated questions here yet. A moderator can rate them under Moderator tools.
                  </div>
                )}
              </div>
            </div>
          )}
          {tab === 'dist' && (
            <div className="card">
              <b>Difficulty distribution</b>
              <div className="mu" style={{ margin: '2px 0 6px' }}>
                {rq.length.toLocaleString()} rated questions · mean {f3(mean(all))}
                {unrated ? ` · ${unrated.toLocaleString()} unrated (not shown)` : ''}
              </div>
              <Hist qs={rq} subs={subs} stack={false} />
            </div>
          )}
          {tab === 'bysub' && (
            <div className="card">
              <b>Difficulty distribution by subject</b>
              <div className="mu" style={{ margin: '2px 0 6px' }}>
                Each bar is split by subject.
              </div>
              <Hist qs={rq} subs={subs} stack />
              <div className="row" style={{ marginTop: 6, justifyContent: 'flex-start', gap: 14 }}>
                {subs.map(s => (
                  <span key={s} className="mu">
                    <svg width="12" height="12" style={{ verticalAlign: -1 }}>
                      <rect width="12" height="12" rx="2" fill={col(s)} />
                    </svg>{' '}
                    {subName(s)}
                  </span>
                ))}
              </div>
              <div className="histgrid">
                {per.map(p => (
                  <div key={p.s}>
                    <div className="mu">
                      {subName(p.s)} · {p.nr.toLocaleString()} rated
                    </div>
                    <Hist qs={rq.filter(q => q.sub === p.s)} subs={[p.s]} stack />
                  </div>
                ))}
              </div>
            </div>
          )}
          {tab === 'source' &&
            (!src && srcs.length > 1 ? (
              <div className="card" style={{ overflowX: 'auto' }}>
                <b>Mean difficulty by source and subject</b>
                <table className="sbt" style={{ marginTop: 6 }}>
                  <thead>
                    <tr>
                      <th>Source</th>
                      {subs.map(s => (
                        <th key={s}>{subName(s)}</th>
                      ))}
                      <th>All</th>
                      <th>Questions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {srcs.map(sc => {
                      const b = bank.filter(q => sourceMatches(rawSrc(q), sc)),
                        r = b.filter(rated)
                      return (
                        <tr key={sc}>
                          <td>{sc}</td>
                          {subs.map(s => (
                            <td key={s}>{f3(mean(r.filter(q => q.sub === s).map(q => q.d)))}</td>
                          ))}
                          <td className="tot">{f3(mean(r.map(q => q.d)))}</td>
                          <td>{b.length.toLocaleString()}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                <div className="mu" style={{ marginTop: 6 }}>
                  Pick a source above to see all the graphs for just that source.
                </div>
              </div>
            ) : (
              <div className="card mu">Set Source to “All sources” to compare sources side by side.</div>
            ))}
          {tab === 'speed' && <LagScatter user={user} subs={store.allowed().map(x => x[0])} mine={mine} wpm={wpm} />}
        </>
      )}
    </>
  )
}
