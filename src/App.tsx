import { NeedsAttention } from './modx'
import { Welcome, MatchSetup } from './setup'
import { due, Recap, Review } from './review'
import { claimRefunds, fileReport } from './reports'
import { follow, unfollow, Eye, Spectate, useWatchers } from './live'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode , Fragment } from 'react'
import { Match, type BoardRow, type LogRow, type Opts } from './match'
import { Marked } from './marked'
import { Ability, PLACE_TIERS, PlacementPool, clamp, confOf, PLACE_SHIFT, levelName, tops, topic, unrate, upd } from './engine'
import { QuestionEditor } from './qedit'
import { bonusChoices, bonusD, qkey, qtypeLabel, qtypeOf } from './read'
import { ModAccess, ModAI, ModDrive, ModAccounts, ModGuestCodes, ModReportLog, ModReports, ModReset, ModUsers } from './modx'
import { DuplicateFinder, MergeHistory } from './dupesui'
import { Database, MetaEditor, PracticeSetup } from './browse'
import { Statistics } from './stats'
import { HEX_ORDER, Hex, OverallCalc, PerfBars } from './hex'
import { SubjectBuild } from './subbuild'
import { bonusTodo, chemTodo, rjGet, rjSub, startRerate, stopRerate, topicTodo } from './rerate'
import { cancelScan, dismissJob, getScanPar, jobGet, jobSub, retryFailed, setScanPar, startScan } from './jobs'
import { autoFixReports } from './autofix'
import { applyFormatOverturn, applyRulingOverturn, reviewChallenge, type CMode } from './challenge'
import { askText, confirmBox, tell, toast } from './dialog'
import { Tex } from './tex'
import { History } from './history'
import { addGame, loadHist, updateGame } from './hist'
import TeamGame, { activeRoom, weightedElo } from './team'
import { Icon, ModeToggle, Settings, AiStatusCard } from './settings'
import { lsGet, API, coach, getGuestUntil, isMod, loadReport, lsSet, modSub, setAccess, setMod, store } from './platform'
import { KindBanner, ModBadge } from './badge'
import { invite, acceptDuel, accGet, listHidden, available, isModAccount, dismissInvite, friendAction, getProfile, putProfile, refreshAccess, scheduleSave, sendReport, setServerProfileHandler, signIn, signOut, social, useUser, verify, type Friend, type Social } from './account'
import { pdfText } from './pdf'
import { TypedBox } from './typed'
import { ALL_SUBJECTS, newProfile, subName, type Profile, type Question, type Sub } from './types'

type Scr = { k: 'home' | 'profile' | 'upload' | 'friends' | 'db' | 'acct' | 'hist' | 'setup' | 'stats' | 'topics' | 'review' | 'match' } | { k: 'watch'; user: string } | { k: 'team'; code?: string } | { k: 'game'; o: Omit<Opts, 'getP' | 'mutate'> }

/** Fills in anything missing from a saved profile (older saves, or one loaded from an account). */
const normProfile = (s: any): Profile => { if (s?.p?.src === 'ai' && !s.p.srcSet) s = { ...s, p: { ...s.p, src: 'bank' } } // one-time switch to uploaded packets; choosing AI again afterwards sticks
  const d = newProfile(); return s ? { ...d, ...s, r: { ...d.r, ...s.r }, n: { ...d.n, ...s.n }, diag: typeof s.diag === 'boolean' ? { math: s.diag, physics: s.diag } : s.diag || {}, p: { ...d.p, ...s.p, srcSet: true, botElo: { ...(s.p?.botElo || {}) }, subjs: s.p?.subjs || [] } } : d }
const short = (s: string) => subName(s).replace('Chemistry', 'Chem').replace('Earth & Space', 'Earth')

