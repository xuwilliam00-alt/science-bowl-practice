import { unrate } from './engine'
import { useEffect, useState } from 'react'
import { API, GLOBAL_OPEN, aiQueue, aiSub, aiGet, store, type QueueRow } from './platform'
import { QuestionEditor } from './qedit'
import { qkey, qMeta, stemOnly } from './read'
import type { Question } from './types'
import { ModBadge } from './badge'
import {
  testDrive,
  createGuestCode,
  deleteAccount,
  deleteGuestCode,
  extendGuestCode,
  deleteReport,
  upholdReport,
  getAccessFor,
  grantMod,
  listAccess,
  listAccounts,
  listGuestCodes,
  listHidden,
  approveQuestion,
  listMods,
  addRepLog,
  getDriveLink,
  listRepLog,
  listReports,
  setDriveLink,
  type RepLog,
  resetPlayer,
  revokeGuestCode,
  setAccessFor,
  setAccountOff,
  resetPassword,
  type AcctRow,
  type GuestCode,
} from './account'
import { confirmBox, toast, tell } from './dialog'
import { Tex } from './tex'
import { afNotes, applyRecovered, autoFixOn, reportId, reviewAllReports, setAutoFixOn, tryRecover } from './autofix'
import { ALL_SUBJECTS, subName, type Profile } from './types'

