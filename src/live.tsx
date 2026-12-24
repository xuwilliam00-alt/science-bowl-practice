import { useEffect, useState, useSyncExternalStore } from 'react'
import { accGet, liveGet, livePut, liveStop, type LiveState } from './account'
import type { Match } from './match'
import { Tex } from './tex'

// ---- who is watching me ----
let watchers: string[] = []
const L = new Set<() => void>()
const setWatchers = (w: string[]) => { if (w.join() === watchers.join()) return; watchers = w; L.forEach(f => f()) }
export const useWatchers = () => useSyncExternalStore(f => { L.add(f); return () => { L.delete(f) } }, () => watchers)

/** The small eyeball: how many are watching, with their names on hover or tap. */
export function Eye({ names }: { names: string[] }) {
  const [open, setOpen] = useState(false)
  if (!names.length) return null
  return <span tabIndex={0} aria-label={`Watching: ${names.join(', ')}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
    style={{ position: 'relative', display: 'inline-block', padding: '2px 9px', borderRadius: 999, border: '1px solid color-mix(in srgb, var(--mu) 45%, transparent)', fontSize: 13, cursor: 'default', whiteSpace: 'nowrap' }}>
    👁 {names.length}
    {open && <span style={{ position: 'absolute', top: '115%', right: 0, zIndex: 30, background: 'var(--sf)', color: 'var(--tx)', border: '1px solid color-mix(in srgb, var(--mu) 45%, transparent)', borderRadius: 8, padding: '8px 12px', textAlign: 'left', boxShadow: '0 4px 14px #0003' }}><span className="mu" style={{ display: 'block', fontSize: 11.5 }}>Watching</span>{names.map(n => <span key={n} style={{ display: 'block' }}>{n}</span>)}</span>}
  </span>
}

// ---- sharing my solo game ----
let timer: any = null
const snapOf = (M: Match) => { const v = M.get(); return { phase: v.phase, tag: v.tag, text: v.text, status: v.status, choices: v.choices, correct: v.correct, pick: v.pick, msg: v.msg, note: v.note, n: v.n, sc: v.sc, ss: v.ss, placed: v.placed } }
/** Shares a solo game (placement, practice or vs bot) with friends who choose to watch. One game at a time; stops when it ends or sits unchanged for 5 minutes. */
export function follow(M: Match) {
  if (!accGet() || M.o.kind === 'mp') return
  clearInterval(timer); M.dead = false
  let last = '', changed = Date.now(), sent = 0, busy = false
  timer = setInterval(async () => {
    if (M.dead || M.get().phase === 'ended') { clearInterval(timer); timer = null; setWatchers([]); liveStop().catch(() => {}); return }
    const snap = snapOf(M), s = JSON.stringify(snap); if (s !== last) { last = s; changed = Date.now() }
    if (busy || Date.now() - changed > 300000 || Date.now() - sent < (watchers.length ? 1000 : 5000)) return
    busy = true; sent = Date.now()
    try { setWatchers((await livePut({ kind: M.o.kind as any, label: M.game.label, snap })).watchers || []) } catch { /* offline: try again later */ } finally { busy = false }
  }, 500)
}
/** The game is no longer on screen (left or minimized): stop sharing it. */
export function unfollow() {
  if (!timer) return
  clearInterval(timer); timer = null; setWatchers([]); liveStop().catch(() => {})
}
/** Tells friends which online room I am in, so they can come and watch. */
export function useRoomPresence(code: string) {
  useEffect(() => {
    if (!accGet()) return
    const beat = () => { if (!timer) livePut({ kind: 'room', code, label: `Online room ${code}` }).catch(() => {}) }
    beat(); const t = setInterval(beat, 6000)
    return () => { clearInterval(t); if (!timer) liveStop().catch(() => {}) }
  }, [code])
}

// ---- watching a friend ----
export function Spectate({ user, exit, joinRoom }: { user: string; exit: () => void; joinRoom: (code: string) => void }) {
  const [live, setLive] = useState<LiveState | null | undefined>(undefined), [names, setNames] = useState<string[]>([]), [err, setErr] = useState('')
  useEffect(() => {
    let dead = false, t: any
    const poll = async () => { try { const r = await liveGet(user); if (dead) return; setLive(r.live); setNames(r.watchers || []); setErr('') } catch (e: any) { if (!dead) setErr(e.message) } if (!dead) t = setTimeout(poll, 1000) }
    poll(); return () => { dead = true; clearTimeout(t) }
  }, [user])
  const s: any = live?.snap
  return <div style={{ maxWidth: 680, margin: '0 auto' }}>
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><button onClick={exit}>← Friends</button><Eye names={names} /></div>
    <h1>Watching @{user}</h1>
    {err && <div className="card no">{err}</div>}
    {live === undefined ? <div className="card mu">Connecting…</div> : !live ? <div className="card mu">@{user} isn’t playing right now.</div>
      : live.kind === 'room' ? <div className="card">@{user} is in online room <b>{live.code}</b>. <button className="p" onClick={() => joinRoom(live.code!)}>Watch the room</button></div>
      : !s ? <div className="card mu">Waiting for the first question…</div> : <>
        <div className="mu" style={{ marginBottom: 6 }}>{live.label}{s.n ? ` · Q${s.n}` : ''}{live.kind === 'bot' ? ` · ${user} ${s.sc?.[0] ?? 0} – ${s.sc?.[1] ?? 0} Bot` : s.ss ? ` · ${s.ss.ok}/${s.ss.tu} correct` : ''}</div>
        {s.placed ? <div className="card" style={{ textAlign: 'center' }}><div className="mu">Placement complete</div><div className="big">{s.placed.r.toFixed(3)}</div><div className="mu">{s.placed.ok}/{s.placed.n} correct</div></div> : <div className="card">
          <div className="mu lbl">{s.tag}</div><div className="q"><Tex s={s.text || ''} /></div><div className="mu">{s.status}</div></div>}
        {s.choices && <div className="ch">{Object.entries(s.choices).map(([k, v]) => <button key={k} disabled className={s.correct === k ? 'ok' : s.pick === k ? 'no' : ''}>{k}) <Tex s={v as string} /></button>)}</div>}
        {s.msg && !s.placed && <div className="card"><b><Tex s={s.msg} /></b>{s.note && <div className="note mu">{s.note}</div>}</div>}
      </>}
  </div>
}
