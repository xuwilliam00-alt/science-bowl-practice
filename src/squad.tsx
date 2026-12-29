import { useEffect, useState } from 'react'
import { squadApi } from './account'
import { confirmBox, toast } from './dialog'
import { loadHist } from './hist'
import { store } from './platform'
import { MIN_SUB, SOLID, coverage, weakTopics, type Member, roles } from './squadcov'
import { nearPool, tossupsOnly } from './training'
import { ALL_SUBJECTS, isMisc, subName, type GameRec, type Question, type Sub } from './types'

export interface TeamSet { id: number; ts: number; title: string; subs: string[]; topic: string; n: number; d: number | null; due: string; to: string[]; done: { name: string; answered: number; correct: number }[] }
export interface Squad { id: number; name: string; captain: string; code?: string; you: string; members: Member[]; sets: TeamSet[] }

const LABEL = /^Assigned: .* #(\d+)$/
export const setLabel = (s: { id: number; title: string }) => `Assigned: ${s.title} #${s.id}`
const count = (g: GameRec) => ({ id: +LABEL.exec(g.label)![1], answered: g.qs.length, correct: g.qs.filter(q => q.ok).length })
/** Tells the server how far an assigned set has got. Called as the set is played; the dashboard sends anything that was missed. */
export function reportSet(g: GameRec) { if (LABEL.test(g.label || '')) squadApi('done', count(g)).catch(() => {}) }
const assignedTo = (s: TeamSet, me: string) => !s.to.length || s.to.includes(me)
const mineDone = (s: TeamSet, me: string) => s.done.find(d => d.name === me)

/** The questions for one member: near the set's difficulty, or near their own ratings when the captain chose "their level". */
function draw(s: TeamSet, ratings: Record<string, number>): Question[] {
  const bank = store.bank().filter(q => !isMisc(q)), r = s.d == null ? ratings : Object.fromEntries(s.subs.map(x => [x, s.d!]))
  return tossupsOnly(nearPool(bank, s.subs as Sub[], r, s.n, s.topic ? q => q.topic === s.topic : undefined))
}
function SetRow({ s, me, play }: { s: TeamSet; me: string; play: () => void }) {
  const d = mineDone(s, me), full = !!d && d.answered >= s.n, late = !!s.due && !full && s.due < new Date().toLocaleDateString('en-CA')
  return <div className="olist"><div><b>{s.title}</b><div className="mu">{s.n} toss-ups · {s.subs.map(subName).join(', ')}{s.topic ? ` · ${s.topic}` : ''} · {s.d == null ? 'your level' : `difficulty about ${s.d}`}{s.due ? ` · due ${s.due}` : ''}{late ? ' · overdue' : ''}{d ? ` · ${d.correct} of ${d.answered} correct` : ''}</div></div>
    <button className={full ? '' : 'p'} onClick={play}>{full ? 'Practice again' : d ? 'Start over' : 'Start'}</button></div>
}

/** On Today: the sets your captain gave you that are not finished. */
export function AssignedCard({ start, open, ratings }: { start: (o: { pool: Question[]; label: string }) => void; open: () => void; ratings: Record<string, number> }) {
  const [t, setT] = useState<Squad | null>(null)
  useEffect(() => { squadApi('get').then(j => setT(j.squad)).catch(() => {}) }, [])
  const left = t ? t.sets.filter(s => assignedTo(s, t.you) && (mineDone(s, t.you)?.answered || 0) < s.n) : []
  if (!t || !left.length) return null
  return <div className="card"><b>Assigned by your captain</b>{left.slice(0, 3).map(s => <SetRow key={s.id} s={s} me={t.you} play={() => { const pool = draw(s, ratings); if (pool.length) start({ pool, label: setLabel(s) }) }} />)}<button className="link" onClick={open}>Open the captain dashboard</button></div>
}

