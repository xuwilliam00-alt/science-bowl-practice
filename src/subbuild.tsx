import { loadHist } from './hist'
import { useMemo, useState } from 'react'
import { H_CAP, H_SIGMA, KEEP, answerWeights, confOf, expected, fitHist } from './engine'
import { ALL_SUBJECTS, subName } from './types'
import type { Profile } from './types'

type H = NonNullable<Profile['hist']>[string]
const W = 520
const pct = (x: number) => Math.round(x * 100) + '%'
const Stat = ({ k, v, t }: { k: string; v: string; t?: string }) => <div title={t} style={{ padding: '6px 10px', border: '1px solid var(--line, #8883)', borderRadius: 10, minWidth: 92 }}><div className="mu" style={{ fontSize: 12 }}>{k}</div><b style={{ fontSize: 17 }}>{v}</b></div>

/** Rated answers in this browser's match history that are no longer in the stored history (only records that carry history ids can be matched). */
function missing(P: Profile, user: string, sub: string) {
  const h = P.hist?.[sub], have = new Set([...(h?.e.map(x => x.i) || []), ...(h?.x || [])]), since = Math.max(P.rs?.[sub] || 0, P.mr?.[sub] || 0), room = H_CAP - (h?.e.length || 0)
  const out: { from: number; a: { i: string; d: number; s: number; w: number; m?: number } }[] = []
  const add = (i: string | undefined, from: number, d: number, ok: boolean, w: number, mc?: boolean) => { if (i && !have.has(i)) { have.add(i); out.push({ from, a: { i, d, s: ok ? 1 : 0, w, ...(mc ? { m: 1 } : {}) } }) } }
  for (const g of loadHist(user)) { if (g.ts <= since || g.mode === 'place') continue
    for (const q of g.qs) { if (q.sub !== sub || q.reported || typeof q.d !== 'number') continue
      if (q.rated) add(q.hid?.[0], q.e0, q.d, q.ok, q.noBuzz || q.botWon ? .4 : 1, q.mc)
      if (q.bonus?.rated) add(q.bonus.hid?.[0], q.bonus.e0 ?? q.e1, q.d, q.bonus.ok, .6, !!q.bonus.choices) } }
  return room > 0 ? out.slice(-room) : []
}
/** Profile graphs: how one subject's rating is built from the stored answers, with statistics. */
export function SubjectBuild({ P, user, mutate }: { P: Profile; user: string; mutate: (f: (P: Profile) => void) => void }) {
  const subs = ALL_SUBJECTS.map(([k]) => k as string).filter(k => (P.hist?.[k]?.e.length || 0) > 0 || (P.n[k] || 0) > 0)
  const [sel, setSel] = useState<string>(subs[0] || 'math')
  const k = subs.includes(sel) ? sel : subs[0]
  const h: H | undefined = k ? P.hist?.[k] : undefined
  const lost = useMemo(() => k ? missing(P, user, k) : [], [P, user, k])
  const restore = () => mutate(c => {
    c.hist ||= {}; const x = c.hist[k] ||= { r0: lost[0].from, ne: 1.5, last: c.r[k] ?? 5, e: [] }
    x.e = [...lost.map(l => ({ ...l.a, o: 1 })), ...x.e].slice(-H_CAP) // listed again, without moving the rating
  })
  const r = k ? P.r[k] ?? 5 : 5
  const ev = useMemo(() => {
    if (!h || !h.e.length) return null
    const e = h.e, n = e.length
    const live = e.filter(x => !x.o), aw = answerWeights(live, r), by = new Map(live.map((x, i) => [x, aw.w[i]])), eff = e.map(x => by.get(x) || 0)
    const evid = eff.reduce((a, b) => a + b, 0), prior = aw.found ? 1.5 : .11 * h.ne, stay = KEEP * aw.stay
    // replay: how the rating moved as answers were added (sampled, so it stays quick)
    const step = Math.max(1, Math.ceil(n / 36)), pts: { i: number; r: number }[] = [{ i: 0, r: h.r0 }]
    let last = h.r0
    for (let i = step; i <= n; i += step) { const sub: H = { r0: h.r0, ne: h.ne, last, e: e.slice(0, i) }; last = fitHist(sub); pts.push({ i, r: last }) }
    if (pts[pts.length - 1].i !== n) pts.push({ i: n, r })
    const ok = e.filter(x => x.s >= .5), mc = e.filter(x => x.m).length
    const bk = [[0, 2], [2, 4], [4, 6], [6, 8], [8, 10.01]].map(([a, b]) => { const g = e.filter(x => x.d >= a && x.d < b); return { a, b: Math.min(10, b), n: g.length, c: g.filter(x => x.s >= .5).length, ex: g.length ? g.reduce((s, x) => s + expected(r, x.d), 0) / g.length : 0 } })
    const l10 = e.slice(-10), p10 = l10.length ? l10.filter(x => x.s >= .5).length / l10.length : 0
    let streak = 0; for (let i = n - 1; i >= 0 && e[i].s >= .5; i--) streak++
    const hard = ok.length ? Math.max(...ok.map(x => x.d)) : null
    return { e, n, eff, evid, prior, stay, pts, ok: ok.length, mc, bk, p10, streak, hard, avgD: e.reduce((a, x) => a + x.d, 0) / n }
  }, [h, r])
  if (!subs.length) return <div className="mu">Answer some rated questions and the graphs will appear here.</div>
  const chip = (s: string) => <button key={s} onClick={() => setSel(s)} className={s === k ? 'p' : ''} style={{ padding: '3px 10px', fontSize: 13 }}>{subName(s as any)}</button>
  const tot = ev ? ev.prior + ev.stay + ev.evid : 1
  const X = (d: number) => 30 + d / 10 * (W - 44)
  return <div>
    <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>{subs.map(chip)}</div>
    {lost.length > 0 && <div className="row" style={{ marginBottom: 8 }}><button onClick={restore} title="Rebuilt from the match history saved in this browser. Your rating does not change.">Bring back {lost.length} missing answer{lost.length === 1 ? '' : 's'}</button></div>}
    {!ev || !h ? <div className="mu">No stored answers for {subName(k as any)} yet. The rating was set by a placement test or a reset, so it acts as the starting point.</div> : <>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <Stat k="Rating" v={r.toFixed(3)} /><Stat k="Starting point" v={h.r0.toFixed(2)} t="The rating before these answers: from the placement test or the last reset." />
        <Stat k="Confidence" v={pct(confOf(P.n[k] || 0))} /><Stat k="Answers kept" v={String(ev.n)} t="The newest 250 answers per subject are kept." />
        <Stat k="Correct" v={pct(ev.ok / ev.n)} /><Stat k="Last 10" v={pct(ev.p10)} /><Stat k="Streak" v={String(ev.streak)} />
        <Stat k="Avg difficulty" v={ev.avgD.toFixed(1)} /><Stat k="Hardest right" v={ev.hard === null ? '–' : ev.hard.toFixed(1)} /><Stat k="Multiple choice" v={pct(ev.mc / ev.n)} />
      </div>

      <b>Rating over time</b>
      <svg viewBox={`0 0 ${W} 150`} style={{ width: '100%', maxWidth: W, display: 'block' }} role="img" aria-label="Rating replayed as each answer was added">
        {[0, 2.5, 5, 7.5, 10].map(t => <g key={t}><line x1={30} x2={W - 14} y1={130 - t * 12} y2={130 - t * 12} stroke="var(--mu)" opacity=".18" /><text x={26} y={134 - t * 12} fontSize="10" textAnchor="end" fill="var(--mu)">{t}</text></g>)}
        <polyline fill="none" stroke="var(--ac)" strokeWidth="2.2" strokeLinejoin="round" points={ev.pts.map(p => `${30 + p.i / ev.n * (W - 44)},${130 - p.r * 12}`).join(' ')} />
        <line x1={30} x2={W - 14} y1={130 - h.r0 * 12} y2={130 - h.r0 * 12} stroke="var(--mu)" strokeDasharray="4 4" /><text x={W - 14} y={125 - h.r0 * 12} fontSize="10" textAnchor="end" fill="var(--mu)">starting point</text>
        {ev.e.length <= 120 && ev.e.map((x, i) => <circle key={i} cx={30 + (i + 1) / ev.n * (W - 44)} cy={x.s >= .5 ? 143 : 148} r="1.8" fill={x.s >= .5 ? 'var(--ok)' : 'var(--bad)'} />)}
        <text x={30} y={12} fontSize="10" fill="var(--mu)">answer 1 → {ev.n} (replayed fit)</text>
      </svg>

      <b>Which answers move the rating</b>
      <svg viewBox={`0 0 ${W} 170`} style={{ width: '100%', maxWidth: W, display: 'block' }} role="img" aria-label="Answers by difficulty with the weight each one carries">
        {Array.from({ length: 41 }, (_, i) => i / 4).map((d, i, a) => i ? <line key={i} x1={X(a[i - 1])} x2={X(d)} y1={100 - Math.exp(-(((a[i - 1] - r) / H_SIGMA) ** 2)) * 70} y2={100 - Math.exp(-(((d - r) / H_SIGMA) ** 2)) * 70} stroke="var(--ac)" opacity=".55" strokeWidth="2" /> : null)}
        <line x1={X(r)} x2={X(r)} y1={14} y2={152} stroke="var(--tx)" strokeWidth="1.5" /><text x={X(r) + 4} y={22} fontSize="10.5" fill="var(--tx)">rating {r.toFixed(2)}</text>
        {ev.e.map((x, i) => { const w = Math.min(1, ev.eff[i] / Math.max(1e-9, x.w)); return <circle key={i} cx={X(x.d)} cy={x.s >= .5 ? 112 - (i % 5) * 4 : 134 + (i % 5) * 3} r={2 + 3.5 * w} fill={x.s >= .5 ? 'var(--ok)' : 'var(--bad)'} opacity={.25 + .6 * w}><title>{`Difficulty ${x.d.toFixed(1)} · ${x.s >= .5 ? 'right' : 'wrong'}${x.m ? ' · multiple choice' : ''} · counts ${pct(w)} of full weight`}</title></circle> })}
        {[0, 2, 4, 6, 8, 10].map(t => <text key={t} x={X(t)} y={166} fontSize="10" textAnchor="middle" fill="var(--mu)">{t}</text>)}
        <text x={30} y={12} fontSize="10" fill="var(--mu)">curve = how much an answer counts at each difficulty · green right (top) · red wrong (bottom)</text>
      </svg>

      <b>What the rating is made of</b>
      <div style={{ display: 'flex', height: 22, borderRadius: 6, overflow: 'hidden', margin: '6px 0 4px', maxWidth: W }}>
        {[['Starting point', ev.prior, 'var(--mu)'], ['Staying power', ev.stay, '#d97706'], ['Your answers', ev.evid, 'var(--ac)']].map(([n, v, c]) => <div key={n as string} title={`${n}: ${pct((v as number) / tot)}`} style={{ width: pct((v as number) / tot), background: c as string, opacity: .85 }} />)}
      </div>
      <div className="mu" style={{ fontSize: 12.5 }}>
        <span style={{ color: 'var(--mu)' }}>■</span> Starting point {pct(ev.prior / tot)} · <span style={{ color: '#d97706' }}>■</span> Staying power {pct(ev.stay / tot)} · <span style={{ color: 'var(--ac)' }}>■</span> Your answers {pct(ev.evid / tot)} (the share of the pull each part has on the fit; only answers near your rating count fully).
      </div>

      <b style={{ display: 'block', marginTop: 10 }}>Accuracy by difficulty</b>
      <div style={{ maxWidth: W }}>{ev.bk.map(b => <div key={b.a} title={b.n ? `${b.c} of ${b.n} right; the model expected ${pct(b.ex)}` : 'no answers'} style={{ display: 'grid', gridTemplateColumns: '58px 1fr 120px', gap: 6, alignItems: 'center', margin: '3px 0' }}>
        <span className="mu">{b.a}–{b.b}</span>
        <div style={{ position: 'relative', height: 12, background: 'color-mix(in srgb, var(--mu) 18%, transparent)', borderRadius: 3 }}>{b.n > 0 && <><div style={{ width: pct(b.c / b.n), height: '100%', background: 'var(--ac)', borderRadius: 3 }} /><div style={{ position: 'absolute', left: pct(b.ex), top: -2, bottom: -2, width: 2, background: 'var(--tx)' }} /></>}</div>
        <span className="mu" style={{ textAlign: 'right' }}>{b.n ? `${pct(b.c / b.n)} of ${b.n}` : 'no answers'}</span></div>)}
        <div className="mu" style={{ fontSize: 12.5, marginTop: 4 }}>Bar = how often you were right. Vertical line = what a player rated {r.toFixed(2)} would be expected to get.</div></div>
    </>}
  </div>
}
