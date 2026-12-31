import { useState } from 'react'
import { confOf } from './engine'
import { Tex } from './tex'
import { ALL_SUBJECTS, subName } from './types'
import type { Profile } from './types'

/** Three-letter labels of the six subjects, in the order around the hexagon (clockwise from the top). */
export const HEX_ORDER: [string, string][] = [
  ['math', 'MTH'],
  ['biology', 'BIO'],
  ['chemistry', 'CHM'],
  ['physics', 'PHY'],
  ['energy', 'NRG'],
  ['earth-space', 'ESS'],
]
export interface HexSeries {
  name: string
  color: string
  vals: Record<string, number | null | undefined>
}

/** A radar chart needs at least three subjects; with one or two, each series is a bar on the same 0-10 scale. */
function SubjectBars({
  subs,
  series,
  width,
  unit,
}: {
  subs: string[]
  series: HexSeries[]
  width: number
  unit: string
}) {
  return (
    <div
      style={{ maxWidth: width, margin: '0 auto', padding: '10px 4px 4px' }}
      role="img"
      aria-label="Rating per subject"
    >
      {subs.map(sub => (
        <div key={sub} style={{ marginBottom: 20 }}>
          <div style={{ fontWeight: 700, textAlign: 'center', marginBottom: 10 }}>{subName(sub as any)}</div>
          {series.map(s => {
            const v = s.vals[sub]
            return (
              <div key={s.name} style={{ marginBottom: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    gap: 8,
                    marginBottom: 4,
                  }}
                >
                  <span style={{ color: s.color, fontWeight: 600 }}>{s.name}</span>
                  <b style={{ fontSize: 20, fontVariantNumeric: 'tabular-nums' }}>
                    {v == null ? '—' : v.toFixed(unit ? 2 : 3) + unit}
                  </b>
                </div>
                <div
                  style={{
                    height: 12,
                    borderRadius: 6,
                    background: 'color-mix(in srgb, var(--mu) 18%, transparent)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(10, v ?? 0)) * 10}%`,
                      height: '100%',
                      borderRadius: 6,
                      background: s.color,
                      transition: 'width .3s',
                    }}
                  />
                </div>
              </div>
            )
          })}
          <div className="mu" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: -4 }}>
            {[0, 2.5, 5, 7.5, 10].map(t => (
              <span key={t}>{t}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Radar chart with one vertex per subject on a 0-10 scale: a hexagon for all six subjects, and a triangle, square, pentagon… when fewer are in play (`subjects`). Hover a vertex to see the subject and its value. Subjects without a value sit at the centre. */
export function Hex({
  series,
  size = 240,
  unit = '',
  subjects,
}: {
  series: HexSeries[]
  size?: number
  unit?: string
  subjects?: string[]
}) {
  const [hov, setHov] = useState<string | null>(null)
  const order = subjects?.length ? HEX_ORDER.filter(x => subjects.includes(x[0])) : HEX_ORDER,
    n = Math.max(1, order.length)
  const C = size / 2,
    R = size / 2 - 40,
    step = (2 * Math.PI) / n,
    ang = (i: number) => -Math.PI / 2 + i * step,
    pt = (i: number, v: number) => [C + R * (v / 10) * Math.cos(ang(i)), C + R * (v / 10) * Math.sin(ang(i))] as const
  const ring = (v: number) =>
    order
      .map((_, i) =>
        pt(i, v)
          .map(x => x.toFixed(1))
          .join(',')
      )
      .join(' ')
  // each subject owns a fixed wedge (wedges tile the shape, so the hover target never changes under the pointer)
  const sector = (i: number) => {
    const a0 = ang(i) - step / 2,
      a1 = ang(i) + step / 2,
      rr = C - 2
    return [
      [C, C],
      [C + rr * Math.cos(a0), C + rr * Math.sin(a0)],
      [C + rr * Math.cos(ang(i)), C + rr * Math.sin(ang(i))],
      [C + rr * Math.cos(a1), C + rr * Math.sin(a1)],
    ]
      .map(q => q.map(x => x.toFixed(1)).join(','))
      .join(' ')
  }
  const shown = hov ? order.find(x => x[0] === hov) : null
  if (subjects?.length && n <= 2)
    return <SubjectBars subs={order.map(x => x[0])} series={series} width={size + 60} unit={unit} />
  return (
    <div style={{ textAlign: 'center' }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        style={{ width: '100%', maxWidth: size + 60, height: 'auto', overflow: 'visible' }}
        role="img"
        aria-label="Rating per subject"
        onMouseLeave={() => setHov(null)}
      >
        {[2.5, 5, 7.5, 10].map(v =>
          n > 2 ? (
            <polygon
              key={v}
              points={ring(v)}
              fill="none"
              stroke="var(--mu)"
              strokeOpacity={v === 10 ? 0.55 : 0.25}
              strokeWidth="1"
            />
          ) : (
            <g key={v}>
              {order.map((_, i) => {
                const [x, y] = pt(i, v)
                return (
                  <line
                    key={i}
                    x1={x - 7}
                    x2={x + 7}
                    y1={y}
                    y2={y}
                    stroke="var(--mu)"
                    strokeOpacity={v === 10 ? 0.55 : 0.3}
                  />
                )
              })}
            </g>
          )
        )}
        {n < 3 && <circle cx={C} cy={C} r="2.5" fill="var(--mu)" />}
        {order.map((_, i) => {
          const [x, y] = pt(i, 10)
          return <line key={i} x1={C} y1={C} x2={x} y2={y} stroke="var(--mu)" strokeOpacity=".25" />
        })}
        {n > 2
          ? series.map(s => (
              <polygon
                key={s.name}
                points={order
                  .map(([k], i) =>
                    pt(i, Math.max(0, Math.min(10, s.vals[k] ?? 0)))
                      .map(x => x.toFixed(1))
                      .join(',')
                  )
                  .join(' ')}
                fill={s.color}
                fillOpacity=".22"
                stroke={s.color}
                strokeWidth="2"
                strokeLinejoin="round"
              />
            ))
          : series.map((s, si) => {
              const off = (si - (series.length - 1) / 2) * 6,
                val = (i: number) => pt(i, Math.max(0, Math.min(10, s.vals[order[i][0]] ?? 0))),
                a = val(0),
                b = n === 2 ? val(1) : [C, C]
              return (
                <line
                  key={s.name}
                  x1={a[0] + off}
                  y1={a[1]}
                  x2={b[0] + off}
                  y2={b[1]}
                  stroke={s.color}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              )
            })}
        {order.map(([k, lab], i) => {
          const a = ang(i),
            co = Math.cos(a),
            si = Math.sin(a),
            lx = C + (R + 11) * co,
            ly = C + (R + 11) * si
          // labels sit just outside their vertex, pushed away from the shape: left/right of side vertices, above top ones, below bottom ones
          const anchor = co > 0.3 ? 'start' : co < -0.3 ? 'end' : 'middle',
            base = si < -0.3 ? 'auto' : si > 0.3 ? 'hanging' : 'middle',
            dy = si < -0.3 ? -1 : si > 0.3 ? 1 : 0
          return (
            <g key={k} style={{ cursor: 'default' }}>
              {n > 1 && (
                <polygon
                  points={sector(i)}
                  fill="transparent"
                  onMouseEnter={() => setHov(k)}
                  onTouchStart={() => setHov(k)}
                />
              )}
              <text
                x={lx}
                y={ly + dy}
                pointerEvents="none"
                fontSize="9.5"
                textAnchor={anchor}
                dominantBaseline={base}
                fill="var(--mu)"
                fontWeight={hov === k ? 700 : 500}
              >
                {lab}
              </text>
              {series.map(s => {
                const v = s.vals[k],
                  [x, y] = pt(i, Math.max(0, Math.min(10, v ?? 0)))
                return (
                  <circle
                    key={s.name}
                    cx={x + (n < 3 ? (series.indexOf(s) - (series.length - 1) / 2) * 6 : 0)}
                    cy={y}
                    r={3.5}
                    fill={s.color}
                    stroke={hov === k ? 'var(--tx)' : 'var(--pa, #fff)'}
                    strokeWidth={hov === k ? 2 : 1}
                    pointerEvents="none"
                  >
                    <title>{`${subName(k as any)}${series.length > 1 ? ' · ' + s.name : ''}: ${v == null ? 'n/a' : v.toFixed(unit ? 2 : 3) + unit}`}</title>
                  </circle>
                )
              })}
            </g>
          )
        })}
      </svg>
      <div
        className="mu"
        style={{
          fontSize: 12.5,
          minHeight: 34,
          lineHeight: '17px',
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
          paddingTop: 2,
        }}
      >
        {shown ? (
          <>
            {subName(shown[0] as any)}:{' '}
            {series.map(s => (
              <b key={s.name} style={{ color: series.length > 1 ? s.color : undefined }}>
                {series.length > 1 ? s.name + ' ' : ''}
                {s.vals[shown[0]] == null ? 'n/a' : (s.vals[shown[0]] as number).toFixed(unit ? 2 : 3) + unit}{' '}
              </b>
            ))}
          </>
        ) : (
          'Hover a corner to see its subject and value'
        )}
      </div>
    </div>
  )
}

/** The overall rating is the cube root of the confidence²-weighted average of the cubed subject ratings. This shows every rated subject as a bar (its rating) whose thickness is its weight, and a line where the overall rating lands. */
export function OverallCalc({ P }: { P: Profile }) {
  const rows = ALL_SUBJECTS.map(([k]) => ({ k, r: P.r[k] ?? 5, c: confOf(P.n[k] || 0), has: confOf(P.n[k] || 0) > 0 })),
    used = rows.filter(x => x.has),
    tw = used.reduce((a, x) => a + x.c * x.c, 0)
  const ov = tw > 0 ? Math.cbrt(used.reduce((a, x) => a + x.c * x.c * x.r ** 3, 0) / tw) : null
  const abb = Object.fromEntries(HEX_ORDER),
    maxW = Math.max(1e-9, ...used.map(x => (x.c * x.c) / tw))
  return (
    <div>
      <div
        className="mu"
        style={{
          display: 'grid',
          gridTemplateColumns: '42px minmax(60px,1fr) 56px 40px',
          gap: 8,
          fontSize: 11.5,
          textTransform: 'uppercase',
          letterSpacing: '.04em',
          paddingBottom: 3,
          borderBottom: '1px solid color-mix(in srgb, var(--mu) 25%, transparent)',
        }}
      >
        <span>Subj.</span>
        <span>Rating bar</span>
        <span style={{ textAlign: 'right' }}>Rating</span>
        <span style={{ textAlign: 'right' }}>Wt</span>
      </div>
      {rows.map(x => {
        const w = x.has && tw ? (x.c * x.c) / tw : 0
        return (
          <div
            key={x.k}
            title={
              x.has
                ? `${subName(x.k as any)}: rating ${x.r.toFixed(3)}, confidence ${Math.round(x.c * 100)}%, weight ${Math.round(w * 100)}% (confidence²)`
                : `${subName(x.k as any)}: no rating yet, not counted`
            }
            style={{
              display: 'grid',
              gridTemplateColumns: '42px minmax(60px,1fr) 56px 40px',
              gap: 8,
              alignItems: 'center',
              margin: '4px 0',
              fontSize: 13,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span className="mu">{abb[x.k]}</span>
            <div style={{ position: 'relative', height: 18 }}>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 8,
                  height: 2,
                  background: 'var(--mu)',
                  opacity: 0.2,
                }}
              />
              {x.has &&
                (() => {
                  const th = 4 + 12 * (w / maxW)
                  return (
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        width: `${x.r * 10}%`,
                        top: 9 - th / 2,
                        height: th,
                        background: 'var(--ac)',
                        borderRadius: 3,
                        opacity: 0.85,
                      }}
                    />
                  )
                })()}
              {ov !== null && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${ov * 10}%`,
                    top: 0,
                    bottom: 0,
                    width: 2,
                    background: 'var(--tx)',
                    opacity: 0.7,
                  }}
                />
              )}
            </div>
            <b style={{ textAlign: 'right', fontWeight: 600 }}>
              {x.has ? x.r.toFixed(3) : <span className="mu">n/a</span>}
            </b>
            <span className="mu" style={{ textAlign: 'right' }}>
              {x.has ? Math.round(w * 100) + '%' : ''}
            </span>
          </div>
        )
      })}
      <div
        style={{
          marginTop: 10,
          padding: '8px 10px',
          borderRadius: 10,
          background: 'color-mix(in srgb, var(--mu) 10%, transparent)',
          fontSize: 13,
        }}
      >
        {ov === null ? (
          <span className="mu">No subject has a rating yet.</span>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
              <span>
                Overall rating <span className="mu">(practice estimate)</span>
              </span>
              <b style={{ fontSize: 20, fontVariantNumeric: 'tabular-nums' }}>{ov.toFixed(3)}</b>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <Tex s={'$$R=\\sqrt[3]{\\dfrac{\\sum_s w_s\\,r_s^{3}}{\\sum_s w_s}}\\qquad w_s=c_s^{2}$$'} />
            </div>
            <div className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              <Tex s={'$r_s$ is the subject rating and $c_s$ its confidence.'} /> The vertical line marks the overall
              rating on each bar. Subjects with no rating yet are left out.
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Share of toss-ups answered correctly in each subject, from the per-topic history. */
export function PerfBars({ P }: { P: Profile }) {
  const by: Record<string, { a: number; c: number }> = {}
  for (const [k, v] of Object.entries(P.t || {})) {
    const s = k.split(':')[0],
      o = (by[s] ||= { a: 0, c: 0 })
    o.a += (v as any).a || 0
    o.c += (v as any).c || 0
  }
  const abb = Object.fromEntries(HEX_ORDER)
  return (
    <div>
      {ALL_SUBJECTS.map(([k]) => {
        const o = by[k],
          p = o && o.a ? o.c / o.a : null
        return (
          <div
            key={k}
            title={
              o?.a
                ? `${subName(k as any)}: ${o.c} of ${o.a} answered correctly`
                : `${subName(k as any)}: no answers yet`
            }
            style={{
              display: 'grid',
              gridTemplateColumns: '34px 1fr 104px',
              gap: 8,
              fontVariantNumeric: 'tabular-nums',
              alignItems: 'center',
              margin: '3px 0',
              fontSize: 12.5,
            }}
          >
            <span className="mu">{abb[k]}</span>
            <div style={{ height: 12, background: 'color-mix(in srgb, var(--mu) 18%, transparent)', borderRadius: 3 }}>
              {p !== null && (
                <div
                  style={{ width: `${Math.round(p * 100)}%`, height: '100%', background: 'var(--ac)', borderRadius: 3 }}
                />
              )}
            </div>
            <span className="mu" style={{ textAlign: 'right' }}>
              {p === null ? 'n/a' : `${Math.round(p * 100)}% of ${o.a}`}
            </span>
          </div>
        )
      })}
      <div className="mu" style={{ fontSize: 12.5, marginTop: 6 }}>
        Toss-ups answered correctly per subject (all your recorded answers).
      </div>
    </div>
  )
}
