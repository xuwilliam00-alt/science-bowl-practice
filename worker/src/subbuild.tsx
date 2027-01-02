import { loadHist } from './hist'
import { useCallback, useMemo, useRef, useState } from 'react'
import { H_CAP, H_SIGMA, KEEP, answerWeights, confOf, expected, fitHist } from './engine'
import { ALL_SUBJECTS, subName } from './types'
import type { Profile } from './types'

type H = NonNullable<Profile['hist']>[string]
/** A chart drawn at the pixel width it is shown at, so its text stays readable on a phone and it fills a wide screen. */
function Chart({ h, label, children }: { h: number; label: string; children: (W: number) => any }) {
  const [W, setW] = useState(480),
    ro = useRef<ResizeObserver>()
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect()
    if (!el) return
    const fit = () => setW(Math.max(260, Math.round(el.clientWidth)))
    fit()
    ro.current = new ResizeObserver(fit)
    ro.current.observe(el)
  }, [])
  return (
    <div ref={ref} style={{ width: '100%', minWidth: 0 }}>
      <svg
        width={W}
        height={h}
        viewBox={`0 0 ${W} ${h}`}
        style={{ display: 'block', maxWidth: '100%' }}
        role="img"
        aria-label={label}
      >
        {children(W)}
      </svg>
    </div>
  )
}
const pct = (x: number) => Math.round(x * 100) + '%'
const Stat = ({ k, v, t }: { k: string; v: string; t?: string }) => (
  <div
    title={t}
    style={{ padding: '6px 10px', border: '1px solid var(--line, #8883)', borderRadius: 10, minWidth: 92 }}
  >
    <div className="mu" style={{ fontSize: 12 }}>
      {k}
    </div>
    <b style={{ fontSize: 17 }}>{v}</b>
  </div>
)

