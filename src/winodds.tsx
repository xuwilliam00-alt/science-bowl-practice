import { HEX_ORDER } from './hex'
import { subName } from './types'

export interface Side { name: string; color: string; ov: number | null | undefined; r: Record<string, number | null | undefined> }
/** Estimated chance that a player rated `a` wins a match against one rated `b`: even when equal, about 75% a point ahead and 90% two points ahead. */
export const winP = (a: number, b: number) => Math.min(.99, Math.max(.01, 1 / (1 + Math.exp(-1.1 * (a - b)))))
/** One rating for a group, weighted toward its stronger players (the same cube mean as the overall rating). */
export const groupRating = (v: (number | null | undefined)[]): number | null => { const l = v.filter((x): x is number => typeof x === 'number'); return l.length ? Math.cbrt(l.reduce((a, x) => a + Math.max(0, x) ** 3, 0) / l.length) : null }

/** Win probability overall and subject by subject, as split bars. */
export function WinOdds({ a, b }: { a: Side; b: Side }) {
  const rows: [string, number | null | undefined, number | null | undefined][] = [['Overall', a.ov, b.ov], ...HEX_ORDER.map(([k]) => [subName(k as any), a.r[k], b.r[k]] as [string, number | null | undefined, number | null | undefined])]
  return <div>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 600, fontSize: 13, marginBottom: 4 }}><span style={{ color: a.color }}>{a.name}</span><span className="mu">Win probability</span><span style={{ color: b.color }}>{b.name}</span></div>
    {rows.map(([label, x, y], i) => { const p = x != null && y != null ? Math.round(winP(x, y) * 100) : null
      return <div key={label} title={p == null ? 'Needs a rating on both sides' : `${x!.toFixed(2)} vs ${y!.toFixed(2)}`} style={{ marginBottom: 6, fontVariantNumeric: 'tabular-nums' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}><b>{p == null ? '—' : p + '%'}</b><span style={{ fontWeight: i ? 400 : 700 }}>{label}</span><b>{p == null ? '—' : 100 - p + '%'}</b></div>
        <div style={{ display: 'flex', height: i ? 6 : 10, borderRadius: 6, overflow: 'hidden', background: 'color-mix(in srgb, var(--mu) 18%, transparent)' }}>{p != null && <><div style={{ width: p + '%', background: a.color }} /><div style={{ flex: 1, background: b.color }} /></>}</div>
      </div> })}
    <div className="mu" style={{ fontSize: 12 }}>An estimate of who would win a match, from the two ratings only.</div>
  </div>
}
