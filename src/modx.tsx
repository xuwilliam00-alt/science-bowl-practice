import { useEffect, useState } from 'react'
import { API, GLOBAL_OPEN, store } from './platform'
import { QuestionEditor } from './qedit'
import { qkey } from './read'
import type { Question } from './types'
import { ModBadge } from './badge'
import { deleteAccount, deleteReport, getAccessFor, grantMod, listAccess, listAccounts, listMods, listReports, resetPlayer, setAccessFor, setAccountOff, type AcctRow } from './account'
import { confirmBox, toast } from './dialog'
import { Tex } from './tex'
import { ALL_SUBJECTS, subName, type Profile } from './types'

/** Reports from every player (stored on the server) plus any made in this browser before the server was reachable. */
export function ModReports() {
  const [srv, setSrv] = useState<any[]>([]), [err, setErr] = useState(''), [, tick] = useState(0), [editing, setEditing] = useState<string | null>(null), [edited, setEdited] = useState<Record<string, boolean>>({})
  const local: any[] = (() => { try { return JSON.parse(localStorage.getItem('bl-question-reports') || '[]') } catch { return [] } })()
  const load = () => { if (!API) return setErr('The server is not connected, so only reports made in this browser can be shown.'); listReports().then(r => { setSrv(r); setErr('') }).catch(e => setErr(e?.message || 'Could not load reports from the server.')) }
  useEffect(load, [])
  /** The reported question as it is in the bank now (found by its key, or by its text). */
  const find = (r: any): Question | undefined => { const bank = store.bank(); return (r.key && bank.find(q => qkey(q) === r.key)) || bank.find(q => q.tu === r.question) || bank.find(q => qkey({ sub: r.sub, tu: r.question }) === qkey(q)) }
  const row = (r: any, i: string, del: () => void, where: string) => {
    const q = find(r), open = editing === i
    return <div className="card" key={i}><b>{subName(r.sub || '')} · {r.source}</b>
      <div style={{ whiteSpace: 'pre-line' }}><Tex s={q ? q.tu : r.question || ''} /></div>
      <div className="mu">Answer: {q ? (q.choices ? `${q.ans}) ${q.choices[q.ans] ?? ''}` : q.ans) : r.answer} · difficulty {(q ? q.d : r.difficulty) != null ? Number(q ? q.d : r.difficulty).toFixed(3) : '—'}</div>
      <div style={{ margin: '6px 0' }}><b>Report:</b> {r.note || 'Player report'}</div>
      <div className="mu">{where} · {new Date(r.at || r.ts || 0).toLocaleString()}{edited[i] ? ' · ✓ edited' : ''}</div>
      {open && q && <QuestionEditor q={q} onClose={() => setEditing(null)} onSaved={() => { setEdited(e => ({ ...e, [i]: true })); tick(n => n + 1) }} />}
      <div className="row" style={{ marginTop: 8 }}>
        {q ? <button onClick={() => setEditing(open ? null : i)}>{open ? 'Close editor' : '✏️ Edit question'}</button> : <span className="mu">This question is no longer in the bank, so it can't be edited here.</span>}
        <button className={edited[i] ? 'p' : ''} onClick={del}>{edited[i] ? 'Dismiss report (done)' : 'Dismiss report'}</button>
      </div></div>
  }
  return <div><div className="row"><button onClick={load}>Refresh</button><span className="mu">{srv.length} from players · {local.length} from this browser</span></div>{err && <div className="mu" style={{ color: 'var(--bad)' }}>{err}</div>}
    {srv.map(r => row(r, 's' + r.id, async () => { await deleteReport(r.id).catch(() => {}); load() }, 'reported by @' + (r.by || 'guest')))}
    {local.map((r, i) => row(r, 'l' + i, () => { const a = [...local]; a.splice(i, 1); localStorage.setItem('bl-question-reports', JSON.stringify(a)); tick(x => x + 1) }, 'this browser'))}
    {!srv.length && !local.length && <div className="mu" style={{ marginTop: 8 }}>No reports yet.</div>}</div>
}

/** Moderators reset a player's rating in one subject (and their confidence goes back to 0%; they place again). */
export function ModReset({ mutate }: { mutate: (f: (P: Profile) => void) => void }) {
  const [u, setU] = useState(''), [sub, setSub] = useState('math'), [busy, setBusy] = useState(false)
  const go = async () => {
    const name = u.trim().toLowerCase().replace(/^@/, ''); if (!name) return void toast('Enter the player’s username.', false)
    if (!(await confirmBox(`Reset @${name}'s ${subName(sub)} rating?`, 'Their rating goes back to 5.000, the questions counted toward it are cleared, confidence returns to 0% and they will need to take the placement test again. This cannot be undone.', 'Reset'))) return
    setBusy(true); try { await resetPlayer(name, sub); toast(`@${name}'s ${subName(sub)} rating was reset.`) } catch (e: any) { toast(e?.message || 'Could not reset.', false) } setBusy(false)
  }
  const mine = async () => { if (!(await confirmBox(`Reset your own ${subName(sub)} rating?`, 'Rating back to 5.000, confidence 0%, placement needed again.', 'Reset'))) return; mutate(P => { P.r[sub] = 5; P.n[sub] = 0; P.diag[sub] = false; P.confidence ||= {}; P.confidence[sub] = 0 }); toast('Your own ' + subName(sub) + ' rating was reset.') }
  return <div><div className="row"><input placeholder="Player username" value={u} onChange={e => setU(e.target.value)} style={{ flex: 2 }} /><select value={sub} onChange={e => setSub(e.target.value)}>{ALL_SUBJECTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
    <div className="row" style={{ marginTop: 8 }}><button className="p" disabled={busy || !API} onClick={go}>Reset that player</button><button onClick={mine}>Reset my own (this browser)</button></div>{!API && <div className="mu">Resetting another player needs the Cloudflare server.</div>}</div>
}

/** Moderators switch subjects on or restrict them for individual accounts. */
export function ModAccess() {
  type St = 'default' | 'on' | 'off'
  const [u, setU] = useState(''), [st, setSt] = useState<Record<string, St>>({}), [loaded, setLoaded] = useState(''), [busy, setBusy] = useState(false), [list, setList] = useState<{ name: string; on: string[]; off: string[] }[]>([])
  const refresh = () => { if (API) listAccess().then(setList).catch(() => {}) }
  useEffect(refresh, [])
  const name = () => u.trim().toLowerCase().replace(/^@/, '')
  const fromLists = (on: string[], off: string[]) => Object.fromEntries(ALL_SUBJECTS.map(([k]) => [k, (off.includes(k) ? 'off' : on.includes(k) ? 'on' : 'default') as St]))
  const load = async (n = name()) => { if (!n) return void toast('Enter the player’s username.', false); try { const a = await getAccessFor(n); setU(n); setSt(fromLists(a.on || [], a.off || [])); setLoaded(n) } catch (e: any) { toast(e?.message || 'Could not load.', false) } }
  const save = async () => {
    const n = loaded; if (!n) return; const on = ALL_SUBJECTS.map(x => x[0]).filter(k => st[k] === 'on'), off = ALL_SUBJECTS.map(x => x[0]).filter(k => st[k] === 'off')
    setBusy(true); try { await setAccessFor(n, on, off); toast(`Saved for @${n}. They get it the next time they sign in or reload.`); refresh() } catch (e: any) { toast(e?.message || 'Could not save.', false) } setBusy(false)
  }
  const btn = (k: string, v: St, label: string) => <button key={v} className={st[k] === v ? 'p' : ''} onClick={() => setSt({ ...st, [k]: v })}>{label}</button>
  return <div>
    <div className="row"><input placeholder="Player username" value={u} onChange={e => { setU(e.target.value); setLoaded('') }} style={{ flex: 2 }} /><button disabled={!API} onClick={() => load()}>Load</button></div>
    {!API && <div className="mu">Per-account access needs the Cloudflare server.</div>}
    {loaded && <div style={{ marginTop: 8 }}>
      <div className="mu">Subjects for <b>@{loaded}</b>. Site-wide, {GLOBAL_OPEN.map(s => subName(s)).join(' and ')} {GLOBAL_OPEN.length > 1 ? 'are' : 'is'} open and the rest are closed.</div>
      {ALL_SUBJECTS.map(([k, n]) => <div className="row" key={k} style={{ alignItems: 'center', margin: '4px 0' }}><div style={{ width: 120 }}>{n}</div>{btn(k, 'default', `Default (${GLOBAL_OPEN.includes(k) ? 'open' : 'closed'})`)}{btn(k, 'on', 'Turn on')}{btn(k, 'off', 'Restrict')}</div>)}
      <div className="row" style={{ marginTop: 8 }}><button className="p" disabled={busy} onClick={save}>Save for @{loaded}</button></div></div>}
    {list.length > 0 && <div style={{ marginTop: 12 }}><div className="mu" style={{ fontWeight: 600 }}>Accounts with custom access</div>
      {list.map(r => <div className="row" key={r.name} style={{ alignItems: 'center', margin: '4px 0' }}><span style={{ flex: 1 }}><b>@{r.name}</b> <span className="mu">{r.on.length ? 'on: ' + r.on.map(subName).join(', ') : ''}{r.on.length && r.off.length ? ' · ' : ''}{r.off.length ? 'restricted: ' + r.off.map(subName).join(', ') : ''}</span></span><button onClick={() => { setU(r.name); setSt(fromLists(r.on, r.off)); setLoaded(r.name) }}>Edit</button></div>)}</div>}
  </div>
}

/** Moderators promote or remove other moderator accounts (they get the gold badge and the moderator tools). */
export function ModAccounts() {
  const [list, setList] = useState<{ name: string; owner: boolean }[]>([]), [u, setU] = useState(''), [busy, setBusy] = useState(false)
  const refresh = () => { if (API) listMods().then(setList).catch(() => {}) }
  useEffect(refresh, [])
  const name = () => u.trim().toLowerCase().replace(/^@/, '')
  const set = async (n: string, on: boolean) => {
    if (!n) return void toast('Enter a username.', false)
    if (!on && !(await confirmBox(`Remove @${n} as a moderator?`, 'They keep their account but lose the gold badge and the moderator tools.', 'Remove'))) return
    setBusy(true); try { await grantMod(n, on); toast(on ? `@${n} is now a moderator.` : `@${n} is no longer a moderator.`); if (on) setU(''); refresh() } catch (e: any) { toast(e?.message || 'Could not change that.', false) } setBusy(false)
  }
  return <div>
    <div className="mu">Moderator accounts get a gold <span className="gold">★</span> next to their name and can use everything a normal account can, plus these tools. The server checks this on every moderator action.</div>
    <div className="row" style={{ marginTop: 8 }}><input placeholder="Username to make a moderator" autoCapitalize="none" value={u} onChange={e => setU(e.target.value)} style={{ flex: 2 }} /><button className="p" disabled={busy || !API} onClick={() => set(name(), true)}>Make moderator</button></div>
    {!API && <div className="mu">Moderator accounts need the Cloudflare server.</div>}
    {list.map(r => <div className="row" key={r.name} style={{ alignItems: 'center', margin: '4px 0' }}><span style={{ flex: 1 }}><b>@{r.name}</b><ModBadge name={r.name} />{r.owner ? <span className="mu"> · set in the server settings</span> : ''}</span>{!r.owner && <button disabled={busy} onClick={() => set(r.name, false)}>Remove</button>}</div>)}
  </div>
}

const ago = (t: number, now = Date.now()) => { const s = Math.max(0, Math.round((now - t) / 1000)); return !t ? 'never' : s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago' }
/** Moderators see every account on the server, and can deactivate (sign out and block), reactivate, or delete them. */
export function ModUsers() {
  const [rows, setRows] = useState<AcctRow[] | null>(null), [q, setQ] = useState(''), [busy, setBusy] = useState(''), [filter, setFilter] = useState<'all' | 'online' | 'off'>('all'), [err, setErr] = useState('')
  const load = () => { if (!API) return; listAccounts().then(r => { setRows(r); setErr('') }).catch((e: any) => setErr(e?.message || 'Could not load accounts.')) }
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t) }, [])
  const off = async (r: AcctRow) => {
    if (!r.off && !(await confirmBox(`Deactivate @${r.name}?`, 'They are signed out everywhere and cannot sign in until you reactivate the account. Their ratings and friends are kept.', 'Deactivate'))) return
    setBusy(r.name); try { await setAccountOff(r.name, !r.off); toast(r.off ? `@${r.name} was reactivated.` : `@${r.name} was deactivated.`); load() } catch (e: any) { toast(e?.message || 'Could not change the account.', false) } setBusy('')
  }
  const del = async (r: AcctRow) => {
    if (!(await confirmBox(`Delete @${r.name} permanently?`, 'The account, its saved ratings, friends and invites are removed and cannot be recovered. The username becomes free again.', 'Delete forever'))) return
    setBusy(r.name); try { await deleteAccount(r.name); toast(`@${r.name} was deleted.`); load() } catch (e: any) { toast(e?.message || 'Could not delete the account.', false) } setBusy('')
  }
  if (!API) return <div className="mu">Accounts need the Cloudflare server.</div>
  const list = (rows || []).filter(r => (!q.trim() || r.name.includes(q.trim().toLowerCase().replace(/^@/, ''))) && (filter === 'all' || (filter === 'online' ? r.online : r.off)))
  const online = (rows || []).filter(r => r.online).length, offN = (rows || []).filter(r => r.off).length
  return <div>
    <div className="row" style={{ marginBottom: 8 }}><input placeholder="Search usernames" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 2 }} />
      <select value={filter} onChange={e => setFilter(e.target.value as any)}><option value="all">All accounts</option><option value="online">Active now</option><option value="off">Deactivated</option></select><button onClick={load}>Refresh</button></div>
    <div className="mu" style={{ marginBottom: 6 }}>{rows ? `${rows.length.toLocaleString()} accounts · ${online} active in the last 2 minutes · ${offN} deactivated` : 'Loading…'}</div>
    {err && <div className="card no">{err}</div>}
    <div className="scroll" style={{ maxHeight: 460 }}>{list.map(r => <div key={r.name} className="row" style={{ margin: '6px 0', alignItems: 'center' }}>
      <div style={{ flex: 3, minWidth: 160 }}><span style={{ color: r.online ? 'var(--ok)' : 'var(--mu)' }} title={r.online ? 'Active now' : 'Not active'}>●</span> <b>@{r.name}</b><ModBadge name={r.name} />{r.off && <span className="pill" style={{ marginLeft: 6 }}>deactivated</span>}
        <div className="mu" style={{ fontSize: 12.5 }}>joined {ago(r.created)} · last seen {r.online ? 'now' : ago(r.seen)} · {r.rated} rated subject{r.rated === 1 ? '' : 's'}{r.avg != null ? ` (avg ${r.avg.toFixed(2)})` : ''} · {r.sessions} session{r.sessions === 1 ? '' : 's'}</div></div>
      <button disabled={busy === r.name || r.owner} title={r.owner ? 'Set in the server settings' : ''} onClick={() => off(r)}>{r.off ? 'Reactivate' : 'Deactivate'}</button>
      <button className="no" disabled={busy === r.name || r.owner} onClick={() => del(r)}>Delete</button></div>)}
      {rows && !list.length && <div className="mu">No accounts match.</div>}</div>
    <div className="mu" style={{ marginTop: 8 }}>Accounts set in <code>MOD_USERS</code> can’t be deactivated or deleted, and you can’t act on your own account here.</div></div>
}