export default function App() {
  const [P, setP] = useState<Profile>(() => normProfile(store.load()))
  const ref = useRef(P); ref.current = P
  const adopt = (c: Profile) => { ref.current = c; setP(c); store.save(c) }
  const mutate = (f: (P: Profile) => void) => { const c = structuredClone(ref.current); f(c); adopt(c); scheduleSave(c) }
  const mod = useSyncExternalStore(modSub, isMod), [scr, setScr] = useState<Scr>({ k: 'home' }), [showSet, setShowSet] = useState(false), [pl, setPl] = useState<string | null>(null)
  const job = useSyncExternalStore(jobSub, jobGet), rr = useSyncExternalStore(rjSub, rjGet), user = useUser(), [soc, setSoc] = useState<Social | null>(null)
  useEffect(() => { // placement answers saved before v95 aren't marked: find them in this browser's match history, so real results can outweigh them too
    const ids = new Set(loadHist(user || '').filter(g => g.mode === 'place').flatMap(g => g.qs.flatMap(q => q.hid || [])))
    const old = (c: Profile) => Object.values(c.hist || {}).flatMap(h => h.e.filter(e => !e.p && ids.has(e.i)))
    if (ids.size && old(ref.current).length) mutate(c => { for (const e of old(c)) e.p = 1 })
  }, [user, P.hist])
  /** After signing in: an account's saved ratings replace this browser's (the old ones are kept as a backup); a brand-new account starts from what's here. */
  const authed = async (name: string) => {
    void refreshAccess()
    try { const sp = await getProfile()
      if (sp) { lsSet('bl-profile-backup', JSON.stringify(ref.current)); const n = normProfile(sp); if (!n.name) n.name = name; adopt(n) }
      else { const c = structuredClone(ref.current); if (!c.name) c.name = name; adopt(c); await putProfile(c) }
    } catch { /* offline: keep playing locally; it saves on the next change */ }
  }
  useEffect(() => { if (user) verify().then(ok => { if (API && !isModAccount()) setMod(false); if (ok) authed(user) }); else { setAccess(null); if (API) setMod(false) } }, [user])
  useEffect(() => { // friend list, requests, invites and our "online" heartbeat
    if (!user) return void setSoc(null); let dead = false
    const f = () => social().then(s => !dead && setSoc(s)).catch(() => {}); f(); let skip = 0; const t = setInterval(() => { if (!document.hidden || ++skip % 4 === 0) f() }, 10000); return () => { dead = true; clearInterval(t) } // every 40 s while the tab is hidden
  }, [user])
  useEffect(() => { // on the Friends screen, pick up friends' new ratings every few seconds (and straight away on opening it)
    if (!user || scr.k !== 'friends') return; let dead = false
    const f = () => social().then(s => !dead && setSoc(s)).catch(() => {}); f(); const t = setInterval(() => { if (!document.hidden) f() }, 4000); return () => { dead = true; clearInterval(t) }
  }, [user, scr.k])
  useEffect(() => { // questions a moderator reported stay hidden from everyone until re-approved; moderators' devices also let the AI repair reported questions (formatting and answer key only, never the wording)
    const go = () => { if (API) listHidden().then(k => store.setHidden(k)).catch(() => {}); autoFixReports().then(n => { if (n) toast(`AI repaired the formatting/answer of ${n} reported question${n === 1 ? '' : 's'} (wording untouched). Review them in Reports.`) }).catch(() => {}) }
    go(); const i = setInterval(go, 120000); return () => clearInterval(i)
  }, [user])
  useEffect(() => { // another tab of the app saved the profile: use that copy, so this tab can't overwrite it with an older one
    const f = (e: StorageEvent) => { if (!e.key?.endsWith('bl-profile') || !e.newValue) return; const s = store.load(); if (s) { const n = normProfile(s); ref.current = n; setP(n) } }
    addEventListener('storage', f); return () => removeEventListener('storage', f)
  }, [])
  useEffect(() => { if (user) void claimRefunds(mutate).then(n => { if (n) toast(`A moderator upheld your report: ${n} rating change${n > 1 ? 's' : ''} reversed.`) }).catch(() => {}) }, [user])
  useEffect(() => { setServerProfileHandler(p => adopt(normProfile(p))); return () => setServerProfileHandler(null) }, [])
  const home = () => setScr({ k: 'home' })
  // The online room stays connected in the background while you look at settings, stats and so on (see the Ongoing team match button).
  const [teamOn, setTeamOn] = useState(false), [roomCode, setRoomCode] = useState<string | null>(null), [teamKey, setTeamKey] = useState(0), autoRef = useRef<string | undefined>(), duelRef = useRef<'A' | 'B' | undefined>()
  useEffect(() => { const r = activeRoom(); if (r) openTeam(r) }, []) // refreshed while in an online room: rejoin it (the server holds your seat)
  const openTeam = (code?: string, duel?: 'A' | 'B') => { duelRef.current = duel; if (code) { autoRef.current = code; setTeamKey(k => k + 1) } setTeamOn(true); setScr({ k: 'team', code }) }
  const gk = useRef(0), bgMatch = useRef<Match | null>(null); const play = (o: Omit<Opts, 'getP' | 'mutate'>) => { gk.current++; bgMatch.current = (o.kind === 'bot' || o.kind === 'prac') ? new Match({ ...o, getP: () => ref.current, mutate, saveGame: g => addGame(user || '', g) }) : null; setScr({ k: 'game', o }) }
  const weak = () => { const t = tops(P); if (!t.length) return void tell('Not enough data yet', 'Play a few more questions first so I can find your weak spots.'); const [s, ...n] = t[0].k.split(':'); play({ kind: 'prac', fix: s as Sub, tp: n.join(':') }) }
  // ---- 1v1 with a friend: request → they accept → both land in a private 1-on-1 room, already seated
  const duelSeen = useRef(new Set<number>()), waiting = !!soc?.duels?.length
  useEffect(() => { if (!user || !waiting) return; const t = setInterval(() => social().then(setSoc).catch(() => {}), 3000); return () => clearInterval(t) }, [user, waiting]) // check often while waiting for an answer
  useEffect(() => {
    for (const d of soc?.duels || []) if (d.ok && !duelSeen.current.has(d.id)) { duelSeen.current.add(d.id); void dismissInvite(d.id).catch(() => {}); if (roomCode) toast(`@${d.too} accepted your 1v1 in room ${d.room}. Leave your current room to join it.`); else { toast(`@${d.too} accepted your 1v1!`); openTeam(d.room, 'A') } }
    for (const i of soc?.invites || []) if (i.kind === 'duel' && !duelSeen.current.has(i.id)) { duelSeen.current.add(i.id); toast(`⚔️ @${i.frm} challenges you to a 1v1. Accept it on the home or Friends screen.`) }
  }, [soc])
  const acceptInvite = async (i: { id: number; room: string; kind?: string }) => {
    if (i.kind !== 'duel') { dismissInvite(i.id); return openTeam(i.room) }
    if (roomCode) return void toast('Leave your current room first.', false)
    try { openTeam(await acceptDuel(i.id), 'B') } catch (e: any) { toast(e.message, false) }
    social().then(setSoc).catch(() => {})
  }
  const teamEl = teamOn ? <div key="team" style={{ display: scr.k === 'team' ? 'block' : 'none' }}><TeamGame key={teamKey} P={P} user={user} auto={autoRef.current} duel={duelRef.current} getP={() => ref.current} mutate={mutate} exit={() => { setTeamOn(false); setRoomCode(null); home() }} hidden={scr.k !== 'team'} minimize={home} restore={() => setScr({ k: 'team' })} onRoom={setRoomCode} saveGame={g => addGame(user || '', g)} /></div> : null
  if (scr.k === 'game') return <><Game key={gk.current} o={{ ...scr.o, getP: () => ref.current, mutate, saveGame: g => addGame(user || '', g) }} exit={home} existing={bgMatch.current} />{teamEl}</>
  const pct = job.files ? Math.round(job.filesDone / job.files * 100) : 0, rc = (...s: string[]) => job.rows.filter(r => s.includes(r.state)).length
  const banner = job.running ? <div className="card"><div className="row"><div className="mu" style={{ flex: 4 }}>Scanning {job.files} file(s) in the background: <b>{rc('done', 'partial', 'failed', 'skipped')} finished</b> · {rc('reading', 'scanning')} in progress · {rc('queued')} waiting{job.failed ? ` · ⚠ ${job.failed} failed` : ''} · {job.added} questions found. Keep this tab open; you can keep using the app.</div><button onClick={cancelScan}>Stop</button></div>{job.pauseUntil > Date.now() && <div className="mu" style={{ margin: '6px 0' }}>⏸ Gemini’s rate limit was hit, so scanning is paused. It unpauses by itself in <b><Countdown until={job.pauseUntil} /></b>.</div>}<div className="bar" style={{ marginTop: 6 }}><i style={{ width: pct + '%' }} /></div></div>
    : job.finished ? <div className="card ok"><b>✓ {job.msg}</b> <button style={{ marginLeft: 8 }} onClick={dismissJob}>Dismiss</button></div> : null
  const rrBanner = rr.running ? <div className="card mu">Rating question difficulty with the AI: <b>{rr.done.toLocaleString()}/{rr.total.toLocaleString()}</b>{rr.pauseUntil > Date.now() && <> · ⏸ Gemini’s limit was hit, unpausing in <b><Countdown until={rr.pauseUntil} /></b></>}. You can keep using the app.</div> : null
  const roomBar = roomCode && scr.k !== 'team' ? <div className="card ok"><div className="row" style={{ alignItems: 'center' }}><span>🏁 You’re still in team room <b>{roomCode}</b> (the game keeps running).</span><button className="p" onClick={() => setScr({ k: 'team' })}>Return to the match (RR)</button></div></div> : null
  const tabs = ['profile', 'topics', 'hist', 'stats'].includes(scr.k) && <nav className="row" aria-label="Progress sections">{([['profile', 'Profile'], ['topics', 'Topics'], ['hist', 'History'], ['stats', 'Statistics']] as const).map(([k, n]) => <button key={k} className={scr.k === k ? 'p' : ''} aria-current={scr.k === k ? 'page' : undefined} onClick={() => setScr({ k })}>{n}</button>)}</nav>
  const nav = <nav className="appnav" aria-label="Main">{([['Today', scr.k === 'home', home], ['Play', scr.k === 'setup', () => setScr({ k: 'setup' })], ['Team', scr.k === 'team', () => openTeam()], ['Progress', !!tabs, () => setScr({ k: 'profile' })], ['Review', scr.k === 'review', () => setScr({ k: 'review' })], ['Questions', scr.k === 'db', () => setScr({ k: 'db' })], ['Settings', false, () => setShowSet(true)]] as const).map(([n, on, go]) => <button key={n} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onClick={go}>{n}</button>)}</nav>
  const wrap = (el: JSX.Element | null) => <>{scr.k !== 'team' && nav}{banner}{rrBanner}{roomBar}<main>{tabs}{el}</main>{teamEl}{showSet && scr.k !== 'home' && <Settings P={P} mutate={mutate} placed={placed} close={() => setShowSet(false)} modTools={() => { setShowSet(false); setScr({ k: 'upload' }) }} />}</>
  if (scr.k === 'match') return wrap(<MatchSetup can={store.subjects().some(s => P.diag[s])} start={() => { setScr({ k: 'home' }); play({ kind: 'bot' }) }} exit={home} />)
  if (scr.k === 'review') return wrap(<Review user={user || ''} exit={home} />)
  if (scr.k === 'hist') return wrap(<History user={user || ''} exit={home} />)
  if (scr.k === 'profile') return wrap(<Profile_ user={user || ''} mutate={mutate} P={P} exit={home} />)
  if (scr.k === 'topics') return wrap(<Topics_ P={P} exit={home} weak={weak} clearTopics={async () => { if (await confirmBox('Clear topic history?', 'This erases the per-topic right/wrong counts used for the weakest-topics list. Your subject ratings and game history are not changed.', 'Clear')) { mutate(Q => { Q.t = {} }); toast('Topic history cleared.') } }} />)
  if (scr.k === 'upload') return wrap(<Upload exit={home} mutate={mutate} />)
  if (scr.k === 'db') return wrap(<Database play={play} exit={home} />)
  if (scr.k === 'stats') return wrap(<Statistics exit={home} user={user || ""} mine={P.r} wpm={P.p.wpm} P={P} />)
  if (scr.k === 'setup') return wrap(<PracticeSetup play={play} exit={home} />)
  if (scr.k === 'team') return wrap(null)
  if (scr.k === 'acct') return wrap(<Account exit={home} done={async n => { await authed(n); home() }} />)
  if (scr.k === 'watch') return wrap(<Spectate user={scr.user} exit={() => setScr({ k: 'friends' })} joinRoom={code => openTeam(code)} />)
  if (scr.k === 'friends') return wrap(<Friends watch={(f: Friend) => f.doing?.kind === 'room' ? openTeam(f.doing.code) : setScr({ k: 'watch', user: f.name })} soc={soc} reload={() => social().then(setSoc).catch(() => {})} exit={home} join={code => openTeam(code)} room={roomCode || ''} accept={acceptInvite} />)
  useEffect(() => { // an invite link: ?room=CODE opens that room once
    const u = new URL(location.href), code = (u.searchParams.get('room') || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 8)
    if (code) { u.searchParams.delete('room'); history.replaceState(null, '', u); openTeam(code) }
  }, [])
  const skipPlace = (l: string[]) => mutate(c => { for (const x of l) if (!c.diag[x]) { c.diag[x] = true; c.r[x] = c.r[x] ?? 5; c.n[x] = c.n[x] || 0; c.confidence ||= {}; c.confidence[x] = 0 } })
  const subs = store.subjects(), placed = subs.filter(s => P.diag[s]), can = placed.length > 0
  return wrap(<>
    <div className="head"><div className="brand"><svg className="brand-mark" viewBox="0 0 44 44" role="img" aria-label="Science Bowl Practice logo"><rect x="2" y="2" width="40" height="40" rx="11" /><circle cx="22" cy="22" r="9.5" fill="none" stroke="#fcfbf7" strokeWidth="2.5" /><path d="M22 12.5v-4M22 35.5v-4M12.5 22h-4M35.5 22h-4" fill="none" strokeWidth="2.5" strokeLinecap="round" /><circle cx="22" cy="22" r="3.6" fill="#e5a51d" /><circle cx="33" cy="11" r="2.6" fill="#1d9a91" /></svg><div><b>SCIENCE BOWL</b><div className="mu">buzzer trainer</div></div><GuestClock /></div>
      <div className="hact">{user ? <span className="who mu">Signed in as <b>@{user}</b><ModBadge name={user} /><button onClick={() => signOut()} style={{ padding: '6px 10px', fontSize: 14 }}>Sign out</button></span> : available ? <button className="p" onClick={() => setScr({ k: 'acct' })} style={{ padding: '8px 14px', fontSize: 14 }}>Sign in / Create account</button> : null}
        <ModeToggle /><button className="ibtn" onClick={() => setShowSet(true)}><Icon n="gear" />Settings</button>{(() => { const bm = bgMatch.current, live = !!bm && bm.get().phase !== 'ended'; return <button className={'ibtn' + (live ? ' p' : '')} disabled={!live} title={live ? 'Go back to the match you minimized' : 'Start a practice or bot match, then minimize it to unpause it here'} onClick={() => { if (!bm) return; gk.current++; setScr({ k: 'game', o: bm.o as any }) }}>{live ? '▶ Unpause match' : 'No ongoing match'}</button> })()}{roomCode && <button className="ibtn p" title="Go back to your online team match" onClick={() => setScr({ k: 'team' })}>🏁 Ongoing team match</button>}</div></div>
    <div className="home">
      <div>
        <h2>Your ratings</h2>
        <div className="rgrid">{(() => { const ov = weightedElo(P); return <><div className="card" style={{ textAlign: 'center' }}><div className="mu">Overall rating</div><div className="big">{ov === null ? 'n/a' : ov.toFixed(3)}</div><div className="mu">{ov === null ? 'n/a' : levelName(ov)} · confidence-weighted</div></div><div className="card"><div className="mu" style={{ textAlign: 'center' }}>Rating by subject</div><Hex size={210} series={[{ name: 'You', color: 'var(--ac)', vals: Object.fromEntries(ALL_SUBJECTS.map(([k]) => [k, confOf(P.n[k] || 0) > 0 ? P.r[k] ?? 5 : null])) }]} /></div></> })()}{subs.map(s => <div className="card" key={s} style={{ textAlign: 'center' }}><div className="mu">{short(s)} rating</div><div className="big">{(P.r[s] ?? 5).toFixed(3)}</div><div className="mu">{confOf(P.n[s] || 0) > 0 ? levelName(P.r[s] ?? 5, confOf(P.n[s] || 0)) : P.diag[s] ? 'n/a' : 'Not placed yet'} · confidence {P.diag[s] ? Math.round(confOf(P.n[s] || 0) * 100) : 0}%</div>
          {pl === s ? <div style={{ marginTop: 8, textAlign: 'left' }}><div className="mu" style={{ marginBottom: 4 }}>Choose a length (longer = more confident rating):</div>{PLACE_TIERS.map(t => <button key={t.n} className="p" style={{ display: 'block', width: '100%', margin: '4px 0' }} onClick={() => { setPl(null); play({ kind: 'place', fix: s, len: t.n }) }}>{t.name} · {t.n} questions<span className="mu" style={{ display: 'block', fontWeight: 400, color: 'inherit', opacity: .75 }}>{t.blurb}</span></button>)}<button style={{ width: '100%' }} onClick={() => setPl(null)}>Cancel</button></div>
          : <button style={{ marginTop: 6 }} className={P.diag[s] ? '' : 'p'} onClick={() => setPl(s)}>{P.diag[s] ? 'Retake placement' : 'Take placement test'}</button>}{!P.diag[s] && pl !== s && <button style={{ marginTop: 6, marginLeft: 6 }} title="Start at 5.000 with no confidence; your rating finds its level as you play." onClick={() => skipPlace([s])}>Skip</button>}</div>)}</div>
        <input style={{ width: '100%', boxSizing: 'border-box' }} placeholder="Your name" value={P.name} onChange={e => mutate(c => { c.name = e.target.value })} />
        <div className="mu" style={{ margin: '6px 0 10px' }}>Ratings are on a 0–10 scale and are weighted toward questions close to your level.</div>
        {!can && <div className="card"><b>Take a placement test to unlock play, or skip it.</b><div style={{ margin: '6px 0' }}><button onClick={() => skipPlace(subs)} title="Every subject starts at 5.000 with 0% confidence; ratings move quickly at first and settle as you play.">Skip placement for all subjects</button></div><div className="mu">Each subject has its own adaptive test (Express 5, Rapid 10 or Full 20 questions; longer tests give a more confident rating) that is read out like a real round and gets harder or easier based on your answers. You can press “I don’t know” instead of guessing. Questions marked 🤖 were written by AI.</div></div>}
      </div>
      <div>
        {soc && soc.invites.length > 0 && <div className="card">{soc.invites.map(i => <div className="row" key={i.id} style={{ margin: '4px 0' }}><span><b>@{i.frm}</b> {i.kind === 'duel' ? 'challenges you to a 1v1' : <>invited you to team game <b>{i.room}</b></>}</span><button className="p" onClick={() => acceptInvite(i)}>{i.kind === 'duel' ? 'Accept' : 'Join'}</button><button onClick={() => { dismissInvite(i.id).then(() => social().then(setSoc)) }}>Dismiss</button></div>)}</div>}
        <Welcome P={P} mutate={mutate} playOne={() => { skipPlace(store.subjects()); setTimeout(() => play({ kind: 'prac' }), 80) }} place={() => setPl('math')} team={() => { skipPlace(store.subjects()); setTimeout(() => openTeam(), 80) }} />
        <h2>Play</h2>
        <div className="card today"><div><b>Today’s training</b><div className="mu">{due(user || '').length} missed questions due for review</div></div><div className="row">{due(user || '').length > 0 && <button className="p" onClick={() => setScr({ k: 'review' })}>Review</button>}<button disabled={!can} onClick={weak}>Drill weak topics</button></div></div>
        <div className="row"><button className="p" disabled={!can} onClick={() => setScr({ k: 'match' })}>Play vs bot</button><button disabled={!can} onClick={() => play({ kind: 'prac' })}>Practice</button><button onClick={() => setScr({ k: 'setup' })}>Practice setup</button></div>
        
        <div className="row" style={{ marginTop: 10 }}><button disabled={!can} onClick={weak}>Work on my weaknesses</button><button onClick={() => setScr({ k: 'profile' })}>Progress</button></div>
        <div className="row" style={{ marginTop: 10 }}><button disabled={!can} onClick={() => openTeam()}>{roomCode ? 'Team game (room ' + roomCode + ')' : 'Team game (online)'}</button><button onClick={() => setScr({ k: 'db' })}>Question database</button></div>
        {mod && <div className="mu" style={{ marginTop: 8 }}>🛡 Moderator mode is on: you can see every subject. <button style={{ padding: '4px 8px', fontSize: 13 }} onClick={() => setMod(false)}>Exit moderator mode</button></div>}
        {available && <div className="row" style={{ marginTop: 10 }}>{user ? <button onClick={() => setScr({ k: 'friends' })}>Friends{soc && soc.incoming.length + soc.invites.length > 0 ? <span className="bub r">{soc.incoming.length + soc.invites.length}</span> : null}</button> : <button onClick={() => setScr({ k: 'acct' })}>Sign in / create account</button>}</div>}
        <div className="mu">5 s to buzz after a toss-up is read, 20 s on bonuses. Correct toss-up = 4 pts, then a 10-pt bonus. A wrong interrupt costs you 4 and gives the opponent 4. Press W/X/Y/Z to answer, space to buzz.</div>
      </div>
    </div>
    {showSet && <Settings P={P} mutate={mutate} placed={placed} close={() => setShowSet(false)} modTools={() => { setShowSet(false); setScr({ k: 'upload' }) }} />}</>)
}

