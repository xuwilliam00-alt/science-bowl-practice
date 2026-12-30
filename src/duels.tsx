// Rated head-to-head with a friend: best of three games, played by each when free. Your turn is listed first.
import { useEffect, useState } from 'react'
import { rankedApi } from './account'

interface Duel { id: number; them: string; mineToAccept: boolean; status: 'invited' | 'open' | 'done' | 'declined' | 'expired'; played: number; theirPlayed: number; games: { you: number; them: number | null; won: number | null }[]; result: string; delta: number }
interface State { rating: number; list: Duel[]; friends: string[] }

const yours = (d: Duel) => d.status === 'open' && d.played < 3 || d.status === 'invited' && d.mineToAccept
const order = (d: Duel) => yours(d) ? 0 : d.status === 'open' || d.status === 'invited' ? 1 : 2

export function Duels({ onPlay, challenge }: { onPlay: (now: any) => void; challenge?: boolean }) {
  const [s, setS] = useState<State | null>(null), [who, setWho] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const run = async (op: string, body: unknown = {}) => {
    setBusy(true); setErr('')
    try { const j = await rankedApi<any>('duel/' + op, body); if (op === 'play') onPlay(j.now); else setS(j) } catch (e: any) { setErr(e.message) }
    setBusy(false)
  }
  useEffect(() => { void run('list'); const t = setInterval(() => void rankedApi<State>('duel/list').then(setS).catch(() => {}), 30000); return () => clearInterval(t) }, [])
  const line = (d: Duel) => d.status === 'done' ? `You ${d.result === 'drawn' ? 'drew' : d.result} · ${d.delta >= 0 ? '+' : '−'}${Math.abs(d.delta).toFixed(1)}`
    : d.status === 'invited' ? (d.mineToAccept ? 'Challenges you' : 'Invited') : d.status === 'open' ? `You ${d.played}/3 · them ${d.theirPlayed}/3` : d.status === 'declined' ? 'Declined' : 'Expired'
  const list = [...s?.list || []].sort((a, b) => order(a) - order(b)), shown = challenge ? list : list.filter(d => order(d) < 2).slice(0, 4)
  return <div className="card"><h3>Head-to-head{s ? <span className="mu"> · rating {s.rating.toFixed(1)}</span> : null}</h3>
    {challenge && <p className="mu">You and a friend answer the same three games of five questions, each when you like. A game goes to the higher score, with buzz speed breaking a tie. It moves your head-to-head rating, not your subject ratings. A series lasts 7 days.</p>}
    {err && <div className="card no" role="alert">{err}</div>}
    {challenge && s && s.friends.length > 0 && <div className="row"><select aria-label="Friend to challenge" value={who} onChange={e => setWho(e.target.value)}><option value="">Choose a friend</option>{s.friends.map(f => <option key={f} value={f}>@{f}</option>)}</select><button className="p" disabled={!who || busy} onClick={() => void run('create', { user: who })}>Challenge</button></div>}
    {challenge && s && !s.friends.length && <p className="mu">Add a friend to challenge them.</p>}
    {!s ? <div className="mu">Loading…</div> : !shown.length ? <div className="mu">No series going.</div> : <div className="oscroll"><table className="otable rk-table"><tbody>{shown.map(d => <tr key={d.id} className={yours(d) ? 'rk-turn' : ''}>
      <td><b>@{d.them}</b><div className="mu">{line(d)}</div>{challenge && d.games.length > 0 && <div className="mu">{d.games.map((g, i) => `Game ${i + 1}: ${g.you}–${g.them ?? '?'}${g.won === null ? '' : g.won > 0 ? ' ✓' : g.won < 0 ? ' ✗' : ' ='}`).join(' · ')}</div>}</td>
      <td className="rk-act">{d.status === 'invited' && d.mineToAccept ? <><button className="p" disabled={busy} onClick={() => void run('accept', { id: d.id })}>Accept</button><button disabled={busy} onClick={() => void run('decline', { id: d.id })}>Decline</button></>
        : d.status === 'open' && d.played < 3 ? <button className="p" disabled={busy} onClick={() => void run('play', { id: d.id })}>Play game {d.played + 1}</button>
        : d.status === 'open' || d.status === 'invited' ? <span className="mu">Waiting</span> : null}</td></tr>)}</tbody></table></div>}
  </div>
}
