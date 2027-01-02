import type { ReactNode } from 'react'
import { useId, useRef, useState, type PointerEvent as PE } from 'react'
import { OT_MS, periodLabel } from './rules'
import { subName } from './types'
import { teamRating, winProb } from './winprob'

/** One point per toss-up and one per bonus: nt / nb are how many toss-ups / bonuses of the log have been played at that moment. */
interface Pt {
  t: number
  qn: number
  sub: string
  a: number
  b: number
  nt: number
  nb: number
  end: number /* game time at which the game, as known at that moment, would end */
  part?: 'tu' | 'bn' | 'q'
  live?: boolean
}
const mmss = (s: number) =>
  `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`

/** Everything both graphs need, from the room state and the question log: game-time x positions, scores, and win probability after each question. */
export function useSeries(S: any, log: any[]) {
  const np: number = S.np || 2,
    perSec = (S.cfg?.perMin || 8) * 60,
    reg = perSec * np,
    otSec = OT_MS / 1000
  // every overtime that has started gets its own section, as wide as it is long next to the regular periods
  const ots = Math.max(0, (S.half || 1) - np, ...log.map(e => e.per - np))
  const len = (per: number) => (per > np ? otSec : perSec),
    start = (per: number) => (per > np ? reg + (per - np - 1) * otSec : (per - 1) * perSec)
  const endOf = (per: number) => (per > np ? start(per) + otSec : reg),
    total = reg + ots * otSec
  const pts: Pt[] = [{ t: 0, qn: 0, sub: '', a: 0, b: 0, nt: 0, nb: 0, end: reg }]
  log.forEach((e, i) => {
    const prev = pts[pts.length - 1],
      t = Math.min(total, Math.max(prev.t, start(e.per) + len(e.per) - (e.clk ?? 0) / 1000)),
      end = endOf(e.per),
      A = e.score?.A || 0,
      B = e.score?.B || 0
    const bonus = !!e.bn && !!e.won && (e.ev.some((x: any) => x.kind === 'bn') || e.bto)
    if (e.live && !bonus) {
      // still in progress: the score has moved, and a toss-up that is still open isn't counted as played
      const n = e.open ? i : i + 1
      pts.push({ t, qn: e.qn, sub: e.sub, a: A, b: B, nt: n, nb: i, end, part: e.won ? 'tu' : 'q', live: true })
    } else if (bonus) {
      // the toss-up and the bonus each get their own point (the score before the bonus is the end score without the bonus points)
      pts.push({
        t: prev.t + 0.55 * (t - prev.t),
        qn: e.qn,
        sub: e.sub,
        a: A - (e.bnD?.A || 0),
        b: B - (e.bnD?.B || 0),
        nt: i + 1,
        nb: i,
        end,
        part: 'tu',
      })
      pts.push({ t, qn: e.qn, sub: e.sub, a: A, b: B, nt: i + 1, nb: i + 1, end, part: 'bn' })
    } else pts.push({ t, qn: e.qn, sub: e.sub, a: A, b: B, nt: i + 1, nb: i + 1, end, part: 'q' })
  })
  const over = S.phase === 'over',
    last = pts[pts.length - 1]
  if (S.phase === 'play' || S.phase === 'break') {
    const t = Math.min(total, start(S.half) + len(S.half) - (S.phase === 'break' ? 0 : Math.max(0, S.clock) / 1000))
    if (t > last.t + 1 || S.score.A !== last.a || S.score.B !== last.b)
      pts.push({
        t: Math.max(t, last.t),
        qn: last.qn,
        sub: '',
        a: S.score.A,
        b: S.score.B,
        nt: last.nt,
        nb: last.nb,
        end: endOf(S.half),
        live: true,
      })
  } else if (over && (last.a !== S.score.A || last.b !== S.score.B || last.t < total))
    pts.push({
      t: Math.max(last.t, total),
      qn: last.qn,
      sub: '',
      a: S.score.A,
      b: S.score.B,
      nt: last.nt,
      nb: last.nb,
      end: endOf(S.half || np),
    })
  // team strength: the seated players' overall ratings (bots count at their level)
  const pl: any[] = S.players || [],
    rate = (T: string) => teamRating(pl.filter(p => p.seat?.[0] === T && !p.bench).map(p => p.elo)),
    rA = rate('A'),
    rB = rate('B')
  // packets in order: the odds look at what the queue still holds, and are redrawn when packets are added to it
  const pk: { left: number; d: number; bq: number } | null = S.pk || null,
    unlogged = ['read', 'win', 'ans'].includes(S.st) && !log.some(e => e.qn === S.qn && !e.open) ? 1 : 0,
    played = log.filter(e => !e.open).length
  const dm = pk?.d || ((S.rules?.dMin ?? 1) + (S.rules?.dMax ?? 10)) / 2,
    wpm = S.cfg?.wpm || 160,
    tm = S.timing || { gap: 10, bgap: 5, bonus: 20, win: 5 }
  const spqPrior = (45 / wpm) * 60 + 4 + tm.gap + 0.55 * (tm.bgap + (30 / wpm) * 60 + 6)
  const wp = pts.map((p, k) => {
    // after every toss-up and every bonus: what has been played so far feeds the estimate
    let a = 0,
      b = 0
    const bnA: [number, number] = [0, 0],
      bnB: [number, number] = [0, 0]
    for (let i = 0; i < p.nt; i++) {
      const w = log[i].ev.find((x: any) => x.kind === 'tu' && x.ok)
      if (w) {
        if (w.team === 'A') a++
        else b++
      }
    }
    for (let i = 0; i < p.nb; i++) {
      const e = log[i]
      if (e.bn && e.won) {
        const bb = e.won === 'A' ? bnA : bnB
        bb[1]++
        if (e.ev.some((x: any) => x.kind === 'bn' && x.ok)) bb[0]++
      }
    }
    // what is still in play at this moment: the bonus after a toss-up point, or whatever the room is doing right now
    const pending: { kind: 'tu' } | { kind: 'bn'; team: 'A' | 'B' } | undefined =
      p.part === 'tu' && log[p.nt - 1]?.won
        ? { kind: 'bn', team: log[p.nt - 1].won }
        : p.live && (S.st === 'bgap' || S.st === 'bonus') && S.won
          ? { kind: 'bn', team: S.won }
          : p.live && ['read', 'win', 'ans'].includes(S.st)
            ? { kind: 'tu' }
            : undefined
    // the teams as they were at that moment: changing a rating later doesn't redraw the past
    const then: [number, number] | undefined =
      p.live || (over && k === pts.length - 1) ? undefined : log[Math.max(0, p.nt - 1)]?.rt
    return winProb({
      rA: then?.[0] ?? rA,
      rB: then?.[1] ?? rB,
      dm,
      diff: p.a - p.b,
      done: p.nt,
      a,
      b,
      bnA,
      bnB,
      elapsed: p.t,
      total: p.end,
      spqPrior,
      pending,
      // at an earlier point, the questions played since then were still to come too
      left: pk ? pk.left + Math.max(0, played - p.nt + unlogged - (pending?.kind === 'tu' ? 1 : 0)) : undefined,
      bonusShare: pk?.bq,
      over: over && k === pts.length - 1,
    }).p
  })
  return { pts, wp, total, np, ots, len, start, rA, rB }
}