/** Live seconds-remaining counter. */
function Countdown({ until }: { until: number }) { const [, t] = useState(0); useEffect(() => { const i = setInterval(() => t(x => x + 1), 500); return () => clearInterval(i) }, []); return <>{Math.max(0, Math.ceil((until - Date.now()) / 1000))}s</> }

/** Scoreboard in the style of bowl.science: one row per player, one column per question (what they scored on it), then totals. */
function Scoreboard({ board, log }: { board: BoardRow[]; log: LogRow[] }) {
  if (!board.length) return null
  return <div className="card" style={{ overflowX: 'auto', padding: 8 }}><table className="sbt"><thead><tr><th>Player</th>{log.map(l => <th key={l.n} title={subName(l.sub)}>Q{l.n}</th>)}<th>TU</th><th>Neg</th><th>Bonus</th><th className="tot">Total</th></tr></thead>
    <tbody>{board.map((r, i) => <tr key={r.name}><td>{r.name}</td>{log.map(l => <td key={l.n}>{l.cells[i]}</td>)}<td>{r.tu}</td><td>{r.neg}</td><td>{r.bonus}</td><td className="tot">{r.pts}</td></tr>)}</tbody></table></div>
}

function Game({ o, exit, existing }: { o: Opts; exit: () => void; existing?: Match | null }) {
  const m = useRef<Match>(); if (!m.current) m.current = existing || new Match(o); const M = m.current
  const v = useSyncExternalStore(M.sub, M.get)
  useEffect(() => {
    M.start(); follow(M)
    const kd = (e: KeyboardEvent) => { const tg = e.target as HTMLElement; if (tg && (['INPUT', 'TEXTAREA', 'SELECT'].includes(tg.tagName) || tg.isContentEditable)) return; const k = e.key.toUpperCase(); if (k === 'N' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && o.kind !== 'mp') { const c = M.get(); if (c.phase === 'done' && c.canNext) { e.preventDefault(); M.next() } return } if (e.code === 'Space') { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.(); M.buzz() } else if (k.length === 1 && 'WXYZ'.includes(k)) M.answer(k) }
    const ku = (e: KeyboardEvent) => { const tg = e.target as HTMLElement; if (e.code === 'Space' && !(tg && (['INPUT', 'TEXTAREA', 'SELECT'].includes(tg.tagName) || tg.isContentEditable))) e.preventDefault() } // keep a focused button from also "clicking" when space is released
    addEventListener('keydown', kd); addEventListener('keyup', ku); return () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); unfollow(); if (mp || o.kind === 'place' || M.get().phase === 'ended') M.dispose() }
  }, [])
  const mp = o.kind === 'mp', watching = useWatchers()
  const [editing, setEditing] = useState(false)
  const endMatch = async () => { if (await confirmBox('End this match?', 'Your answers so far are saved in History and your ratings are already updated.', 'End match')) M.end() }
  if (v.phase === 'ended' && v.ended) { const e = v.ended; return <div className="card" style={{ maxWidth: 560, margin: '30px auto' }}><h2 style={{ marginTop: 0 }}>{o.kind === 'bot' ? 'Match over' : 'Practice over'}</h2>
    {o.kind === 'bot' && <div className="big" style={{ textAlign: 'center' }}>You {v.sc[0]} – Bot {v.sc[1]}<div className="mu" style={{ fontSize: 15 }}>{v.sc[0] > v.sc[1] ? 'You win' : v.sc[0] < v.sc[1] ? 'The bot wins' : 'Tied'}</div></div>}
    <div className="rgrid" style={{ margin: '10px 0' }}><div className="card" style={{ margin: 0, textAlign: 'center' }}><div className="mu">Questions</div><b>{e.n}</b></div><div className="card" style={{ margin: 0, textAlign: 'center' }}><div className="mu">Correct</div><b>{e.ok}</b></div><div className="card" style={{ margin: 0, textAlign: 'center' }}><div className="mu">Negs</div><b>{e.neg}</b></div>{o.kind !== 'bot' && <div className="card" style={{ margin: 0, textAlign: 'center' }}><div className="mu">Points</div><b>{v.sc[0]}</b></div>}</div>
    <Recap qs={M.game.qs} />
    <b>Rating changes</b>{e.subs.length ? e.subs.map(s => <div key={s.sub} className="row" style={{ margin: '4px 0' }}><span>{subName(s.sub)}</span><span>{s.from.toFixed(3)} → <b>{s.to.toFixed(3)}</b> <span style={{ color: s.to - s.from >= 0 ? 'var(--ok)' : 'var(--bad)' }}>({s.to - s.from >= 0 ? '+' : ''}{(s.to - s.from).toFixed(3)})</span></span></div>) : <div className="mu">No rated questions were answered, so your ratings didn’t change.</div>}
    <div className="mu" style={{ margin: '8px 0' }}>The match is saved in History, question by question.</div><button className="p" onClick={exit}>Back home</button></div> }
  if (v.phase === 'placed' && v.placed) return <><div className="card" style={{ textAlign: 'center', maxWidth: 560, margin: '30px auto' }}><div className="mu">{subName(o.fix || '')} placement complete</div><div className="big">{v.placed.r.toFixed(3)}</div><div><b>{levelName(v.placed.r)}</b></div>
    <div className="mu">{v.placed.ok}/{v.placed.n} correct · confidence {Math.round(v.placed.conf * 100)}%</div><div className="mu" style={{ marginTop: 6 }}>This test is saved in your History, question by question.</div><button className="p" style={{ marginTop: 10 }} onClick={exit}>Continue</button></div></>
  return <>
    <div className="gbar"><div className="gl"><button onClick={exit}>← {mp || o.kind === 'place' ? 'Leave' : 'Minimize to home'}</button></div>
      <div className="mu gc">{mp ? v.scores.map(s => <span key={s.name}>{s.name} <b>{s.s}</b> · </span>) : o.kind === 'bot' ? <>You <b>{v.sc[0]}</b> – Bot <b>{v.sc[1]}</b> · </> : o.kind === 'place' ? <>Placement · {v.ss.ok}/{v.ss.tu} correct · </> : <>Score <b>{v.sc[0]}</b> · {v.ss.ok}/{v.ss.tu} correct · {v.ss.neg} neg · </>}Q{v.n}</div>
      <div className="gr"><Eye names={watching} />{(o.kind === 'prac' || o.kind === 'bot') && <button onClick={endMatch}>End match</button>}{!mp && ['read','win','ans','bonus'].includes(v.phase) && <button onClick={() => M.togglePause()}>{v.paused ? (o.kind === 'place' ? 'Unpause test' : 'Unpause') : (o.kind === 'place' ? 'Pause test' : 'Pause')}</button>}</div></div>
    {o.kind !== 'place' && o.kind !== 'mp' && <Scoreboard board={v.board} log={v.log} />}
    <div className={'two gsym ' + (v.phase === 'done' ? 'isdone' : 'live')} style={v.paused ? { filter: 'blur(8px)', pointerEvents: 'none', userSelect: 'none' } : undefined}><div><div className="card">{M.q && ['read', 'win', 'ans', 'bonus', 'done'].includes(v.phase) && <KindBanner bonus={v.phase === 'bonus'} mc={!!(v.phase === 'bonus' ? bonusChoices(M.q) : M.q.choices)} />}<div className="mu lbl">{M.q && o.kind !== 'place' && <span className={'fmt ' + (qtypeOf(M.q) === 'pair' ? 'pair' : 'tuonly')} title={qtypeOf(M.q) === 'pair' ? 'A toss-up with its bonus' : 'A toss-up with no bonus; it is still rated'}>{qtypeLabel(M.q)}</span>}{v.tag}{v.phase === 'done' && M.q?.topic ? ` · ${M.q.topic}` : ''}{M.q?.d!=null ? (v.phase === 'bonus' && M.q.bn ? ` · bonus difficulty ${Number(bonusD(M.q)).toFixed(3)}` : ` · difficulty ${Number(M.q.d).toFixed(3)}`) : ''}{isMod() && M.q?.ai ? ` · true ${Number(M.q.d).toFixed(3)} / placement ${Math.min(10, Number(M.q.d) + PLACE_SHIFT).toFixed(3)}` : ''}</div><div className="q"><Tex s={v.text} /></div><div className="track"><i style={{ width: v.pct + '%' }} /></div><div className="mu">{v.status}</div></div>
    {v.canBuzz && <button className="p buzz" onClick={() => M.buzz()}>BUZZ (space)</button>}
    {o.kind === 'place' && ['read', 'win', 'ans'].includes(v.phase) && <button className="idk" onClick={() => M.dontKnow()}>I don’t know</button>}
    {v.ex && <div className="card ex" style={{ marginTop: 10 }}><Tex s={v.ex} auto /></div>}
    </div><div><div className="ch">{v.choices && Object.entries(v.choices).map(([k, t]) => <button key={k} disabled={v.correct !== null} className={v.correct === k ? 'ok' : v.pick === k ? 'no' : ''} onClick={() => M.answer(k)}>{k}) <Tex s={t as string} /></button>)}</div>
    {v.typing && <TypedBox key={v.typing} label={v.typing} onChange={t => M.setDraft(t)} onSubmit={t => M.answerText(t)} />}
    {v.sa && <button className="p buzz" onClick={() => M.submitSA()}>Submit answer (space)</button>}
    {v.mk && v.phase === 'done' && <div className="card"><b>Where you buzzed</b><Marked mk={v.mk} /></div>}
    {v.phase === 'done' && !mp && isMod() && M.q && (editing ? <QuestionEditor q={M.q} onClose={() => setEditing(false)} onSaved={n => { Object.assign(M.q, n); M.set({}) }} /> : <button onClick={() => setEditing(true)}>✏️ Edit question{M.q.ai ? ' / upload to database' : ''}</button>)}
    {v.msg && <div className="card" role="status" aria-live="polite"><b><Tex s={v.msg} /></b>{v.note && <div className="note mu">{v.note}</div>}{v.phase === 'done' && v.canNext && <div className="row" style={{ marginTop: 8 }}><button className="p" onClick={() => M.next()}>Next question →</button></div>}</div>}
    {v.phase === 'error' && v.canNext && <button className="p" onClick={() => M.next()}>Retry</button>}
    {v.phase === 'done' && (o.kind === 'prac' || o.kind === 'bot') && (() => {
      const rec = M.game.qs[M.game.qs.length - 1], can = !!rec && rec.tu === M.q.tu && !rec.reported && !(rec as any).challenged && !(M.q as any).ai
      if (!can) return null
      const run = async (mode: CMode) => {
        const reason = await askText(mode === 'ruling' ? 'Challenge the ruling' : 'Challenge the question', mode === 'ruling' ? 'Why was your answer actually correct? The AI reviews it like an online challenge.' : 'What is wrong with the formatting or the question? If the AI agrees, it does not count toward your rating.'); if (reason === null) return
        (rec as any).challenged = true; toast('The AI is reviewing your challenge…')
        const r = await reviewChallenge(M.q, mode, rec.given, reason)
        if (!r) { (rec as any).challenged = false; return void toast('The AI could not rule on that. Try again.', false) }
        if (mode === 'format') void fileReport({ key: qkey(M.q), question: M.q.tu, answer: M.q.ans, source: M.q.pk || M.q.src || '', sub: M.q.sub, difficulty: M.q.d, at: Date.now(), note: `Format challenge: ${reason || 'no reason given'}`, gameId: M.game.id }, { genuine: r.overturn, reason: r.reason }, true)
        if (!r.overturn) return void toast('Challenge rejected: ' + r.reason, false)
        if (mode === 'ruling') { const net = applyRulingOverturn(M, o.mutate, rec); toast(`Ruling overturned: ${r.reason} Rating change now ${net >= 0 ? '+' : ''}${net.toFixed(3)}.`) }
        else { const d = applyFormatOverturn(M, o.mutate, rec); toast(`Question marked flawed: ${r.reason}${d ? ` Rating change of ${d >= 0 ? '+' : ''}${d.toFixed(3)} reversed.` : ''}`) }
        updateGame(accGet() || '', M.game)
      }
      return <>{!rec.ok && !rec.noBuzz && <button onClick={() => run('ruling')} title="Ask the AI to review whether your answer should have been marked correct">Challenge ruling</button>}<button onClick={() => run('format')} title="Ask the AI whether the question is flawed; if so it will not count">Challenge question</button></>
    })()}
    {v.phase === 'done' && <button onClick={async () => {
      const keys: string[] = (() => { try { return JSON.parse(localStorage.getItem('bl-reported-question-keys') || '[]') } catch { return [] } })()
      if (keys.includes(M.q.tu)) { toast('This question is already reported.'); return }
      const note = await askText('Report this question', 'Describe the issue (incorrect answer, typo, ambiguity, difficulty, etc.).'); if (note === null) return
      const out = await fileReport({ key: qkey(M.q), question: M.q.tu, answer: M.q.ans, source: M.q.pk || M.q.src || '', sub: M.q.sub, difficulty: M.q.d, at: Date.now(), note, gameId: M.game.id })
      if (out.filed) { keys.push(M.q.tu); try { localStorage.setItem('bl-reported-question-keys', JSON.stringify(keys)) } catch { /* ignore */ } void autoFixReports().catch(() => {}) }
      toast(out.msg, out.filed)
    }}>Report this question</button>}</div></div>
  </>
}

