// Presentational pieces of online play, laid out like the redesign mockups. Game state and messages stay in team.tsx.
import { useEffect, useState } from 'react'
import './online.css'
import { ALL_SUBJECTS, subName } from './types'
import { ModBadge } from './badge'
import { askText, toast } from './dialog'
import { acceptDuel, dismissInvite, invite, social, type Friend, type Social } from './account'
import { Tex } from './tex'

export const Kbd = ({ k }: { k: string }) => (k ? <kbd className="okbd">{k === 'SPACE' ? 'Space' : k}</kbd> : null)
const tc = (T: string) => ({ ['--tc' as any]: T === 'A' ? 'var(--ta)' : 'var(--tb)' })
const rating = (v: number | null | undefined) => (v == null ? '' : v.toFixed(3))
export const newCode = () => Math.random().toString(36).slice(2, 6)

/** A window over the page; Escape or a click outside closes it. */
export function Sheet({
  title,
  badge,
  onClose,
  children,
  wide,
}: {
  title: string
  badge?: any
  onClose: () => void
  children: any
  wide?: boolean
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div
      className="modal"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className={'card osheet' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="osheet-h">
          <h2>{title}</h2>
          {badge}
        </div>
        {children}
      </div>
    </div>
  )
}

// ---- team home ----
export function TeamHome({
  user,
  online,
  rejoin,
  join,
  friends,
  exit,
}: {
  user: string
  online: boolean
  rejoin: string | null
  join: (code: string, duel?: 'A' | 'B') => void
  friends?: () => void
  exit: () => void
}) {
  const [rc, setRc] = useState(''),
    [soc, setSoc] = useState<Social | null>(null),
    [err, setErr] = useState('')
  const load = () =>
    social()
      .then(s => {
        setSoc(s)
        setErr('')
      })
      .catch(e => setErr(e.message))
  useEffect(() => {
    if (!user || !online) return
    void load()
    const t = setInterval(load, 8000)
    return () => clearInterval(t)
  }, [user, online])
  const call = async (to: string, duel?: boolean) => {
    const code = newCode()
    try {
      await invite(to, code.toUpperCase(), duel ? 'duel' : undefined)
      toast(`Invite sent to @${to}.`)
      join(code, duel ? 'A' : undefined)
    } catch (e: any) {
      toast(e.message, false)
    }
  }
  const take = async (i: { id: number; room: string; kind?: string }) => {
    try {
      if (i.kind === 'duel') join(await acceptDuel(i.id), 'B')
      else {
        void dismissInvite(i.id).catch(() => {})
        join(i.room)
      }
    } catch (e: any) {
      toast(e.message, false)
      void load()
    }
  }
  const on = (soc?.friends || []).filter(f => f.online)
  const doing = (f: Friend) => (f.doing?.kind === 'room' ? 'in a room' : f.doing ? 'practising' : 'in the menu')
  return (
    <div className="thome">
      <button className="homeback" onClick={exit}>
        ← Home
      </button>
      <h1>Team game</h1>
      <p className="mu osub">Play live with up to five a side. Empty seats can be filled with bots.</p>
      {!online ? (
        <div className="card">
          Online team games need the Cloudflare server. Set the <code>AI_PROXY_URL</code> repository variable and
          redeploy.
        </div>
      ) : (
        <div className="thgrid">
          <div className="thmain">
            {rejoin && (
              <div className="card ok rejoin">
                <div>
                  <h3>You are still in room {rejoin}</h3>
                  <div className="mu">The game keeps running while you are away.</div>
                </div>
                <button className="p" onClick={() => join(rejoin)}>
                  Rejoin
                </button>
              </div>
            )}
            <div className="thpair">
              <div className="card">
                <b>Host a game</b>
                <p className="mu">You choose team sizes, periods, clock and reading speed.</p>
                <button className="p" onClick={() => join(newCode())}>
                  Create room
                </button>
              </div>
              <form
                className="card"
                onSubmit={e => {
                  e.preventDefault()
                  if (rc.trim()) join(rc.trim())
                }}
              >
                <b>Join with a code</b>
                <div className="joinrow">
                  <input
                    placeholder="Room code"
                    aria-label="Room code"
                    maxLength={8}
                    value={rc}
                    onChange={e => setRc(e.target.value)}
                  />
                  <button type="submit" disabled={!rc.trim()}>
                    Join
                  </button>
                </div>
              </form>
            </div>
            <div className="card">
              <b>Play against bots</b>
              <p className="mu">
                A new room with you as captain and every other seat filled. Change anything in the lobby before you
                start.
              </p>
              <button onClick={() => join(newCode() + '~bots')}>Set up a bot game</button>
            </div>
            {user && (
              <div className="card">
                <b>Invitations</b>
                {soc?.invites.length ? (
                  soc.invites.map(i => (
                    <div key={i.id} className="olist">
                      <div>
                        <b>@{i.frm}</b>{' '}
                        {i.kind === 'duel' ? 'challenges you to a 1v1' : <>invited you to room {i.room}</>}
                      </div>
                      <button className="p" onClick={() => take(i)}>
                        {i.kind === 'duel' ? 'Accept' : 'Join'}
                      </button>
                      <button
                        onClick={() =>
                          dismissInvite(i.id)
                            .then(load)
                            .catch(e => toast(e.message, false))
                        }
                      >
                        Dismiss
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="mu">{err || 'No invitations right now.'}</p>
                )}
              </div>
            )}
          </div>
          <div className="card thside">
            <b>Friends online</b>
            {!user ? (
              <p className="mu">Sign in to add friends and invite them.</p>
            ) : on.length ? (
              on.map(f => (
                <div key={f.name} className="olist">
                  <div>
                    <b>@{f.name}</b>
                    <div className="mu">
                      {f.ov != null ? `rating ${f.ov.toFixed(3)} · ` : ''}
                      {doing(f)}
                    </div>
                  </div>
                  <button onClick={() => call(f.name)}>Invite</button>
                  <button onClick={() => call(f.name, true)}>1v1</button>
                </div>
              ))
            ) : (
              <p className="mu">{soc ? 'Nobody is online right now.' : err || 'Loading…'}</p>
            )}
            {user && friends && <button onClick={friends}>All friends and leaderboard</button>}
          </div>
        </div>
      )}
    </div>
  )
}

// ---- seats ----
export interface SeatProps {
  S: any
  me: string
  NM: Record<string, string>
  send: (m: any) => void
  isHost: boolean
  isCap: boolean
  level: number
  editBot: (seat: string) => void
}
export function RosterCard({ T, S, me, NM, send, isHost, isCap, level, editBot }: SeatProps & { T: 'A' | 'B' }) {
  const pl: any[] = S.players,
    size = T === 'A' ? S.cfg.sizeA : S.cfg.sizeB,
    seats = Array.from({ length: size }, (_, i) => `${T}-${i || 'C'}`)
  const mine = pl.find(p => p.id === me),
    lobby = S.phase === 'lobby',
    boss = isHost || isCap,
    canAdd = boss && (lobby || S.phase === 'break' || S.paused || S.st === 'wait'),
    open = seats.some(id => !pl.some(p => p.seat === id))
  const captainOfT = isCap && mine?.seat?.[0] === T
  return (
    <div className="card roster" style={tc(T)}>
      <div className="roster-h">
        <h3>
          {NM[T]}
          {captainOfT && (
            <button
              className="link"
              aria-label="Rename your team"
              title="Rename your team"
              onClick={async () => {
                const v = await askText('Team name', 'Name your team (up to 24 characters).')
                if (v !== null) send({ t: 'tname', name: v })
              }}
            >
              Rename
            </button>
          )}
        </h3>
        {canAdd && open && <button onClick={() => send({ t: 'addbot', seat: T, level })}>Fill with bots</button>}
      </div>
      {seats.map((id, i) => {
        const o = pl.find(p => p.seat === id)
        return (
          <div key={id} className={'seatrow' + (o?.id === me ? ' me' : '')}>
            <span className="srole">{i ? `Player ${i}` : 'Captain'}</span>
            <span className="swho">
              {o ? (
                <>
                  {o.name}
                  {o.id === me ? ' (you)' : ''}
                  <ModBadge name={o.name} />{' '}
                  <span className="mu">
                    {rating(o.elo)}
                    {o.bot?.main?.length ? ' · ' + o.bot.main.map((s: string) => subName(s as any)).join(', ') : ''}
                    {o.bench ? ' · benched' : ''}
                    {!i && lobby && S.req.start.includes(T) ? ' · ✓ ready' : ''}
                  </span>
                </>
              ) : (
                <span className="mu">Open</span>
              )}
            </span>
            {o?.id === me && <button onClick={() => send({ t: 'up' })}>Get up</button>}
            {!o && <button onClick={() => send({ t: 'seat', seat: id })}>Sit</button>}
            {!o && canAdd && (
              <button
                title={`Add a level ${level} bot here`}
                aria-label={`Add a bot to ${NM[T]} ${i ? 'player ' + i : 'captain'}`}
                onClick={() => send({ t: 'addbot', seat: id, level })}
              >
                🤖 Add
              </button>
            )}
            {o?.bot && i > 0 && (isHost || captainOfT) && (
              <button className="link" onClick={() => send({ t: 'bench', seat: id, on: !o.bench })}>
                {o.bench ? 'bring back' : 'bench'}
              </button>
            )}
            {o?.bot && (isHost || captainOfT) && (
              <button className="link" onClick={() => editBot(id)}>
                edit
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
const LEVELS = Array.from({ length: 19 }, (_, i) => 1 + i / 2)
export const LevelSelect = ({ v, on, label }: { v: number; on: (n: number) => void; label: string }) => (
  <select aria-label={label} value={v} onChange={e => on(+e.target.value)}>
    {LEVELS.map(x => (
      <option key={x} value={x}>
        {x.toFixed(1)}
      </option>
    ))}
  </select>
)
export const STYLE_NAMES: [string, string][] = [
  ['balanced', 'Balanced'],
  ['aggressive', 'Aggressive: buzzes early, negs more'],
  ['patient', 'Patient: waits to be sure'],
  ['specialist', 'Specialist'],
]
/** With no person in any seat (or in the lobby) the host may set how any bot plays. */
export const hostRunsBots = (S: any, me: string) =>
  S.host === me && (S.phase === 'lobby' || !S.players.some((p: any) => p.seat && !p.bot))
/** Rename a bot, change its level or best subjects, bench it or remove it: any time, in the lobby or mid-game. */
export function BotDialog({
  S,
  seat,
  me,
  send,
  onClose,
}: {
  S: any
  seat: string
  me: string
  send: (m: any) => void
  onClose: () => void
}) {
  const p = S.players.find((x: any) => x.seat === seat && x.bot)
  const old = String(p?.name || '').replace('🤖 ', ''),
    [name, setName] = useState(old),
    [level, setLevel] = useState<number>(p?.bot?.level ?? 5),
    [m1, setM1] = useState<string>(p?.bot?.main?.[0] || ''),
    [m2, setM2] = useState<string>(p?.bot?.main?.[1] || '')
  const [style, setStyle] = useState<string>(p?.bot?.style || 'balanced')
  if (!p) return null
  const viewer = S.players.find((x: any) => x.id === me),
    canStyle = hostRunsBots(S, me) || (!!viewer?.seat?.endsWith('-C') && viewer.seat[0] === seat[0])
  const captain = seat.endsWith('-C'),
    removable = S.phase === 'lobby' || S.phase === 'over' || (!captain && (S.phase === 'break' || S.paused))
  const needsOk = S.players.some((x: any) => x.seat?.endsWith('-C') && !x.bot && x.id !== me)
  const save = () => {
    const main = [...new Set([m1, m2].filter(Boolean))],
      n = name.trim(),
      msg: any = { t: 'botset', seat }
    if (n && n !== old) msg.name = n
    if (level !== p.bot.level) msg.level = level
    if (main.join() !== (p.bot.main || []).join()) msg.main = main
    if (Object.keys(msg).length > 2) send(msg)
    if (canStyle && style !== p.bot.style) send({ t: 'botstyle', seat, style })
    onClose()
  }
  const sel = (v: string, set: (s: string) => void, label: string) => (
    <label>
      {label}
      <select value={v} onChange={e => set(e.target.value)}>
        <option value="">none</option>
        {ALL_SUBJECTS.map(([k, n]) => (
          <option key={k} value={k}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <Sheet title="Bot" onClose={onClose}>
      <form
        onSubmit={e => {
          e.preventDefault()
          save()
        }}
        className="oform"
      >
        <label>
          Name
          <input autoFocus maxLength={18} value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>
          Overall rating
          <select value={level} onChange={e => setLevel(+e.target.value)}>
            {LEVELS.map(x => (
              <option key={x} value={x}>
                {x.toFixed(1)}
              </option>
            ))}
          </select>
        </label>
        {sel(m1, setM1, 'Best subject')}
        {sel(m2, setM2, 'Second best subject')}
        {canStyle && (
          <label>
            Playstyle
            <select value={style} onChange={e => setStyle(e.target.value)}>
              {STYLE_NAMES.map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="mu">
          {needsOk
            ? 'A new level or new subjects need the other captain’s approval. A new name does not.'
            : S.phase === 'play'
              ? 'Changes to level and subjects take effect from the next question.'
              : ''}
        </div>
        <div className="osheet-f">
          {removable && (
            <button
              type="button"
              onClick={() => {
                send({ t: 'rmbot', seat })
                onClose()
              }}
            >
              Remove bot
            </button>
          )}
          {!captain && (
            <button
              type="button"
              onClick={() => {
                send({ t: 'bench', seat, on: !p.bench })
                onClose()
              }}
            >
              {p.bench ? 'Bring back' : 'Bench'}
            </button>
          )}
          <span className="grow" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="p">
            Save
          </button>
        </div>
      </form>
    </Sheet>
  )
}

// ---- in game ----
export function Rosters({
  S,
  NM,
  me,
  onSeats,
  onLeave,
  leaveKey,
  seated,
}: {
  S: any
  NM: Record<string, string>
  me: string
  onSeats: () => void
  onLeave: () => void
  leaveKey: string
  seated: boolean
}) {
  return (
    <>
      {(['A', 'B'] as const).map(T => (
        <div key={T} className="card gros" style={tc(T)}>
          <div className="gros-h">
            <b>{NM[T]}</b>
            <b>{S.score[T]}</b>
          </div>
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th title="Toss-ups">TU</th>
                <th title="Negs">Neg</th>
                <th>Pts</th>
              </tr>
            </thead>
            <tbody>
              {S.players
                .filter((p: any) => p.seat?.[0] === T)
                .sort((a: any, b: any) =>
                  (a.seat.endsWith('C') ? '0' : a.seat).localeCompare(b.seat.endsWith('C') ? '0' : b.seat)
                )
                .map((p: any) => (
                  <tr key={p.id} className={p.id === me ? 'me' : ''}>
                    <td
                      title={p.elo == null ? '' : `Rating ${p.elo.toFixed(3)}`}
                      style={p.bench ? { opacity: 0.5 } : undefined}
                    >
                      <b>{p.name}</b>{' '}
                      <span className="mu">
                        {p.seat.endsWith('-C') ? 'C' : p.seat.slice(2)}
                        {p.id === me ? ' · you' : ''}
                      </span>
                    </td>
                    <td>{S.ps[p.id]?.tu || 0}</td>
                    <td>{S.ps[p.id]?.neg || 0}</td>
                    <td>{S.ps[p.id]?.pts || 0}</td>
                  </tr>
                ))}
              {!S.players.some((p: any) => p.seat?.[0] === T) && (
                <tr>
                  <td colSpan={4} className="mu">
                    No players seated
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ))}
      <div className="gros-links">
        <button className="link" onClick={onSeats}>
          Seats, bots and team names
        </button>
        {!seated && (
          <button className="link" onClick={onLeave}>
            Leave room <Kbd k={leaveKey} />
          </button>
        )}
      </div>
      {seated && (
        <div className="mu" style={{ fontSize: 12.5 }}>
          Get up (in Seats) before leaving the room.
        </div>
      )}
    </>
  )
}
export const Chips = ({ items }: { items: (string | false | null | undefined | [string, string])[] }) => (
  <div className="ochips">
    {items.filter(Boolean).map((x, i) =>
      Array.isArray(x) ? (
        <span key={i} className={x[1]}>
          {x[0]}
        </span>
      ) : (
        <span key={i}>{x as string}</span>
      )
    )}
  </div>
)
export function ChoiceGrid({ choices, ans }: { choices: Record<string, string>; ans?: string }) {
  return (
    <div className="cgrid">
      {Object.entries(choices).map(([k, v]) => (
        <div key={k} className={k === ans ? 'right' : ''}>
          <i>{k}</i>
          <span>
            <Tex s={v} />
          </span>
        </div>
      ))}
    </div>
  )
}

// ---- challenge ----
export function ChallengeDialog({
  S,
  NM,
  mt,
  rulable,
  appealable,
  mode0,
  leftMs,
  onClose,
  onSend,
}: {
  S: any
  NM: Record<string, string>
  mt: string
  rulable: any[]
  appealable: any[]
  mode0: 'ruling' | 'replace'
  leftMs: number | null
  onClose: () => void
  onSend: (m: any) => void
}) {
  const [mode, setMode] = useState(mode0),
    [pick, setPick] = useState(''),
    [part, setPart] = useState<'tu' | 'bonus'>(S.won && ['bgap', 'bonus'].includes(S.st) ? 'bonus' : 'tu'),
    [why, setWhy] = useState('')
  const opts = [
      ...rulable.map(it => ({ it, ap: false })),
      ...(S.st === 'gap' ? appealable.map(it => ({ it, ap: true })) : []),
    ],
    cur = opts.find(o => (o.ap ? 'a' : 'r') + o.it.id === pick) || opts[0]
  const send = () => {
    if (mode === 'replace') onSend({ t: 'replace', kind: part, reason: why })
    else if (cur) onSend({ t: 'challenge', mode: cur.ap ? 'appeal' : 'ruling', id: cur.it.id, reason: why })
  }
  return (
    <Sheet
      title="Challenge"
      onClose={onClose}
      badge={leftMs != null && <span className="obadge">{Math.ceil(leftMs / 1000)} s to send</span>}
    >
      <span className="olbl">What is being challenged?</span>
      <div className="seg">
        <button aria-pressed={mode === 'ruling'} onClick={() => setMode('ruling')}>
          A ruling
        </button>
        <button aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>
          Replace the question
        </button>
      </div>
      <span className="olbl">{mode === 'ruling' ? 'Which answer?' : 'Which question?'}</span>
      {mode === 'ruling' ? (
        opts.length ? (
          opts.map(o => (
            <label key={(o.ap ? 'a' : 'r') + o.it.id} className="opick">
              <input
                type="radio"
                name="chpick"
                checked={o === cur}
                onChange={() => setPick((o.ap ? 'a' : 'r') + o.it.id)}
              />
              <span>
                <b>
                  {o.it.kind === 'tu' ? 'Toss-up' : 'Bonus'} · {o.it.name || ''} ({NM[o.it.team]})
                </b>
                <span className="mu">
                  {o.it.k != null && o.it.k !== '' ? `“${o.it.k}” · ` : ''}ruled {o.it.ok ? 'correct' : 'incorrect'}
                  {o.ap ? ` · appeal (ruling was ${o.it.ch})` : o.it.team === mt ? ' · your team' : ''}
                </span>
              </span>
            </label>
          ))
        ) : (
          <p className="mu">
            No ruling can be challenged right now: you can challenge your team’s incorrect answers or the other team’s
            correct ones.
          </p>
        )
      ) : (
        <>
          <label className="opick">
            <input type="radio" name="chpart" checked={part === 'tu'} onChange={() => setPart('tu')} />
            <span>
              <b>Toss-up</b>
              <span className="mu">Voids the toss-up and its bonus, then reads a new one.</span>
            </span>
          </label>
          <label className="opick">
            <input
              type="radio"
              name="chpart"
              disabled={!S.won}
              checked={part === 'bonus'}
              onChange={() => setPart('bonus')}
            />
            <span>
              <b>Bonus only</b>
              <span className="mu">The toss-up and its points stay.</span>
            </span>
          </label>
        </>
      )}
      <label className="olbl" htmlFor="chwhy">
        Reason
      </label>
      <textarea
        id="chwhy"
        rows={3}
        maxLength={300}
        placeholder={
          mode === 'ruling'
            ? 'Explain why the ruling should change…'
            : 'Wrong key, several possible answers, garbled text…'
        }
        value={why}
        onChange={e => setWhy(e.target.value)}
      />
      <div className="mu">
        The AI reviews it. Two failed challenges per team each period ({S.chFail[mt] || 0} used).
      </div>
      <div className="osheet-f">
        <span className="grow" />
        <button onClick={onClose}>Cancel</button>
        <button className="p" disabled={mode === 'ruling' && !cur} onClick={send}>
          {mode === 'ruling' ? 'Send challenge' : 'Request replacement'}
        </button>
      </div>
    </Sheet>
  )
}

// ---- break ----
export function BreakScreen({
  S,
  NM,
  np,
  log,
  mt,
  isCap,
  isHost,
  send,
  period,
  endKey,
  endBreak,
  secs,
  onSeats,
  goPage,
}: {
  S: any
  NM: Record<string, string>
  np: number
  log: any[]
  mt?: string
  isCap: boolean
  isHost: boolean
  send: (m: any) => void
  period: (i: number) => string
  endKey: string
  endBreak: () => void
  secs: number
  onSeats: () => void
  goPage: (p: string) => void
}) {
  const d = S.score.A - S.score.B,
    half = np === 2,
    name = S.half >= np ? 'Overtime next' : half ? 'Halftime' : `${period(S.half)} over`
  const next = S.half >= np ? 'overtime' : half ? 'the second half' : period(S.half + 1).toLowerCase()
  const bySub = ALL_SUBJECTS.map(([k, n]) => {
    const pts = { A: 0, B: 0 }
    for (const e of log)
      if (e.sub === k) {
        pts.A += (e.tuD?.A || 0) + (e.bnD?.A || 0)
        pts.B += (e.tuD?.B || 0) + (e.bnD?.B || 0)
      }
    return { n, ...pts }
  })
  const top = S.players
    .filter((p: any) => p.seat && S.ps[p.id])
    .sort(
      (a: any, b: any) =>
        a.seat[0].localeCompare(b.seat[0]) ||
        +b.seat.endsWith('-C') - +a.seat.endsWith('-C') ||
        a.seat.localeCompare(b.seat)
    )
  return (
    <div className="brkpage">
      <div className="card brkhead">
        <div>
          <span className="olbl">
            Break · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
          </span>
          <h1>
            {name} · {d ? `${NM[d > 0 ? 'A' : 'B']} lead by ${Math.abs(d)}` : 'the score is tied'}
          </h1>
        </div>
        <div className="brkgo">
          <span className="mu">
            {S.hostBreak ? 'The host ends this break early' : `${S.req.brk.length}/2 captains ready to resume`}
          </span>
          {isHost && S.hostBreak && !isCap && (
            <button className="p" onClick={() => send({ t: 'brk' })}>
              End break now
            </button>
          )}
          {isHost && (
            <label className="mu olvl">
              <input
                type="checkbox"
                checked={!!S.hostBreak}
                onChange={e => send({ t: 'hostbreak', on: e.target.checked })}
              />{' '}
              Only I end breaks early
            </label>
          )}
          {isCap && (
            <button className="p" onClick={endBreak}>
              {S.req.brk.includes(mt) ? 'Cancel end break' : 'End break'} <Kbd k={endKey} />
            </button>
          )}
        </div>
      </div>
      <div className="three3">
        <div className="card">
          <b>Points by subject so far</b>
          <table className="otable">
            <thead>
              <tr>
                <th>Subject</th>
                <th>{NM.A}</th>
                <th>{NM.B}</th>
              </tr>
            </thead>
            <tbody>
              {bySub.map(r => (
                <tr key={r.n}>
                  <td>{r.n}</td>
                  <td>{r.A}</td>
                  <td>{r.B}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <b>Players</b>
          {top.length ? (
            top.map((p: any) => (
              <div key={p.id} className="olist">
                <div>
                  <b>{p.name}</b>
                  <div className="mu">
                    {S.ps[p.id].tu} toss-up{S.ps[p.id].tu === 1 ? '' : 's'} · {S.ps[p.id].neg} neg
                    {S.ps[p.id].neg === 1 ? '' : 's'}
                  </div>
                </div>
                <b>{S.ps[p.id].pts} pts</b>
              </div>
            ))
          ) : (
            <p className="mu">No points yet.</p>
          )}
        </div>
        <div className="card">
          <b>Before {next}</b>
          <div className="olist">
            <div>
              <b>Change seats</b>
              <div className="mu">Swap players or add bots</div>
            </div>
            <button onClick={onSeats}>Seats</button>
          </div>
          <div className="olist">
            <div>
              <b>Rules and timing</b>
              <div className="mu">Editable during the break</div>
            </div>
            <button onClick={() => goPage('rules')}>Open</button>
          </div>
          <div className="olist">
            <div>
              <b>Review what was played</b>
              <div className="mu">
                {log.length} question{log.length === 1 ? '' : 's'}
              </div>
            </div>
            <button onClick={() => goPage('log')}>Question log</button>
          </div>
        </div>
      </div>
    </div>
  )
}