/** Reports from every player (stored on the server) plus any made in this browser before the server was reachable: queue, question and log side by side. */
export function ModReports({
  mutate,
  onCount,
}: {
  mutate: (f: (P: Profile) => void) => void
  onCount?: (n: number) => void
}) {
  const [srv, setSrv] = useState<any[]>([]),
    [err, setErr] = useState(''),
    [, tick] = useState(0),
    [editing, setEditing] = useState<string | null>(null),
    [edited, setEdited] = useState<Record<string, boolean>>({}),
    [afOn, setAfOn] = useState(autoFixOn()),
    [revBusy, setRevBusy] = useState(''),
    [link, setLink] = useState(''),
    [savedLink, setSavedLink] = useState(''),
    [rb, setRb] = useState<Record<string, boolean>>({})
  const [sel, setSel] = useState(''),
    [view, setView] = useState<'open' | 'done'>('open'),
    [log, setLog] = useState<RepLog[]>([]),
    [logV, setLogV] = useState(0)
  const local: any[] = (() => {
    try {
      return JSON.parse(localStorage.getItem('bl-question-reports') || '[]')
    } catch {
      return []
    }
  })()
  const loadLog = () => {
    setLogV(v => v + 1)
    if (API)
      listRepLog()
        .then(setLog)
        .catch(() => {})
  }
  const load = () => {
    loadLog()
    if (!API) return setErr('The server is not connected, so only reports made in this browser can be shown.')
    listReports()
      .then(r => {
        setSrv(r)
        setErr('')
      })
      .catch(e => setErr(e?.message || 'Could not load reports from the server.'))
  }
  useEffect(load, [])
  useEffect(() => {
    getDriveLink()
      .then(l => {
        setLink(l)
        setSavedLink(l)
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    onCount?.(srv.length + local.length)
  }, [srv.length, local.length])
  const note_ = (kind: string, i: string, text: string) => {
    addRepLog(kind, i, text)
    setTimeout(loadLog, 600)
  }
  const saveLink = async () => {
    try {
      await setDriveLink(link.trim())
      setSavedLink(link.trim())
      toast(link.trim() ? 'Source folder saved: the AI will use it for every report.' : 'Source folder removed.')
    } catch (e: any) {
      toast(e?.message || 'Could not save the link.', false)
    }
  }
  /** The reported question as it is in the bank now (found by its key, or by its text). */
  const find = (r: any): Question | undefined => {
    const bank = store.all()
    return (
      (r.key && bank.find(q => qkey(q) === r.key)) ||
      bank.find(q => q.tu === r.question) ||
      bank.find(q => qkey({ sub: r.sub, tu: r.question }) === qkey(q))
    )
  }
  const reviewAll = async () => {
    setRevBusy('Starting…')
    try {
      const [f, l] = await reviewAllReports((d, t) => setRevBusy(`Reviewing ${d}/${t}…`))
      toast(`AI review done: ${f} fixed now, ${l} still need a human (reasons are shown on each report).`)
    } catch (e: any) {
      toast(e?.message || 'The AI review failed.', false)
    }
    setRevBusy('')
    loadLog()
    tick(n => n + 1)
  }
  const recover = async (i: string, q: Question, r: any) => {
    setRb(b => ({ ...b, [i]: true }))
    try {
      const n = await tryRecover(q, String(r.note || ''), i)
      if (n) {
        const d = afNotes()
        d[i] = n
        localStorage.setItem('bl-autofix-notes', JSON.stringify(d))
        toast(n.fixed ? 'Recovered and applied from the source PDF.' : n.why, n.fixed)
      } else toast('Paste the Google Drive source link at the top first.', false)
    } catch (e: any) {
      toast(e?.message || 'Could not read the source.', false)
    }
    setRb(b => ({ ...b, [i]: false }))
    loadLog()
    tick(n => n + 1)
  }
  const dropLocal = (n: number) => {
    const a = [...local]
    a.splice(n, 1)
    localStorage.setItem('bl-question-reports', JSON.stringify(a))
    tick(x => x + 1)
  }
  const items = [
    ...srv.map(r => ({
      r,
      i: reportId(r, 0, true),
      who: '@' + (r.by || 'guest'),
      del: async () => {
        await deleteReport(r.id).catch(() => {})
        load()
      },
      uphold: async () => {
        await upholdReport(r.id)
        load()
      },
    })),
    ...local.map((r, n) => ({
      r,
      i: reportId(r, n, false),
      who: 'this browser',
      del: () => dropLocal(n),
      uphold: async () => {
        if (r.hids?.length)
          mutate(P => {
            unrate(P, r.sub, r.hids)
          })
        dropLocal(n)
      },
    })),
  ]
  const approve = async (i: string, q: Question) => {
    await approveQuestion(qkey(q))
    note_('approved', i, 'Approved and shown again')
    store.setHidden(await listHidden())
    tick(n => n + 1)
  }
  const cur = items.find(x => x.i === sel) || items[0]
  const done = log.filter(l => ['upheld', 'rejected', 'dismissed'].includes(l.kind))
  const detail = () => {
    if (!cur)
      return (
        <section className="mc">
          <div className="mu">
            {view === 'open' ? 'No reports are waiting.' : 'Pick the Open tab to work on a report.'}
          </div>
        </section>
      )
    const { r, i, who, del, uphold } = cur,
      q = find(r),
      note = afNotes()[i],
      text = String(r.note || 'Player report')
    return (
      <section className="mc">
        <h3>
          {subName(r.sub || '')} · {r.source || 'unknown packet'}
        </h3>
        <div className="mchips">
          <span className="mchip">
            DIFFICULTY {(q ? q.d : r.difficulty) != null ? Number(q ? q.d : r.difficulty).toFixed(3) : '—'}
          </span>
          {q && store.isHidden(q) && <span className="mchip bad">HIDDEN FROM PLAYERS</span>}
          {edited[i] && <span className="mchip ok">EDITED</span>}
        </div>
        <div className="mqtext">
          <Tex s={q ? stemOnly(q.tu, q.choices) : r.question || ''} />
          {q?.choices &&
            Object.entries(q.choices).map(([k, v]) => (
              <div key={k}>
                {k}) <Tex s={v as string} />
              </div>
            ))}
        </div>
        <div>
          <b>Current answer:</b>{' '}
          <Tex s={q ? (q.choices ? `${q.ans}) ${q.choices[q.ans] ?? ''}` : q.ans) : String(r.answer ?? '')} />
        </div>
        <div className="mbox warn">
          <b>Report:</b> {text}{' '}
          <span className="mu">
            ({who}, {new Date(r.at || r.ts || 0).toLocaleString()})
          </span>
        </div>
        {note && (
          <div className="mbox">
            <b>AI review:</b> {note.fixed ? 'fixed. ' : 'not fixed. '}
            {note.why}
          </div>
        )}
        {q ? (
          <div className="mbtns">
            <button onClick={() => setEditing(editing === i ? null : i)}>
              {editing === i ? 'Close editor' : '✏️ Edit question'}
            </button>
            <button
              disabled={!!rb[i] || !savedLink}
              title={
                savedLink ? 'Find this question in the source folder and apply it' : 'Set the source folder link first'
              }
              onClick={() => recover(i, q, r)}
            >
              {rb[i] ? 'Searching the source…' : 'Recover from source'}
            </button>
            {store.isHidden(q) && (
              <button
                onClick={() =>
                  approve(i, q)
                    .then(() => toast('Approved: players can be served this question again.'))
                    .catch(e => toast(e?.message || 'Could not approve.', false))
                }
              >
                Approve and show again
              </button>
            )}
          </div>
        ) : (
          <div className="mu">This question is no longer in the bank, so it can’t be edited here.</div>
        )}
        {editing === i && q && (
          <QuestionEditor
            q={q}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEdited(e => ({ ...e, [i]: true }))
              note_('edited', i, 'Edited by hand')
              tick(n => n + 1)
            }}
          />
        )}
        <div className="mdecide">
          <span className="mlbl">Decision</span>
          <div className="mbtns">
            <button
              className="p"
              title="The report is right: the reporter’s rating change from this question is taken back"
              onClick={async () => {
                try {
                  const fixed = !!q && (edited[i] || !!note?.fixed)
                  await uphold()
                  note_('upheld', i, 'Upheld: ' + text.slice(0, 120))
                  if (fixed && q && store.isHidden(q)) await approve(i, q).catch(() => {})
                  toast('Upheld. The reporter’s rating is corrected.')
                } catch (e: any) {
                  toast(e?.message || 'Could not uphold.', false)
                }
              }}
            >
              Uphold · reverse the loss
            </button>
            <button
              title="The question was fine: no rating changes"
              onClick={() => {
                note_('rejected', i, 'Rejected: ' + text.slice(0, 120))
                del()
              }}
            >
              Reject · rating stands
            </button>
            <button
              title="Remove it from the queue without a ruling"
              onClick={() => {
                note_('dismissed', i, 'Dismissed: ' + text.slice(0, 120))
                del()
              }}
            >
              Dismiss
            </button>
          </div>
          <div className="mu msmall">
            Upholding a question you have edited, or the AI has fixed, also shows it to players again.
          </div>
        </div>
      </section>
    )
  }
  return (
    <div className="mpage">
      <section className="mc mbar">
        <input
          placeholder="Source folder: Google Drive link to the original question sets (shared with anyone with the link)"
          value={link}
          onChange={e => setLink(e.target.value)}
        />
        <button
          className={link.trim() !== savedLink ? 'p' : ''}
          disabled={link.trim() === savedLink}
          onClick={saveLink}
        >
          Save source
        </button>
        <label title="When on, the AI checks new reports in the background on this device and fixes formatting or the answer key (it never rewrites the wording).">
          <input
            type="checkbox"
            checked={afOn}
            onChange={e => {
              setAutoFixOn(e.target.checked)
              setAfOn(e.target.checked)
            }}
          />{' '}
          AI checks new reports automatically
        </label>
        <button disabled={!!revBusy} onClick={reviewAll}>
          {revBusy || 'AI review all'}
        </button>
        <button onClick={load}>Refresh</button>
      </section>
      {err && (
        <div className="mu" style={{ color: 'var(--bad)' }}>
          {err}
        </div>
      )}
      <div className="mcols reports">
        <section className="mc">
          <h3>Waiting · {items.length}</h3>
          <div className="seg2">
            <button className={view === 'open' ? 'on' : ''} onClick={() => setView('open')}>
              Open {items.length}
            </button>
            <button className={view === 'done' ? 'on' : ''} onClick={() => setView('done')}>
              Resolved
            </button>
          </div>
          <div className="mqueue">
            {view === 'open'
              ? items.map(x => {
                  const q = find(x.r)
                  return (
                    <button
                      key={x.i}
                      className={'mqitem' + (cur?.i === x.i ? ' on' : '')}
                      onClick={() => {
                        setSel(x.i)
                        setEditing(null)
                      }}
                    >
                      <b>
                        {subName(x.r.sub || '')} · {String(x.r.note || 'player report').slice(0, 40)}
                      </b>
                      <span className="mu">
                        {x.who} · {ago(x.r.at || x.r.ts || 0)}
                        {q && store.isHidden(q) ? ' · hidden from players' : ''}
                      </span>
                    </button>
                  )
                })
              : done.map(l => (
                  <div key={l.id} className="mrow">
                    <div>
                      <b>{l.text.slice(0, 60)}</b>
                      <span className="mu">
                        @{l.who} · {ago(l.ts)}
                      </span>
                    </div>
                  </div>
                ))}
            {view === 'done' && !done.length && <div className="mu">Nothing resolved yet.</div>}
          </div>
        </section>
        {detail()}
        <section className="mc">
          <h3>Report log</h3>
          <ModReportLog key={logV} />
        </section>
      </div>
    </div>
  )
}