/** Rated answers in this browser's match history that are no longer in the stored history (only records that carry history ids can be matched). */
function missing(P: Profile, user: string, sub: string) {
  const h = P.hist?.[sub],
    have = new Set([...(h?.e.map(x => x.i) || []), ...(h?.x || [])]),
    since = Math.max(P.rs?.[sub] || 0, P.mr?.[sub] || 0),
    room = H_CAP - (h?.e.length || 0)
  const out: { from: number; a: { i: string; d: number; s: number; w: number; m?: number } }[] = []
  const add = (i: string | undefined, from: number, d: number, ok: boolean, w: number, mc?: boolean) => {
    if (i && !have.has(i)) {
      have.add(i)
      out.push({ from, a: { i, d, s: ok ? 1 : 0, w, ...(mc ? { m: 1 } : {}) } })
    }
  }
  for (const g of loadHist(user)) {
    if (g.ts <= since || g.mode === 'place') continue
    for (const q of g.qs) {
      if (q.sub !== sub || q.reported || typeof q.d !== 'number') continue
      if (q.rated) add(q.hid?.[0], q.e0, q.d, q.ok, q.noBuzz || q.botWon ? 0.4 : 1, q.mc)
      if (q.bonus?.rated) add(q.bonus.hid?.[0], q.bonus.e0 ?? q.e1, q.d, q.bonus.ok, 0.6, !!q.bonus.choices)
    }
  }
  return room > 0 ? out.slice(-room) : []
}
/** Profile graphs: how one subject's rating is built from the stored answers, with statistics. */
export function SubjectBuild({
  P,
  user,
  mutate,
}: {
  P: Profile
  user: string
  mutate: (f: (P: Profile) => void) => void
}) {
  const subs = ALL_SUBJECTS.map(([k]) => k as string).filter(k => (P.hist?.[k]?.e.length || 0) > 0 || (P.n[k] || 0) > 0)
  const [sel, setSel] = useState<string>(subs[0] || 'math')
  const k = subs.includes(sel) ? sel : subs[0]
  const h: H | undefined = k ? P.hist?.[k] : undefined
  const lost = useMemo(() => (k ? missing(P, user, k) : []), [P, user, k])
  const restore = () =>
    mutate(c => {
      c.hist ||= {}
      const x = (c.hist[k] ||= { r0: lost[0].from, ne: 1.5, last: c.r[k] ?? 5, e: [] })
      x.e = [...lost.map(l => ({ ...l.a, o: 1 })), ...x.e].slice(-H_CAP) // listed again, without moving the rating
    })
  const r = k ? (P.r[k] ?? 5) : 5
  const ev = useMemo(() => {
    if (!h || !h.e.length) return null
    const e = h.e,
      n = e.length
    const live = e.filter(x => !x.o),
      aw = answerWeights(live, r),
      by = new Map(live.map((x, i) => [x, aw.w[i]])),
      eff = e.map(x => by.get(x) || 0)
    const evid = eff.reduce((a, b) => a + b, 0),
      prior = aw.found ? 1.5 : 0.11 * h.ne,
      stay = KEEP * aw.stay
    // replay: how the rating moved as answers were added (sampled, so it stays quick)
    const step = Math.max(1, Math.ceil(n / 80)),
      pts: { i: number; r: number }[] = [{ i: 0, r: h.r0 }]
    let last = h.r0
    for (let i = step; i <= n; i += step) {
      const sub: H = { r0: h.r0, ne: h.ne, last, e: e.slice(0, i) }
      last = fitHist(sub)
      pts.push({ i, r: last })
    }
    if (pts[pts.length - 1].i !== n) pts.push({ i: n, r })
    const off = Math.abs(pts[pts.length - 1].r - r) > 0.3 // a placement, reset or older data moved the rating outside this replay
    if (!off) pts[pts.length - 1] = { i: n, r }
    const ok = e.filter(x => x.s >= 0.5),
      mc = e.filter(x => x.m).length
    const bk = [
      [0, 2],
      [2, 4],
      [4, 6],
      [6, 8],
      [8, 10.01],
    ].map(([a, b]) => {
      const g = e.filter(x => x.d >= a && x.d < b)
      return {
        a,
        b: Math.min(10, b),
        n: g.length,
        c: g.filter(x => x.s >= 0.5).length,
        ex: g.length ? g.reduce((s, x) => s + expected(r, x.d), 0) / g.length : 0,
      }
    })
    const l10 = e.slice(-10),
      p10 = l10.length ? l10.filter(x => x.s >= 0.5).length / l10.length : 0
    let streak = 0
    for (let i = n - 1; i >= 0 && e[i].s >= 0.5; i--) streak++
    const hard = ok.length ? Math.max(...ok.map(x => x.d)) : null
    return {
      off,
      e,
      n,
      eff,
      evid,
      prior,
      stay,
      pts,
      ok: ok.length,
      mc,
      bk,
      p10,
      streak,
      hard,
      avgD: e.reduce((a, x) => a + x.d, 0) / n,
    }
  }, [h, r])
  if (!subs.length) return <div className="mu">Answer some rated questions and the graphs will appear here.</div>
  const chip = (s: string) => (
    <button
      key={s}
      onClick={() => setSel(s)}
      className={s === k ? 'p' : ''}
      style={{ padding: '3px 10px', fontSize: 13 }}
    >
      {subName(s as any)}
    </button>
  )
  const tot = ev ? ev.prior + ev.stay + ev.evid : 1
  // the time graph zooms to the range actually covered, so small movements are visible
  const vals = ev && h ? [h.r0, ...ev.pts.map(p => p.r)] : [0, 10]
  let lo = Math.max(0, Math.floor(Math.min(...vals) - 0.25)),
    hi = Math.min(10, Math.ceil(Math.max(...vals) + 0.25))
  if (hi - lo < 2) {
    lo = Math.max(0, Math.min(lo, 8))
    hi = lo + 2
  }
  const gap = hi - lo <= 2 ? 0.5 : hi - lo <= 5 ? 1 : 2,
    ticks: number[] = []
  for (let t = lo; t <= hi + 1e-9; t += gap) ticks.push(+t.toFixed(1))
  const Y = (v: number) => 14 + ((hi - v) / (hi - lo)) * 156
  return (
    <div>
      <div className="sbchips">{subs.map(chip)}</div>
      {lost.length > 0 && (
        <div className="row" style={{ marginBottom: 8 }}>
          <button
            onClick={restore}
            title="Rebuilt from the match history saved in this browser. Your rating does not change."
          >
            Bring back {lost.length} missing answer{lost.length === 1 ? '' : 's'}
          </button>
        </div>
      )}
      {!ev || !h ? (
        <div className="mu">
          No stored answers for {subName(k as any)} yet. The rating was set by a placement test or a reset, so it acts
          as the starting point.
        </div>
      ) : (
        <>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <Stat k="Rating" v={r.toFixed(3)} />
            <Stat
              k="Starting point"
              v={h.r0.toFixed(3)}
              t="The rating before these answers: from the placement test or the last reset."
            />
            <Stat k="Confidence" v={pct(confOf(P.n[k] || 0))} />
            <Stat k="Answers kept" v={String(ev.n)} t="The newest 250 answers per subject are kept." />
            <Stat k="Correct" v={pct(ev.ok / ev.n)} />
            <Stat k="Last 10" v={pct(ev.p10)} />
            <Stat k="Streak" v={String(ev.streak)} />
            <Stat k="Avg difficulty" v={ev.avgD.toFixed(1)} />
            <Stat k="Hardest right" v={ev.hard === null ? '–' : ev.hard.toFixed(1)} />
            <Stat k="Multiple choice" v={pct(ev.mc / ev.n)} />
          </div>

          <div className="sbg">
            <div>
              <b>Rating over time</b>
              <Chart h={200} label="Rating replayed as each answer was added">
                {W => {
                  const X = (i: number) => 34 + (i / ev.n) * (W - 48)
                  return (
                    <>
                      {ticks.map(t => (
                        <g key={t}>
                          <line x1={34} x2={W - 14} y1={Y(t)} y2={Y(t)} stroke="var(--mu)" opacity=".18" />
                          <text x={28} y={Y(t) + 4} fontSize="11" textAnchor="end" fill="var(--mu)">
                            {t}
                          </text>
                        </g>
                      ))}
                      <line x1={34} x2={W - 14} y1={Y(h.r0)} y2={Y(h.r0)} stroke="var(--mu)" strokeDasharray="4 4" />
                      <polyline
                        fill="none"
                        stroke="var(--ac)"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                        points={ev.pts.map(p => `${X(p.i)},${Y(p.r)}`).join(' ')}
                      />
                      <circle cx={X(ev.n)} cy={Y(r)} r="4" fill="var(--ac)" />
                      <text
                        x={W - 20}
                        y={Y(r) + (ev.off && r < ev.pts[ev.pts.length - 1].r ? 16 : -9)}
                        fontSize="11.5"
                        fontWeight="700"
                        textAnchor="end"
                        fill="var(--tx)"
                      >
                        {r.toFixed(2)}
                      </text>
                      {ev.n <= 120 &&
                        ev.e.map((x, i) => (
                          <circle
                            key={i}
                            cx={X(i + 1)}
                            cy={x.s >= 0.5 ? 180 : 188}
                            r="2.2"
                            fill={x.s >= 0.5 ? 'var(--ok)' : 'var(--bad)'}
                          />
                        ))}
                      <text x={34} y={199} fontSize="11" fill="var(--mu)">
                        first answer
                      </text>
                      <text x={W - 14} y={199} fontSize="11" textAnchor="end" fill="var(--mu)">
                        answer {ev.n}
                      </text>
                    </>
                  )
                }}
              </Chart>
              <div className="mu sbcap">
                Dashed line: starting point ({h.r0.toFixed(2)}). Dots: right (green) or wrong (red), in order.
                {ev.off ? ' The line replays only the stored answers; the large dot is your rating now.' : ''}
              </div>

              <b>Which answers move the rating</b>
              <Chart h={200} label="Answers by difficulty with the weight each one carries">
                {W => {
                  const X = (d: number) => 50 + (d / 10) * (W - 64),
                    g = (d: number) => 88 - Math.exp(-(((d - r) / H_SIGMA) ** 2)) * 66
                  return (
                    <>
                      <polyline
                        fill="none"
                        stroke="var(--ac)"
                        opacity=".55"
                        strokeWidth="2"
                        points={Array.from({ length: 81 }, (_, i) => `${X(i / 8)},${g(i / 8)}`).join(' ')}
                      />
                      <line x1={X(r)} x2={X(r)} y1={16} y2={178} stroke="var(--tx)" strokeDasharray="3 3" />
                      <text
                        x={X(r) + (r > 7.5 ? -5 : 5)}
                        y={14}
                        fontSize="11"
                        textAnchor={r > 7.5 ? 'end' : 'start'}
                        fill="var(--tx)"
                      >
                        rating {r.toFixed(2)}
                      </text>
                      <text x={0} y={120} fontSize="11" fill="var(--mu)">
                        right
                      </text>
                      <text x={0} y={162} fontSize="11" fill="var(--mu)">
                        wrong
                      </text>
                      <line x1={50} x2={W - 14} y1={138} y2={138} stroke="var(--mu)" opacity=".25" />
                      {ev.e.map((x, i) => {
                        const w = Math.min(1, ev.eff[i] / Math.max(1e-9, x.w)),
                          j = (i * 7) % 5
                        return (
                          <circle
                            key={i}
                            cx={X(x.d)}
                            cy={(x.s >= 0.5 ? 104 : 146) + j * 6}
                            r={2 + 2.5 * w}
                            fill={x.s >= 0.5 ? 'var(--ok)' : 'var(--bad)'}
                            opacity={0.25 + 0.6 * w}
                          >
                            <title>{`Difficulty ${x.d.toFixed(1)} · ${x.s >= 0.5 ? 'right' : 'wrong'}${x.m ? ' · multiple choice' : ''} · counts ${pct(w)} of full weight`}</title>
                          </circle>
                        )
                      })}
                      {[0, 2, 4, 6, 8, 10].map(t => (
                        <text key={t} x={X(t)} y={192} fontSize="11" textAnchor="middle" fill="var(--mu)">
                          {t}
                        </text>
                      ))}
                    </>
                  )
                }}
              </Chart>
              <div className="mu sbcap">
                Across: question difficulty. The curve shows how much an answer counts; answers near your rating count
                most.
              </div>
            </div>
            <div>
              <b>What the rating is made of</b>
              <div style={{ display: 'flex', height: 22, borderRadius: 6, overflow: 'hidden', margin: '6px 0 4px' }}>
                {[
                  ['Starting point', ev.prior, 'var(--mu)'],
                  ['Staying power', ev.stay, '#d97706'],
                  ['Your answers', ev.evid, 'var(--ac)'],
                ].map(([n, v, c]) => (
                  <div
                    key={n as string}
                    title={`${n}: ${pct((v as number) / tot)}`}
                    style={{ width: pct((v as number) / tot), background: c as string, opacity: 0.85 }}
                  />
                ))}
              </div>
              <div className="mu" style={{ fontSize: 12.5 }}>
                <span style={{ color: 'var(--mu)' }}>■</span> Starting point {pct(ev.prior / tot)} ·{' '}
                <span style={{ color: '#d97706' }}>■</span> Staying power {pct(ev.stay / tot)} ·{' '}
                <span style={{ color: 'var(--ac)' }}>■</span> Your answers {pct(ev.evid / tot)} (the share of the pull
                each part has on the fit; only answers near your rating count fully).
              </div>

              <b style={{ display: 'block', marginTop: 10 }}>Accuracy by difficulty</b>
              <div>
                {ev.bk.map(b => (
                  <div
                    key={b.a}
                    title={b.n ? `${b.c} of ${b.n} right; the model expected ${pct(b.ex)}` : 'no answers'}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '58px 1fr 120px',
                      gap: 6,
                      alignItems: 'center',
                      margin: '3px 0',
                    }}
                  >
                    <span className="mu">
                      {b.a}–{b.b}
                    </span>
                    <div
                      style={{
                        position: 'relative',
                        height: 12,
                        background: 'color-mix(in srgb, var(--mu) 18%, transparent)',
                        borderRadius: 3,
                      }}
                    >
                      {b.n > 0 && (
                        <>
                          <div
                            style={{ width: pct(b.c / b.n), height: '100%', background: 'var(--ac)', borderRadius: 3 }}
                          />
                          <div
                            style={{
                              position: 'absolute',
                              left: pct(b.ex),
                              top: -2,
                              bottom: -2,
                              width: 2,
                              background: 'var(--tx)',
                            }}
                          />
                        </>
                      )}
                    </div>
                    <span className="mu" style={{ textAlign: 'right' }}>
                      {b.n ? `${pct(b.c / b.n)} of ${b.n}` : 'no answers'}
                    </span>
                  </div>
                ))}
                <div className="mu" style={{ fontSize: 12.5, marginTop: 4 }}>
                  Bar = how often you were right. Vertical line = what a player rated {r.toFixed(3)} would be expected
                  to get.
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