export function CaptainDashboard({ user, ratings, start }: { user: string; ratings: Record<string, number>; start: (o: { pool: Question[]; label: string }) => void }) {
  const [t, setT] = useState<Squad | null | undefined>(), [err, setErr] = useState(''), [name, setName] = useState(''), [code, setCode] = useState('')
  const call = async (path: string, body: unknown = {}) => { try { const j = await squadApi(path, body); setErr(''); setT(j.squad); return true } catch (e: any) { setErr(e.message); return false } }
  useEffect(() => {
    if (!user) return
    void (async () => { for (const g of loadHist(user).slice(-60)) if (LABEL.test(g.label || '')) await squadApi('done', count(g)).catch(() => {}); await call('get') })()
  }, [user])
  const head = <div className="thead"><div><h1>Captain dashboard</h1><div className="mu">Assign practice sets and see which subjects your team covers.</div></div></div>
  if (!user) return <div className="today">{head}<div className="card">Sign in to make or join a team.</div></div>
  if (t === undefined) return <div className="today">{head}{err ? <div className="card">{err} <button onClick={() => call('get')}>Try again</button></div> : <div className="mu">Loading…</div>}</div>
  if (!t) return <div className="today">{head}{err && <div className="card" role="alert">{err}</div>}
    <div className="two"><form className="card" onSubmit={e => { e.preventDefault(); void call('create', { name }) }}><b>Make a team</b><p className="mu">You become its captain and get a code to share.</p><label>Team name <input value={name} maxLength={30} onChange={e => setName(e.target.value)} /></label> <button className="p" disabled={!name.trim()}>Make team</button></form>
      <form className="card" onSubmit={e => { e.preventDefault(); void call('join', { code }) }}><b>Join a team</b><p className="mu">Your captain will see your subject ratings, topic counts and results on assigned sets.</p><label>Team code <input value={code} maxLength={12} onChange={e => setCode(e.target.value.toUpperCase())} /></label> <button className="p" disabled={code.trim().length < 8}>Join</button></form></div></div>
  const cap = t.captain === t.you, play = (s: TeamSet) => { const pool = draw(s, ratings); if (pool.length) start({ pool, label: setLabel(s) }); else toast('No questions match that set.', false) }
  const own = t.sets.filter(s => assignedTo(s, t.you))
  return <div className="today">{head}{err && <div className="card" role="alert">{err}</div>}
    <div className="card"><div className="rrow"><b>{t.name}</b><span className="mu">Captain @{t.captain} · {t.members.length} player{t.members.length === 1 ? '' : 's'}</span></div>
      {cap && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 6 }}><span>Team code <b style={{ fontFamily: 'monospace', fontSize: 18 }}>{t.code}</b></span><button onClick={() => { void navigator.clipboard?.writeText(t.code || ''); toast('Code copied.') }}>Copy</button><button onClick={() => call('newcode')} title="The old code stops working">New code</button></div>}</div>
    {own.length > 0 && <div className="card"><b>Your assigned sets</b>{own.map(s => <SetRow key={s.id} s={s} me={t.you} play={() => play(s)} />)}</div>}
    {cap ? <CaptainPanels t={t} call={call} /> : <div className="card"><b>Team</b>{t.members.map(m => <div key={m.name} className="olist"><span>@{m.name}{m.captain ? ' · captain' : ''}</span></div>)}{!own.length && <p className="mu">No sets assigned to you yet.</p>}</div>}
    <button className="link" onClick={async () => { if (await confirmBox(cap ? 'Close this team?' : 'Leave this team?', cap ? 'This removes the team, its assigned sets and their results for everyone.' : 'Your captain will no longer see your figures.', cap ? 'Close team' : 'Leave')) void call('leave') }}>{cap ? 'Close team' : 'Leave team'}</button>
  </div>
}