/** Moderators reset a player's rating in one subject (and their confidence goes back to 0%; they place again). */
export function ModReset({ mutate }: { mutate: (f: (P: Profile) => void) => void }) {
  const [u, setU] = useState(''),
    [sub, setSub] = useState('math'),
    [busy, setBusy] = useState(false)
  const go = async () => {
    const name = u.trim().toLowerCase().replace(/^@/, '')
    if (!name) return void toast('Enter the player’s username.', false)
    if (
      !(await confirmBox(
        `Reset @${name}'s ${subName(sub)} rating?`,
        'Their rating goes back to 5.000, the questions counted toward it are cleared, confidence returns to 0% and they will need to take the placement test again. This cannot be undone.',
        'Reset'
      ))
    )
      return
    setBusy(true)
    try {
      await resetPlayer(name, sub)
      toast(`@${name}'s ${subName(sub)} rating was reset.`)
    } catch (e: any) {
      toast(e?.message || 'Could not reset.', false)
    }
    setBusy(false)
  }
  const mine = async () => {
    if (
      !(await confirmBox(
        `Reset your own ${subName(sub)} rating?`,
        'Rating back to 5.000, confidence 0%, placement needed again.',
        'Reset'
      ))
    )
      return
    mutate(P => {
      P.r[sub] = 5
      P.n[sub] = 0
      ;(P.rs ||= {})[sub] = Date.now()
      if (P.hist) delete P.hist[sub]
      P.diag[sub] = false
      P.confidence ||= {}
      P.confidence[sub] = 0
    })
    toast('Your own ' + subName(sub) + ' rating was reset.')
  }
  return (
    <div>
      <div className="row">
        <input placeholder="Player username" value={u} onChange={e => setU(e.target.value)} style={{ flex: 2 }} />
        <select value={sub} onChange={e => setSub(e.target.value)}>
          {ALL_SUBJECTS.map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="p" disabled={busy || !API} onClick={go}>
          Reset that player
        </button>
        <button onClick={mine}>Reset my own (this browser)</button>
      </div>
      {!API && <div className="mu">Resetting another player needs the Cloudflare server.</div>}
    </div>
  )
}

/** Moderators switch subjects on or restrict them for individual accounts. */
export function ModAccess() {
  type St = 'default' | 'on' | 'off'
  const [u, setU] = useState(''),
    [st, setSt] = useState<Record<string, St>>({}),
    [loaded, setLoaded] = useState(''),
    [busy, setBusy] = useState(false),
    [list, setList] = useState<{ name: string; on: string[]; off: string[] }[]>([])
  const refresh = () => {
    if (API)
      listAccess()
        .then(setList)
        .catch(() => {})
  }
  useEffect(refresh, [])
  const name = () => u.trim().toLowerCase().replace(/^@/, '')
  const fromLists = (on: string[], off: string[]) =>
    Object.fromEntries(
      ALL_SUBJECTS.map(([k]) => [k, (off.includes(k) ? 'off' : on.includes(k) ? 'on' : 'default') as St])
    )
  const load = async (n = name()) => {
    if (!n) return void toast('Enter the player’s username.', false)
    try {
      const a = await getAccessFor(n)
      setU(n)
      setSt(fromLists(a.on || [], a.off || []))
      setLoaded(n)
    } catch (e: any) {
      toast(e?.message || 'Could not load.', false)
    }
  }
  const save = async () => {
    const n = loaded
    if (!n) return
    const on = ALL_SUBJECTS.map(x => x[0]).filter(k => st[k] === 'on'),
      off = ALL_SUBJECTS.map(x => x[0]).filter(k => st[k] === 'off')
    setBusy(true)
    try {
      await setAccessFor(n, on, off)
      toast(`Saved for @${n}. They get it the next time they sign in or reload.`)
      refresh()
    } catch (e: any) {
      toast(e?.message || 'Could not save.', false)
    }
    setBusy(false)
  }
  const btn = (k: string, v: St, label: string) => (
    <button
      key={v}
      className={st[k] === v ? 'on' : ''}
      aria-pressed={st[k] === v}
      onClick={() => setSt({ ...st, [k]: v })}
    >
      {label}
    </button>
  )
  return (
    <div>
      <div className="row">
        <input
          placeholder="Player username"
          value={u}
          onChange={e => {
            setU(e.target.value)
            setLoaded('')
          }}
          style={{ flex: 2 }}
        />
        <button disabled={!API} onClick={() => load()}>
          Load
        </button>
      </div>
      {!API && <div className="mu">Per-account access needs the Cloudflare server.</div>}
      {loaded && (
        <div style={{ marginTop: 8 }}>
          <div className="mu">
            Subjects for <b>@{loaded}</b>. Site-wide,{' '}
            {GLOBAL_OPEN.length === ALL_SUBJECTS.length
              ? 'every subject is open.'
              : GLOBAL_OPEN.map(s => subName(s)).join(', ') + ' are open and the rest are closed.'}
          </div>
          {ALL_SUBJECTS.map(([k, n]) => (
            <div className="mrow" key={k}>
              <b>{n}</b>
              <div className="seg2" title={`Default is ${GLOBAL_OPEN.includes(k) ? 'open' : 'closed'}`}>
                {btn(k, 'default', 'Default')}
                {btn(k, 'on', 'Turn on')}
                {btn(k, 'off', 'Restrict')}
              </div>
            </div>
          ))}
          <div className="row" style={{ marginTop: 8 }}>
            <button className="p" disabled={busy} onClick={save}>
              Save for @{loaded}
            </button>
          </div>
        </div>
      )}
      {list.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div className="mu" style={{ fontWeight: 600 }}>
            Accounts with custom access
          </div>
          {list.map(r => (
            <div className="row" key={r.name} style={{ alignItems: 'center', margin: '4px 0' }}>
              <span style={{ flex: 1 }}>
                <b>@{r.name}</b>{' '}
                <span className="mu">
                  {r.on.length ? 'on: ' + r.on.map(subName).join(', ') : ''}
                  {r.on.length && r.off.length ? ' · ' : ''}
                  {r.off.length ? 'restricted: ' + r.off.map(subName).join(', ') : ''}
                </span>
              </span>
              <button
                onClick={() => {
                  setU(r.name)
                  setSt(fromLists(r.on, r.off))
                  setLoaded(r.name)
                }}
              >
                Edit
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Moderators promote or remove other moderator accounts (they get the emerald badge and the moderator tools). */
export function ModAccounts() {
  const [list, setList] = useState<{ name: string; owner: boolean }[]>([]),
    [u, setU] = useState(''),
    [busy, setBusy] = useState(false)
  const refresh = () => {
    if (API)
      listMods()
        .then(setList)
        .catch(() => {})
  }
  useEffect(refresh, [])
  const name = () => u.trim().toLowerCase().replace(/^@/, '')
  const set = async (n: string, on: boolean) => {
    if (!n) return void toast('Enter a username.', false)
    if (
      !on &&
      !(await confirmBox(
        `Remove @${n} as a moderator?`,
        'They keep their account but lose the emerald badge and the moderator tools.',
        'Remove'
      ))
    )
      return
    setBusy(true)
    try {
      await grantMod(n, on)
      toast(on ? `@${n} is now a moderator.` : `@${n} is no longer a moderator.`)
      if (on) setU('')
      refresh()
    } catch (e: any) {
      toast(e?.message || 'Could not change that.', false)
    }
    setBusy(false)
  }
  return (
    <div>
      <div className="mu">
        Moderator accounts get an emerald <span className="gold">★</span> next to their name and can use everything a
        normal account can, plus these tools. The server checks this on every moderator action.
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <input
          placeholder="Username to make a moderator"
          autoCapitalize="none"
          value={u}
          onChange={e => setU(e.target.value)}
          style={{ flex: 2 }}
        />
        <button className="p" disabled={busy || !API} onClick={() => set(name(), true)}>
          Make moderator
        </button>
      </div>
      {!API && <div className="mu">Moderator accounts need the Cloudflare server.</div>}
      {list.map(r => (
        <div className="row" key={r.name} style={{ alignItems: 'center', margin: '4px 0' }}>
          <span style={{ flex: 1 }}>
            <b>@{r.name}</b>
            <ModBadge name={r.name} />
            {r.owner ? <span className="mu"> · set in the server settings</span> : ''}
          </span>
          {!r.owner && (
            <button disabled={busy} onClick={() => set(r.name, false)}>
              Remove
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

const ago = (t: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - t) / 1000))
  return !t
    ? 'never'
    : s < 90
      ? 'just now'
      : s < 5400
        ? Math.round(s / 60) + ' min ago'
        : s < 129600
          ? Math.round(s / 3600) + ' h ago'
          : Math.round(s / 86400) + ' days ago'
}
/** Moderators see every account on the server, and can deactivate (sign out and block), reactivate, or delete them. */
export function ModUsers() {
  const [rows, setRows] = useState<AcctRow[] | null>(null),
    [q, setQ] = useState(''),
    [busy, setBusy] = useState(''),
    [filter, setFilter] = useState<'all' | 'online' | 'off'>('all'),
    [err, setErr] = useState('')
  const load = () => {
    if (!API) return
    listAccounts()
      .then(r => {
        setRows(r)
        setErr('')
      })
      .catch((e: any) => setErr(e?.message || 'Could not load accounts.'))
  }
  useEffect(() => {
    load()
    const t = setInterval(load, 20000)
    return () => clearInterval(t)
  }, [])
  const off = async (r: AcctRow) => {
    if (
      !r.off &&
      !(await confirmBox(
        `Deactivate @${r.name}?`,
        'They are signed out everywhere and cannot sign in until you reactivate the account. Their ratings and friends are kept.',
        'Deactivate'
      ))
    )
      return
    setBusy(r.name)
    try {
      await setAccountOff(r.name, !r.off)
      toast(r.off ? `@${r.name} was reactivated.` : `@${r.name} was deactivated.`)
      load()
    } catch (e: any) {
      toast(e?.message || 'Could not change the account.', false)
    }
    setBusy('')
  }
  const reset = async (r: AcctRow) => {
    if (
      !(await confirmBox(
        `Reset the password for @${r.name}?`,
        'They are signed out everywhere. You get a temporary password to give them; they can then change it in Settings.',
        'Reset password'
      ))
    )
      return
    setBusy(r.name)
    try {
      const pw = await resetPassword(r.name)
      await tell(
        `Temporary password for @${r.name}`,
        `${pw}\n\nShown only once. Make sure you are giving it to the right person.`
      )
      load()
    } catch (e: any) {
      toast(e?.message || 'Could not reset the password.', false)
    }
    setBusy('')
  }
  const del = async (r: AcctRow) => {
    if (
      !(await confirmBox(
        `Delete @${r.name} permanently?`,
        'The account, its saved ratings, friends and invites are removed and cannot be recovered. The username becomes free again.',
        'Delete forever'
      ))
    )
      return
    setBusy(r.name)
    try {
      await deleteAccount(r.name)
      toast(`@${r.name} was deleted.`)
      load()
    } catch (e: any) {
      toast(e?.message || 'Could not delete the account.', false)
    }
    setBusy('')
  }
  if (!API) return <div className="mu">Accounts need the Cloudflare server.</div>
  const list = (rows || []).filter(
    r =>
      (!q.trim() || r.name.includes(q.trim().toLowerCase().replace(/^@/, ''))) &&
      (filter === 'all' || (filter === 'online' ? r.online : r.off))
  )
  const online = (rows || []).filter(r => r.online).length,
    offN = (rows || []).filter(r => r.off).length
  return (
    <div>
      <div className="row" style={{ marginBottom: 8 }}>
        <input placeholder="Search usernames" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 2 }} />
        <div className="seg2">
          {(
            [
              ['all', 'All'],
              ['online', 'Active now'],
              ['off', 'Deactivated'],
            ] as const
          ).map(([v, t]) => (
            <button key={v} className={filter === v ? 'on' : ''} onClick={() => setFilter(v)}>
              {t}
            </button>
          ))}
        </div>
        <button onClick={load}>Refresh</button>
      </div>
      <div className="mu" style={{ marginBottom: 6 }}>
        {rows
          ? `${rows.length.toLocaleString()} accounts · ${online} active in the last 2 minutes · ${offN} deactivated`
          : 'Loading…'}
      </div>
      {err && <div className="card no">{err}</div>}
      <div className="scroll" style={{ maxHeight: 460 }}>
        {list.map(r => (
          <div key={r.name} className="row" style={{ margin: '6px 0', alignItems: 'center' }}>
            <div style={{ flex: 3, minWidth: 160 }}>
              <span
                style={{ color: r.online ? 'var(--ok)' : 'var(--mu)' }}
                title={r.online ? 'Active now' : 'Not active'}
              >
                ●
              </span>{' '}
              <b>@{r.name}</b>
              <ModBadge name={r.name} />
              {r.off && (
                <span className="pill" style={{ marginLeft: 6 }}>
                  deactivated
                </span>
              )}
              <div className="mu" style={{ fontSize: 12.5 }}>
                joined {ago(r.created)} · last seen {r.online ? 'now' : ago(r.seen)} · {r.rated} rated subject
                {r.rated === 1 ? '' : 's'}
                {r.avg != null ? ` (avg ${r.avg.toFixed(3)})` : ''} · {r.sessions} session{r.sessions === 1 ? '' : 's'}
              </div>
            </div>
            <button
              disabled={busy === r.name || r.owner}
              title={r.owner ? 'Set in the server settings' : ''}
              onClick={() => off(r)}
            >
              {r.off ? 'Reactivate' : 'Deactivate'}
            </button>
            <button disabled={busy === r.name} onClick={() => reset(r)}>
              Reset password
            </button>
            <button className="no" disabled={busy === r.name || r.owner} onClick={() => del(r)}>
              Delete
            </button>
          </div>
        ))}
        {rows && !list.length && <div className="mu">No accounts match.</div>}
      </div>
      <div className="mu" style={{ marginTop: 8 }}>
        Accounts set in <code>MOD_USERS</code> can’t be deactivated or deleted, and you can’t act on your own account
        here.
      </div>
    </div>
  )
}

const left = (ms: number) => {
  const m = Math.max(1, Math.ceil(ms / 60000))
  return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`
}
const hoursText = (h: number) => {
  const t = Math.round(h * 60),
    a = Math.floor(t / 60),
    m = t % 60
  return [a ? `${a} hr${a === 1 ? '' : 's'}` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')
}
const randomCode = () => {
  const A = 'abcdefghjkmnpqrstuvwxyz23456789',
    v = crypto.getRandomValues(new Uint8Array(10))
  return Array.from(v, x => A[x % A.length]).join('')
}
/** Moderators make guest codes: a person types one at the access screen and gets the app for the hours and minutes the moderator chose (up to 24 hours). The clock starts when the code is made or when it is first used, whichever the moderator picks. */
export function ModGuestCodes() {
  const [rows, setRows] = useState<GuestCode[] | null>(null),
    [now, setNow] = useState(Date.now()),
    [code, setCode] = useState(''),
    [hours, setHours] = useState('24'),
    [mins, setMins] = useState('0'),
    [label, setLabel] = useState(''),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [startNow, setStartNow] = useState(false)
  const [ext, setExt] = useState<{ id: number; hr: string; mn: string } | null>(null)
  const extend = async () => {
    if (!ext) return
    const hr = Number(ext.hr || 0),
      mn = Number(ext.mn || 0),
      total = hr * 60 + mn
    if (!(
      Number.isInteger(hr) &&
      Number.isInteger(mn) &&
      hr >= 0 &&
      mn >= 0 &&
      mn <= 59 &&
      total >= 1 &&
      total <= 1440
    ))
      return void toast('Set whole hrs and min (0–59), from 1 min up to 24 hrs.', false)
    try {
      await extendGuestCode(ext.id, total)
      toast(`Added ${hoursText(total / 60)}.`)
      setExt(null)
      load()
    } catch (e: any) {
      toast(
        e?.message === 'Not found' ? 'Redeploy the Worker to extend codes.' : e?.message || 'Could not extend it.',
        false
      )
    }
  }
  const load = () => {
    if (!API) return
    listGuestCodes()
      .then(r => {
        setRows(r.codes)
        setNow(r.now)
        setErr('')
      })
      .catch((e: any) => setErr(e?.message || 'Could not load guest codes.'))
  }
  useEffect(() => {
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [])
  const copy = (c: string) => {
    try {
      navigator.clipboard.writeText(c).then(
        () => toast('Code copied.'),
        () => toast('Could not copy. Select the code and copy it.', false)
      )
    } catch {
      toast('Could not copy. Select the code and copy it.', false)
    }
  }
  const create = async () => {
    const hr = Number(hours || 0),
      mn = Number(mins || 0),
      total = hr * 60 + mn,
      h = total / 60
    if (code.trim().length < 8) return void toast('The guest code needs at least 8 characters.', false)
    if (!(
      Number.isInteger(hr) &&
      Number.isInteger(mn) &&
      hr >= 0 &&
      mn >= 0 &&
      mn <= 59 &&
      total >= 1 &&
      total <= 1440
    ))
      return void toast('Set whole hrs and min (0–59), from 1 min up to 24 hrs.', false)
    setBusy(true)
    try {
      const r = await createGuestCode(code.trim(), h, label.trim(), startNow)
      if (startNow && !r.started)
        toast('Code created, but it starts on first use: redeploy the Worker to start codes immediately.', false)
      else
        toast(
          startNow
            ? `Guest code created. Its ${hoursText(h)} started just now.`
            : `Guest code created. It opens the app for ${hoursText(h)} once someone first uses it.`
        )
      setCode('')
      setLabel('')
      load()
    } catch (e: any) {
      toast(e?.message || 'Could not create the code.', false)
    }
    setBusy(false)
  }
  const revoke = async (g: GuestCode) => {
    if (
      !(await confirmBox(
        `Revoke the guest code “${g.code}”?`,
        g.status === 'active'
          ? 'Anyone using it is locked out right away.'
          : 'It stops working and can no longer be used.',
        'Revoke'
      ))
    )
      return
    try {
      await revokeGuestCode(g.id)
      toast('Guest code revoked.')
      load()
    } catch (e: any) {
      toast(e?.message || 'Could not revoke it.', false)
    }
  }
  const remove = async (g: GuestCode) => {
    try {
      await deleteGuestCode(g.id)
      load()
    } catch (e: any) {
      toast(e?.message || 'Could not remove it.', false)
    }
  }
  if (!API) return <div className="mu">Guest codes need the Cloudflare server.</div>
  const status = (g: GuestCode) =>
    g.status === 'unused' ? (
      <span className="pill">not used yet</span>
    ) : g.status === 'active' ? (
      <span className="pill" style={{ color: 'var(--ok)' }}>
        active · {left(g.exp - now)} left
      </span>
    ) : g.status === 'revoked' ? (
      <span className="pill">revoked</span>
    ) : (
      <span className="pill">{g.first ? 'ended' : 'expired unused'}</span>
    )
  return (
    <div className="mcols guests">
      <section className="mc">
        <h3>New guest code</h3>
        <div className="mu">
          Gives access for up to 24 hours. They type it on the access screen. Anyone with the code shares the same time,
          so make one per person.
        </div>
        <span className="mlbl">Code (8+ characters)</span>
        <div className="row" style={{ alignItems: 'center' }}>
          <input
            placeholder="Guest code (8+ characters, no spaces)"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={40}
            value={code}
            onChange={e => setCode(e.target.value.replace(/\s/g, ''))}
            style={{ flex: 3, minWidth: 180 }}
          />
          <button type="button" onClick={() => setCode(randomCode())}>
            Random
          </button>
        </div>
        <span className="mlbl">Duration and note</span>
        <div className="row" style={{ alignItems: 'center' }}>
          <label className="mu" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Hrs{' '}
            <input
              type="number"
              min={0}
              max={24}
              step={1}
              value={hours}
              onChange={e => setHours(e.target.value)}
              style={{ width: 72 }}
              aria-label="Hours of access"
            />
          </label>
          <label className="mu" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Min{' '}
            <input
              type="number"
              min={0}
              max={59}
              step={1}
              value={mins}
              onChange={e => setMins(e.target.value)}
              style={{ width: 72 }}
              aria-label="Minutes of access"
            />
          </label>
          <input
            placeholder="Note, e.g. who it is for (optional)"
            maxLength={60}
            value={label}
            onChange={e => setLabel(e.target.value)}
            style={{ flex: 2, minWidth: 140 }}
          />
        </div>
        <span className="mlbl">Time starts</span>
        <div className="seg2" role="group" aria-label="When the time starts">
          {(
            [
              [false, 'When first used'],
              [true, 'Immediately'],
            ] as const
          ).map(([v, t]) => (
            <button
              type="button"
              key={t}
              className={startNow === v ? 'on' : ''}
              aria-pressed={startNow === v}
              onClick={() => setStartNow(v)}
            >
              {t}
            </button>
          ))}
        </div>
        <div>
          <button className="p" style={{ marginTop: 12 }} disabled={busy || code.trim().length < 8} onClick={create}>
            Create guest code
          </button>
        </div>
      </section>
      <section className="mc">
        <h3>Codes</h3>
        {err && (
          <div className="card no" style={{ marginTop: 8 }}>
            {err}
          </div>
        )}
        <div className="scroll" style={{ maxHeight: 520 }}>
          {(rows || []).map(g => (
            <div key={g.id} className="row mline">
              <div style={{ flex: 3, minWidth: 180 }}>
                <code style={{ fontSize: 14 }}>{g.code}</code> {status(g)}
                <div className="mu" style={{ fontSize: 12.5 }}>
                  {hoursText(g.hours)}
                  {g.label ? ` · ${g.label}` : ''} · made by @{g.by} {ago(g.created, now)}
                  {g.first
                    ? g.first === g.created
                      ? ' · started when made'
                      : ` · first used ${ago(g.first, now)}`
                    : ''}
                </div>
              </div>
              <button onClick={() => copy(g.code)}>Copy</button>
              {g.status !== 'revoked' && (
                <button
                  aria-expanded={ext?.id === g.id}
                  onClick={() => setExt(ext?.id === g.id ? null : { id: g.id, hr: '1', mn: '0' })}
                >
                  Extend
                </button>
              )}
              {g.status === 'unused' || g.status === 'active' ? (
                <button className="no" onClick={() => revoke(g)}>
                  Revoke
                </button>
              ) : (
                <button onClick={() => remove(g)}>Remove</button>
              )}
              {ext?.id === g.id && (
                <div className="row" style={{ flexBasis: '100%', margin: 0, alignItems: 'center' }}>
                  <label className="mu" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    Hrs{' '}
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={ext.hr}
                      onChange={e => setExt({ ...ext, hr: e.target.value })}
                      style={{ width: 72 }}
                    />
                  </label>
                  <label className="mu" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    Min{' '}
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={ext.mn}
                      onChange={e => setExt({ ...ext, mn: e.target.value })}
                      style={{ width: 72 }}
                    />
                  </label>
                  <button className="p" onClick={extend}>
                    Add time
                  </button>
                </div>
              )}
            </div>
          ))}
          {rows && !rows.length && <div className="mu">No guest codes yet.</div>}
        </div>
      </section>
    </div>
  )
}

/** The shared log of everything that happened to reports. */
export function ModReportLog() {
  const [rows, setRows] = useState<RepLog[]>([]),
    [err, setErr] = useState(''),
    [f, setF] = useState('')
  const load = () =>
    listRepLog()
      .then(r => {
        setRows(r)
        setErr('')
      })
      .catch(e => setErr(e?.message || 'Could not load the log.'))
  useEffect(() => {
    load()
  }, [])
  const kinds: Record<string, string> = {
    reported: '🚩 Reported',
    upheld: '✅ Upheld',
    rejected: '✖ Rejected',
    'ai-fixed': '🤖 AI fixed',
    'ai-no-fix': '🤖 AI did not fix',
    recovered: '📄 Recovered from source',
    'not-found': '📄 Not in source',
    'recover-error': '📄 Source error',
    dismissed: '🗑 Dismissed',
    edited: '✏️ Edited',
    approved: '✅ Approved',
    drive: '🔗 Source link',
  }
  const shown = rows.filter(r => !f || r.kind === f)
  return (
    <div>
      <div className="row" style={{ alignItems: 'center' }}>
        <select value={f} onChange={e => setF(e.target.value)}>
          <option value="">All events</option>
          {Object.entries(kinds).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <span className="mu msmall">{shown.length} events, newest first</span>
      </div>
      {err && (
        <div className="mu" style={{ color: 'var(--bad)' }}>
          {err}
        </div>
      )}
      <div className="scroll" style={{ maxHeight: 420 }}>
        {shown.map(r => (
          <div key={r.id} className="mlog" title={r.rid}>
            <b>{kinds[r.kind] || r.kind}</b>
            <span className="mu">
              @{r.who} · {ago(r.ts)}
            </span>
            {r.text && <span>{r.text}</span>}
          </div>
        ))}
        {!shown.length && <div className="mu">Nothing logged yet.</div>}
      </div>
    </div>
  )
}

/** Mod tool: the AI keys in the order they are used, and whether each one works. */
export function ModAI() {
  const [d, setD] = useState<{ where: 'server' | 'browser'; rows: QueueRow[]; note?: string } | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [at, setAt] = useState(0),
    [, tick] = useState(0)
  const run = async (live: boolean) => {
    setBusy(true)
    setErr('')
    try {
      setD(await aiQueue(live))
      setAt(Date.now())
    } catch (e: any) {
      setErr(e?.message || 'Could not load the AI keys.')
    }
    setBusy(false)
  }
  useEffect(() => {
    run(false)
    return aiSub(() => tick(n => n + 1))
  }, [])
  const dot = (s: QueueRow['state']) =>
    s === 'ok' ? 'var(--ok)' : s === 'bad' ? 'var(--bad)' : s === 'limited' ? '#d97706' : 'var(--mute, #888)'
  const lab = (s: QueueRow['state']) =>
    s === 'ok' ? 'Working' : s === 'bad' ? 'Not working' : s === 'limited' ? 'Rate-limited' : 'Not tested'
  const st = aiGet()
  return (
    <div>
      <div className="row" style={{ alignItems: 'center', gap: 8 }}>
        <button onClick={() => run(false)} disabled={busy}>
          Refresh
        </button>
        <button className="p" onClick={() => run(true)} disabled={busy}>
          {busy ? 'Testing…' : 'Test all keys'}
        </button>
        {at ? <span className="mu">Updated {new Date(at).toLocaleTimeString()}</span> : null}
      </div>
      {err && (
        <div className="mu" style={{ color: 'var(--bad)', marginTop: 6 }}>
          {err}
        </div>
      )}
      {d && (
        <div className="mu" style={{ margin: '8px 0' }}>
          {d.where === 'server'
            ? 'Keys stored on the server (Cloudflare Worker).'
            : 'Keys saved in this browser (Settings → AI).'}{' '}
          Requests go down this list in order; Gemini keys share the load in turn, and a rate-limited key rests for a
          minute. Groq is the backup.{d.note ? ' ' + d.note : ''}
        </div>
      )}
      {d && !d.rows.length && <div className="mu">No AI keys are set.</div>}
      <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
        {d?.rows.map((r, n) => (
          <div key={r.provider + r.slot} className="row mline" style={{ gap: 10 }}>
            <b style={{ width: 22, textAlign: 'center' }}>{n + 1}</b>
            <span
              title={lab(r.state)}
              style={{ width: 10, height: 10, borderRadius: 99, background: dot(r.state), flex: 'none' }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div>
                <b>
                  {r.provider === 'gemini' ? 'Gemini' : 'Groq'} key {r.slot}
                </b>{' '}
                <span className="mu">
                  {r.hint} · {r.model}
                </span>
              </div>
              <div className="mu" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>
                {lab(r.state)}
                {r.ms ? ` · ${r.ms} ms` : ''}
                {r.msg && r.msg !== lab(r.state) && r.msg !== 'Working' ? ' — ' + r.msg : ''}
              </div>
            </div>
            <span
              className={
                'mchip' + (r.state === 'ok' ? ' ok' : r.state === 'bad' ? ' bad' : r.state === 'limited' ? ' warn' : '')
              }
            >
              {lab(r.state).toUpperCase()}
            </span>
          </div>
        ))}
      </div>
      {st.using && (
        <div className="mu" style={{ marginTop: 8 }}>
          This browser last used: {st.using}.
        </div>
      )}
    </div>
  )
}

/** Mod tool: checks the Google Drive key the server uses to read source folders. */
export function ModDrive() {
  const [r, setR] = useState<{ ok: boolean; msg: string } | null>(null),
    [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    setR(null)
    try {
      setR(await testDrive())
    } catch (e: any) {
      setR({
        ok: false,
        msg:
          e?.message === 'Not found'
            ? 'The server does not have this check yet. Redeploy the Worker (npx wrangler deploy).'
            : e?.message || 'The check failed.',
      })
    }
    setBusy(false)
  }
  return (
    <div>
      <button onClick={run} disabled={busy}>
        {busy ? 'Checking…' : 'Check Drive key'}
      </button>
      {r && (
        <div role="status" style={{ marginTop: 8, color: r.ok ? 'var(--ok)' : 'var(--bad)', overflowWrap: 'anywhere' }}>
          {r.ok ? '✅ ' : '❌ '}
          {r.msg}
        </div>
      )}
      <div className="mu" style={{ marginTop: 6 }}>
        Uses the server’s DRIVE_API_KEY and the source folder saved above the reports. You need to be signed in as a
        moderator.
      </div>
    </div>
  )
}