/** Every topic the player has answered: filter by subject, search, sort, and see accuracy at a glance. */
function Topics_({ P, exit, weak, clearTopics }: { P: Profile; exit: () => void; weak: () => void; clearTopics: () => void }) {
  const [ex, setEx] = useState('')
  const [sb, setSb] = useState('all'), [sort, setSort] = useState<'weak' | 'strong' | 'most'>('weak'), [q, setQ] = useState('')
  const all = Object.entries(P.t || {}).filter(([, v]) => v.a > 0).map(([k, v]) => { const i = k.indexOf(':'); return { k, sub: k.slice(0, i), name: k.slice(i + 1), a: v.a, c: v.c, r: (v.c + 1) / (v.a + 2) } })
  const rows = all.filter(x => (sb === 'all' || x.sub === sb) && x.name.toLowerCase().includes(q.trim().toLowerCase())).sort((x, y) => sort === 'most' ? y.a - x.a || x.r - y.r : sort === 'weak' ? x.r - y.r || y.a - x.a : y.r - x.r || y.a - x.a)
  const subs = ALL_SUBJECTS.filter(([k]) => all.some(x => x.sub === k)), tot = rows.reduce((n, x) => n + x.a, 0), ok = rows.reduce((n, x) => n + x.c, 0)
  const chip = (on: boolean, t: string, f: () => void, k: string) => <button key={k} className={on ? 'p' : ''} style={{ padding: '3px 10px', fontSize: 13 }} onClick={f}>{t}</button>
  return <><div className="row"><button onClick={exit}>← Home</button></div><h1>Topics</h1>
    <div className="card">
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{chip(sb === 'all', 'All', () => setSb('all'), 'all')}{subs.map(([k, n]) => chip(sb === k, n, () => setSb(k), k))}</div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6, margin: '8px 0', alignItems: 'center' }}>{chip(sort === 'weak', 'Weakest', () => setSort('weak'), 'w')}{chip(sort === 'strong', 'Strongest', () => setSort('strong'), 's')}{chip(sort === 'most', 'Most practiced', () => setSort('most'), 'm')}<input placeholder="Search topics" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 160 }} /></div>
      <div className="mu" style={{ marginBottom: 6 }}>{rows.length.toLocaleString()} topic{rows.length === 1 ? '' : 's'}{tot ? ` · ${Math.round(ok / tot * 100)}% correct over ${tot.toLocaleString()} answers` : ''}</div>
      {rows.length ? rows.map(x => { const p = Math.round(x.c / x.a * 100); return <div key={x.k} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(80px,1fr) 96px', gap: 10, alignItems: 'center', padding: '5px 0', borderTop: '1px solid color-mix(in srgb, var(--mu) 18%, transparent)' }}>
        <div style={{ minWidth: 0 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.name}</div><div className="mu" style={{ fontSize: 12 }}>{subName(x.sub as any)}</div></div>
        <div style={{ height: 10, borderRadius: 5, background: 'color-mix(in srgb, var(--mu) 18%, transparent)' }}><div style={{ width: p + '%', height: '100%', borderRadius: 5, background: p >= 70 ? 'var(--ok)' : p >= 40 ? '#d97706' : 'var(--bad)' }} /></div>
        <span className="mu" style={{ textAlign: 'right' }}>{p}% · {x.c}/{x.a}</span></div> }) : <div className="mu">{all.length ? 'No topics match.' : 'Answer a few questions and your topics will appear here.'}</div>}
    </div>
    <div className="row"><button className="p" onClick={weak}>Practice my weakest topic</button><button onClick={async () => { setEx('Analyzing…'); try { await coach(`You coach a high-school Science Bowl player. Given their data, summarize strengths and weaknesses by topic, spot patterns (e.g. negging too much, slow buzzes), and give a concrete 3-step study plan. Under 220 words, plain text.\nRatings (0-10): ${JSON.stringify(P.r)}\nOverall: ${JSON.stringify(P.st)}\nTopics (a=attempts,c=correct): ${JSON.stringify(P.t)}`, setEx) } catch { setEx('AI analysis unavailable.') } }}>AI analysis</button>{all.length > 0 && <button onClick={clearTopics} title="Erase this topic history. Your ratings are not changed.">Clear topic history</button>}</div>
    {ex && <div className="card ex">{ex}</div>}</>
}