function CaptainPanels({ t, call }: { t: Squad; call: (path: string, body?: unknown) => Promise<boolean> }) {
  const blank = { title: '', subs: [] as string[], topic: '', n: 12, d: '', due: '', to: [] as string[] }
  const [f, setF] = useState(blank), set = (p: Partial<typeof blank>) => setF(x => ({ ...x, ...p }))
  const subs = store.subjects(), cover = coverage(t.members, subs), weak = weakTopics(t.members)
  const topics = f.subs.length === 1 ? [...new Set(store.bank().filter(q => q.sub === f.subs[0] && !isMisc(q) && q.topic).map(q => q.topic))].sort() : []
  const word = { gap: ['Gap', 'var(--bad)'], thin: ['One deep', 'var(--warn)'], covered: ['Covered', 'var(--ok)'] }
  const prefill = (sub: string, topic = '') => { set({ subs: [sub], topic, title: topic ? `${topic} drill` : `${subName(sub)} set` }); document.getElementById('assign')?.scrollIntoView({ behavior: 'smooth' }) }
  return <>
    <div className="card"><b>Coverage</b><div className="mu">A subject counts once a player has {MIN_SUB} answers in it; {SOLID} or above counts as covering it. Ratings are each player’s own practice figures.</div>
      <div className="oscroll"><table className="otable"><thead><tr><th>Subject</th><th>Status</th><th>Best</th><th>Backup</th><th>Note</th><th /></tr></thead><tbody>{cover.map(c => <tr key={c.sub}><td>{subName(c.sub)}</td><td><b style={{ color: word[c.status][1] }}>{word[c.status][0]}</b></td>
        <td>{c.best ? `${c.best.name} ${c.best.r.toFixed(3)}` : '—'}</td><td>{c.next ? `${c.next.name} ${c.next.r.toFixed(3)}` : '—'}</td><td className="mu">{c.note}</td><td><button onClick={() => prefill(c.sub)}>Assign</button></td></tr>)}</tbody></table></div>
      {weak.length > 0 && <><b>Weakest topics across the team</b>{weak.map(w => <div key={w.sub + w.topic} className="olist"><span>{w.topic} <span className="mu">· {subName(w.sub)} · {w.c} of {w.a} correct</span></span><button onClick={() => prefill(w.sub, w.topic)}>Assign drill</button></div>)}</>}</div>
    <div className="card"><b>Suggested roles</b><div className="mu">Who should own each subject, sharing the work evenly and using the strongest ratings. A suggestion from practice results only: you decide.</div>
      <div className="oscroll"><table className="otable"><thead><tr><th>Subject</th><th>Owner</th><th>Backup</th></tr></thead><tbody>{roles(t.members, subs).map(r => <tr key={r.sub}><td>{subName(r.sub as Sub)}</td><td>{r.owner ? <><b>{r.owner}</b> <span className="mu">{r.r!.toFixed(3)}</span></> : <span className="mu">nobody has {MIN_SUB} answers yet</span>}</td><td>{r.backup || '—'}</td></tr>)}</tbody></table></div></div>
    <form id="assign" className="card" onSubmit={async e => { e.preventDefault(); const have = new Set(store.bank().filter(q => !isMisc(q) && f.subs.includes(q.sub) && (!f.topic || q.topic === f.topic)).map(q => q.tu)).size // never ask for more than the bank holds, or the set could not be finished
      if (have < 4) return toast('Fewer than 4 questions match. Widen the set.', false); if (await call('assign', { ...f, n: Math.min(f.n, have) })) { setF(blank); toast('Set assigned.') } }}><b>Assign a set</b>
      <div><label>Title <input value={f.title} maxLength={60} placeholder="Practice set" onChange={e => set({ title: e.target.value })} /></label></div>
      <fieldset><legend>Subjects</legend>{ALL_SUBJECTS.filter(([k]) => subs.includes(k)).map(([k, n]) => <label key={k} style={{ marginRight: 12, whiteSpace: 'nowrap' }}><input type="checkbox" checked={f.subs.includes(k)} onChange={() => set({ subs: f.subs.includes(k) ? f.subs.filter(x => x !== k) : [...f.subs, k], topic: '' })} /> {n}</label>)}</fieldset>
      <div className="row"><label>Toss-ups <input type="number" min={4} max={40} value={f.n} onChange={e => set({ n: +e.target.value })} /></label>
        <label>Difficulty <select value={f.d} onChange={e => set({ d: e.target.value })}><option value="">Each player’s level</option>{[3, 4, 5, 6, 7, 8].map(d => <option key={d} value={d}>About {d}</option>)}</select></label>
        <label>Due <input type="date" value={f.due} onChange={e => set({ due: e.target.value })} /></label>
        {topics.length > 0 && <label>Topic <select value={f.topic} onChange={e => set({ topic: e.target.value })}><option value="">Any topic</option>{topics.map(x => <option key={x} value={x}>{x}</option>)}</select></label>}</div>
      <fieldset><legend>For (nobody ticked = everyone)</legend>{t.members.map(m => <label key={m.name} style={{ marginRight: 12, whiteSpace: 'nowrap' }}><input type="checkbox" checked={f.to.includes(m.name)} onChange={() => set({ to: f.to.includes(m.name) ? f.to.filter(x => x !== m.name) : [...f.to, m.name] })} /> {m.name}</label>)}</fieldset>
      <button className="p" disabled={!f.subs.length}>Assign</button></form>
    <div className="card"><b>Assigned sets</b>{!t.sets.length && <p className="mu">None yet.</p>}{t.sets.map(s => { const who = t.members.filter(m => assignedTo(s, m.name)), done = who.filter(m => (mineDone(s, m.name)?.answered || 0) >= s.n).length
      return <details key={s.id}><summary><b>{s.title}</b> <span className="mu">· {done} of {who.length} finished · {s.n} toss-ups · {s.subs.map(subName).join(', ')}{s.topic ? ` · ${s.topic}` : ''}{s.due ? ` · due ${s.due}` : ''}</span></summary>
        {who.map(m => { const d = mineDone(s, m.name); return <div key={m.name} className="olist"><span>@{m.name}</span><span>{d ? `${d.correct} of ${d.answered} correct${d.answered < s.n ? ' (unfinished)' : ''}` : <span className="mu">not started</span>}</span></div> })}
        <button onClick={() => call('unassign', { id: s.id })}>Remove set</button></details> })}</div>
    <div className="card"><b>Players</b>{t.members.map(m => <div key={m.name} className="olist"><span>@{m.name}{m.captain ? ' · captain' : ''}</span>{!m.captain && <button onClick={async () => { if (await confirmBox(`Remove @${m.name}?`, 'Their results on your sets are removed too.', 'Remove')) void call('remove', { user: m.name }) }}>Remove</button>}</div>)}</div>
  </>
}
