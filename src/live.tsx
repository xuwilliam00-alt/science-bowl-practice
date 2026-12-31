import { useEffect, useState, useSyncExternalStore } from 'react'
import { accGet, liveAuth, type LiveState } from './account'
import type { Match } from './match'
import { showWords } from './read'
import { Tex } from './tex'

// ---- who is watching me ----
let watchers: string[] = []
const L = new Set<() => void>()
const setWatchers = (w: string[]) => {
  if (w.join() === watchers.join()) return
  watchers = w
  L.forEach(f => f())
}
export const useWatchers = () =>
  useSyncExternalStore(
    f => {
      L.add(f)
      return () => {
        L.delete(f)
      }
    },
    () => watchers
  )

/** The small eyeball: how many are watching, with their names on hover or tap. */
export function Eye({ names }: { names: string[] }) {
  const [open, setOpen] = useState(false)
  if (!names.length) return null
  return (
    <span
      tabIndex={0}
      aria-label={`Watching: ${names.join(', ')}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        lineHeight: 1.2,
        padding: '2px 9px',
        borderRadius: 999,
        border: '1px solid color-mix(in srgb, var(--mu) 45%, transparent)',
        fontSize: 13,
        cursor: 'default',
        whiteSpace: 'nowrap',
      }}
    >
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ display: 'block' }}
      >
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      <span>{names.length}</span>
      {open && (
        <span
          style={{
            position: 'absolute',
            top: '115%',
            right: 0,
            zIndex: 30,
            background: 'var(--sf)',
            color: 'var(--tx)',
            border: '1px solid color-mix(in srgb, var(--mu) 45%, transparent)',
            borderRadius: 8,
            padding: '8px 12px',
            textAlign: 'left',
            boxShadow: '0 4px 14px #0003',
          }}
        >
          <span className="mu" style={{ display: 'block', fontSize: 11.5 }}>
            Watching
          </span>
          {names.map(n => (
            <span key={n} style={{ display: 'block' }}>
              {n}
            </span>
          ))}
        </span>
      )}
    </span>
  )
}

// ---- the connection ----
/** A live connection that signs in, keeps itself alive and reconnects. `send` is ignored until the server has accepted the sign-in. */
function link(hello: () => object, on: (m: any) => void, down?: (code: number) => void) {
  let ws: WebSocket | null = null,
    ready = false,
    closed = false,
    tries = 0,
    retry: any
  const open = () => {
    const a = liveAuth()
    if (!a || closed) return
    const w = (ws = new WebSocket(a.url))
    w.onopen = () => w.send(JSON.stringify({ t: 'hello', tok: a.tok, ...hello() }))
    w.onmessage = e => {
      if (e.data === 'pong' || closed) return
      let m: any
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.t === 'ok') {
        ready = true
        tries = 0
      }
      on(m)
    }
    w.onclose = e => {
      ready = false
      if (closed) return
      down?.(e.code)
      if (e.code !== 4001 && e.code !== 4003) retry = setTimeout(open, Math.min(30000, 1000 * 2 ** tries++))
    }
  }
  const ping = setInterval(() => {
    if (ws?.readyState === 1) ws.send('ping')
  }, 30000)
  open()
  return {
    send: (m: object) => {
      if (!ready || ws?.readyState !== 1) return false
      ws.send(JSON.stringify(m))
      return true
    },
    close: () => {
      closed = true
      clearInterval(ping)
      clearTimeout(retry)
      ws?.close()
    },
  }
}

// ---- sharing what I am playing ----
let solo: Match | null = null,
  room = '',
  out: ReturnType<typeof link> | null = null,
  timer: any = null
let user = '',
  meta = '',
  core = '',
  draft = '',
  sentCore = '',
  sentDraft = '',
  sent = 0,
  changed = 0
const snapOf = (M: Match) => {
  const v = M.get(),
    r = M.rdg
  const reading = r && r.id === M.rd && !v.paused && (v.phase === 'read' || v.phase === 'bonus')
  // while a question is being read, send its words and timing once; the spectator reveals them
  const i = reading ? v.text.split(/\s+/).filter(Boolean).length : 0
  return {
    phase: v.phase,
    tag: v.tag,
    text: v.text,
    status: v.status,
    choices: v.choices,
    correct: v.correct,
    pick: v.pick,
    msg: v.msg,
    note: v.note,
    n: v.n,
    sc: v.sc,
    ss: v.ss,
    placed: v.placed,
    typing: !!v.typing,
    draft: M.draft,
    read:
      reading && i < r.w.length ? { id: r.id, w: r.w, starts: r.starts, times: r.times.map(Math.round), i } : undefined,
  }
}
function drop() {
  out?.close()
  out = null
  meta = ''
  setWatchers([])
}
function tick() {
  if (solo && (solo.dead || solo.get().phase === 'ended')) solo = null
  if (!solo && !room) {
    clearInterval(timer)
    timer = null
    return drop()
  }
  const snap: any = solo ? snapOf(solo) : null
  if (snap) {
    // what counts as news: not the words appearing one by one, and typing only a few times a second
    const c = JSON.stringify(snap.read ? { ...snap, draft: '', text: '', read: snap.read.id } : { ...snap, draft: '' })
    if (c !== core || snap.draft !== draft) changed = Date.now()
    core = c
    draft = snap.draft
  }
  const name = accGet(),
    idle = !room && Date.now() - changed > 300000
  if (out && (name !== user || idle)) drop()
  if (!name || idle) return
  const info = () =>
    solo
      ? { kind: solo.o.kind, label: solo.game.label, code: '' }
      : { kind: 'room', label: `Online room ${room}`, code: room }
  if (!out) {
    user = name
    sentCore = ''
    out = link(
      () => {
        meta = JSON.stringify(info())
        return { role: 'play', ...info() }
      },
      m => {
        if (m.t === 'w') {
          setWatchers(m.names)
          sentCore = ''
        }
      },
      () => setWatchers([])
    )
  }
  const now = JSON.stringify(info())
  if (now !== meta && out.send({ t: 'meta', ...info() })) meta = now
  if (
    snap &&
    watchers.length &&
    (core !== sentCore || (draft !== sentDraft && Date.now() - sent >= 333)) &&
    out.send({ t: 's', snap })
  ) {
    sentCore = core
    sentDraft = draft
    sent = Date.now()
  }
}
const run = () => {
  if (!timer) timer = setInterval(tick, 100)
  tick()
}
/** Shares a solo game (placement, practice or vs bot) with friends who choose to watch. Nothing is sent while nobody is watching. */
export function follow(M: Match) {
  if (M.o.kind === 'mp') return
  M.dead = false
  solo = M
  changed = Date.now()
  core = ''
  run()
}
/** The game is no longer on screen (left or minimized): stop sharing it. */
export function unfollow() {
  if (solo) {
    solo = null
    tick()
  }
}
/** Tells friends which online room I am in, so they can come and watch. */
export function useRoomPresence(code: string) {
  useEffect(() => {
    room = code
    run()
    return () => {
      room = ''
      tick()
    }
  }, [code])
}

// ---- watching a friend ----
export function Spectate({
  user,
  exit,
  joinRoom,
}: {
  user: string
  exit: () => void
  joinRoom: (code: string) => void
}) {
  const [live, setLive] = useState<LiveState | null | undefined>(undefined),
    [names, setNames] = useState<string[]>([]),
    [err, setErr] = useState('')
  const [snap, setSnap] = useState<any>(null),
    [shown, setShown] = useState<{ r: any; i: number }>({ r: null, i: 0 })
  useEffect(() => {
    const c = link(
      () => ({ role: 'watch', user }),
      m => {
        if (m.t === 'ok') setErr('')
        else if (m.t === 'live') {
          setLive(m.live)
          setNames(m.watchers)
          if (!m.live) setSnap(null)
        } else if (m.t === 'snap') setSnap(m.snap)
      },
      code =>
        setErr(
          code === 4003
            ? 'You can only watch friends.'
            : code === 4001
              ? 'Your session expired. Please sign in again.'
              : 'Connection lost. Reconnecting… (If this stays, redeploy the Worker.)'
        )
    )
    return c.close
  }, [user])
  useEffect(() => {
    // reveal the words here, on the player's reading schedule
    const r = snap?.read
    if (!r) return
    let i = r.i,
      t: any
    const step = () => {
      if (i >= r.w.length) return
      t = setTimeout(
        () => {
          setShown({ r, i: ++i })
          step()
        },
        Math.max(0, r.times[i] - (i ? r.times[i - 1] : 0))
      )
    }
    step()
    return () => clearTimeout(t)
  }, [snap])
  const s: any = snap,
    text = s?.read ? showWords(s.read.w, shown.r === s.read ? shown.i : s.read.i, s.read.starts) : s?.text
  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <button onClick={exit}>← Friends</button>
        <Eye names={names} />
      </div>
      <h1>Watching @{user}</h1>
      {err && <div className="card no">{err}</div>}
      {live === undefined ? (
        <div className="card mu">Connecting…</div>
      ) : !live ? (
        <div className="card mu">@{user} isn’t playing right now.</div>
      ) : live.kind === 'room' ? (
        <div className="card">
          @{user} is in online room <b>{live.code}</b>.{' '}
          <button className="p" onClick={() => joinRoom(live.code!)}>
            Watch the room
          </button>
        </div>
      ) : !s ? (
        <div className="card mu">Waiting for the first question…</div>
      ) : (
        <>
          <div className="mu" style={{ marginBottom: 6 }}>
            {live.label}
            {s.n ? ` · Q${s.n}` : ''}
            {live.kind === 'bot'
              ? ` · ${user} ${s.sc?.[0] ?? 0} – ${s.sc?.[1] ?? 0} Bot`
              : s.ss
                ? ` · ${s.ss.ok}/${s.ss.tu} correct`
                : ''}
          </div>
          {s.placed ? (
            <div className="card" style={{ textAlign: 'center' }}>
              <div className="mu">Placement complete</div>
              <div className="big">{s.placed.r.toFixed(3)}</div>
              <div className="mu">
                {s.placed.ok}/{s.placed.n} correct
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="mu lbl">{s.tag}</div>
              <div className="q">
                <Tex s={text || ''} />
              </div>
              <div className="mu">{s.status}</div>
            </div>
          )}
          {s.typing ? (
            <div className="card">
              <div className="mu">{user} is typing</div>
              <input readOnly aria-label="Live answer" value={s.draft || ''} />
            </div>
          ) : s.draft && !s.placed ? (
            <div className="card">
              <span className="mu">{user} typed: </span>
              <b>{s.draft}</b>
            </div>
          ) : null}
          {s.choices && (
            <div className="ch">
              {Object.entries(s.choices).map(([k, v]) => (
                <button key={k} disabled className={s.correct === k ? 'ok' : s.pick === k ? 'no' : ''}>
                  {k}) <Tex s={v as string} />
                </button>
              ))}
            </div>
          )}
          {s.msg && !s.placed && (
            <div className="card">
              <b>
                <Tex s={s.msg} />
              </b>
              {s.note && <div className="note mu">{s.note}</div>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