function Profile_({ P, exit, user, mutate }: { P: Profile; exit: () => void; user: string; mutate: (f: (P: Profile) => void) => void }) {
  const st = P.st
  return <><div className="row"><button onClick={exit}>← Home</button></div><h1>{P.name || 'Your'} profile</h1>
    <div className="card"><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 8 }}>{store.subjects().map(s => <div key={s} style={{ padding: '6px 10px', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--mu) 30%, transparent)' }}><div className="mu" style={{ fontSize: 12.5 }}>{subName(s)}</div><b style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{(P.r[s] ?? 5).toFixed(3)}</b><span className="mu" style={{ fontSize: 12 }}> · {P.n[s] || 0} rated</span></div>)}</div>
      <div className="mu" style={{ marginTop: 8 }}>{st.tu} toss-ups · {st.tu ? Math.round(st.ok / st.tu * 100) : 0}% correct · {st.neg} negs · avg speed score {(st.tu ? st.tm / st.tu : 0).toFixed(2)}</div></div>
    <div className="three"><div className="card"><b>Rating by subject</b><Hex size={230} series={[{ name: 'You', color: 'var(--ac)', vals: Object.fromEntries(ALL_SUBJECTS.map(([k]) => [k, confOf(P.n[k] || 0) > 0 ? P.r[k] ?? 5 : null])) }]} /></div><div className="card"><b>How the overall rating is built</b><OverallCalc P={P} /></div><div className="card"><b>Performance by subject</b><PerfBars P={P} /></div></div>
    <h2>How each subject’s rating is built</h2><div className="card"><SubjectBuild P={P} user={user} mutate={mutate} /></div></>
}

function Upload({ exit, mutate }: { exit: () => void; mutate: (f: (P: Profile) => void) => void }) {
  const user = accGet(), [ok, setOk] = useState(API ? isModAccount() : isMod()), [subs, setSubs] = useState(store.subjects()), [paste, setPaste] = useState(''), [log, setLog] = useState(''), [par, setPar] = useState(getScanPar()), [note, setNote] = useState(''), [nq, setNq] = useState(''), [, tick] = useState(0), [tab, setTabS] = useState(() => { try { return sessionStorage.getItem('bl-mod-tab') || 'overview' } catch { return 'overview' } })
  const job = useSyncExternalStore(jobSub, jobGet), rr = useSyncExternalStore(rjSub, rjGet)
  useEffect(() => {
    if (API ? isModAccount() : isMod()) { if (API) setMod(true); return }
    // Signed-in moderator accounts get in with no code word; the server still checks every moderator action.
    if (isModAccount()) { setMod(true); setOk(true); return }
    if (API) { tell('Moderator accounts only', user ? 'Your account is not a moderator account. Ask a moderator to promote it.' : 'Sign in with a moderator account to use these tools.').then(exit); return }
    // No server connected (local-only use): fall back to the old code word. This is NOT secure; it only keeps casual visitors out.
    askText('Moderator access', 'Enter the moderator code word.', 'password').then(w => { if ((w || '').trim().toLowerCase() === 'potato') { setMod(true); setOk(true) } else tell('Access denied', 'That code word is not correct.').then(exit) })
  }, [])
  if (!ok) return null
  const bank = store.bank(), unpub = store.localBank().length, rated = bank.filter(q => q.dr).length
  const toggle = (s: string) => { const n = subs.includes(s) ? subs.filter(x => x !== s) : [...subs, s]; if (!n.length) return; setSubs(n); store.setSubjects(n) }
  /** Picking files starts the scan right away: files are opened one by one in the background, so hundreds can be queued at once. */
  const load = (fl: FileList | null, el: HTMLInputElement) => {
    const fs = Array.from((fl || []) as ArrayLike<File>).filter(f => /\.(pdf|txt|md|csv|tsv|json)$/i.test(f.name) && !/^\./.test(f.name)); el.value = ''
    if (!fs.length) return setLog('No supported files found (PDF, TXT, MD, CSV, JSON).')
    startScan(fs.map(f => ({ name: f.name.replace(/\.[^.]+$/, ''), read: () => /\.pdf$/i.test(f.name) ? pdfText(f) : f.text(), note: note.trim() || undefined })))
    setLog(`${fs.length} file(s) added to the scan. Files that were already scanned are skipped. You can leave this screen; progress shows at the top of every page.`)
  }
  const go = () => { if (startScan([{ name: 'pasted-' + new Date().toISOString().slice(0, 10), read: async () => paste, note: note.trim() || undefined }])) { setPaste(''); setLog('Pasted text added to the scan.') } }
  const ICON: Record<string, string> = { queued: '🕑', reading: '📖', scanning: '⏳', done: '✅', partial: '⚠️', failed: '❌', skipped: '⏭️', stopped: '⏹️' }
  const LAB: Record<string, string> = { queued: 'waiting in line', reading: 'opening file', scanning: 'scanning', done: 'scanned', partial: 'scanned, but some parts failed', failed: 'failed', skipped: 'already scanned (skipped)', stopped: 'stopped' }
  const RANK: Record<string, number> = { scanning: 0, reading: 1, queued: 2, failed: 3, partial: 3, stopped: 4, done: 5, skipped: 6 }
  const cnt = (...s: string[]) => job.rows.filter(r => s.includes(r.state)).length
  /** One card of the moderator grid: numbered badge, title, one-line summary, then the body; the footer (buttons) always sits at the bottom so paired cards line up. */
  const ICONS: Record<string, string> = { '01': '👥', '02': '📤', '03': '🔍', '04': '📊', '05': '📁', '06': '🗑', '07': '✏️', '08': '🚩', '17': '📜', '18': '🤖', '19': '🔑', '09': '📝', '10': '♻️', '11': '🔑', '12': '🧬', '13': '↩️', '14': '🛡', '16': '🎟', '↻': '⏳', '!': '⚠️' }
  const ORDER: Record<string, number> = { '↻': -2, '!': -1, '08': 1, '17': 2, '01': 10, '10': 11, '11': 12, '14': 13, '15': 14, '16': 15, '18': 16, '19': 17, '03': 20, '04': 21, '12': 22, '13': 23, '05': 24, '07': 25, '09': 26, '02': 30, '06': 31 }
  /** Which tab each tool card lives on: only the open tab's cards are shown, so the page stays short. */
  const TAB: Record<string, string> = { '↻': 'scan', '!': 'scan', '03': 'scan', '04': 'scan', '12': 'dupes', '13': 'dupes', '05': 'data', '07': 'data', '09': 'data', '08': 'reports', '17': 'reports', '18': 'ai', '19': 'ai', '01': 'players', '10': 'players', '11': 'players', '14': 'accounts', '15': 'accounts', '16': 'guests', '02': 'publish', '06': 'publish' }
  const setTab = (k: string) => { setTabS(k); try { sessionStorage.setItem('bl-mod-tab', k) } catch { /* private mode */ } window.scrollTo?.({ top: 0 }) }
  const TABS: [string, string][] = [['overview', 'Overview'], ['scan', 'Scan & rate'], ['dupes', 'Duplicates'], ['data', 'Database'], ['reports', 'Reports'], ['publish', 'Publish'], ['players', 'Players'], ['accounts', 'Accounts'], ['guests', 'Guest codes'], ['ai', 'AI']]
  /** One collapsible tool card. Cards are grouped by CSS order into Reports / Players / Questions / Publishing. */
  const M = (n: string, title: string, sub: ReactNode, body: ReactNode, foot?: ReactNode, wide = false) => (TAB[n] ?? 'overview') !== tab ? null : <details key={n} className={'card mcard' + (wide ? ' wide' : '')} style={{ order: ORDER[n] ?? 50 }} open><summary className="mhead"><span className="mnum">{ICONS[n] || n}</span><div><h3>{title}</h3><span className="mu">{sub}</span></div></summary>{body}{foot ? <div className="mfoot">{foot}</div> : null}</details>
  const progress = job.rows.length > 0 && M('↻', 'Scan progress', `${job.rows.length} file(s) · ${job.added} questions found${job.running ? '' : ' · scan finished'}`, <>
    <div className="mu" style={{ marginBottom: 8 }}>✅ {cnt('done')} scanned · ⏳ {cnt('reading', 'scanning')} in progress · 🕑 {cnt('queued')} waiting · ⚠️ {cnt('partial', 'failed')} with problems · ⏭️ {cnt('skipped')} skipped</div>
    <div className="bar"><i style={{ width: (job.total ? Math.round(job.done / job.total * 100) : 0) + '%' }} /></div>
    <div className="scroll" style={{ marginTop: 10 }}>{[...job.rows].sort((a, b) => RANK[a.state] - RANK[b.state]).map(r => <div key={r.name} style={{ margin: '6px 0', fontSize: 14 }}>
      <div>{ICON[r.state]} <b>{r.name}</b> <span className="mu">— {LAB[r.state]}{r.parts ? ` · part ${r.partsDone}/${r.parts}` : ''}{r.added ? ` · ${r.added} questions` : ''}{r.badParts ? ` · ${r.badParts} failed part(s)` : ''}{r.note ? ` · ${r.note}` : ''}</span></div>
      {r.state === 'scanning' && r.parts > 0 && <div className="bar" style={{ height: 4 }}><i style={{ height: 4, width: Math.round(r.partsDone / r.parts * 100) + '%' }} /></div>}</div>)}</div></>, undefined, true)
  const failedCard = (job.bad.length > 0 || job.failed > 0) && M('!', 'Parts that still fail', job.bad.length > 0 ? 'These parts failed 3 times in a row (AI errors or rate limits). Retrying runs only these parts.' : `${job.failed} file(s) could not be opened or had no readable text (shown with ❌ above). Re-pick them to try again.`,
    job.bad.length > 0 ? <><div className="scroll" style={{ maxHeight: 180, fontSize: 14 }}>{job.bad.map((b, i) => <div key={i}>❌ {b.file} — part {b.part} of {b.of} <span className="mu">({b.err})</span></div>)}</div>
      <div className="mu" style={{ marginTop: 8 }}>If you reload the page this list is forgotten. Re-pick the same files and any file with failures is scanned again; files that fully succeeded are skipped.</div></> : null,
    job.bad.length > 0 ? <button className="p" onClick={() => retryFailed()}>Retry {job.bad.length} failed part(s)</button> : undefined, true)
  const exp = (onlyNew: boolean) => {
    const qs = (onlyNew ? store.localBank() : store.all()).map(q => q.dr ? q : (({ d, dr, ...r }) => r as typeof q)(q)), used = new Set(qs.map(q => q.pk)), all = store.notes()
    const out = { subjects: subs, removed: store.removed(), notes: Object.fromEntries(Object.entries(all).filter(([k]) => used.has(k))), meta: Object.fromEntries(Object.entries(store.meta()).filter(([k]) => used.has(k))), qs }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })); a.download = onlyNew ? `packets-${new Date().toISOString().slice(0, 10)}.json` : 'bank.json'; a.click()
  }
  const clear = async () => {
    if (!unpub) return void tell('Nothing to clear', 'There are no unpublished packets in this browser.')
    if (await confirmBox('Clear all unpublished packets?', `This permanently deletes ${unpub.toLocaleString()} scanned questions that are saved only in this browser. Packets published as .json files in the public folder are not touched.`, 'Delete them')) { store.clearLocal(); tick(x => x + 1); toast('Unpublished packets cleared.') }
  }
  const pks = [...new Set(bank.map(q => q.pk).filter(Boolean) as string[])].filter(p => !nq || p.toLowerCase().includes(nq.toLowerCase())).sort(), notes = store.notes()
  const buckets = Array.from({ length: 11 }, (_, k) => bank.filter(q => q.dr && Math.round(q.d) === k).length), top = Math.max(1, ...buckets)
  const mean = rated ? bank.filter(q => q.dr).reduce((a, q) => a + q.d, 0) / rated : null
  const stat = (k: string, v: string, note: string) => <div className="card modstat"><span className="lbl">{k}</span><div className="big">{v}</div><div className="mu">{note}</div></div>
  return <><div><button onClick={exit} style={{ flex: 'none' }}>← Home</button></div>
    <div className="modhero"><div><h1>Moderator tools</h1><div className="mu">Choose subjects, scan packets, rate difficulty and publish the question bank for everyone.</div></div>
      <span className="modbadge">Moderator mode on<button onClick={() => { setMod(false); exit() }}>Exit</button></span></div>
    <nav className="modtabs" role="tablist" aria-label="Moderator tools sections">{TABS.map(([k, n]) => <Fragment key={k}>{({ overview: 'Start', scan: 'Questions', players: 'People', ai: 'System' } as Record<string, string>)[k] && <span className="modgroup" aria-hidden="true">{({ overview: 'Start', scan: 'Questions', players: 'People', ai: 'System' } as Record<string, string>)[k]}</span>}<button role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}{k === 'scan' && (job.running || rr.running) ? <i className="mtdot" title="Running" /> : null}{k === 'publish' && unpub > 0 ? <span className="mtcount">{unpub.toLocaleString()}</span> : null}</button></Fragment>)}</nav>
    {tab === 'overview' && <><div className="modstats">{stat('Questions', bank.length.toLocaleString(), `${subs.length} of ${ALL_SUBJECTS.length} subjects on · ${(store.all().length - bank.length).toLocaleString()} miscellaneous (unrated)`)}{stat('Rated', rated.toLocaleString(), `${bank.length ? Math.round(rated / bank.length * 100) : 0}% of the bank`)}{stat('Unpublished', unpub.toLocaleString(), 'saved only in this browser')}{stat('Mean difficulty', mean === null ? '–' : mean.toFixed(3), 'across rated questions')}</div>
      {(job.running || rr.running) && <div className="card" style={{ margin: '0 0 14px', padding: 12 }}>{job.running ? `Scanning packets: ${job.done} of ${job.total} files done` : `Rating questions: ${rr.done.toLocaleString()} of ${rr.total.toLocaleString()}`} <button style={{ marginLeft: 8, padding: '4px 10px', fontSize: 13 }} onClick={() => setTab('scan')}>Open</button></div>}
      <NeedsAttention unpub={unpub} unrated={bank.length - rated} badMc={bank.filter(q => q.choices && !q.choices[q.ans]).length} open={t => setTab(t)} />
      <div className="modnav">{([['scan', 'Scan & rate', `${rated.toLocaleString()} of ${bank.length.toLocaleString()} questions are rated. Scan new packets and rate difficulty.`], ['dupes', 'Duplicates', `Find nearly identical questions and merge them${store.merges().length ? ` · ${store.merges().length.toLocaleString()} merged so far` : ''}.`], ['data', 'Database', 'Packet titles, packet notes and the published files list.'], ['reports', 'Reports', 'Questions that players reported.'], ['players', 'Players', 'Subjects, subject access and rating resets.'], ['accounts', 'Accounts', 'Every account and the moderator accounts.'], ['guests', 'Guest codes', 'Time-limited access codes for visitors.'], ['ai', 'AI', 'The AI key queue and whether each key works.'], ['publish', 'Publish', unpub ? `${unpub.toLocaleString()} unpublished questions waiting to be downloaded.` : 'Download the bank to publish it.']] as [string, string, string][]).map(([k, n, d]) => <button key={k} className="card" onClick={() => setTab(k)}><b>{n}</b><span className="mu">{d}</span></button>)}</div></>}
    <div className="modgrid">
      {M('01', 'Subjects you can use', 'Everyone else only gets Math and Physics. Each enabled subject gets its own rating and placement test.',
        <div>{ALL_SUBJECTS.map(([k, n]) => <label key={k} className="chk"><input type="checkbox" checked={subs.includes(k)} onChange={() => toggle(k)} />{n}<span className="mu">{bank.filter(q => q.sub === k).length.toLocaleString()} questions</span></label>)}</div>)}
      {M('02', 'Publish packets', 'Share the questions you scanned with everyone who opens the site.',
        <>{store.full() && <div className="no" style={{ border: 0, margin: '0 0 8px' }}>⚠ Browser storage is full: download your packets now, or they disappear when you close the tab.</div>}
          <div role="group" aria-label="Pre-publish checks" style={{ margin: '0 0 10px' }}><b>Pre-publish checks</b>
            {([['Every multiple-choice answer matches a choice', bank.filter(q => q.choices && !q.choices[q.ans]).length], ['Every question has a difficulty rating', bank.length - rated]] as const).map(([n, bad]) => <div key={n} className="mu">{bad ? `⚠ ${n}: ${bad.toLocaleString()} to fix` : `✓ ${n}`}</div>)}</div>
          <ol className="mu">
            <li>Click <b>Download new packets</b> (only what isn’t published yet) or <b>Download everything</b>.</li>
            <li>On github.com open your repository, then the <b>public</b> folder. If there isn’t one: <b>Add file → Create new file</b>, type <code>public/readme.txt</code> and commit.</li>
            <li>Click <b>Add file → Upload files</b> and drag in the <code>.json</code> file(s). <b>Every readable .json question file in <code>public</code> is loaded automatically</b>, so you can add as many as you like. Click <b>Commit changes</b>.</li>
            <li>Wait about a minute for the green check under the <b>Actions</b> tab, then reload the site.</li>
            <li>If you merged duplicates or changed ratings, <b>delete the older .json files</b> from <code>public</code> (or replace them with the new download). Questions that were merged away are listed inside the new file and stay hidden, but an old file can still bring back its old ratings.</li></ol></>,
        <div className="row"><button className="p" disabled={!unpub} onClick={() => exp(true)}>Download new packets ({unpub.toLocaleString()})</button><button onClick={() => exp(false)}>Download everything ({bank.length.toLocaleString()})</button></div>)}
      {M('03', 'Scan packets', 'Pick files or a whole folder: scanning starts at once and runs in the background. PDF, TXT, MD, CSV and JSON work.',
        <>
          <label className="mu" style={{ display: 'block' }}>Note for the scanner (optional, saved with every packet you add next)<textarea rows={3} placeholder="Where these packets are from and how to read them, e.g. “NSB 2019 Regionals. Questions are labelled TOSS-UP and BONUS. Answers follow ANSWER:.”" style={{ width: '100%', boxSizing: 'border-box', marginTop: 4 }} value={note} onChange={e => setNote(e.target.value)} /></label>
          <div className="row" style={{ margin: '10px 0' }}><label className="mu">Files<input type="file" multiple accept=".pdf,.txt,.md,.csv,.tsv,.json" style={{ width: '100%', boxSizing: 'border-box' }} onChange={e => load(e.target.files, e.target)} /></label>
            <label className="mu">A whole folder<input type="file" multiple style={{ width: '100%', boxSizing: 'border-box' }} {...({ webkitdirectory: '' } as any)} onChange={e => load(e.target.files, e.target)} /></label></div>
          <label className="mu" style={{ display: 'block' }}>Speed: AI requests at once <select value={par} onChange={e => { setPar(+e.target.value); setScanPar(+e.target.value) }}>{[4, 6, 10, 16, 24].map(n => <option key={n}>{n}</option>)}</select> <span>(higher is faster; it slows itself down if the AI starts refusing requests)</span></label>
          <textarea rows={4} placeholder="…or paste packet text here" style={{ width: '100%', boxSizing: 'border-box', marginTop: 10 }} value={paste} onChange={e => setPaste(e.target.value)} /></>,
        <><button className="p" disabled={!paste.trim()} style={{ width: '100%' }} onClick={go}>{job.running ? 'Add pasted text to the queue' : 'Scan pasted text'}</button>{log && <div className="mu" style={{ marginTop: 8 }}>{log}</div>}</>)}
      {M('04', 'Rate question difficulty', 'The AI rates how hard each question is to answer, to the nearest thousandth, and marks the earliest realistic buzz point.',
        <><div className="mu" style={{ marginBottom: 10 }}>{rated.toLocaleString()} of {bank.length.toLocaleString()} questions are rated (difficulty runs from 0 to 10). It works 20 at a time and saves as it goes, so you can stop and continue later. <b>Fix long subtopics</b> has the AI rename subtopics of 5+ words to a short name (until then the first few key words are used). <b>Fix chemistry notation</b> asks the AI whether digits like the 2 in H2O or Ca2+ are subscripts, charges or exponents (outside chemistry, x2 or w2 is always shown as an exponent).</div>
          {rated > 0 && <div className="hist" aria-label="Rated questions per difficulty level">{buckets.map((n, k) => <div className="tb" key={k}><span>{k}</span><div className="bar"><i style={{ width: n ? Math.max(1, Math.round(n / top * 100)) + '%' : 0 }} /></div><span className="mu">{n.toLocaleString()}</span></div>)}</div>}
          {rr.running && <><div className="bar" style={{ margin: '4px 0 8px' }}><i style={{ width: Math.round(rr.done / Math.max(1, rr.total) * 100) + '%' }} /></div><div className="mu">{rr.done.toLocaleString()} of {rr.total.toLocaleString()} checked · {rr.rated.toLocaleString()} rated{rr.failed ? ` · ${rr.failed.toLocaleString()} failed` : ''}{rr.pauseUntil > Date.now() && <> · ⏸ Gemini’s rate limit was hit; unpausing in <b><Countdown until={rr.pauseUntil} /></b></>}</div></>}
          {rr.msg && !rr.running && <div className="mu">{rr.msg}</div>}</>,
        <>{rr.running ? <button onClick={stopRerate} style={{ width: '100%' }}>Stop</button>
          : <div className="row"><button className="p" disabled={rated >= bank.length} onClick={() => startRerate('unrated')}>Rate the {(bank.length - rated).toLocaleString()} unrated</button><button className="no" onClick={async () => { if (await confirmBox('Delete all saved ratings?', 'This permanently clears every AI difficulty rating and buzz-point marking saved in this browser. Your question bank and player ratings are not deleted.', 'Delete all ratings')) { store.clearRates(); tick(x => x + 1); toast('All browser-saved question ratings deleted.') } }}>Delete all saved ratings</button><button disabled={!bank.some(bonusTodo)} title="Older banks stored one difficulty per pair. This rates each bonus on its own and leaves toss-up ratings alone." onClick={() => startRerate('bonus')}>Rate bonuses ({bank.filter(bonusTodo).length.toLocaleString()})</button><button disabled={!bank.some(q => !q.eb)} onClick={() => startRerate('eb')}>Mark buzz points ({bank.filter(q => !q.eb).length.toLocaleString()})</button><button disabled={!bank.some(chemTodo)} onClick={() => startRerate('chem')}>Fix chemistry notation ({bank.filter(chemTodo).length.toLocaleString()})</button><button disabled={!bank.some(topicTodo)} title="Subtopics must be under 5 words. The AI renames the long ones (e.g. a copied sentence) to a short name like Linear algebra." onClick={() => startRerate('topic')}>Fix long subtopics ({bank.filter(topicTodo).length.toLocaleString()})</button></div>}
          <div className="mu" style={{ marginTop: 8 }}>Ratings are saved in this browser. To give them to everyone, use <b>Download everything</b> and upload that file to <code>public</code>.</div></>)}
      {progress}{failedCard}
      {M('05', 'Files in the public folder', 'Every readable .json question file in public/ is loaded automatically. Files the site couldn’t read are listed here.',
        <div className="scroll">{loadReport().length ? loadReport().map(x => <div key={x.file} style={{ fontSize: 14, margin: '4px 0' }}>{x.ok ? '✅' : '❌'} {x.file} <span className="mu">— {x.msg}</span></div>) : <div className="mu">None loaded.</div>}</div>)}
      {M('06', 'Clear unpublished packets', `Removes every packet scanned in this browser that isn’t published as a .json file yet (${unpub.toLocaleString()} questions). Published packets in the public folder are never touched.`, null,
        <button className="no" style={{ width: '100%' }} onClick={clear}>Clear unpublished packets…</button>)}
      {M('07', 'Edit database titles', <>Change the source, year, set or round shown for a packet. Edits apply at once in this browser; use <b>Download everything</b> to show them to everyone.</>, <MetaEditor />)}
      {M('08', 'Reported questions', 'Reports from every player are stored on the server and listed here (plus any made in this browser).', <ModReports />, undefined, true)}
      {M('18', 'AI keys', 'The AI keys in the order they are used, and whether each one is working right now.', <ModAI />)}
      {M('19', 'Drive key', 'Check that the Google Drive key works and can read the source folder.', <ModDrive />)}
      {M('17', 'Report log', 'Everything that happens to reports: new reports, AI reviews, recoveries from the source folder and moderator actions. Shared by all moderators.', <ModReportLog />, undefined, true)}
      {M('12', 'Find and merge duplicates', 'Look for nearly identical questions and merge them into one, choosing the merged rating from the ratings of the copies.', <DuplicateFinder />, undefined, true)}
      {M('13', 'Merge history', 'Every merge made in this browser, each with Undo.', <MergeHistory />, undefined, true)}
      {M('15', 'All accounts', 'See every account on the server and who is active right now. Deactivate an account to sign it out and block it, reactivate it later, or delete it for good.', <ModUsers />, undefined, true)}
      {M('16', 'Guest codes', 'Make a code that gives someone access for a set number of hrs (up to 24). You choose the code and the hrs, and can extend it later.', <ModGuestCodes />)}
      {M('14', 'Moderator accounts', 'Give other accounts the gold moderator badge and these tools, or take them away.', <ModAccounts />)}
      {M('11', 'Subject access for accounts', 'Switch subjects on, or restrict them, for specific usernames. Restricting always wins; “default” follows the site-wide setting.', <ModAccess />)}
      {M('10', 'Reset a player’s rating', 'Puts one subject back to a fresh start: rating 5.000, confidence 0%, placement test needed again.', <ModReset mutate={mutate} />)}
      {M('09', 'Packet notes', 'Write where a packet is from and how to read it. The note is saved with the packet, shown in the Question database, and given to the AI whenever that packet is scanned.',
        <><input placeholder="Search packets" style={{ width: '100%', boxSizing: 'border-box', marginBottom: 8 }} value={nq} onChange={e => setNq(e.target.value)} />
          <div className="scroll" style={{ maxHeight: 420 }}>{pks.slice(0, 40).map(p => <div key={p} style={{ margin: '8px 0' }}><div style={{ fontSize: 14 }}><b>{p}</b></div><textarea key={p + (notes[p] || '')} defaultValue={notes[p] || ''} rows={2} placeholder="Note…" style={{ width: '100%', boxSizing: 'border-box' }} onBlur={e => { if (e.target.value.trim() !== (notes[p] || '').trim()) { store.setNote(p, e.target.value); tick(x => x + 1) } }} /></div>)}{pks.length > 40 && <div className="mu">Showing 40 of {pks.length}. Search to narrow the list.</div>}</div></>)}
    </div></>
}

