// Moderator tools: build teams made entirely of computer players, which any team (or chosen ones) can play.
import { useEffect, useState } from 'react'
import { askScrim, teamApi } from './account'
import { confirmBox, toast } from './dialog'
import { SUBS } from './teamstats'
import { subName } from './types'

interface AiP {
  name: string
  level: number
  main: string[]
}
interface AiT {
  id?: number
  name: string
  players: AiP[]
  buzz: 'patient' | 'balanced' | 'aggressive'
  chat: 'off' | 'quiet' | 'chatty'
  to: 'all' | number[]
  status: 'draft' | 'published'
}
const NAMES = ['Ada', 'Boyle', 'Curie', 'Darwin', 'Euler'],
  SEATS = ['Captain', 'Seat 1', 'Seat 2', 'Seat 3', 'Alternate']
const PLAYS = { patient: 'Careful, waits for clues', balanced: 'Balanced', aggressive: 'Early buzzer, more negs' }
const clamp = (v: number) => Math.round(Math.min(10, Math.max(1, v)) * 2) / 2
const level = (t: AiT) => t.players.slice(0, 4).reduce((a, p) => a + p.level, 0) / 4
/** Five players around an average level, with different strengths that cover every subject. */
export function draftTeam(avg: number): AiP[] {
  const subs = [...SUBS].sort(() => Math.random() - 0.5),
    off = [0.5, 0, 0, -0.5, -0.5]
  return NAMES.map((name, i) => ({
    name,
    level: clamp(avg + off[i]),
    main: i < 3 ? [subs[i * 2], subs[i * 2 + 1]] : [subs[(i * 2 + Math.floor(Math.random() * 2)) % 6]],
  }))
}
const blank = (): AiT => ({
  name: '',
  players: draftTeam(5),
  buzz: 'balanced',
  chat: 'quiet',
  to: 'all',
  status: 'draft',
})

