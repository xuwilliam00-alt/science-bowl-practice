import { useId, useRef, useState, type PointerEvent as PE } from 'react'
import { periodLabel } from './rules'
import { subName } from './types'
import { teamRating, winProb } from './winprob'

interface Pt { t: number; qn: number; sub: string; a: number; b: number; live?: boolean }
const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`

/** Everything both graphs need, from the room state and the question log: game-time x positions, scores, and win probability after each question. */
export function useSeries(S: any, log: any[]) {
  const np: number = S.np || 2, perSec = (S.cfg?.perMin || 8) * 60, total = perSec * np
  const pts: Pt[] = [{ t: 0, qn: 0, sub: '', a: 0, b: 0 }]
  for (const e of log) { const t = Math.min(total, Math.max(pts[pts.length - 1].t, (e.per - 1) * perSec + perSec - (e.clk ?? 0) / 1000)); pts.push({ t, qn: e.qn, sub: e.sub, a: e.score?.A || 0, b: e.score?.B || 0 }) }
  const over = S.phase === 'over', last = pts[pts.length - 1]
  if (S.phase === 'play' || S.phase === 'break') { const t = S.phase === 'break' ? Math.min(total, (S.half) * perSec) : Math.min(total, (S.half - 1) * perSec + perSec - Math.max(0, S.clock) / 1000); if (t > last.t + 1 || S.score.A !== last.a || S.score.B !== last.b) pts.push({ t: Math.max(t, last.t), qn: last.qn, sub: '', a: S.score.A, b: S.score.B, live: true }) }
  else if (over && (last.a !== S.score.A || last.b !== S.score.B || last.t < total)) pts.push({ t: Math.max(last.t, total), qn: last.qn, sub: '', a: S.score.A, b: S.score.B })
  // team strength: the seated players' overall ratings (bots count at their level)
  const pl: any[] = S.players || [], rate = (T: string) => teamRating(pl.filter(p => p.seat?.[0] === T).map(p => p.elo)), rA = rate('A'), rB = rate('B')
  const dm = ((S.rules?.dMin ?? 1) + (S.rules?.dMax ?? 10)) / 2, wpm = S.cfg?.wpm || 160, tm = S.timing || { gap: 10, bgap: 5, bonus: 20, win: 5 }
  const spqPrior = 45 / wpm * 60 + 4 + tm.gap + .55 * (tm.bgap + 30 / wpm * 60 + 6)
  const wp = pts.map((p, k) => {
    const done = log.slice(0, Math.min(k, log.length)); let a = 0, b = 0; const bnA: [number, number] = [0, 0], bnB: [number, number] = [0, 0]
    for (const e of done) { const w = e.ev.find((x: any) => x.kind === 'tu' && x.ok); if (w) { if (w.team === 'A') a++; else b++ } if (e.bn && e.won) { const bb = e.won === 'A' ? bnA : bnB; bb[1]++; if (e.ev.some((x: any) => x.kind === 'bn' && x.ok)) bb[0]++ } }
    return winProb({ rA, rB, dm, diff: p.a - p.b, done: done.length, a, b, bnA, bnB, elapsed: p.t, total, spqPrior, over: over && k === pts.length - 1 }).p
  })
  return { pts, wp, total, perSec, np, rA, rB }
}

const tag = (np: number, p: number) => (np === 2 ? 'H' : np === 3 ? 'T' : np === 4 ? 'Q' : np === 5 ? 'F' : np === 6 ? 'S' : 'P') + p

function Chart({ kind, ser, NM, S }: { kind: 'diff' | 'wp'; ser: ReturnType<typeof useSeries>; NM: Record<string, string>; S: any }) {
  const { pts, wp, total, perSec, np } = ser, id = useId().replace(/[^a-zA-Z0-9]/g, ''), svg = useRef<SVGSVGElement>(null), [hov, setHov] = useState<number | null>(null)
  const W = 680, H = 250, L = 38, R = 16, T = 34, B = 26, w = W - L - R, h = H - T - B, X = (t: number) => L + (total ? t / total : 0) * w
  const mx = Math.max(10, Math.ceil(Math.max(...pts.map(p => Math.abs(p.a - p.b))) / 10) * 10)
  const val = (k: number) => kind === 'wp' ? wp[k] : (pts[k].a - pts[k].b)
  const Y = (v: number) => kind === 'wp' ? T + (1 - v) * h : T + (mx - v) / (2 * mx) * h, mid = Y(kind === 'wp' ? .5 : 0)
  const n = pts.length - 1, k = hov ?? n, P = pts[k]
  // diff is a staircase (the score changes when a question ends), win probability is a line
  let d = `M${X(pts[0].t).toFixed(1)},${Y(val(0)).toFixed(1)}`
  for (let i = 1; i <= n; i++) d += kind === 'diff' ? ` L${X(pts[i].t).toFixed(1)},${Y(val(i - 1)).toFixed(1)} L${X(pts[i].t).toFixed(1)},${Y(val(i)).toFixed(1)}` : ` L${X(pts[i].t).toFixed(1)},${Y(val(i)).toFixed(1)}`
  const area = `${d} L${X(pts[n].t).toFixed(1)},${mid} L${X(pts[0].t).toFixed(1)},${mid} Z`
  const per = (t: number) => Math.min(np, Math.floor(Math.min(t, total - .001) / perSec) + 1), left = (t: number) => perSec - (Math.min(t, total - .001) - (per(t) - 1) * perSec)
  const ticks = kind === 'wp' ? [1, .75, .5, .25, 0] : [mx, mx / 2, 0, -mx / 2, -mx]
  const move = (e: PE) => { const r = svg.current!.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W; let best = 0, bd = 1e9; pts.forEach((p, i) => { const dd = Math.abs(X(p.t) - x); if (dd < bd) { bd = dd; best = i } }); setHov(best) }
  const pA = wp[k], diff = P.a - P.b, ended = S.phase === 'over' && k === n
  const col = (v: number) => v > 0 ? 'var(--ta)' : v < 0 ? 'var(--tb)' : 'var(--mu)'
  const pct = (p: number) => ended ? (p > .5 ? '100' : p < .5 ? '0' : '50') : String(Math.min(99, Math.max(1, Math.round(p * 100))))
  return <div className="card gcard">
    <div className="ghead"><div><b>{kind === 'wp' ? 'Win probability' : 'Momentum'}</b><div className="mu" style={{ fontSize: 12.5 }}>{kind === 'wp' ? 'Ratings, performance so far, score, time left and question rules' : 'Score difference through the game'}</div></div>
      {kind === 'wp' ? <div className="gchips"><span style={{ color: 'var(--ta)' }}><i>{NM.A}</i><b>{pct(pA)}%</b></span><span style={{ color: 'var(--tb)' }}><i>{NM.B}</i><b>{pct(1 - pA)}%</b></span></div>
        : <div className="gchips"><span style={{ color: col(diff) }}><i>{diff === 0 ? 'Tied' : NM[diff > 0 ? 'A' : 'B'] + ' leads'}</i><b>{diff === 0 ? '0' : Math.abs(diff)}</b></span></div>}</div>
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="gsvg" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHov(null)} role="img" aria-label={kind === 'wp' ? 'Win probability over the game' : 'Score difference over the game'}>
      <defs>
        <linearGradient id={id + 'a'} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={T} y2={mid}><stop offset="0" stopColor="var(--ta)" stopOpacity=".5" /><stop offset="1" stopColor="var(--ta)" stopOpacity=".03" /></linearGradient>
        <linearGradient id={id + 'b'} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={mid} y2={T + h}><stop offset="0" stopColor="var(--tb)" stopOpacity=".03" /><stop offset="1" stopColor="var(--tb)" stopOpacity=".5" /></linearGradient>
        <clipPath id={id + 'u'}><rect x="0" y="0" width={W} height={mid} /></clipPath><clipPath id={id + 'd'}><rect x="0" y={mid} width={W} height={H - mid} /></clipPath>
      </defs>
      {ticks.map(v => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="var(--bd)" strokeWidth="1" opacity={v === (kind === 'wp' ? .5 : 0) ? 0 : .55} /><text x={L - 7} y={Y(v) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--mu)">{kind === 'wp' ? Math.round(v * 100) + '%' : v > 0 ? '+' + v : v}</text></g>)}
      <path d={area} fill={`url(#${id}a)`} clipPath={`url(#${id}u)`} /><path d={area} fill={`url(#${id}b)`} clipPath={`url(#${id}d)`} />
      <line x1={L} x2={W - R} y1={mid} y2={mid} stroke="var(--mu)" strokeWidth="1.2" opacity=".7" />
      {Array.from({ length: np - 1 }, (_, i) => X((i + 1) * perSec)).map((x, i) => <line key={i} x1={x} x2={x} y1={T - 6} y2={T + h} stroke="var(--mu)" strokeWidth="1.4" strokeDasharray="5 5" opacity=".85" />)}
      {Array.from({ length: np }, (_, i) => <text key={i} x={X(i * perSec + perSec / 2)} y={T - 14} textAnchor="middle" fontSize="10.5" fontWeight="700" letterSpacing=".06em" fill="var(--mu)">{tag(np, i + 1)}</text>)}
      <path d={d} fill="none" stroke="var(--tx)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      {n > 0 && <g><circle cx={X(pts[n].t)} cy={Y(val(n))} r="7" fill={col(kind === 'wp' ? pA - .5 : diff)} opacity=".25" /><circle cx={X(pts[n].t)} cy={Y(val(n))} r="3.6" fill={col(kind === 'wp' ? pA - .5 : diff)} stroke="var(--cd, #fff)" strokeWidth="1.5" /></g>}
      {hov !== null && <g><line x1={X(P.t)} x2={X(P.t)} y1={T - 6} y2={T + h} stroke="var(--tx)" strokeWidth="1" opacity=".5" /><circle cx={X(P.t)} cy={Y(val(k))} r="4.6" fill="var(--tx)" stroke="var(--cd, #fff)" strokeWidth="2" /></g>}
      {[0, total].map((t, i) => <text key={i} x={X(t)} y={H - 7} textAnchor={i ? 'end' : 'start'} fontSize="10.5" fill="var(--mu)">{i ? 'end' : 'start'}</text>)}
    </svg>
    <div className="mu greadout">{P.qn ? `Q${P.qn}${P.sub ? ' · ' + subName(P.sub) : ''} · ` : P.live ? 'Now · ' : 'Start · '}{S.phase === 'over' && k === n ? 'final' : `${mmss(left(P.t))} left in ${periodLabel(np, per(P.t)).toLowerCase()}`} · {NM.A} {P.a} – {P.b} {NM.B}{kind === 'wp' ? ` · ${NM[pA >= .5 ? 'A' : 'B']} ${pct(pA >= .5 ? pA : 1 - pA)}%` : ''}</div>
  </div>
}
export const Momentum = ({ S, log, NM }: { S: any; log: any[]; NM: Record<string, string> }) => { const ser = useSeries(S, log); return log.length || S.phase === 'play' ? <Chart kind="diff" ser={ser} NM={NM} S={S} /> : <div className="card mu">The momentum graph appears after the first question.</div> }
export const WinProb = ({ S, log, NM }: { S: any; log: any[]; NM: Record<string, string> }) => { const ser = useSeries(S, log); return S.phase === 'lobby' ? <div className="card mu">The win probability graph appears once the game starts.</div> : <><Chart kind="wp" ser={ser} NM={NM} S={S} /><div className="mu" style={{ margin: '-6px 4px 10px', fontSize: 12.5 }}>On paper: {NM.A} rated {ser.rA.toFixed(2)}, {NM.B} {ser.rB.toFixed(2)} (players’ overall ratings, best players weighted most). As questions are played, the actual results count more and more.</div></> }