const tag = (np: number, p: number) =>
  (np === 2 ? 'H' : np === 3 ? 'T' : np === 4 ? 'Q' : np === 5 ? 'F' : np === 6 ? 'S' : 'P') + p

/** `video` draws the graph at a video panel's own size so its text stays readable. */
type Vid = { w: number; h: number }
function Chart({
  kind,
  ser,
  NM,
  S,
  video,
}: {
  kind: 'diff' | 'wp'
  ser: ReturnType<typeof useSeries>
  NM: Record<string, string>
  S: any
  video?: Vid
}) {
  const { pts, wp, total, np, ots, len, start } = ser,
    id = useId().replace(/[^a-zA-Z0-9]/g, ''),
    svg = useRef<SVGSVGElement>(null),
    [hov, setHov] = useState<number | null>(null)
  const W = video?.w || 640,
    H = video?.h || 175,
    L = 36,
    R = 14,
    T = 30,
    B = 22,
    w = W - L - R,
    h = H - T - B,
    X = (t: number) => L + (total ? t / total : 0) * w
  const mx = Math.max(10, Math.ceil(Math.max(...pts.map(p => Math.abs(p.a - p.b))) / 10) * 10)
  const val = (k: number) => (kind === 'wp' ? wp[k] : pts[k].a - pts[k].b)
  const Y = (v: number) => (kind === 'wp' ? T + (1 - v) * h : T + ((mx - v) / (2 * mx)) * h),
    mid = Y(kind === 'wp' ? 0.5 : 0)
  const n = pts.length - 1,
    k = hov ?? n,
    P = pts[k]
  // diff is a staircase (the score changes when a question ends), win probability is a line
  let d = `M${X(pts[0].t).toFixed(1)},${Y(val(0)).toFixed(1)}`
  for (let i = 1; i <= n; i++)
    d +=
      kind === 'diff'
        ? ` L${X(pts[i].t).toFixed(1)},${Y(val(i - 1)).toFixed(1)} L${X(pts[i].t).toFixed(1)},${Y(val(i)).toFixed(1)}`
        : ` L${X(pts[i].t).toFixed(1)},${Y(val(i)).toFixed(1)}`
  const area = `${d} L${X(pts[n].t).toFixed(1)},${mid} L${X(pts[0].t).toFixed(1)},${mid} Z`
  const periods = Array.from({ length: np + ots }, (_, i) => i + 1)
  const per = (t: number) => periods.find(p => t < start(p) + len(p)) ?? np + ots,
    left = (t: number) => Math.max(0, start(per(t)) + len(per(t)) - t)
  const ticks = kind === 'wp' ? [1, 0.75, 0.5, 0.25, 0] : [mx, mx / 2, 0, -mx / 2, -mx]
  const move = (e: PE) => {
    const r = svg.current!.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * W
    let best = 0,
      bd = 1e9
    pts.forEach((p, i) => {
      const dd = Math.abs(X(p.t) - x)
      if (dd < bd) {
        bd = dd
        best = i
      }
    })
    setHov(best)
  }
  const pA = wp[k],
    diff = P.a - P.b,
    ended = S.phase === 'over' && k === n
  const col = (v: number) => (v > 0 ? 'var(--ta)' : v < 0 ? 'var(--tb)' : 'var(--mu)')
  const pct = (p: number) =>
    ended
      ? p > 0.5
        ? '100.0'
        : p < 0.5
          ? '0.0'
          : '50.0'
      : Math.min(99.9, Math.max(0.1, Math.round(p * 1000) / 10)).toFixed(1)
  return (
    <div className="card gcard">
      <div className="ghead">
        <div>
          <b>{kind === 'wp' ? 'Win probability' : 'Score margin'}</b>
          <div className="mu" style={{ fontSize: 12.5 }}>
            {kind === 'wp'
              ? 'Ratings, performance so far, score, time left and question rules'
              : 'Score difference through the game'}
          </div>
        </div>
        {kind === 'wp' ? (
          <div className="gchips">
            <span style={{ color: 'var(--ta)' }}>
              <i>{NM.A}</i>
              <b>{pct(pA)}%</b>
            </span>
            <span style={{ color: 'var(--tb)' }}>
              <i>{NM.B}</i>
              <b>{pct(1 - pA)}%</b>
            </span>
          </div>
        ) : (
          <div className="gchips">
            <span style={{ color: col(diff) }}>
              <i>{diff === 0 ? 'Tied' : NM[diff > 0 ? 'A' : 'B'] + ' leads'}</i>
              <b>{diff === 0 ? '0' : Math.abs(diff)}</b>
            </span>
          </div>
        )}
      </div>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="gsvg"
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setHov(null)}
        role="img"
        aria-label={kind === 'wp' ? 'Win probability over the game' : 'Score difference over the game'}
      >
        <defs>
          <linearGradient id={id + 'a'} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={T} y2={mid}>
            <stop offset="0" stopColor="var(--ta)" stopOpacity=".5" />
            <stop offset="1" stopColor="var(--ta)" stopOpacity=".03" />
          </linearGradient>
          <linearGradient id={id + 'b'} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={mid} y2={T + h}>
            <stop offset="0" stopColor="var(--tb)" stopOpacity=".03" />
            <stop offset="1" stopColor="var(--tb)" stopOpacity=".5" />
          </linearGradient>
          <clipPath id={id + 'u'}>
            <rect x="0" y="0" width={W} height={mid} />
          </clipPath>
          <clipPath id={id + 'd'}>
            <rect x="0" y={mid} width={W} height={H - mid} />
          </clipPath>
        </defs>
        {ticks.map(v => (
          <g key={v}>
            <line
              x1={L}
              x2={W - R}
              y1={Y(v)}
              y2={Y(v)}
              stroke="var(--bd)"
              strokeWidth="1"
              opacity={v === (kind === 'wp' ? 0.5 : 0) ? 0 : 0.55}
            />
            <text x={L - 7} y={Y(v) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--mu)">
              {kind === 'wp' ? Math.round(v * 100) + '%' : v > 0 ? '+' + v : v}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${id}a)`} clipPath={`url(#${id}u)`} />
        <path d={area} fill={`url(#${id}b)`} clipPath={`url(#${id}d)`} />
        <line x1={L} x2={W - R} y1={mid} y2={mid} stroke="var(--mu)" strokeWidth="1.2" opacity=".7" />
        {periods.slice(1).map(p => (
          <line
            key={p}
            x1={X(start(p))}
            x2={X(start(p))}
            y1={T - 6}
            y2={T + h}
            stroke="var(--mu)"
            strokeWidth="1.4"
            strokeDasharray="5 5"
            opacity=".85"
          />
        ))}
        {periods.map(p => {
          const wide = X(len(p)) - L
          return (
            <text
              key={p}
              x={X(start(p) + len(p) / 2)}
              y={T - 14}
              textAnchor="middle"
              fontSize={wide < 26 ? 8.5 : 10.5}
              fontWeight="700"
              letterSpacing={wide < 26 ? 0 : '.06em'}
              fill="var(--mu)"
            >
              {p > np ? (wide < 18 ? p - np : 'OT' + (p - np)) : tag(np, p)}
            </text>
          )
        })}
        <path d={d} fill="none" stroke="var(--tx)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        {n > 0 && (
          <g>
            <circle cx={X(pts[n].t)} cy={Y(val(n))} r="7" fill={col(kind === 'wp' ? pA - 0.5 : diff)} opacity=".25" />
            <circle
              cx={X(pts[n].t)}
              cy={Y(val(n))}
              r="3.6"
              fill={col(kind === 'wp' ? pA - 0.5 : diff)}
              stroke="var(--cd, #fff)"
              strokeWidth="1.5"
            />
          </g>
        )}
        {hov !== null && (
          <g>
            <line x1={X(P.t)} x2={X(P.t)} y1={T - 6} y2={T + h} stroke="var(--tx)" strokeWidth="1" opacity=".5" />
            <circle cx={X(P.t)} cy={Y(val(k))} r="4.6" fill="var(--tx)" stroke="var(--cd, #fff)" strokeWidth="2" />
          </g>
        )}
        {[0, total].map((t, i) => (
          <text key={i} x={X(t)} y={H - 7} textAnchor={i ? 'end' : 'start'} fontSize="10.5" fill="var(--mu)">
            {i ? 'end' : 'start'}
          </text>
        ))}
      </svg>
      <div className="mu greadout">
        {P.qn
          ? `Q${P.qn}${P.sub ? ' · ' + subName(P.sub) : ''}${P.part === 'tu' ? ' · toss-up' : P.part === 'bn' ? ' · bonus' : ''} · `
          : P.live
            ? 'Now · '
            : 'Start · '}
        {S.phase === 'over' && k === n
          ? 'final'
          : `${mmss(left(P.t))} left in ${per(P.t) > np ? periodLabel(np, per(P.t)) : periodLabel(np, per(P.t)).toLowerCase()}`}{' '}
        · {NM.A} {P.a} – {P.b} {NM.B}
        {kind === 'wp' ? ` · ${NM[pA >= 0.5 ? 'A' : 'B']} ${pct(pA >= 0.5 ? pA : 1 - pA)}%` : ''}
      </div>
    </div>
  )
}
export const Momentum = ({ S, log, NM, video }: { S: any; log: any[]; NM: Record<string, string>; video?: Vid }) => {
  const ser = useSeries(S, log)
  return log.length || S.phase === 'play' ? (
    <Chart kind="diff" ser={ser} NM={NM} S={S} video={video} />
  ) : (
    <div className="card mu">The score margin graph appears after the first question.</div>
  )
}
export const WinProb = ({ S, log, NM, video }: { S: any; log: any[]; NM: Record<string, string>; video?: Vid }) => {
  const ser = useSeries(S, log)
  return S.phase === 'lobby' ? (
    <div className="card mu">The win probability graph appears once the game starts.</div>
  ) : (
    <Chart kind="wp" ser={ser} NM={NM} S={S} video={video} />
  )
}

