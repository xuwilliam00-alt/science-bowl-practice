import { useState, type ReactNode } from 'react'
import { PLACE_TIERS, confOf, levelName, tops } from './engine'
import { weightedElo } from './team'
import { Hex } from './hex'
import { loadHist } from './hist'
import { store } from './platform'
import { isMisc, subName, type Profile, type QRec, type Question, type Sub, ALL_SUBJECTS } from './types'

/** The player's main subjects (only ones that are currently switched on). */
export const mainsOf = (P: Profile) => (P.p.mains || []).filter(s => store.subjects().includes(s))
/** Questions you missed that are still in the bank, newest first. Restricted to `subs` when given. */
export function missed(user: string, subs: string[]): Question[] {
  const last = new Map<string, QRec & { t: number }>()
  for (const g of loadHist(user).sort((a, b) => a.ts - b.ts)) for (const r of g.qs) last.set(r.tu, { ...r, t: g.ts })
  const want = new Map([...last.values()].filter(r => !r.ok && !r.reported && (!subs.length || subs.includes(r.sub))).map(r => [r.tu, r.t]))
  if (!want.size) return []
  return store.bank().filter(q => want.has(q.tu) && !isMisc(q)).sort((a, b) => want.get(b.tu)! - want.get(a.tu)!).slice(0, 40)
}
const word = (c: number): [string, string] => c >= .8 ? ['High', 'var(--ok)'] : c >= .5 ? ['Medium', 'var(--ac)'] : c >= .2 ? ['Low', 'var(--warn)'] : ['Very low', 'var(--bad)']
const n90 = Math.ceil(-11 * Math.log(1 - .9 / 1.02))
function Meter({ n }: { n: number }) {
  const c = confOf(n), [w, col] = word(c), more = n90 - n
  return <div className="conf"><div className="h"><span style={{ color: col }}>{w} confidence</span><span>{Math.round(c * 100)}%</span></div>
    <div className="seg5" role="meter" aria-label="Rating confidence" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(c * 100)}>{[0, 1, 2, 3, 4].map(k => <i key={k} style={{ background: `linear-gradient(90deg,${col} ${Math.max(0, Math.min(1, c * 5 - k)) * 100}%,var(--sub2) 0)` }} />)}</div>
    <div className="sub">{n} answer{n === 1 ? '' : 's'}{more > 0 ? ` · ${more} more for 90%` : ' · well established'}</div></div>
}

export function Today({ P, user, can, mutate, place, skip, drill, review, progress, nav, extra }: {
  P: Profile; user: string; can: boolean; mutate: (f: (P: Profile) => void) => void; place: (s: Sub, n: number) => void; skip: (l: string[]) => void
  drill: (s: Sub, topic?: string) => void; review: (qs: Question[]) => void; progress: () => void; nav: (k: 'play' | 'setup' | 'team') => void; extra: ReactNode
}) {
  const [pl, setPl] = useState<string | null>(null)
  const subs = store.subjects(), mains = mainsOf(P), ov = weightedElo(P)
  const toggle = (s: string) => mutate(c => { const m = c.p.mains || []; c.p.mains = m.includes(s) ? m.filter(x => x !== s) : [...m, s] })
  const weakest = tops(P), miss = mains.length ? missed(user, mains) : []
  const vals = Object.fromEntries(ALL_SUBJECTS.map(([k]) => [k, confOf(P.n[k] || 0) > 0 ? P.r[k] ?? 5 : null]))
  return <div className="today">
    <div className="thead"><div><h1>Today</h1><div className="mu">{mains.length ? 'Recommendations follow your main subjects.' : 'Star your main subjects to get recommendations.'}</div></div>
      {mains.length > 0 && <div className="mains"><span className="mu">Your mains</span>{mains.map(s => <button key={s} className="chip" title="Remove from mains" onClick={() => toggle(s)}>★ {subName(s)}</button>)}</div>}</div>
    {!can && <div className="card" style={{ marginBottom: 14 }}><b>Start here:</b> take a short placement test on a card below, or <button onClick={() => skip(subs)}>skip placement and start every subject at 5.000</button></div>}
    <div className="tgrid"><div>
      <div className="thead2"><h2>Your ratings</h2><span className="mu">Select ☆ on a card to make it a main.</span></div>
      <div className="rcards">
        <div className="rc all"><div className="t"><span>Overall</span></div><div className="num">{ov === null ? '—' : ov.toFixed(3)}</div><div className="lv">{ov === null ? 'No rating yet' : levelName(ov)}</div><div className="conf"><div className="sub">All rated subjects. Stronger and higher-confidence ones count more.</div><button className="link" onClick={progress}>How it is calculated</button></div></div>
        {subs.map(s => { const n = P.n[s] || 0, on = mains.includes(s), rated = confOf(n) > 0, placed = !!P.diag[s], r = P.r[s] ?? 5
          return <div className={'rc' + (on ? ' main' : '') + (placed ? '' : ' un')} key={s}>
            <div className="t"><span>{subName(s)}</span><button className="star" aria-pressed={on} aria-label={`${on ? 'Remove' : 'Make'} ${subName(s)} ${on ? 'from' : 'a'} main`} onClick={() => toggle(s)}>{on ? '★' : '☆'}</button></div>
            {pl === s ? <div className="tiers">{PLACE_TIERS.map(t => <button key={t.n} title={t.blurb} onClick={() => { setPl(null); place(s, t.n) }}>{t.name} · {t.n}</button>)}<button className="link" onClick={() => setPl(null)}>Cancel</button></div>
              : !placed ? <><div className="num dim">—</div><div className="lv">Not placed</div><div className="conf"><button className="p" onClick={() => setPl(s)}>Take placement</button><button className="link" title="Start at 5.000 with no confidence" onClick={() => skip([s])}>Skip</button></div></>
              : <><div className={'num' + (confOf(n) < .2 ? ' dim' : '')}>{r.toFixed(3)}</div><div className="lv">{rated ? levelName(r, confOf(n)) : 'No answers yet'}</div><Meter n={n} /><button className="link re" onClick={() => setPl(s)}>{n ? 'Retake placement' : 'Take placement'}</button></>}
          </div> })}
        <div className="rc hexc"><div className="t"><span>By subject</span></div><Hex size={170} series={[{ name: 'You', color: 'var(--ac)', vals }]} /></div>
      </div>
      <div className="three tactions">
        <div className="card"><h3>Match vs bot</h3><p className="mu">Choose length and opponent</p><button disabled={!can} onClick={() => nav('play')}>Set up match</button></div>
        <div className="card"><h3>Practice any subject</h3><p className="mu">Mains or not, your choice</p><button onClick={() => nav('setup')}>Choose</button></div>
        <div className="card"><h3>Team game</h3><p className="mu">Room code or invite</p><button disabled={!can} onClick={() => nav('team')}>Create or join</button></div>
      </div>
    </div><div className="recs">
      {extra}
      <h2>{mains.length ? 'Recommended for your mains' : 'Recommendations'}</h2>
      {!mains.length && <div className="card"><p className="mu">Pick one or more main subjects. Only those are recommended.</p><div className="row" style={{ flexWrap: 'wrap' }}>{subs.map(s => <button key={s} onClick={() => toggle(s)}>☆ {subName(s)}</button>)}</div></div>}
      {mains.map((s, i) => { const t = weakest.find(x => x.k.startsWith(s + ':') && x.c < x.a), name = t?.k.slice(s.length + 1)
        return <div className="card rec" key={s}><div className="rtop"><span className="chip">★ {subName(s)}</span><span className="mu">about 6 min</span></div>
          {!P.diag[s] ? <><h3>Find your level</h3><p className="mu">A 10-question placement gives this subject a starting rating.</p><button className={i ? '' : 'p'} onClick={() => place(s, 10)}>Start placement</button></>
            : <><h3>{name ? name[0].toUpperCase() + name.slice(1) : `${subName(s)} drill`}</h3><p className="mu">{t ? `Your weakest ${subName(s)} topic: ${t.c} of ${t.a} correct.` : 'Questions near your current rating.'}</p><button className={i ? '' : 'p'} onClick={() => drill(s, name)}>Start drill · 10 toss-ups</button></>}
        </div> })}
      {miss.length > 0 && <div className="card rec"><div className="rtop"><span className="chip">★ {mains.map(subName).join(' · ')}</span><span className="mu">about {Math.max(1, Math.round(miss.length * .6))} min</span></div><h3>Review {miss.length} missed question{miss.length === 1 ? '' : 's'}</h3><p className="mu">Only misses from your main subjects.</p><button onClick={() => review(miss)}>Start review</button></div>}
    </div></div>
  </div>
}