function Account({ exit, done }: { exit: () => void; done: (name: string) => Promise<void> }) {
  const [mode, setMode] = useState<'login' | 'register'>('login'), [u, setU] = useState(''), [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return
    if (mode === 'register' && pw !== pw2) return setErr('The two passwords don’t match.')
    setBusy(true); setErr('')
    try { await done(await signIn(mode, u, pw)) } catch (x: any) { setErr(x.message); setBusy(false) }
  }
  return <><div className="row"><button onClick={exit}>← Home</button></div><h1>{mode === 'login' ? 'Sign in' : 'Create account'}</h1>
    <form className="card" onSubmit={submit} style={{ maxWidth: 420 }}>
      <div className="mu">An account saves your ratings and stats so they follow you to any device, and lets you add friends.</div>
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
        <input placeholder="Username" autoComplete="username" autoCapitalize="none" maxLength={20} value={u} onChange={e => setU(e.target.value)} />
        <input type="password" placeholder="Password (8+ characters)" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={e => setPw(e.target.value)} />
        {mode === 'register' && <input type="password" placeholder="Repeat password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />}
        <button className="p" type="submit" disabled={busy || !u || !pw}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <div className="no" style={{ minHeight: 20, border: 0, fontSize: 14 }} role="alert">{err}</div>
        <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr('') }}>{mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}</button></div>
      <div className="mu" style={{ marginTop: 8 }}>Usernames are 3–20 letters, numbers or underscores. There’s no password recovery, so choose one you’ll remember.</div></form></>
}