/** Both teams' scores plotted against question number (one line per team). */
function ScoreChart({
  ser,
  NM,
  S,
  log,
  video,
  narrow,
}: {
  ser: ReturnType<typeof useSeries>
  NM: Record<string, string>
  S: any
  log: any[]
  video?: Vid
  /** drawn for a column rather than the full page, so the labels stay readable */
  narrow?: boolean
}) {
  const { pts } = ser,
    [hov, setHov] = useState<number | null>(null),
    svg = useRef<SVGSVGElement>(null)
  const W = video?.w || (narrow ? 860 : 1280),
    H0 = video?.h || (narrow ? 185 : 175),
    SY = H0 + 6,
    H = video ? H0 : H0 + 46,
    L = 36,
    R = video ? 40 : 14,
    T = 16,
    B = 24,
    w = W - L - R,
    h = H0 - T - B // below the plot: a strip of markers, one column per question
  const xs = pts.map(p => (p.part === 'tu' ? p.qn - 0.45 : p.qn)),
    qmax = Math.max(1, ...xs),
    top = Math.max(10, Math.ceil(Math.max(...pts.map(p => Math.max(p.a, p.b))) / 20) * 20)
  const X = (q: number) => L + (q / qmax) * w,
    Y = (v: number) => T + (1 - v / top) * h,
    n = pts.length - 1,
    k = hov ?? n,
    P = pts[k]
  const path = (f: (p: (typeof pts)[number]) => number) =>
    pts.map((p, i) => (i ? 'L' : 'M') + X(xs[i]).toFixed(1) + ',' + Y(f(p)).toFixed(1)).join(' ')
  const move = (e: PE) => {
    const r = svg.current!.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * W
    let best = 0,
      bd = 1e9
    xs.forEach((q, i) => {
      const dd = Math.abs(X(q) - x)
      if (dd < bd) {
        bd = dd
        best = i
      }
    })
    setHov(best)
  }
  const ticks = [0, top / 2, top],
    step = Math.max(1, Math.ceil(qmax / 10))
  return (
    <div className="card gcard">
      <div className="ghead">
        <div>
          <b>Score by question</b>
          <div className="mu" style={{ fontSize: 12.5 }}>
            Each team's total after every toss-up and bonus
          </div>
        </div>
        <div className="gchips">
          <span style={{ color: 'var(--ta)' }}>
            <i>{NM.A}</i>
            <b>{P.a}</b>
          </span>
          <span style={{ color: 'var(--tb)' }}>
            <i>{NM.B}</i>
            <b>{P.b}</b>
          </span>
        </div>
      </div>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="gsvg"
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setHov(null)}
        role="img"
        aria-label="Both teams' scores by question number"
      >
        {ticks.map(v => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="var(--bd)" strokeWidth="1" opacity=".55" />
            <text x={L - 7} y={Y(v) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--mu)">
              {v}
            </text>
          </g>
        ))}
        {Array.from({ length: Math.floor(qmax / step) + 1 }, (_, i) => i * step).map(q => (
          <text key={q} x={X(q)} y={H0 - 7} textAnchor="middle" fontSize="10.5" fill="var(--mu)">
            {q}
          </text>
        ))}
        <path
          d={path(p => p.a)}
          fill="none"
          stroke="var(--ta)"
          strokeWidth="2.4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d={path(p => p.b)}
          fill="none"
          stroke="var(--tb)"
          strokeWidth="2.4"
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeDasharray="1 0"
        />
        {n > 0 && (
          <g>
            <circle cx={X(xs[n])} cy={Y(pts[n].a)} r="3.4" fill="var(--ta)" />
            <circle cx={X(xs[n])} cy={Y(pts[n].b)} r="3.4" fill="var(--tb)" />
          </g>
        )}
        {video &&
          n > 0 &&
          (['a', 'b'] as const).map(t => {
            const o = t === 'a' ? 'b' : 'a',
              low = pts[n][t] < pts[n][o] || (pts[n].a === pts[n].b && t === 'b')
            return (
              <text
                key={t}
                x={X(xs[n]) + 7}
                y={Y(pts[n][t]) + (Math.abs(Y(pts[n].a) - Y(pts[n].b)) < 13 ? (low ? 11 : -3) : 4)}
                fontSize="13"
                fontWeight="800"
                fill={`var(--t${t})`}
              >
                {pts[n][t]}
              </text>
            )
          })}
        {/* colored stripes along the bottom, like IsoBowl: one column per question. Row 1: who got the toss-up. Row 2: bonus correct. Row 3: negs. */}
        {!video &&
          (() => {
            const cw = Math.max(4, Math.min(30, (w / Math.max(1, qmax)) * 0.62)),
              RH = 9,
              G = 3,
              row = (i: number) => SY + 3 + i * (RH + G)
            return (
              <g>
                {['TU', 'BN', 'NEG'].map((t, i) => (
                  <text key={t} x={L - 7} y={row(i) + RH - 1} textAnchor="end" fontSize="9" fill="var(--mu)">
                    {t}
                  </text>
                ))}
                {Array.from({ length: 3 }, (_, i) => (
                  <rect key={i} x={L} y={row(i)} width={w} height={RH} fill="var(--sub2, #0001)" opacity=".5" rx="2" />
                ))}
                {log.map(e => {
                  const x = X(e.qn) - cw / 2,
                    win = e.ev.find((v: any) => v.kind === 'tu' && v.ok),
                    negs = e.ev.filter((v: any) => v.kind === 'tu' && v.neg && v.ch !== 'voided'),
                    bn = e.ev.find((v: any) => v.kind === 'bn' && v.ok)
                  return (
                    <g key={e.qn}>
                      {win && (
                        <rect
                          x={x}
                          y={row(0)}
                          width={cw}
                          height={RH}
                          rx="1.5"
                          fill={win.team === 'A' ? 'var(--ta)' : 'var(--tb)'}
                        >
                          <title>{`Q${e.qn}: ${NM[win.team]} got the toss-up`}</title>
                        </rect>
                      )}
                      {bn && (
                        <rect x={x} y={row(1)} width={cw} height={RH} rx="1.5" fill="var(--ok)">
                          <title>{`Q${e.qn}: ${NM[e.won]} got the bonus (+10)`}</title>
                        </rect>
                      )}
                      {negs.map((v: any, j: number) => (
                        <rect
                          key={j}
                          x={x + (negs.length > 1 ? (j * cw) / negs.length : 0)}
                          y={row(2)}
                          width={negs.length > 1 ? cw / negs.length : cw}
                          height={RH}
                          rx="1.5"
                          fill="#c026d3"
                        >
                          <title>{`Q${e.qn}: ${NM[v.team]} neg (−4)`}</title>
                        </rect>
                      ))}
                    </g>
                  )
                })}
              </g>
            )
          })()}
        {hov !== null && (
          <line x1={X(xs[k])} x2={X(xs[k])} y1={T} y2={SY + 42} stroke="var(--tx)" strokeWidth="1" opacity=".5" />
        )}
      </svg>
      {!video && (
        <>
          <div className="glegend">
            <span>
              <i className="sw" style={{ background: 'var(--ta)' }} />
              {NM.A} won the toss-up
            </span>
            <span>
              <i className="sw" style={{ background: 'var(--tb)' }} />
              {NM.B} won the toss-up
            </span>
            <span>
              <i className="sw" style={{ background: 'var(--ok)' }} />
              Bonus correct
            </span>
            <span>
              <i className="sw" style={{ background: '#c026d3' }} />
              Neg
            </span>
          </div>
          <div className="mu greadout">
            {P.qn
              ? `Q${P.qn}${P.sub ? ' · ' + subName(P.sub) : ''}${P.part === 'tu' ? ' · toss-up' : P.part === 'bn' ? ' · bonus' : ''} · `
              : 'Start · '}
            {NM.A} {P.a} – {P.b} {NM.B} · x axis: question number
          </div>
        </>
      )}
    </div>
  )
}
export const ScoreByQ = ({
  S,
  log,
  NM,
  video,
  narrow,
}: {
  S: any
  log: any[]
  NM: Record<string, string>
  video?: Vid
  narrow?: boolean
}) => {
  const ser = useSeries(S, log)
  return <ScoreChart ser={ser} NM={NM} S={S} log={log} video={video} narrow={narrow} />
}
/** Win probability and momentum side by side, with the score-by-question graph underneath. */
export const GraphPanel = ({
  S,
  log,
  NM,
  hex,
}: {
  S: any
  log: any[]
  NM: Record<string, string>
  hex?: ReactNode
}) => (
  <div className="gpanel">
    <div className={hex ? 'gtop' : 'gpair'}>
      {hex ? (
        <>
          <div className="gstack">
            <WinProb S={S} log={log} NM={NM} />
            <Momentum S={S} log={log} NM={NM} />
          </div>
          <div className="card gcard ghex">
            <div style={{ textAlign: 'left' }}>
              <b>Performance by subject</b>
              <div className="mu" style={{ fontSize: 12.5, marginBottom: 4 }}>
                This match so far, 0–10
              </div>
            </div>
            <div className="ghexb">{hex}</div>
          </div>
        </>
      ) : (
        <>
          <WinProb S={S} log={log} NM={NM} />
          <Momentum S={S} log={log} NM={NM} />
        </>
      )}
    </div>
    <ScoreByQ S={S} log={log} NM={NM} />
  </div>
)