export type Format = 10 | 20 | 30 | 0
export function PlaySetup({ P, mutate, start, custom }: { P: Profile; mutate: (f: (P: Profile) => void) => void; start: (len: number) => void; custom: () => void }) {
  const [len, setLen] = useState<Format>(20)
  const subs = store.subjects().filter(s => P.diag[s]), sel = (P.p.subjs || []).filter(s => subs.includes(s))
  const Opt = ({ on, set, title, text }: { on: boolean; set: () => void; title: string; text: string }) => <button className={'opt' + (on ? ' on' : '')} aria-pressed={on} onClick={set}><b>{title}</b><span>{text}</span></button>
  const style = P.p.style || 'balanced'
  return <><h1>Match vs bot</h1><div className="card setup">
    <h3>Length</h3><div className="opts">{([[10, 'Short', '10 toss-ups'], [20, 'Standard', '20 toss-ups'], [30, 'Long', '30 toss-ups'], [0, 'Open', 'Until you end it']] as const).map(([n, t, x]) => <Opt key={n} on={len === n} set={() => setLen(n)} title={t} text={x} />)}</div>
    <h3>Opponent level</h3><div className="opts">{([['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard'], ['match', 'Your level']] as const).map(([k, t]) => <Opt key={k} on={P.p.bot === k} set={() => mutate(c => { c.p.bot = k })} title={t} text={k === 'match' ? 'Rated like you' : 'Fixed rating'} />)}</div>
    <h3>Opponent style</h3><div className="opts">{([['balanced', 'Balanced', 'Buzzes as its rating suggests'], ['aggressive', 'Aggressive', 'Buzzes early, gets more wrong'], ['patient', 'Patient', 'Waits for more of the question'], ['specialist', 'Specialist', 'Strong in math and physics, weak elsewhere']] as const).map(([k, t, x]) => <Opt key={k} on={style === k} set={() => mutate(c => { c.p.style = k })} title={t} text={x} />)}</div>
    <h3>Subjects</h3><div className="row" style={{ flexWrap: 'wrap' }}>{subs.map(s => <button key={s} className={sel.includes(s) ? 'p' : ''} aria-pressed={sel.includes(s)} onClick={() => mutate(c => { c.p.subjs = sel.includes(s) ? sel.filter(x => x !== s) : [...sel, s] })}>{subName(s)}</button>)}</div>
    <p className="mu">{sel.length ? '' : 'None selected: all placed subjects are used. '}Your rating changes with each answer.</p>
    <div className="row"><button className="p buzz" disabled={!subs.length} onClick={() => start(len)}>Start match</button><button onClick={custom}>Practice setup</button></div>
  </div></>
}