export function ModAiTeams({ openRoom }: { openRoom: (code: string) => void }) {
  const [list, setList] = useState<AiT[] | null>(null),
    [squads, setSquads] = useState<{ id: number; name: string }[]>([]),
    [t, setT] = useState<AiT | null>(null),
    [avg, setAvg] = useState('6.5'),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false)
  const load = () =>
    teamApi<{ list: AiT[]; teams: { id: number; name: string }[] }>('mod/ai/list')
      .then(j => {
        setList(j.list)
        setSquads(j.teams)
        setErr('')
      })
      .catch(e => setErr(e.message))
  useEffect(() => {
    void load()
  }, [])
  const set = (p: Partial<AiT>) => setT(x => x && { ...x, ...p })
  const player = (i: number, p: Partial<AiP>) =>
    setT(x => x && { ...x, players: x.players.map((y, j) => (j === i ? { ...y, ...p } : y)) })
  const save = async (status: 'draft' | 'published' = t!.status): Promise<number> => {
    setBusy(true)
    setErr('')
    try {
      const j = await teamApi<{ id: number }>('mod/ai/save', { team: { ...t, status } })
      set({ id: j.id, status })
      await load()
      setBusy(false)
      return j.id
    } catch (e: any) {
      setErr(e.message)
      setBusy(false)
      return 0
    }
  }
  const test = async () => {
    const id = await save()
    if (!id) return
    const room = 'TST' + Math.random().toString(36).slice(2, 6).toUpperCase()
    askScrim(room, { id, four: [], test: true })
    openRoom(room)
  }
  const seg = <T extends string>(label: string, v: T, opts: [T, string][], f: (v: T) => void) => (
    <div>
      <div className="mu">{label}</div>
      <div className="tm-seg" role="group" aria-label={label}>
        {opts.map(([k, n]) => (
          <button key={k} className={v === k ? 'p' : ''} aria-pressed={v === k} onClick={() => f(k)}>
            {n}
          </button>
        ))}
      </div>
    </div>
  )
  return (
    <div className="mpage teams">
      <div className="tm-head">
        <div>
          <h2 style={{ margin: 0 }}>AI teams</h2>
          <div className="mu">Computer opponents for any team to play.</div>
        </div>
        <button className="p" onClick={() => setT(blank())}>
          New AI team
        </button>
      </div>
      {err && (
        <div className="card no" role="alert">
          {err}
        </div>
      )}
      <div className="tm-two">
        <div className="tm-col">
          <section className="card tm-card">
            <h3>All AI teams</h3>
            {!list ? (
              <div className="mu">Loading…</div>
            ) : !list.length ? (
              <p className="mu">None yet.</p>
            ) : (
              <div className="oscroll">
                <table className="otable tm-table">
                  <thead>
                    <tr>
                      <th>Team</th>
                      <th>Level</th>
                      <th>Plays like</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map(x => (
                      <tr key={x.id} className={t?.id === x.id ? 'tm-sel' : ''}>
                        <td>
                          <button className="link" onClick={() => setT(structuredClone(x))}>
                            {x.name}
                          </button>
                        </td>
                        <td className="num">{level(x).toFixed(1)}</td>
                        <td>{PLAYS[x.buzz]}</td>
                        <td>{x.status === 'published' ? 'Published' : 'Draft'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="card tm-card">
            <h3>Fill it for me</h3>
            <p>
              Pick an average level and the app drafts five players with different strengths. You can change anything
              before publishing.
            </p>
            <label className="mu">Average level (1–10)</label>
            <div className="row">
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                value={avg}
                onChange={e => setAvg(e.target.value)}
                aria-label="Average level"
              />
              <button
                onClick={() => {
                  const players = draftTeam(clamp(+avg || 5))
                  setT(x => (x ? { ...x, players } : { ...blank(), players }))
                }}
              >
                Draft team
              </button>
            </div>
          </section>
        </div>
        {t ? (
          <section className="card tm-card">
            <h3>{t.id ? `Edit: ${t.name}` : 'New AI team'}</h3>
            <label className="mu">
              Team name <input value={t.name} maxLength={30} onChange={e => set({ name: e.target.value })} />
            </label>
            {t.players.map((p, i) => (
              <fieldset key={i} className="ai-p">
                <legend className="mu">{SEATS[i]}</legend>
                <input
                  aria-label={`${SEATS[i]} name`}
                  value={p.name}
                  maxLength={16}
                  onChange={e => player(i, { name: e.target.value })}
                />
                <input
                  aria-label={`${SEATS[i]} level`}
                  type="number"
                  min={1}
                  max={10}
                  step={0.5}
                  value={p.level}
                  onChange={e => player(i, { level: +e.target.value })}
                />
                {[0, 1].map(k => (
                  <select
                    key={k}
                    aria-label={`${SEATS[i]} best subject ${k + 1}`}
                    value={p.main[k] || ''}
                    onChange={e => {
                      const m = [...p.main]
                      m[k] = e.target.value
                      player(i, { main: [...new Set(m.filter(Boolean))] })
                    }}
                  >
                    <option value="">{k ? 'No second' : 'No best subject'}</option>
                    {SUBS.map(s => (
                      <option key={s} value={s}>
                        {subName(s)}
                      </option>
                    ))}
                  </select>
                ))}
              </fieldset>
            ))}
            {seg(
              'Buzzing',
              t.buzz,
              [
                ['patient', 'Patient'],
                ['balanced', 'Balanced'],
                ['aggressive', 'Aggressive'],
              ],
              v => set({ buzz: v })
            )}
            {seg(
              'Chat during matches',
              t.chat,
              [
                ['off', 'Off'],
                ['quiet', 'Quiet'],
                ['chatty', 'Chatty'],
              ],
              v => set({ chat: v })
            )}
            {seg(
              'Who can play it',
              t.to === 'all' ? 'all' : 'some',
              [
                ['all', 'All teams'],
                ['some', 'Chosen teams'],
              ],
              v => set({ to: v === 'all' ? 'all' : [] })
            )}
            {t.to !== 'all' && (
              <div className="row tm-wrap">
                {!squads.length && <span className="mu">No teams have been made yet.</span>}
                {squads.map(s => {
                  const on = (t.to as number[]).includes(s.id)
                  return (
                    <label key={s.id} className="tm-inline">
                      <input
                        type="checkbox"
                        style={{ width: 'auto' }}
                        checked={on}
                        onChange={() =>
                          set({ to: on ? (t.to as number[]).filter(i => i !== s.id) : [...(t.to as number[]), s.id] })
                        }
                      />{' '}
                      {s.name}
                    </label>
                  )
                })}
              </div>
            )}
            <div className="row tm-wrap">
              <button
                className="p"
                disabled={busy || !t.name.trim()}
                onClick={async () => {
                  if (await save('published')) toast('Published.')
                }}
              >
                Publish
              </button>
              <button
                disabled={busy || !t.name.trim()}
                onClick={async () => {
                  if (await save('draft')) toast('Saved as a draft.')
                }}
              >
                Save draft
              </button>
              <button disabled={busy || !t.name.trim()} onClick={() => void test()}>
                Test match
              </button>
              {t.id && (
                <button
                  style={{ color: 'var(--bad)' }}
                  onClick={async () => {
                    if (
                      await confirmBox(`Delete ${t.name}?`, 'Teams keep the matches they already played against it.')
                    ) {
                      await teamApi('mod/ai/delete', { id: t.id })
                      setT(null)
                      void load()
                    }
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </section>
        ) : (
          <section className="card tm-card">
            <p className="mu">Pick a team to edit, or make a new one.</p>
          </section>
        )}
      </div>
      <ChatReports />
    </div>
  )
}
function ChatReports() {
  const [list, setList] = useState<{ id: number; by: string; who: string; text: string; team: string; ts: number }[]>(
    []
  )
  const load = () =>
    teamApi<any>('mod/reports')
      .then(j => setList(j.list))
      .catch(() => {})
  useEffect(() => {
    void load()
  }, [])
  if (!list.length) return null
  return (
    <section className="card tm-card">
      <h3>Reported chat messages</h3>
      {list.map(r => (
        <div key={r.id} className="olist">
          <span>
            <b>{r.team}</b> · @{r.who}: “{r.text}” <span className="mu">reported by @{r.by}</span>
          </span>
          <span className="row tm-wrap">
            <button
              onClick={async () => {
                await teamApi('mod/reports/resolve', { id: r.id, remove: true })
                void load()
              }}
            >
              Delete message
            </button>
            <button
              onClick={async () => {
                await teamApi('mod/reports/resolve', { id: r.id })
                void load()
              }}
            >
              Dismiss
            </button>
          </span>
        </div>
      ))}
    </section>
  )
}
