// Rated head-to-head with a friend: best of three games, played by each when free.
import { useEffect, useState } from 'react'
import { rankedApi } from './account'

interface Duel { id: number; them: string; mineToAccept: boolean; status: 'invited' | 'open' | 'done' | 'declined' | 'expired'; played: number; theirPlayed: number; games: { you: number; them: number | null; won: number | null }[]; result: string; delta: number }
interface State { rating: number; list: Duel[]; friends: string[] }

export function Duels({ onPlay }: { onPlay: (now: any) => void }) {
  const [s, setS] = useState<State | null>(null), [who, setWho] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const run = async (op: string, body: unknown = {}) => {
    setBusy(true); setErr('')
    try { const j = await rankedApi<any>('duel/' + op, body); if (op === 'play') onPlay(j.now); else setS(j) } catch (e: any) { setErr(e.message) }
    setBusy(false)
  }
  useEffect(() => { void run('list'); const t = setInterval(() => void rankedApi<State>('duel/list').then(setS).catch(() => {}), 30000); return () => clearInterval(t) }, [])
  const line = (d: Duel) => d.status === 'done' ? `You ${d.result === 'drawn' ? 'drew' : d.result} · ${d.delta >= 0 ? '+' : '−'}${Math.abs(d.delta).toFixed(1)}`
    : d.status === 'invited' ? (d.mineToAccept ? 'challenges you' : 'waiting for them to accept') : d.status === 'open' ? `you ${d.played}/3 played · them ${d.theirPlayed}/3` : d.status
  return <div className="card"><h3 style={{ marginTop: 0 }}>Head-to-head, best of three</h3>
    <p className="mu">You and a friend answer the same three games of five questions, each when you like. A game goes to the higher score, with buzz speed breaking a tie. It moves your head-to-head rating{s ? <> (<b>{s.rating.toFixed(1)}</b>)</> : ''}, not your subject ratings. A series lasts 7 days.</p>
    {err && <div className="card no" role="alert">{err}</div>}
    {s && s.friends.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><select aria-label="Friend to challenge" value={who} onChange={e => setWho(e.target.value)}><option value="">Choose a friend</option>{s.friends.map(f => <option key={f} value={f}>@{f}</option>)}</select><button className="p" disabled={!who || busy} onClick={() => void run('create', { user: who })}>Challenge</button></div>}
    {s && !s.friends.length && <p className="mu">Add a friend to challenge them.</p>}
    {s?.list.map(d => <div key={d.id} className="frow fsep"><span className="grow"><b>@{d.them}</b> <span className="mu">· {line(d)}</span>
      {d.games.length > 0 && <span className="mu" style={{ display: 'block', fontSize: 12.5 }}>{d.games.map((g, i) => `Game ${i + 1}: ${g.you}–${g.them ?? '?'}${g.won === null ? '' : g.won > 0 ? ' ✓' : g.won < 0 ? ' ✗' : ' ='}`).join(' · ')}</span>}</span>
      {d.status === 'invited' && d.mineToAccept && <><button className="p" disabled={busy} onClick={() => void run('accept', { id: d.id })}>Accept</button><button disabled={busy} onClick={() => void run('decline', { id: d.id })}>Decline</button></>}
      {d.status === 'open' && d.played < 3 && <button className="p" disabled={busy} onClick={() => void run('play', { id: d.id })}>Play game {d.played + 1}</button>}
    </div>)}
  </div>
}