function Friends({ watch, soc, reload, exit, join, room, accept }: { watch: (f: Friend) => void; soc: Social | null; reload: () => void; exit: () => void; join: (room: string) => void; room: string; accept: (i: { id: number; room: string; kind?: string }) => void }) {
  const [to, setTo] = useState(''), [msg, setMsg] = useState(''), [sure, setSure] = useState('')
  const act = async (a: 'request' | 'accept' | 'decline' | 'remove', who: string) => { setMsg(''); try { const r: any = await friendAction(a, who); if (a === 'request') { setTo(''); setMsg(r.accepted ? `You and @${who} are now friends.` : `Request sent to @${who}.`) } } catch (e: any) { setMsg(e.message) } setSure(''); reload() }
  useEffect(() => { reload(); const t = setInterval(reload, 30000); return () => clearInterval(t) }, []) // keeps "online" and "last online" current
  // invite a friend to the room you are in, or open a new room and invite them to it
  const play = async (who: string) => { setMsg(''); const code = room || Math.random().toString(36).slice(2, 6).toUpperCase(); try { await invite(who, code); if (room) setMsg(`Invited @${who} to room ${code}.`); else join(code) } catch (e: any) { setMsg(e.message) } }
  const challenge = async (who: string) => { setMsg(''); try { await invite(who, Math.random().toString(36).slice(2, 6).toUpperCase(), 'duel'); setMsg(`1v1 request sent to @${who}. The room opens by itself when they accept.`); reload() } catch (e: any) { setMsg(e.message) } }
  return <><div className="row"><button onClick={exit}>← Home</button></div><h1>Friends</h1>
    <div className="home"><div>
      <div className="card"><b>Add a friend</b><form className="row" style={{ marginTop: 8 }} onSubmit={e => { e.preventDefault(); if (to.trim()) act('request', to.trim().toLowerCase()) }}><input placeholder="Their username" autoCapitalize="none" value={to} onChange={e => setTo(e.target.value)} style={{ flex: 3 }} /><button className="p" type="submit">Send request</button></form>
        {msg && <div className="mu" style={{ marginTop: 6 }}>{msg}</div>}</div>
      {soc && soc.invites.length > 0 && <div className="card"><b>Game invites</b>{soc.invites.map(i => <div className="row" key={i.id} style={{ margin: '6px 0' }}><span>@{i.frm}<ModBadge name={i.frm} /> · {i.kind === 'duel' ? '⚔️ wants a 1v1' : <>room <b>{i.room}</b></>}</span><button className="p" onClick={() => accept(i)}>{i.kind === 'duel' ? 'Accept' : 'Join'}</button><button onClick={() => dismissInvite(i.id).then(reload)}>Dismiss</button></div>)}</div>}
      {soc?.duels && soc.duels.length > 0 && <div className="card"><b>Your 1v1 requests</b>{soc.duels.map(d => <div className="row" key={d.id} style={{ margin: '6px 0', alignItems: 'center' }}><span>⚔️ Waiting for @{d.too}…</span><button onClick={() => dismissInvite(d.id).then(reload)}>Cancel</button></div>)}<div className="mu">Requests expire after 10 minutes.</div></div>}
      {soc && soc.incoming.length > 0 && <div className="card"><b>Friend requests</b>{soc.incoming.map(n => <div className="row" key={n} style={{ margin: '6px 0' }}><span>@{n}<ModBadge name={n} /></span><button className="p" onClick={() => act('accept', n)}>Accept</button><button onClick={() => act('decline', n)}>Decline</button></div>)}</div>}
      {soc && soc.outgoing.length > 0 && <div className="card"><b>Waiting for a reply</b>{soc.outgoing.map(n => <div className="row" key={n} style={{ margin: '6px 0' }}><span>@{n}</span><button onClick={() => act('remove', n)}>Cancel</button></div>)}</div>}
    </div><div>
      <FriendBoard watch={watch} soc={soc} sure={sure} setSure={setSure} act={act} play={play} challenge={challenge} room={room} />
    </div></div></>
}

/** For someone on a guest code: how long the code still works, shown next to the site name. */
function GuestClock() {
  const [, tk] = useState(0), u = getGuestUntil()
  useEffect(() => { if (!u) return; const t = setInterval(() => tk(x => x + 1), 33); return () => clearInterval(t) }, [u])
  if (!u) return null
  const ms = Math.max(0, u - Date.now()), h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), sec = Math.floor(ms % 60000 / 1000), p = (n: number, w = 2) => String(n).padStart(w, '0')
  return <span className="mu" title="Time left on your guest code" style={{ marginLeft: 12, padding: '2px 8px', border: '1px solid var(--mu)', borderRadius: 999, fontSize: 12.5, whiteSpace: 'nowrap', fontFamily: 'var(--mono)', fontVariantNumeric: 'tabular-nums', color: ms < 600000 ? 'var(--bad, #c0392b)' : undefined }}>⏱ {h ? `${h}h ` : ''}{h ? p(m) : m}m {p(sec)}.{p(ms % 1000, 3)}s left</span>
}

const ago = (t?: number) => { if (!t) return 'a while ago'; const m = Math.max(0, Math.round((Date.now() - t) / 60000)); if (m < 2) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 24) return h + ' h ago'; const d = Math.round(h / 24); return d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : new Date(t).toLocaleDateString() }
const signed = (x: number | null | undefined, d = 3) => x == null ? '–' : (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(d)
const dcol = (x: number | null | undefined) => x == null || Math.abs(x) < .0005 ? 'var(--mu)' : x > 0 ? 'var(--ok)' : 'var(--bad)'

/** Friends list (last seen, overall + per-subject ratings, this week's change) and a leaderboard among you and your friends. */
function FriendBoard({ watch, soc, sure, setSure, act, play, challenge, room }: { watch: (f: Friend) => void; soc: Social | null; sure: string; setSure: (s: string) => void; act: (a: 'request' | 'accept' | 'decline' | 'remove', who: string) => void; play: (who: string) => void; challenge: (who: string) => void; room: string }) {
  const [cmp, setCmp] = useState(''), [find, setFind] = useState(''), [order, setOrder] = useState<'online' | 'rating' | 'name'>('online')
  const [view, setView] = useState<'list' | 'board'>('list'), [scope, setScope] = useState('overall'), [per, setPer] = useState<'all' | 'week'>('all')
  const abb = Object.fromEntries(HEX_ORDER), subs = HEX_ORDER.map(([k]) => k)
  const people: Friend[] = soc ? [...(soc.self ? [{ ...soc.self, name: soc.me }] : []), ...soc.friends] : []
  const val = (f: Friend): number | null => per === 'all' ? (scope === 'overall' ? f.ov ?? null : f.r[scope] ?? null) : (f.wk ? (scope === 'overall' ? f.wk.dov : f.wk.dr[scope] ?? null) : null)
  const rows = people.map(f => ({ f, v: val(f) })).sort((a, b) => (b.v ?? -1e9) - (a.v ?? -1e9) || a.f.name.localeCompare(b.f.name))
  const tabBtn = (k: 'list' | 'board', t: string) => <button key={k} className={view === k ? 'p' : ''} onClick={() => setView(k)}>{t}</button>
  const chip = (on: boolean, t: string, f: () => void, k: string) => <button key={k} className={on ? 'p' : ''} style={{ padding: '3px 10px', fontSize: 13 }} onClick={f}>{t}</button>
  return <div className="card">
    <div className="row" style={{ gap: 6, marginBottom: 8 }}>{tabBtn('list', `Friends${soc ? ` (${soc.friends.length})` : ''}`)}{tabBtn('board', 'Leaderboard')}</div>
    {!soc ? <div className="mu">Loading…</div> : view === 'list' ? (!soc.friends.length ? <div className="mu">No friends yet. Send a request with their username.</div> : <>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><input placeholder="Search friends" value={find} onChange={e => setFind(e.target.value)} style={{ flex: 1, minWidth: 140 }} />{chip(order === 'online', 'Online first', () => setOrder('online'), 'on')}{chip(order === 'rating', 'Rating', () => setOrder('rating'), 'ra')}{chip(order === 'name', 'A–Z', () => setOrder('name'), 'az')}</div>
      {soc.friends.some(f => f.doing === undefined) && <div className="card no">Spectating can’t work yet: your Cloudflare Worker is an older version. Redeploy it (<b>npx wrangler deploy</b> in the worker folder), then reload this page.</div>}
      <div className="mu" style={{ fontSize: 12.5, margin: '6px 0' }}>{soc.friends.filter(f => f.online).length} of {soc.friends.length} online{highlights(soc)}</div>
      {soc.friends.filter(f => f.name.includes(find.trim().toLowerCase())).sort((a, b) => order === 'name' ? a.name.localeCompare(b.name) : order === 'rating' ? (b.ov ?? -1) - (a.ov ?? -1) : +b.online - +a.online || (b.seen || 0) - (a.seen || 0)).map(f => <div key={f.name} style={{ padding: '10px 0', borderTop: '1px solid color-mix(in srgb, var(--mu) 20%, transparent)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span title={f.online ? 'Online now' : 'Offline'} style={{ width: 10, height: 10, borderRadius: 99, background: f.online ? 'var(--ok)' : 'color-mix(in srgb, var(--mu) 45%, transparent)', flex: 'none' }} />
        <div style={{ flex: 1, minWidth: 0 }}><b>@{f.name}</b><ModBadge name={f.name} /><div className="mu" style={{ fontSize: 12.5 }}>{f.online ? 'Online now' : 'Last online ' + ago(f.seen)}{f.st?.tu ? ` · ${f.st.tu.toLocaleString()} toss-ups · ${Math.round(f.st.ok / f.st.tu * 100)}% correct` : ''}</div></div>
        <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}><div className="mu" style={{ fontSize: 11.5 }}>Overall</div><b style={{ fontSize: 19 }}>{f.ov != null ? f.ov.toFixed(3) : '–'}</b>{f.wk && f.wk.dov != null && <div style={{ fontSize: 12, color: dcol(f.wk.dov) }} title="Change in overall rating this week">{signed(f.wk.dov)} this week</div>}</div>
        <button onClick={() => sure === f.name ? act('remove', f.name) : setSure(f.name)}>{sure === f.name ? 'Sure?' : 'Remove'}</button></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,minmax(0,1fr))', gap: 6, marginTop: 8 }}>{subs.map(k => <div key={k} title={`${subName(k as any)}${f.wk?.dr[k] != null ? ', this week ' + signed(f.wk.dr[k]) : ''}`} style={{ textAlign: 'center', padding: '4px 2px', borderRadius: 8, background: 'color-mix(in srgb, var(--mu) 10%, transparent)', fontVariantNumeric: 'tabular-nums' }}><div className="mu" style={{ fontSize: 11 }}>{abb[k]}</div><b style={{ fontSize: 13.5 }}>{f.r[k] != null ? (+f.r[k]).toFixed(2) : '–'}</b>{f.r[k] != null && f.c?.[k] != null && <div className="mu" style={{ fontSize: 10 }} title="Confidence in this rating">{Math.round(f.c[k] * 100)}% sure</div>}</div>)}</div>
      <div className="row" style={{ gap: 6, marginTop: 8 }}><button style={{ padding: '4px 10px', fontSize: 13 }} onClick={() => setCmp(cmp === f.name ? '' : f.name)} aria-expanded={cmp === f.name}>{cmp === f.name ? 'Hide comparison' : 'Compare with me'}</button><button style={{ padding: '4px 10px', fontSize: 13 }} disabled={!f.doing || !!room} title={!f.doing ? 'You can spectate while they are in a placement test, practice, vs bot or an online room' : room ? 'Leave your current room first' : f.doing.label} onClick={() => watch(f)}>👁 {!f.doing ? 'Spectate (not playing)' : 'Spectate ' + (f.doing.kind === 'room' ? 'room' : f.doing.kind === 'place' ? 'placement' : f.doing.kind === 'bot' ? 'vs bot' : 'practice')}</button><button className="p" style={{ padding: '4px 10px', fontSize: 13 }} disabled={!!room || !!soc.duels?.some(d => d.too === f.name)} title={room ? 'Leave your current room first' : ''} onClick={() => challenge(f.name)}>{soc.duels?.some(d => d.too === f.name) ? '1v1 requested' : '⚔️ 1v1'}</button><button style={{ padding: '4px 10px', fontSize: 13 }} onClick={() => play(f.name)}>{room ? `Invite to room ${room.toUpperCase()}` : 'Play together'}</button></div>
      {cmp === f.name && soc.self && <Compare me={soc.self} them={f} />}
    </div>)}</>) : <>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>{chip(per === 'all', 'All-time', () => setPer('all'), 'a')}{chip(per === 'week', 'This week', () => setPer('week'), 'w')}</div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>{chip(scope === 'overall', 'Overall', () => setScope('overall'), 'o')}{subs.map(k => chip(scope === k, k === 'chemistry' ? 'Chem' : subName(k as any), () => setScope(k), k))}</div>
      <div className="mu" style={{ fontSize: 12.5, marginBottom: 4 }}>{per === 'all' ? 'Ranked by current rating.' : 'Ranked by rating change since Monday (UTC). It starts at zero each week, so a quiet week shows ±0.'} You and your friends only.</div>
      {rows.map((x, i) => { const me = x.f.name === soc.me; return <div key={x.f.name} style={{ display: 'grid', gridTemplateColumns: '28px 1fr auto auto', gap: 10, alignItems: 'center', padding: '7px 8px', borderRadius: 8, background: me ? 'color-mix(in srgb, var(--ac) 14%, transparent)' : undefined, fontVariantNumeric: 'tabular-nums' }}>
        <b style={{ textAlign: 'center' }}>{x.v == null ? '–' : i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</b>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}><b>@{x.f.name}</b>{me ? ' (you)' : ''}</span>
        <span className="mu" style={{ fontSize: 12.5 }}>{per === 'week' && x.f.wk ? `${x.f.wk.tu} toss-ups${x.f.wk.tu ? ' · ' + Math.round(x.f.wk.ok / x.f.wk.tu * 100) + '%' : ''}` : ''}</span>
        <b style={{ minWidth: 62, textAlign: 'right', color: per === 'week' ? dcol(x.v) : undefined }}>{x.v == null ? '–' : per === 'week' ? signed(x.v) : x.v.toFixed(3)}</b></div> })}
      {!soc.friends.length && <div className="mu" style={{ marginTop: 6 }}>Add friends to compete with them.</div>}
    </>}
    <div className="mu" style={{ marginTop: 10 }}>To play together, start a Team game and use <b>Invite friends</b> in the lobby. Friends who are online get an invite on their home screen.</div></div>
}

/** A line under the friends search: who has been busiest and who has gained the most since Monday. */
function highlights(soc: Social) {
  const all = [...(soc.self ? [{ ...soc.self, name: soc.me }] : []), ...soc.friends]
  const busy = all.filter(f => f.wk && f.wk.tu > 0).sort((a, b) => b.wk!.tu - a.wk!.tu)[0], up = all.filter(f => (f.wk?.dov ?? 0) > .0005).sort((a, b) => b.wk!.dov! - a.wk!.dov!)[0]
  return (busy ? ` · most active this week: @${busy.name} (${busy.wk!.tu} toss-ups)` : '') + (up ? ` · biggest gain: @${up.name} (${signed(up.wk!.dov)})` : '')
}

/** You against one friend: both rating shapes on one graph, and the difference subject by subject. */
function Compare({ me, them }: { me: Friend; them: Friend }) {
  const subs = HEX_ORDER.map(([k]) => k).filter(k => me.r[k] != null || them.r[k] != null)
  const acc = (f: Friend) => f.st?.tu ? Math.round(f.st.ok / f.st.tu * 100) + '%' : '–', negs = (f: Friend) => f.st?.tu ? (f.st.neg / f.st.tu * 100).toFixed(1) + '%' : '–'
  const line = (label: string, a: string, b: string, d?: number | null) => <div key={label} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 62px 62px 62px', gap: 6, padding: '3px 0', borderTop: '1px solid color-mix(in srgb, var(--mu) 18%, transparent)', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}><span>{label}</span><b style={{ textAlign: 'right' }}>{a}</b><b style={{ textAlign: 'right' }}>{b}</b><span style={{ textAlign: 'right', color: dcol(d) }}>{d === undefined ? '' : signed(d, 2)}</span></div>
  const diff = (a?: number | null, b?: number | null) => a != null && b != null ? a - b : null
  return <div style={{ marginTop: 8 }}>
    {subs.length > 0 && <Hex size={220} subjects={subs} series={[{ name: 'You', color: 'var(--ac)', vals: me.r }, { name: '@' + them.name, color: '#c026d3', vals: them.r }]} />}
    <div className="mu" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 62px 62px 62px', gap: 6, fontSize: 11.5, textTransform: 'uppercase' }}><span /><span style={{ textAlign: 'right', color: 'var(--ac)' }}>You</span><span style={{ textAlign: 'right', color: '#c026d3' }}>Them</span><span style={{ textAlign: 'right' }}>Diff</span></div>
    {line('Overall', me.ov != null ? me.ov.toFixed(2) : '–', them.ov != null ? them.ov.toFixed(2) : '–', diff(me.ov, them.ov))}
    {subs.map(k => line(subName(k as any), me.r[k] != null ? (+me.r[k]).toFixed(2) : '–', them.r[k] != null ? (+them.r[k]).toFixed(2) : '–', diff(me.r[k], them.r[k])))}
    {line('Toss-ups correct', acc(me), acc(them))}
    {line('Neg rate', negs(me), negs(them))}
  </div>
}
