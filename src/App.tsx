import { countVisit } from './qstats'
import { Advice } from './advice'
import { analyze } from './analysis'
import { follow, unfollow, Eye, Spectate, useWatchers } from './live'
import { useEffect, useRef, useState, useSyncExternalStore, lazy, Suspense, type ReactNode } from 'react'
import { Match, type BoardRow, type LogRow, type Opts } from './match'
import { Marked } from './marked'
import {
  Ability,
  PLACE_TIERS,
  PlacementPool,
  clamp,
  confOf,
  PLACE_SHIFT,
  levelName,
  tops,
  topic,
  unrate,
  upd,
} from './engine'
import { QuestionEditor } from './qedit'
import { bonusChoices, bonusD, qkey, qtypeLabel, qtypeOf } from './read'
import { Database, PracticeSetup } from './browse'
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
import { activeRoom, weightedElo } from './overall'
import { Icon, ModeToggle, Settings, AiStatusCard } from './settings'
import { API, coach, getGuestUntil, isMod, loadReport, lsSet, modSub, setAccess, setMod, store } from './platform'
import { KindBanner, ModBadge } from './badge'
import {
  exApi,
  invite,
  acceptDuel,
  accGet,
  listHidden,
  available,
  isModAccount,
  dismissInvite,
  friendAction,
  getProfile,
  putProfile,
  refreshAccess,
  scheduleSave,
  sendReport,
  setServerProfileHandler,
  signIn,
  signOut,
  social,
  useUser,
  verify,
  myUpheld,
  ackUpheld,
  type Friend,
  type Social,
} from './account'
// online play and the PDF reader are large, so they load the first time they are used
const TeamGame = lazy(() => import('./team'))
const Teams = lazy(() => import('./teams').then(m => ({ default: m.Teams })))
const pdfText = (...a: Parameters<typeof import('./pdf').pdfText>) => import('./pdf').then(m => m.pdfText(...a))
import { TypedBox } from './typed'
import { MatchRecap } from './recap'
import { Insights } from './progress'
import { tossupsOnly } from './training'
import { Today, PlaySetup, addToReview, mainsOf } from './home'
import { ALL_SUBJECTS, newProfile, subName, type Profile, type Question, type Sub } from './types'

type Scr =
  | {
      k:
        | 'teams'
        | 'play'
        | 'progress'
        | 'home'
        | 'profile'
        | 'upload'
        | 'friends'
        | 'db'
        | 'acct'
        | 'hist'
        | 'setup'
        | 'stats'
        | 'topics'
        | 'trends'
        | 'subjects'
        | 'coach'
        | 'ratings'
    }
  | { k: 'watch'; user: string }
  | { k: 'team'; code?: string }
  | { k: 'game'; o: Omit<Opts, 'getP' | 'mutate'> }

/** Fills in anything missing from a saved profile (older saves, or one loaded from an account). */
const normProfile = (s: any): Profile => {
  const d = newProfile()
  return s
    ? {
        ...d,
        ...s,
        r: { ...d.r, ...s.r },
        n: { ...d.n, ...s.n },
        diag: typeof s.diag === 'boolean' ? { math: s.diag, physics: s.diag } : s.diag || {},
        p: { ...d.p, ...s.p, botElo: { ...(s.p?.botElo || {}) }, subjs: s.p?.subjs || [] },
      }
    : d
}
const short = (s: string) => subName(s).replace('Chemistry', 'Chem').replace('Earth & Space', 'Earth')

export default function App() {
  const [P, setP] = useState<Profile>(() => {
    const p = normProfile(store.load())
    try {
      if (!localStorage.getItem('bl-v100')) {
        localStorage.setItem('bl-v100', '1')
        if (p.p.src === 'ai' && !Object.keys(localStorage).some(k => /gemini|groq/i.test(k) && localStorage.getItem(k)))
          p.p.src = 'bank'
      }
    } catch {
      /* private mode */
    }
    return p
  })
  const ref = useRef(P)
  ref.current = P
  useEffect(() => countVisit(!ref.current.st.tu), [])
  const adopt = (c: Profile) => {
    ref.current = c
    setP(c)
    store.save(c)
  }
  const mutate = (f: (P: Profile) => void) => {
    const c = structuredClone(ref.current)
    f(c)
    adopt(c)
    scheduleSave(c)
  }
  const mod = useSyncExternalStore(modSub, isMod),
    [scr, setScr] = useState<Scr>({ k: 'home' }),
    [showSet, setShowSet] = useState(false),
    [more, setMore] = useState(false),
    [pl, setPl] = useState<string | null>(null)
  const job = useSyncExternalStore(jobSub, jobGet),
    rr = useSyncExternalStore(rjSub, rjGet),
    user = useUser(),
    [soc, setSoc] = useState<Social | null>(null)
  useEffect(() => {
    // placement answers saved before v95 aren't marked: find them in this browser's match history, so real results can outweigh them too
    const ids = new Set(
      loadHist(user || '')
        .filter(g => g.mode === 'place')
        .flatMap(g => g.qs.flatMap(q => q.hid || []))
    )
    const old = (c: Profile) => Object.values(c.hist || {}).flatMap(h => h.e.filter(e => !e.p && ids.has(e.i)))
    if (ids.size && old(ref.current).length)
      mutate(c => {
        for (const e of old(c)) e.p = 1
      })
  }, [user, P.hist])
  /** After signing in: an account's saved ratings replace this browser's (the old ones are kept as a backup); a brand-new account starts from what's here. */
  const [synced, setSynced] = useState('') // the account whose saved profile has been loaded
  const authed = async (name: string) => {
    void refreshAccess()
    try {
      const sp = await getProfile()
      if (sp) {
        lsSet('bl-profile-backup', JSON.stringify(ref.current))
        const n = normProfile(sp)
        if (!n.name) n.name = name
        adopt(n)
      } else {
        const c = structuredClone(ref.current)
        if (!c.name) c.name = name
        adopt(c)
        await putProfile(c)
      }
      setSynced(name)
    } catch {
      /* offline: keep playing locally; it saves on the next change */
    }
  }
  useEffect(() => {
    if (user)
      verify().then(ok => {
        if (API && !isModAccount()) setMod(false)
        if (ok) authed(user)
      })
    else {
      setAccess(null)
      if (API) setMod(false)
    }
  }, [user])
  useEffect(() => {
    // friend list, requests, invites and our "online" heartbeat
    if (!user) return void setSoc(null)
    let dead = false
    const f = () =>
      social()
        .then(s => !dead && setSoc(s))
        .catch(() => {})
    f()
    let skip = 0
    const t = setInterval(() => {
      if (!document.hidden || ++skip % 4 === 0) f()
    }, 10000)
    return () => {
      dead = true
      clearInterval(t)
    } // every 40 s while the tab is hidden
  }, [user])
  useEffect(() => {
    // on the Friends screen, pick up friends' new ratings every few seconds (and straight away on opening it)
    if (!user || scr.k !== 'friends') return
    let dead = false
    const f = () =>
      social()
        .then(s => !dead && setSoc(s))
        .catch(() => {})
    f()
    const t = setInterval(() => {
      if (!document.hidden) f()
    }, 4000)
    return () => {
      dead = true
      clearInterval(t)
    }
  }, [user, scr.k])
  useEffect(() => {
    // questions a moderator reported stay hidden from everyone until re-approved; moderators' devices also let the AI repair reported questions (formatting and answer key only, never the wording)
    const go = () => {
      if (API)
        listHidden()
          .then(k => store.setHidden(k))
          .catch(() => {})
      autoFixReports()
        .then(n => {
          if (n)
            toast(
              `AI repaired the formatting/answer of ${n} reported question${n === 1 ? '' : 's'} (wording untouched). Review them in Reports.`
            )
        })
        .catch(() => {})
    }
    go()
    const i = setInterval(go, 120000)
    return () => clearInterval(i)
  }, [user])
  useEffect(() => {
    // another tab of the app saved the profile: use that copy, so this tab can't overwrite it with an older one
    const f = (e: StorageEvent) => {
      if (!e.key?.endsWith('bl-profile') || !e.newValue) return
      const s = store.load()
      if (s) {
        const n = normProfile(s)
        ref.current = n
        setP(n)
      }
    }
    addEventListener('storage', f)
    return () => removeEventListener('storage', f)
  }, [])
  useEffect(() => {
    setServerProfileHandler(p => adopt({ ...newProfile(), ...p }))
    return () => setServerProfileHandler(null)
  }, [])
  useEffect(() => {
    // a moderator upheld one of your reports: take that answer out of your rating
    if (!user || !API || synced !== user) return // applying it before the saved profile has loaded would be overwritten
    const f = () =>
      myUpheld()
        .then(async l => {
          for (const u of l) {
            mutate(Q => {
              unrate(Q, u.sub, u.ids)
            })
            await putProfile(ref.current)
            await ackUpheld(u.id)
            toast('A moderator upheld your report. That question no longer counts toward your rating.')
          }
        })
        .catch(() => {})
    f()
    const t = setInterval(f, 60000)
    return () => clearInterval(t)
  }, [user, synced])
  const home = () => setScr({ k: 'home' })
  // The online room stays connected in the background while you look at settings, stats and so on (see the Ongoing team match button).
  const [teamOn, setTeamOn] = useState(false),
    [roomCode, setRoomCode] = useState<string | null>(null),
    [teamKey, setTeamKey] = useState(0),
    autoRef = useRef<string | undefined>(),
    duelRef = useRef<'A' | 'B' | undefined>()
  useEffect(() => {
    const link = (new URLSearchParams(location.search).get('room') || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8)
    if (link) window.history.replaceState(null, '', location.pathname)
    const r = link || activeRoom()
    if (r) openTeam(r)
  }, []) // refreshed while in an online room: rejoin it (the server holds your seat)
  const openTeam = (code?: string, duel?: 'A' | 'B') => {
    duelRef.current = duel
    if (code) {
      autoRef.current = code
      setTeamKey(k => k + 1)
    }
    setTeamOn(true)
    setScr({ k: 'team', code })
  }
  const gk = useRef(0),
    bgMatch = useRef<Match | null>(null)
  const play = (o: Omit<Opts, 'getP' | 'mutate'>) => {
    gk.current++
    bgMatch.current =
      o.kind === 'bot' || o.kind === 'prac'
        ? new Match({
            ...o,
            getP: () => ref.current,
            mutate,
            saveGame: g => {
              addGame(user || '', g)
            },
          })
        : null
    setScr({ k: 'game', o })
  }
  const weak = () => {
    const t = tops(P)
    if (!t.length)
      return void tell('Not enough data yet', 'Play a few more questions first so I can find your weak spots.')
    const [s, ...n] = t[0].k.split(':')
    play({ kind: 'prac', fix: s as Sub, tp: n.join(':') })
  }
  // ---- 1v1 with a friend: request → they accept → both land in a private 1-on-1 room, already seated
  const duelSeen = useRef(new Set<number>()),
    waiting = !!soc?.duels?.length
  useEffect(() => {
    if (!user || !waiting) return
    const t = setInterval(
      () =>
        social()
          .then(setSoc)
          .catch(() => {}),
      3000
    )
    return () => clearInterval(t)
  }, [user, waiting]) // check often while waiting for an answer
  useEffect(() => {
    for (const d of soc?.duels || [])
      if (d.ok && !duelSeen.current.has(d.id)) {
        duelSeen.current.add(d.id)
        void dismissInvite(d.id).catch(() => {})
        if (roomCode) toast(`@${d.too} accepted your 1v1 in room ${d.room}. Leave your current room to join it.`)
        else {
          toast(`@${d.too} accepted your 1v1!`)
          openTeam(d.room, 'A')
        }
      }
    for (const i of soc?.invites || [])
      if (i.kind === 'duel' && !duelSeen.current.has(i.id)) {
        duelSeen.current.add(i.id)
        toast(`⚔️ @${i.frm} challenges you to a 1v1. Accept it on the home or Friends screen.`)
      }
  }, [soc])
  const teamSeen = useRef(new Set<number>())
  useEffect(() => {
    for (const i of soc?.teamInvites || [])
      if (!teamSeen.current.has(i.squad)) {
        teamSeen.current.add(i.squad)
        toast(`@${i.captain} invited you to join ${i.name}. Accept it on the Teams page.`)
      }
  }, [soc])
  const acceptInvite = async (i: { id: number; room: string; kind?: string }) => {
    if (i.kind !== 'duel') {
      dismissInvite(i.id)
      return openTeam(i.room)
    }
    if (roomCode) return void toast('Leave your current room first.', false)
    try {
      openTeam(await acceptDuel(i.id), 'B')
    } catch (e: any) {
      toast(e.message, false)
    }
    social()
      .then(setSoc)
      .catch(() => {})
  }
  const teamEl = teamOn ? (
    <div key="team" style={{ display: scr.k === 'team' ? 'block' : 'none' }}>
      <Suspense fallback={<div className="card mu">Opening online play…</div>}>
        <TeamGame
          key={teamKey}
          P={P}
          user={user}
          auto={autoRef.current}
          duel={duelRef.current}
          getP={() => ref.current}
          mutate={mutate}
          exit={() => {
            setTeamOn(false)
            setRoomCode(null)
            home()
          }}
          hidden={scr.k !== 'team'}
          minimize={home}
          restore={() => setScr({ k: 'team' })}
          friends={() => setScr({ k: 'friends' })}
          onRoom={setRoomCode}
          saveGame={g => addGame(user || '', g)}
        />
      </Suspense>
    </div>
  ) : null
  if (scr.k === 'game')
    return (
      <>
        <Game
          key={gk.current}
          o={{
            ...scr.o,
            getP: () => ref.current,
            mutate,
            saveGame: g => {
              addGame(user || '', g)
            },
          }}
          exit={home}
          existing={bgMatch.current}
          again={play}
        />
        {teamEl}
      </>
    )
  const pct = job.files ? Math.round((job.filesDone / job.files) * 100) : 0,
    rc = (...s: string[]) => job.rows.filter(r => s.includes(r.state)).length
  const banner = job.running ? (
    <div className="card">
      <div className="row">
        <div className="mu" style={{ flex: 4 }}>
          Scanning {job.files} file(s) in the background: <b>{rc('done', 'partial', 'failed', 'skipped')} finished</b> ·{' '}
          {rc('reading', 'scanning')} in progress · {rc('queued')} waiting
          {job.failed ? ` · ⚠ ${job.failed} failed` : ''} · {job.added} questions found. Keep this tab open; you can
          keep using the app.
        </div>
        <button onClick={cancelScan}>Stop</button>
      </div>
      {job.pauseUntil > Date.now() && (
        <div className="mu" style={{ margin: '6px 0' }}>
          ⏸ Gemini’s rate limit was hit, so scanning is paused. It unpauses by itself in{' '}
          <b>
            <Countdown until={job.pauseUntil} />
          </b>
          .
        </div>
      )}
      <div className="bar" style={{ marginTop: 6 }}>
        <i style={{ width: pct + '%' }} />
      </div>
    </div>
  ) : job.finished ? (
    <div className="card ok">
      <b>✓ {job.msg}</b>{' '}
      <button style={{ marginLeft: 8 }} onClick={dismissJob}>
        Dismiss
      </button>
    </div>
  ) : null
  const rrBanner = rr.running ? (
    <div className="card mu">
      Rating question difficulty with the AI:{' '}
      <b>
        {rr.done.toLocaleString()}/{rr.total.toLocaleString()}
      </b>
      {rr.pauseUntil > Date.now() && (
        <>
          {' '}
          · ⏸ Gemini’s limit was hit, unpausing in{' '}
          <b>
            <Countdown until={rr.pauseUntil} />
          </b>
        </>
      )}
      . You can keep using the app.
    </div>
  ) : null
  const roomBar =
    roomCode && scr.k !== 'team' ? (
      <div className="card ok">
        <div className="row" style={{ alignItems: 'center' }}>
          <span>
            🏁 You’re still in team room <b>{roomCode}</b> (the game keeps running).
          </span>
          <button className="p" onClick={() => setScr({ k: 'team' })}>
            Return to the match (RR)
          </button>
        </div>
      </div>
    ) : null
  const live = !!bgMatch.current && bgMatch.current.get().phase !== 'ended'
  const at =
    scr.k === 'home'
      ? 'home'
      : scr.k === 'play' || scr.k === 'setup'
        ? 'play'
        : scr.k === 'team'
          ? 'team'
          : scr.k === 'friends' || scr.k === 'watch'
            ? 'friends'
            : ['progress', 'profile', 'trends', 'subjects', 'coach', 'ratings', 'topics', 'hist', 'stats'].includes(
                  scr.k
                )
              ? 'progress'
              : scr.k === 'db'
                ? 'db'
                : scr.k === 'teams'
                  ? 'teams'
                  : scr.k === 'upload'
                    ? 'mod'
                    : ''
  const nav = (k: string, t: string, f: () => void, off = false, badge = 0) => (
    <button
      key={k}
      className={(at === k ? 'on' : '') + (['team', 'db', 'friends', 'mod'].includes(k) ? ' tabmore' : '')}
      aria-current={at === k ? 'page' : undefined}
      disabled={off}
      onClick={f}
    >
      {t}
      {badge ? <span className="bub r">{badge}</span> : null}
    </button>
  )
  const can = store.subjects().some(s => P.diag[s])
  const wrap = (el: JSX.Element | null) => (
    <div className="shell">
      <nav
        className={'side' + (more ? ' more' : '')}
        aria-label="Main"
        onClick={e => {
          if (!(e.target as HTMLElement).closest('.morebtn')) setMore(false)
        }}
      >
        <div className="brand">
          <div>
            <b>SCIENCE BOWL</b>
            <div className="mu">buzzer trainer · v10.6</div>
          </div>
        </div>
        {nav('home', 'Today', home)}
        {nav('play', 'Play', () => setScr({ k: 'play' }))}
        {nav('team', roomCode ? `Online · ${roomCode}` : 'Online', () => openTeam(), !can)}
        {available && nav('teams', 'Teams', () => setScr({ k: 'teams' }))}
        {nav('progress', 'Progress', () => setScr({ k: 'progress' }))}
        {nav('db', 'Question bank', () => setScr({ k: 'db' }))}
        {available &&
          user &&
          nav(
            'friends',
            'Friends',
            () => setScr({ k: 'friends' }),
            false,
            soc ? soc.incoming.length + soc.invites.length : 0
          )}
        {live && (
          <button
            className="resume"
            onClick={() => {
              const bm = bgMatch.current!
              gk.current++
              setScr({ k: 'game', o: bm.o as any })
            }}
          >
            ▶ Resume match
          </button>
        )}
        <button
          className={'morebtn' + (['team', 'db', 'friends', 'mod'].includes(at) ? ' on' : '')}
          aria-expanded={more}
          onClick={() => setMore(m => !m)}
        >
          More
          {soc && soc.incoming.length + soc.invites.length ? (
            <span className="bub r">{soc.incoming.length + soc.invites.length}</span>
          ) : null}
        </button>
        <div className="grow" />
        <GuestClock />
        {mod && nav('mod', 'Moderator tools', () => setScr({ k: 'upload' }))}
        <button className="tabmore" onClick={() => setShowSet(true)}>
          <Icon n="gear" />
          Settings
        </button>
        {user ? (
          <>
            <span className="who mu">
              @{user}
              <ModBadge name={user} />
            </span>
            <button className="tabmore" onClick={() => signOut()}>
              Sign out
            </button>
          </>
        ) : available ? (
          <button className="tabmore" onClick={() => setScr({ k: 'acct' })}>
            Sign in to sync
          </button>
        ) : null}
        <ModeToggle />
      </nav>
      <main>
        {banner}
        {rrBanner}
        {roomBar}
        {el}
        {teamEl}
      </main>
      {showSet && (
        <Settings
          moderator={() => {
            setShowSet(false)
            setScr({ k: 'upload' })
          }}
          P={P}
          mutate={mutate}
          placed={store.subjects().filter(s => P.diag[s])}
          close={() => setShowSet(false)}
        />
      )}
    </div>
  )
  type PTab = 'progress' | 'trends' | 'subjects' | 'coach' | 'ratings' | 'topics' | 'hist' | 'stats'
  const ptab = (k: PTab) => (
    <div className="ptabs" role="tablist">
      {(
        [
          ['progress', 'Overview'],
          ['trends', 'Trends'],
          ['subjects', 'Subjects'],
          ['coach', 'Coaching'],
          ['ratings', 'Ratings'],
          ['topics', 'Topics'],
          ['hist', 'Sessions'],
          ['stats', 'Question stats'],
        ] as const
      ).map(([v, t]) => (
        <button
          key={v}
          role="tab"
          aria-selected={k === v}
          className={k === v ? 'on' : ''}
          onClick={() => setScr({ k: v })}
        >
          {t}
        </button>
      ))}
    </div>
  )
  const prog = (k: PTab, el: JSX.Element) =>
    wrap(
      <div className="progress">
        {ptab(k)}
        {el}
      </div>
    )
  if (scr.k === 'hist') return prog('hist', <History user={user || ''} exit={home} />)
  if (scr.k === 'progress' || scr.k === 'trends' || scr.k === 'subjects' || scr.k === 'coach')
    return prog(
      scr.k,
      <Insights
        key="insights"
        view={scr.k}
        P={P}
        user={user || ''}
        drill={(s, tp) => play({ kind: 'prac', fix: s, tp, len: 10 })}
      />
    )
  if (scr.k === 'ratings' || scr.k === 'profile')
    return prog('ratings', <Profile_ user={user || ''} mutate={mutate} P={P} />)
  if (scr.k === 'topics')
    return prog(
      'topics',
      <Topics_
        P={P}
        user={user || ''}
        exit={home}
        weak={weak}
        clearTopics={async () => {
          if (
            await confirmBox(
              'Clear topic history?',
              'This erases the per-topic right/wrong counts used for the weakest-topics list. Your subject ratings and game history are not changed.',
              'Clear'
            )
          ) {
            mutate(Q => {
              Q.t = {}
            })
            toast('Topic history cleared.')
          }
        }}
      />
    )
  if (scr.k === 'stats')
    return prog('stats', <Statistics exit={home} user={user || ''} mine={P.r} wpm={P.p.wpm} P={P} />)
  if (scr.k === 'play')
    return wrap(
      <PlaySetup
        P={P}
        mutate={mutate}
        start={(len, series) => play({ kind: 'bot', len: len || undefined, series })}
        custom={() => setScr({ k: 'setup' })}
      />
    )
  if (scr.k === 'teams')
    return wrap(
      <Suspense fallback={<div className="mu">Loading…</div>}>
        <Teams
          user={user || ''}
          ratings={P.r}
          start={o => play({ kind: 'prac', len: o.pool.length, ...o })}
          openRoom={code => openTeam(code)}
          roomCode={roomCode || ''}
          signIn={() => setScr({ k: 'acct' })}
        />
      </Suspense>
    )
  if (scr.k === 'upload') return wrap(<Upload exit={home} mutate={mutate} openRoom={code => openTeam(code)} />)
  if (scr.k === 'db') return wrap(<Database play={play} exit={home} />)
  if (scr.k === 'setup') return wrap(<PracticeSetup play={play} exit={home} />)
  if (scr.k === 'team') return wrap(null)
  if (scr.k === 'acct')
    return wrap(
      <Account
        exit={home}
        done={async n => {
          await authed(n)
          home()
        }}
      />
    )
  if (scr.k === 'watch')
    return wrap(<Spectate user={scr.user} exit={() => setScr({ k: 'friends' })} joinRoom={code => openTeam(code)} />)
  if (scr.k === 'friends')
    return wrap(
      <Friends
        watch={(f: Friend) =>
          f.doing?.kind === 'room' ? openTeam(f.doing.code) : setScr({ k: 'watch', user: f.name })
        }
        soc={soc}
        reload={() =>
          social()
            .then(setSoc)
            .catch(() => {})
        }
        exit={home}
        join={code => openTeam(code)}
        room={roomCode || ''}
        accept={acceptInvite}
      />
    )
  const skipPlace = (l: string[]) =>
    mutate(c => {
      for (const x of l)
        if (!c.diag[x]) {
          c.diag[x] = true
          c.r[x] = c.r[x] ?? 5
          c.n[x] = c.n[x] || 0
          c.confidence ||= {}
          c.confidence[x] = 0
        }
    })
  return wrap(
    <Today
      P={P}
      user={user || ''}
      can={can}
      mutate={mutate}
      skip={skipPlace}
      place={(s, n) => play({ kind: 'place', fix: s, len: n })}
      drill={(s, tp) => play({ kind: 'prac', fix: s, tp, len: 10 })}
      start={o => play({ kind: 'prac', len: o.pool.length, ...o })}
      progress={() => setScr({ k: 'progress' })}
      nav={k => (k === 'team' ? openTeam() : setScr({ k }))}
      extra={
        <>
          {soc && soc.invites.length > 0 && (
            <div className="card">
              {soc.invites.map(i => (
                <div className="row" key={i.id} style={{ margin: '4px 0' }}>
                  <span>
                    <b>@{i.frm}</b>{' '}
                    {i.kind === 'duel' ? (
                      'challenges you to a 1v1'
                    ) : (
                      <>
                        invited you to team game <b>{i.room}</b>
                      </>
                    )}
                  </span>
                  <button className="p" onClick={() => acceptInvite(i)}>
                    {i.kind === 'duel' ? 'Accept' : 'Join'}
                  </button>
                  <button
                    onClick={() => {
                      dismissInvite(i.id).then(() => social().then(setSoc))
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      }
    />
  )
}

/** Live seconds-remaining counter. */
function Countdown({ until }: { until: number }) {
  const [, t] = useState(0)
  useEffect(() => {
    const i = setInterval(() => t(x => x + 1), 500)
    return () => clearInterval(i)
  }, [])
  return <>{Math.max(0, Math.ceil((until - Date.now()) / 1000))}s</>
}

/** Scoreboard in the style of bowl.science: one row per player, one column per question (what they scored on it), then totals. */
function Scoreboard({ board, log }: { board: BoardRow[]; log: LogRow[] }) {
  if (!board.length) return null
  return (
    <div className="card" style={{ overflowX: 'auto', padding: 8 }}>
      <table className="sbt">
        <thead>
          <tr>
            <th>Player</th>
            {log.map(l => (
              <th key={l.n} title={subName(l.sub)}>
                Q{l.n}
              </th>
            ))}
            <th>TU</th>
            <th>Neg</th>
            <th>Bonus</th>
            <th className="tot">Total</th>
          </tr>
        </thead>
        <tbody>
          {board.map((r, i) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              {log.map(l => (
                <td key={l.n}>{l.cells[i]}</td>
              ))}
              <td>{r.tu}</td>
              <td>{r.neg}</td>
              <td>{r.bonus}</td>
              <td className="tot">{r.pts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Game({
  o,
  exit,
  existing,
  again,
}: {
  o: Opts
  exit: () => void
  existing?: Match | null
  again?: (o: Omit<Opts, 'getP' | 'mutate'>) => void
}) {
  const m = useRef<Match>()
  if (!m.current) m.current = existing || new Match(o)
  const M = m.current
  const v = useSyncExternalStore(M.sub, M.get)
  useEffect(() => {
    // closing or reloading the page while holding the buzzer (or after the whole question) counts as a miss, like ending the match
    const leave = (e: PageTransitionEvent) => {
      if (!e.persisted && !M.mp && M.o.kind !== 'place') M.abandon()
    }
    addEventListener('pagehide', leave, true)
    return () => removeEventListener('pagehide', leave, true) // capture: recorded before the account sync sends the profile
  }, [M])
  useEffect(() => {
    M.start()
    follow(M)
    const kd = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement
      if (tg && (['INPUT', 'TEXTAREA', 'SELECT'].includes(tg.tagName) || tg.isContentEditable)) return
      const k = e.key.toUpperCase()
      if (k === 'N' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && o.kind !== 'mp') {
        const c = M.get()
        if (c.phase === 'done' && c.canNext) {
          e.preventDefault()
          M.next()
        }
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur?.()
        M.buzz()
      } else if (k.length === 1 && 'WXYZ'.includes(k)) M.answer(k)
    }
    const ku = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement
      if (e.code === 'Space' && !(tg && (['INPUT', 'TEXTAREA', 'SELECT'].includes(tg.tagName) || tg.isContentEditable)))
        e.preventDefault()
    } // keep a focused button from also "clicking" when space is released
    addEventListener('keydown', kd)
    addEventListener('keyup', ku)
    return () => {
      removeEventListener('keydown', kd)
      removeEventListener('keyup', ku)
      unfollow()
      if (mp || o.kind === 'place' || M.get().phase === 'ended') M.dispose()
    }
  }, [])
  const mp = o.kind === 'mp',
    watching = useWatchers()
  const [editing, setEditing] = useState(false)
  const endMatch = async () => {
    if (
      await confirmBox(
        'End this match?',
        'Your answers so far are saved in History and your ratings are already updated.',
        'End match'
      )
    )
      M.end()
  }
  if (v.phase === 'ended' && v.ended) {
    const e = v.ended,
      missedTu = new Set(M.game.qs.filter(q => !q.ok).map(q => q.tu)),
      pool = store.bank().filter(q => missedTu.has(q.tu))
    const series = o.series
        ? { ...o.series, you: o.series.you + +(v.sc[0] > v.sc[1]), bot: o.series.bot + +(v.sc[1] > v.sc[0]) }
        : undefined,
      done = !!series && (series.you > series.best / 2 || series.bot > series.best / 2)
    return (
      <MatchRecap
        kind={o.kind === 'bot' ? 'bot' : 'prac'}
        title={o.kind === 'bot' ? 'Match vs bot' : M.game.label}
        ended={e}
        sc={v.sc}
        log={v.log}
        qs={M.game.qs}
        P={o.getP()}
        ov0={M.ov0}
        drillPts={o.drill === 'interrupt' ? M.drillPts : undefined}
        series={series}
        rematch={
          o.kind === 'bot' && again
            ? () =>
                again({
                  kind: 'bot',
                  len: o.len,
                  series: series && !done ? series : o.series ? { you: 0, bot: 0, best: o.series.best } : undefined,
                })
            : undefined
        }
        drill={
          again && pool.length
            ? () => again({ kind: 'prac', pool: tossupsOnly(pool), label: 'Drill your misses', len: pool.length })
            : undefined
        }
        exit={exit}
      />
    )
  }
  if (v.phase === 'placed' && v.placed)
    return (
      <>
        <div className="card" style={{ textAlign: 'center', maxWidth: 560, margin: '30px auto' }}>
          <div className="mu">{subName(o.fix || '')} placement complete</div>
          <div className="big">{v.placed.r.toFixed(3)}</div>
          <div>
            <b>{levelName(v.placed.r)}</b>
          </div>
          <div className="mu">
            {v.placed.ok}/{v.placed.n} correct · confidence {Math.round(v.placed.conf * 100)}%
          </div>
          <div className="mu" style={{ marginTop: 6 }}>
            This test is saved in your History, question by question.
          </div>
          <button className="p" style={{ marginTop: 10 }} onClick={exit}>
            Continue
          </button>
        </div>
      </>
    )
  // the result comes first, and the question appears once: the marked copy replaces the plain one
  const verdict = v.msg ? (
    <div className={'card' + (v.phase === 'done' ? ' verdict ' + (M.lastOk ? 'good' : 'bad') : '')}>
      <b>
        <Tex s={v.msg} />
      </b>
      {v.note && <div className="note mu">{v.note}</div>}
      {v.phase === 'done' && v.off && (
        <div className="note mu">⚠️ Graded offline: no AI could be reached, so a simple text match decided this.</div>
      )}
      {v.phase === 'done' &&
        (o.kind === 'prac' || o.kind === 'bot') &&
        (() => {
          // self-override: only for a toss-up that moves no rating. Rated ones go through the challenge buttons.
          const rec = M.game.qs[M.game.qs.length - 1]
          if (
            !v.off ||
            !rec ||
            rec.tu !== M.q.tu ||
            rec.rated ||
            rec.ok ||
            rec.given === null ||
            rec.bonus ||
            rec.reported
          )
            return null
          return (
            <div className="row" style={{ marginTop: 8 }}>
              <button
                onClick={() => {
                  applyRulingOverturn(M, o.mutate, rec)
                  updateGame(accGet() || '', M.game)
                  M.lastOk = true
                  M.set({
                    off: false,
                    msg: 'Marked correct by you.',
                    note: 'Unrated question: your rating did not change.',
                  })
                }}
              >
                I was right: count it correct
              </button>
            </div>
          )
        })()}
      {v.phase === 'done' && v.canNext && (
        <div className="row" style={{ marginTop: 8 }}>
          <button className="p" onClick={() => M.next()}>
            Next question →
          </button>
        </div>
      )}
    </div>
  ) : null
  const once = v.phase === 'done' && !!v.mk && !M.game.qs[M.game.qs.length - 1]?.bonus
  return (
    <>
      <div className="gbar">
        <div className="gl">
          <button onClick={exit}>← {mp || o.kind === 'place' ? 'Leave' : 'Minimize to home'}</button>
        </div>
        <div className="mu gc">
          {mp ? (
            v.scores.map(s => (
              <span key={s.name}>
                {s.name} <b>{s.s}</b> ·{' '}
              </span>
            ))
          ) : o.kind === 'bot' ? (
            <>
              You <b>{v.sc[0]}</b> – Bot <b>{v.sc[1]}</b> ·{' '}
            </>
          ) : o.kind === 'place' ? (
            <>
              Placement · {v.ss.ok}/{v.ss.tu} correct ·{' '}
            </>
          ) : (
            <>
              Score <b>{v.sc[0]}</b> · {v.ss.ok}/{v.ss.tu} correct · {v.ss.neg} neg ·{' '}
            </>
          )}
          Q{v.n}
        </div>
        <div className="gr">
          <Eye names={watching} />
          {(o.kind === 'prac' || o.kind === 'bot') && <button onClick={endMatch}>End match</button>}
          {!mp && ['read', 'win', 'ans', 'bonus'].includes(v.phase) && (
            <button onClick={() => M.togglePause()}>
              {v.paused
                ? o.kind === 'place'
                  ? 'Unpause test'
                  : 'Unpause'
                : o.kind === 'place'
                  ? 'Pause test'
                  : 'Pause'}
            </button>
          )}
        </div>
      </div>
      {o.kind !== 'place' && o.kind !== 'mp' && <Scoreboard board={v.board} log={v.log} />}
      <div className="sr" aria-live="polite">
        {v.msg.replace(/\$/g, '')}
      </div>
      <div
        className={'gplay' + (v.phase === 'done' ? ' done' : '') + (v.paused ? ' paused' : '') + (once ? ' once' : '')}
      >
        {v.phase === 'done' && verdict}
        <div>
          <div className="card">
            {M.q &&
              ['read', 'win', 'ans', 'bonus', 'done'].includes(v.phase) &&
              (() => {
                const q = M.q,
                  bonus = v.phase === 'bonus',
                  done = v.phase === 'done',
                  mc = !!(bonus ? bonusChoices(q) : q.choices)
                return (
                  <div className="qtags">
                    <span className="tag">{subName(q.sub)}</span>
                    <span className="tag kind">
                      {bonus ? 'Bonus' : 'Toss-up'} · {mc ? 'Multiple choice' : 'Short answer'}
                    </span>
                    <span className="tag">{o.kind === 'place' ? 'Placement' : bonus ? '10 points' : '4 points'}</span>
                    {q.ai && <span className="tag">🤖 AI-generated</span>}
                    {done && (
                      <>
                        {q.topic && <span className="tag">{q.topic}</span>}
                        {q.d != null && <span className="tag">Difficulty {Number(q.d).toFixed(3)}</span>}
                        {isMod() && q.ai && (
                          <span className="tag">
                            true {Number(q.d).toFixed(3)} / placement{' '}
                            {Math.min(10, Number(q.d) + PLACE_SHIFT).toFixed(3)}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                )
              })()}
            <div className="q">
              <Tex s={v.text} />
            </div>
            <div className="track">
              <i style={{ width: v.pct + '%' }} />
            </div>
            <div className="mu">{v.status}</div>
          </div>
          {v.canBuzz && (
            <button className="p buzz" onClick={() => M.buzz()}>
              Buzz <kbd>Space</kbd>
            </button>
          )}
          {o.kind !== 'place' && !mp && ['read', 'win'].includes(v.phase) && (
            <div className="rules mu">
              <span>
                {v.phase === 'read'
                  ? o.kind === 'bot'
                    ? 'Interrupting and missing gives the bot 4 points.'
                    : 'Interrupting and missing costs 4 points.'
                  : 'No neg after the full read.'}
              </span>
              <span>Difficulty and topic are shown after you answer.</span>
            </div>
          )}
          {o.kind === 'place' && ['read', 'win', 'ans'].includes(v.phase) && (
            <button className="idk" onClick={() => M.dontKnow()}>
              I don’t know
            </button>
          )}
          {once && (
            <div className="card" style={{ marginTop: 10 }}>
              <b>Where you buzzed</b>
              <Marked mk={v.mk!} />
            </div>
          )}
          {v.ex && (
            <div className="card ex" style={{ marginTop: 10 }}>
              <Tex s={v.ex} auto />
              {v.exq && v.ex !== 'Explaining…' && exApi.signedIn() && (
                <div className="mu" style={{ marginTop: 6 }}>
                  <button
                    onClick={() =>
                      exApi
                        .flag(v.exq![0], v.exq![1])
                        .then(r => {
                          M.set({ exq: undefined })
                          toast(r.hidden ? 'Flagged and hidden. Thank you.' : 'Flagged for a moderator. Thank you.')
                        })
                        .catch(e => toast(e.message, false))
                    }
                  >
                    ⚑ This explanation is wrong
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <div>
          <div className="ch">
            {v.choices &&
              Object.entries(v.choices).map(([k, t]) => (
                <button
                  key={k}
                  disabled={v.correct !== null}
                  className={v.correct === k ? 'ok' : v.pick === k ? 'no' : ''}
                  onClick={() => M.answer(k)}
                >
                  {k}) <Tex s={t as string} />
                </button>
              ))}
          </div>
          {v.typing && (
            <TypedBox key={v.typing} label={v.typing} onChange={t => M.setDraft(t)} onSubmit={t => M.answerText(t)} />
          )}
          {v.sa && (
            <button className="p buzz" onClick={() => M.submitSA()}>
              Submit answer (space)
            </button>
          )}
          {v.mk && v.phase === 'done' && !once && (
            <div className="card">
              <b>Where you buzzed</b>
              <Marked mk={v.mk} />
            </div>
          )}
          {v.phase === 'done' &&
            !mp &&
            isMod() &&
            M.q &&
            (editing ? (
              <QuestionEditor
                q={M.q}
                onClose={() => setEditing(false)}
                onSaved={n => {
                  Object.assign(M.q, n)
                  M.set({})
                }}
              />
            ) : (
              <button onClick={() => setEditing(true)}>✏️ Edit question{M.q.ai ? ' / upload to database' : ''}</button>
            ))}
          {v.phase !== 'done' && verdict}
          {v.phase === 'error' && v.canNext && (
            <button className="p" onClick={() => M.next()}>
              Retry
            </button>
          )}
          {v.phase === 'done' &&
            (o.kind === 'prac' || o.kind === 'bot') &&
            (() => {
              const rec = M.game.qs[M.game.qs.length - 1],
                can = !!rec && rec.tu === M.q.tu && !rec.reported && !(rec as any).challenged && !(M.q as any).ai
              if (!can) return null
              const run = async (mode: CMode) => {
                const reason = await askText(
                  mode === 'ruling' ? 'Challenge the ruling' : 'Challenge the question',
                  mode === 'ruling'
                    ? 'Why was your answer actually correct? The AI reviews it like an online challenge.'
                    : 'What is wrong with the formatting or the question? If the AI agrees, it does not count toward your rating.'
                )
                if (reason === null) return
                ;(rec as any).challenged = true
                toast('The AI is reviewing your challenge…')
                const r = await reviewChallenge(M.q, mode, rec.given, reason)
                if (!r) {
                  ;(rec as any).challenged = false
                  return void toast('The AI could not rule on that. Try again.', false)
                }
                if (!r.overturn) return void toast('Challenge rejected: ' + r.reason, false)
                if (mode === 'ruling') {
                  const net = applyRulingOverturn(M, o.mutate, rec)
                  toast(`Ruling overturned: ${r.reason} Rating change now ${net >= 0 ? '+' : ''}${net.toFixed(3)}.`)
                } else {
                  const d = applyFormatOverturn(M, o.mutate, rec)
                  toast(
                    `Question marked flawed: ${r.reason}${d ? ` Rating change of ${d >= 0 ? '+' : ''}${d.toFixed(3)} reversed.` : ''}`
                  )
                }
                updateGame(accGet() || '', M.game)
              }
              return (
                <>
                  {!rec.ok && !rec.noBuzz && (
                    <button
                      onClick={() => run('ruling')}
                      title="Ask the AI to review whether your answer should have been marked correct"
                    >
                      Challenge ruling
                    </button>
                  )}
                  <button
                    onClick={() => run('format')}
                    title="Ask the AI whether the question is flawed; if so it will not count"
                  >
                    Challenge question
                  </button>
                </>
              )
            })()}
          {v.phase === 'done' && (
            <button
              onClick={async () => {
                const keys: string[] = (() => {
                  try {
                    return JSON.parse(localStorage.getItem('bl-reported-question-keys') || '[]')
                  } catch {
                    return []
                  }
                })()
                if (keys.includes(M.q.tu)) {
                  toast('This question is already reported.')
                  return
                }
                const note = await askText(
                  'Report this question',
                  'Describe the issue (incorrect answer, typo, ambiguity, difficulty, etc.).'
                )
                if (note === null) return
                const rec = M.game.qs[M.game.qs.length - 1],
                  mine = !!rec && rec.tu === M.q.tu
                const rep1: Record<string, unknown> = {
                  key: qkey(M.q),
                  question: M.q.tu,
                  answer: M.q.ans,
                  source: M.q.pk || M.q.src || '',
                  sub: M.q.sub,
                  difficulty: M.q.d,
                  at: Date.now(),
                  note,
                  gameId: M.game.id,
                  ratingReversed: 0,
                  hids: mine ? [...(rec.hid || []), ...(rec.bonus?.hid || [])] : [],
                }
                if (mine) {
                  rec.reported = true
                  M.persist()
                }
                try {
                  const local = JSON.parse(localStorage.getItem('bl-question-reports') || '[]')
                  local.push(rep1)
                  localStorage.setItem('bl-question-reports', JSON.stringify(local))
                } catch {
                  /* storage full */
                }
                keys.push(M.q.tu)
                try {
                  localStorage.setItem('bl-reported-question-keys', JSON.stringify(keys))
                } catch {
                  /* ignore */
                }
                let sent = false
                try {
                  await sendReport(rep1)
                  sent = true
                } catch {
                  /* server not reachable: the local copy remains */
                }
                void autoFixReports()
                  .then(n => {
                    if (n) toast('AI repaired the reported question’s formatting/answer (wording untouched).')
                  })
                  .catch(() => {})
                toast(
                  'Question reported. Your rating changes only if a moderator upholds it.' +
                    (sent ? '' : ' Saved in this browser (the server was not reachable).')
                )
              }}
            >
              Report this question
            </button>
          )}
        </div>
      </div>
    </>
  )
}

/** Every topic the player has answered: filter by subject, search, sort, and see accuracy at a glance. */
function Topics_({
  P,
  user,
  exit,
  weak,
  clearTopics,
}: {
  user: string
  P: Profile
  exit: () => void
  weak: () => void
  clearTopics: () => void
}) {
  const [sb, setSb] = useState('all'),
    [sort, setSort] = useState<'weak' | 'strong' | 'most'>('weak'),
    [q, setQ] = useState('')
  const all = Object.entries(P.t || {})
    .filter(([, v]) => v.a > 0)
    .map(([k, v]) => {
      const i = k.indexOf(':')
      return { k, sub: k.slice(0, i), name: k.slice(i + 1), a: v.a, c: v.c, r: (v.c + 1) / (v.a + 2) }
    })
  const rows = all
    .filter(x => (sb === 'all' || x.sub === sb) && x.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((x, y) =>
      sort === 'most' ? y.a - x.a || x.r - y.r : sort === 'weak' ? x.r - y.r || y.a - x.a : y.r - x.r || y.a - x.a
    )
  const subs = ALL_SUBJECTS.filter(([k]) => all.some(x => x.sub === k)),
    tot = rows.reduce((n, x) => n + x.a, 0),
    ok = rows.reduce((n, x) => n + x.c, 0)
  const chip = (on: boolean, t: string, f: () => void, k: string) => (
    <button key={k} className={on ? 'p' : ''} style={{ padding: '3px 10px', fontSize: 13 }} onClick={f}>
      {t}
    </button>
  )
  return (
    <>
      <div className="row">
        <button className="homeback" onClick={exit}>
          ← Home
        </button>
      </div>
      <h1>Topics</h1>
      <div className="card">
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {chip(sb === 'all', 'All', () => setSb('all'), 'all')}
          {subs.map(([k, n]) => chip(sb === k, n, () => setSb(k), k))}
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6, margin: '8px 0', alignItems: 'center' }}>
          {chip(sort === 'weak', 'Weakest', () => setSort('weak'), 'w')}
          {chip(sort === 'strong', 'Strongest', () => setSort('strong'), 's')}
          {chip(sort === 'most', 'Most practiced', () => setSort('most'), 'm')}
          <input
            placeholder="Search topics"
            value={q}
            onChange={e => setQ(e.target.value)}
            style={{ flex: 1, minWidth: 160 }}
          />
        </div>
        <div className="mu" style={{ marginBottom: 6 }}>
          {rows.length.toLocaleString()} topic{rows.length === 1 ? '' : 's'}
          {tot ? ` · ${Math.round((ok / tot) * 100)}% correct over ${tot.toLocaleString()} answers` : ''}
        </div>
        {rows.length ? (
          rows.map(x => {
            const p = Math.round((x.c / x.a) * 100)
            return (
              <div
                key={x.k}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0,2fr) minmax(80px,1fr) 96px',
                  gap: 10,
                  alignItems: 'center',
                  padding: '5px 0',
                  borderTop: '1px solid color-mix(in srgb, var(--mu) 18%, transparent)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.name}</div>
                  <div className="mu" style={{ fontSize: 12 }}>
                    {subName(x.sub as any)}
                  </div>
                </div>
                <div
                  style={{ height: 10, borderRadius: 5, background: 'color-mix(in srgb, var(--mu) 18%, transparent)' }}
                >
                  <div
                    style={{
                      width: p + '%',
                      height: '100%',
                      borderRadius: 5,
                      background: p >= 70 ? 'var(--ok)' : p >= 40 ? '#d97706' : 'var(--bad)',
                    }}
                  />
                </div>
                <span className="mu" style={{ textAlign: 'right' }}>
                  {p}% · {x.c}/{x.a}
                </span>
              </div>
            )
          })
        ) : (
          <div className="mu">
            {all.length ? 'No topics match.' : 'Answer a few questions and your topics will appear here.'}
          </div>
        )}
      </div>
      <div className="row">
        <button className="p" onClick={weak}>
          Practice my weakest topic
        </button>
        {all.length > 0 && (
          <button onClick={clearTopics} title="Erase this topic history. Your ratings are not changed.">
            Clear topic history
          </button>
        )}
      </div>
      <Advice
        what="a player’s saved solo practice and bot matches"
        a={analyze(
          loadHist(user)
            .filter(g => g.mode !== 'room')
            .flatMap(g => g.qs),
          [
            `Current ratings (0-10): ${
              Object.entries(P.r)
                .filter(([k]) => P.n[k])
                .map(([k, v]) => `${subName(k)} ${v.toFixed(2)}`)
                .join(', ') || 'none yet'
            }.`,
          ]
        )}
      />
    </>
  )
}

function Profile_({ P, user, mutate }: { P: Profile; user: string; mutate: (f: (P: Profile) => void) => void }) {
  const st = P.st
  return (
    <>
      <h1>{user}’s ratings</h1>
      <div className="card">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 8 }}>
          {store.subjects().map(s => (
            <div
              key={s}
              style={{
                padding: '6px 10px',
                borderRadius: 10,
                border: '1px solid color-mix(in srgb, var(--mu) 30%, transparent)',
              }}
            >
              <div className="mu" style={{ fontSize: 12.5 }}>
                {subName(s)}
              </div>
              <b style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{(P.r[s] ?? 5).toFixed(3)}</b>
              <span className="mu" style={{ fontSize: 12 }}>
                {' '}
                · {P.n[s] || 0} rated
              </span>
            </div>
          ))}
        </div>
        <div className="mu" style={{ marginTop: 8 }}>
          {st.tu} toss-ups · {st.tu ? Math.round((st.ok / st.tu) * 100) : 0}% correct · {st.neg} negs · avg speed score{' '}
          {(st.tu ? st.tm / st.tu : 0).toFixed(2)}
        </div>
      </div>
      <div className="three">
        <div className="card">
          <b>Rating by subject</b>
          <Hex
            size={230}
            series={[
              {
                name: 'You',
                color: 'var(--ac)',
                vals: Object.fromEntries(
                  ALL_SUBJECTS.map(([k]) => [k, confOf(P.n[k] || 0) > 0 ? (P.r[k] ?? 5) : null])
                ),
              },
            ]}
          />
        </div>
        <div className="card">
          <b>How the overall rating is built</b>
          <OverallCalc P={P} />
        </div>
        <div className="card">
          <b>Performance by subject</b>
          <PerfBars P={P} />
        </div>
      </div>
      <details className="prog-more">
        <summary>How each subject’s rating is built</summary>
        <div className="card">
          <SubjectBuild P={P} user={user} mutate={mutate} />
        </div>
      </details>
    </>
  )
}

// the moderator pages are only downloaded by moderators who open them
const ModTools = lazy(() => import('./modpages').then(m => ({ default: m.ModTools })))
function Upload({
  exit,
  mutate,
  openRoom,
}: {
  exit: () => void
  mutate: (f: (P: Profile) => void) => void
  openRoom: (code: string) => void
}) {
  const user = accGet(),
    [ok, setOk] = useState(API ? isModAccount() : isMod())
  useEffect(() => {
    if (API ? isModAccount() : isMod()) {
      if (API) setMod(true)
      return
    }
    // Signed-in moderator accounts get in with no code word; the server still checks every moderator action.
    if (isModAccount()) {
      setMod(true)
      setOk(true)
      return
    }
    if (API) {
      tell(
        'Moderator accounts only',
        user
          ? 'Your account is not a moderator account. Ask a moderator to promote it.'
          : 'Sign in with a moderator account to use these tools.'
      ).then(exit)
      return
    }
    // No server (local-only use): these tools change only this browser's own data, so a code word in the page protected nothing.
    confirmBox(
      'Moderator tools',
      'No server is connected, so these tools change only the data saved in this browser. Open them?',
      'Open'
    ).then(y => {
      if (y) {
        setMod(true)
        setOk(true)
      } else exit()
    })
  }, [])
  return ok ? (
    <Suspense fallback={<div className="card mu">Opening moderator tools…</div>}>
      <ModTools exit={exit} mutate={mutate} openRoom={openRoom} />
    </Suspense>
  ) : null
}

function Account({ exit, done }: { exit: () => void; done: (name: string) => Promise<void> }) {
  const [mode, setMode] = useState<'login' | 'register'>('login'),
    [u, setU] = useState(''),
    [pw, setPw] = useState(''),
    [pw2, setPw2] = useState(''),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (mode === 'register' && pw !== pw2) return setErr('The two passwords don’t match.')
    setBusy(true)
    setErr('')
    try {
      await done(await signIn(mode, u, pw))
    } catch (x: any) {
      setErr(x.message)
      setBusy(false)
    }
  }
  return (
    <>
      <div className="row">
        <button className="homeback" onClick={exit}>
          ← Home
        </button>
      </div>
      <h1>{mode === 'login' ? 'Sign in' : 'Create account'}</h1>
      <form className="card" onSubmit={submit} style={{ maxWidth: 420 }}>
        <div className="mu">
          An account saves your ratings and stats so they follow you to any device, and lets you add friends.
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          <input
            placeholder="Username"
            autoComplete="username"
            autoCapitalize="none"
            maxLength={20}
            value={u}
            onChange={e => setU(e.target.value)}
          />
          <input
            type="password"
            placeholder="Password (8+ characters)"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={pw}
            onChange={e => setPw(e.target.value)}
          />
          {mode === 'register' && (
            <input
              type="password"
              placeholder="Repeat password"
              autoComplete="new-password"
              value={pw2}
              onChange={e => setPw2(e.target.value)}
            />
          )}
          <button className="p" type="submit" disabled={busy || !u || !pw}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          <div className="no" style={{ minHeight: 20, border: 0, fontSize: 14 }} role="alert">
            {err}
          </div>
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login')
              setErr('')
            }}
          >
            {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
          </button>
        </div>
        <div className="mu" style={{ marginTop: 8 }}>
          Usernames are 3–20 letters, numbers or underscores. There’s no password recovery, so choose one you’ll
          remember.
        </div>
      </form>
    </>
  )
}

function Friends({
  watch,
  soc,
  reload,
  exit,
  join,
  room,
  accept,
}: {
  watch: (f: Friend) => void
  soc: Social | null
  reload: () => void
  exit: () => void
  join: (room: string) => void
  room: string
  accept: (i: { id: number; room: string; kind?: string }) => void
}) {
  const [to, setTo] = useState(''),
    [msg, setMsg] = useState(''),
    [sure, setSure] = useState('')
  const act = async (a: 'request' | 'accept' | 'decline' | 'remove', who: string) => {
    setMsg('')
    try {
      const r: any = await friendAction(a, who)
      if (a === 'request') {
        setTo('')
        setMsg(r.accepted ? `You and @${who} are now friends.` : `Request sent to @${who}.`)
      }
    } catch (e: any) {
      setMsg(e.message)
    }
    setSure('')
    reload()
  }
  useEffect(() => {
    reload()
    const t = setInterval(reload, 30000)
    return () => clearInterval(t)
  }, []) // keeps "online" and "last online" current
  // invite a friend to the room you are in, or open a new room and invite them to it
  const play = async (who: string) => {
    setMsg('')
    const code = room || Math.random().toString(36).slice(2, 6).toUpperCase()
    try {
      await invite(who, code)
      if (room) setMsg(`Invited @${who} to room ${code}.`)
      else join(code)
    } catch (e: any) {
      setMsg(e.message)
    }
  }
  const challenge = async (who: string) => {
    setMsg('')
    try {
      await invite(who, Math.random().toString(36).slice(2, 6).toUpperCase(), 'duel')
      setMsg(`1v1 request sent to @${who}. The room opens by itself when they accept.`)
      reload()
    } catch (e: any) {
      setMsg(e.message)
    }
  }
  const [cmp, setCmp] = useState('')
  const me = soc?.self,
    them = soc?.friends.find(f => f.name === cmp) || soc?.friends[0]
  return (
    <>
      <div className="row">
        <button className="homeback" onClick={exit}>
          ← Home
        </button>
      </div>
      <div className="fhead">
        <h1>Friends and leaderboard</h1>
        <form
          onSubmit={e => {
            e.preventDefault()
            if (to.trim()) act('request', to.trim().toLowerCase())
          }}
        >
          <input
            aria-label="Their username"
            placeholder="Their username"
            autoCapitalize="none"
            value={to}
            onChange={e => setTo(e.target.value)}
          />
          <button className="p" disabled={!to.trim()}>
            Send request
          </button>
        </form>
      </div>
      {msg && (
        <div className="mu" role="status" style={{ marginBottom: 8 }}>
          {msg}
        </div>
      )}
      <div className="two">
        <div>
          {soc && soc.invites.length > 0 && (
            <div className="card">
              <b>Game invites</b>
              {soc.invites.map(i => (
                <div className="frow" key={i.id}>
                  <span className="grow">
                    @{i.frm}
                    <ModBadge name={i.frm} /> ·{' '}
                    {i.kind === 'duel' ? (
                      '⚔️ wants a 1v1'
                    ) : (
                      <>
                        room <b>{i.room}</b>
                      </>
                    )}
                  </span>
                  <button className="p" onClick={() => accept(i)}>
                    {i.kind === 'duel' ? 'Accept' : 'Join'}
                  </button>
                  <button onClick={() => dismissInvite(i.id).then(reload)}>Dismiss</button>
                </div>
              ))}
            </div>
          )}
          {soc?.duels && soc.duels.length > 0 && (
            <div className="card">
              <b>Your 1v1 requests</b>
              {soc.duels.map(d => (
                <div className="frow" key={d.id}>
                  <span className="grow">⚔️ Waiting for @{d.too}…</span>
                  <button onClick={() => dismissInvite(d.id).then(reload)}>Cancel</button>
                </div>
              ))}
            </div>
          )}
          {soc && (soc.incoming.length > 0 || soc.outgoing.length > 0) && (
            <div className="card">
              <b>Requests</b>
              {soc.incoming.map(n => (
                <div className="frow" key={n}>
                  <span className="grow">
                    <b>@{n}</b>
                    <ModBadge name={n} /> wants to be friends
                  </span>
                  <button className="p" onClick={() => act('accept', n)}>
                    Accept
                  </button>
                  <button onClick={() => act('decline', n)}>Decline</button>
                </div>
              ))}
              {soc.outgoing.map(n => (
                <div className="frow" key={n}>
                  <span className="grow mu">Waiting for @{n}</span>
                  <button onClick={() => act('remove', n)}>Cancel</button>
                </div>
              ))}
            </div>
          )}
          <FriendList
            watch={watch}
            soc={soc}
            sure={sure}
            setSure={setSure}
            act={act}
            play={play}
            challenge={challenge}
            room={room}
            cmp={them?.name || ''}
            setCmp={setCmp}
          />
        </div>
        <div>
          <FriendBoard soc={soc} />
          {me && them && (
            <div className="card">
              <b>You and @{them.name}</b>
              <Compare me={me} them={them} />
            </div>
          )}
        </div>
      </div>
    </>
  )
}

/** For someone on a guest code: how long the code still works, shown next to the site name. */
function GuestClock() {
  const [, tk] = useState(0),
    u = getGuestUntil()
  useEffect(() => {
    if (!u) return
    const t = setInterval(() => tk(x => x + 1), 33)
    return () => clearInterval(t)
  }, [u])
  if (!u) return null
  const ms = Math.max(0, u - Date.now()),
    h = Math.floor(ms / 3600000),
    m = Math.floor((ms % 3600000) / 60000),
    sec = Math.floor((ms % 60000) / 1000),
    p = (n: number, w = 2) => String(n).padStart(w, '0')
  return (
    <span
      className="mu"
      title="Time left on your guest code"
      style={{
        marginLeft: 12,
        padding: '2px 8px',
        border: '1px solid var(--mu)',
        borderRadius: 999,
        fontSize: 12.5,
        whiteSpace: 'nowrap',
        fontFamily: 'var(--mono)',
        fontVariantNumeric: 'tabular-nums',
        color: ms < 600000 ? 'var(--bad, #c0392b)' : undefined,
      }}
    >
      ⏱ {h ? `${h}h ` : ''}
      {h ? p(m) : m}m {p(sec)}.{p(ms % 1000, 3)}s left
    </span>
  )
}

const ago = (t?: number) => {
  if (!t) return 'a while ago'
  const m = Math.max(0, Math.round((Date.now() - t) / 60000))
  if (m < 2) return 'just now'
  if (m < 60) return m + ' min ago'
  const h = Math.round(m / 60)
  if (h < 24) return h + ' h ago'
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : new Date(t).toLocaleDateString()
}
const signed = (x: number | null | undefined, d = 3) =>
  x == null ? '–' : (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(d)
const dcol = (x: number | null | undefined) =>
  x == null || Math.abs(x) < 0.0005 ? 'var(--mu)' : x > 0 ? 'var(--ok)' : 'var(--bad)'

/** Friends: who is around, and what you can do with each. */
function FriendList({
  watch,
  soc,
  sure,
  setSure,
  act,
  play,
  challenge,
  room,
  cmp,
  setCmp,
}: {
  watch: (f: Friend) => void
  soc: Social | null
  sure: string
  setSure: (s: string) => void
  act: (a: 'request' | 'accept' | 'decline' | 'remove', who: string) => void
  play: (who: string) => void
  challenge: (who: string) => void
  room: string
  cmp: string
  setCmp: (s: string) => void
}) {
  const [find, setFind] = useState(''),
    [order, setOrder] = useState<'online' | 'rating' | 'name'>('online')
  if (!soc) return <div className="card mu">Loading…</div>
  const list = soc.friends
    .filter(f => f.name.includes(find.trim().toLowerCase()))
    .sort((a, b) =>
      order === 'name'
        ? a.name.localeCompare(b.name)
        : order === 'rating'
          ? (b.ov ?? -1) - (a.ov ?? -1)
          : +b.online - +a.online || (b.seen || 0) - (a.seen || 0)
    )
  return (
    <div className="card">
      <b>Friends ({soc.friends.length})</b>
      {!soc.friends.length ? (
        <p className="mu">No friends yet. Send a request with their username.</p>
      ) : (
        <>
          <div className="frow">
            <input className="grow" placeholder="Search friends" value={find} onChange={e => setFind(e.target.value)} />
            <select aria-label="Sort friends" value={order} onChange={e => setOrder(e.target.value as any)}>
              <option value="online">Online first</option>
              <option value="rating">By rating</option>
              <option value="name">By name</option>
            </select>
          </div>
          <div className="mu" style={{ fontSize: 12.5 }}>
            {soc.friends.filter(f => f.online).length} of {soc.friends.length} online{highlights(soc)}
          </div>
          {soc.friends.some(f => f.doing === undefined) && (
            <div className="card no">
              Spectating can’t work yet: your Cloudflare Worker is an older version. Redeploy it (
              <b>npx wrangler deploy</b> in the worker folder), then reload this page.
            </div>
          )}
          {list.map(f => (
            <div key={f.name} className="frow fsep">
              <span title={f.online ? 'Online now' : 'Offline'} className={'fdot' + (f.online ? ' on' : '')} />
              <span className="grow">
                <b>@{f.name}</b>
                <ModBadge name={f.name} />
                <span className="mu" style={{ display: 'block', fontSize: 12.5 }}>
                  rating {f.ov != null ? f.ov.toFixed(3) : '–'} ·{' '}
                  {f.doing?.kind === 'room' ? 'in a room' : f.online ? 'online' : 'seen ' + ago(f.seen)}
                </span>
              </span>
              <button
                onClick={() => play(f.name)}
                title={room ? `Invite to room ${room.toUpperCase()}` : 'Open a room and invite them'}
              >
                Invite
              </button>
              <button
                disabled={!!room || !!soc.duels?.some(d => d.too === f.name)}
                title={room ? 'Leave your current room first' : ''}
                onClick={() => challenge(f.name)}
              >
                {soc.duels?.some(d => d.too === f.name) ? '1v1 sent' : '1v1'}
              </button>
              <button
                aria-pressed={cmp === f.name}
                className={cmp === f.name ? 'p' : ''}
                onClick={() => setCmp(f.name)}
              >
                Compare
              </button>
              {f.doing && (
                <button
                  disabled={!!room}
                  title={room ? 'Leave your current room first' : f.doing.label}
                  onClick={() => watch(f)}
                >
                  👁 Spectate
                </button>
              )}
              {cmp === f.name && (
                <button onClick={() => (sure === f.name ? act('remove', f.name) : setSure(f.name))}>
                  {sure === f.name ? 'Sure?' : 'Remove'}
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

/** You and your friends, ranked overall or by subject, all-time or by this week's change. */
function FriendBoard({ soc }: { soc: Social | null }) {
  const [scope, setScope] = useState('overall'),
    [per, setPer] = useState<'all' | 'week'>('all')
  const subs = HEX_ORDER.map(([k]) => k)
  const people: Friend[] = soc ? [...(soc.self ? [{ ...soc.self, name: soc.me }] : []), ...soc.friends] : []
  const val = (f: Friend): number | null =>
    per === 'all'
      ? scope === 'overall'
        ? (f.ov ?? null)
        : (f.r[scope] ?? null)
      : f.wk
        ? scope === 'overall'
          ? f.wk.dov
          : (f.wk.dr[scope] ?? null)
        : null
  // overall confidence is the average over all six subjects, so an untouched subject counts as zero
  const sure = (f: Friend) =>
    scope === 'overall'
      ? f.c
        ? subs.reduce((a, k) => a + (f.c![k] || 0), 0) / subs.length
        : null
      : (f.c?.[scope] ?? null)
  const rows = people
    .map(f => ({ f, v: val(f) }))
    .sort((a, b) => (b.v ?? -1e9) - (a.v ?? -1e9) || a.f.name.localeCompare(b.f.name))
  const tab = (k: string, t: string) => (
    <button key={k} aria-pressed={scope === k} onClick={() => setScope(k)}>
      {t}
    </button>
  )
  return (
    <div className="card">
      <b>Leaderboard</b>
      <div className="seg ftabs" role="group" aria-label="Subject">
        {tab('overall', 'Overall')}
        {subs.map(k => tab(k, k === 'chemistry' ? 'Chem' : k === 'earth-space' ? 'Earth' : subName(k as any)))}
      </div>
      <div className="seg" role="group" aria-label="Period" style={{ marginBottom: 6 }}>
        <button aria-pressed={per === 'all'} onClick={() => setPer('all')}>
          All-time
        </button>
        <button aria-pressed={per === 'week'} onClick={() => setPer('week')}>
          This week
        </button>
      </div>
      {!soc ? (
        <div className="mu">Loading…</div>
      ) : (
        <table className="btable ftable">
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th>{per === 'week' ? 'Change' : 'Rating'}</th>
              <th>{per === 'week' ? 'Toss-ups' : 'Confidence'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x, i) => {
              const mine = x.f.name === soc.me,
                c = sure(x.f)
              return (
                <tr key={x.f.name} className={mine ? 'mine' : ''}>
                  <td>{x.v == null ? '–' : i + 1}</td>
                  <td>
                    <b>@{x.f.name}</b>
                    {mine ? ' (you)' : ''}
                  </td>
                  <td style={{ color: per === 'week' ? dcol(x.v) : undefined }}>
                    {x.v == null ? '–' : per === 'week' ? signed(x.v) : x.v.toFixed(3)}
                  </td>
                  <td className="mu">
                    {per === 'week'
                      ? x.f.wk
                        ? x.f.wk.tu
                        : '–'
                      : c != null && x.v != null
                        ? Math.round(c * 100) + '%'
                        : '–'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <div className="mu" style={{ fontSize: 12.5 }}>
        {per === 'all' ? 'Current ratings.' : 'Change since Monday (UTC).'} You and your friends only.
      </div>
    </div>
  )
}

/** A line under the friends search: who has been busiest and who has gained the most since Monday. */
function highlights(soc: Social) {
  const all = [...(soc.self ? [{ ...soc.self, name: soc.me }] : []), ...soc.friends]
  const busy = all.filter(f => f.wk && f.wk.tu > 0).sort((a, b) => b.wk!.tu - a.wk!.tu)[0],
    up = all.filter(f => (f.wk?.dov ?? 0) > 0.0005).sort((a, b) => b.wk!.dov! - a.wk!.dov!)[0]
  return (
    (busy ? ` · most active this week: @${busy.name} (${busy.wk!.tu} toss-ups)` : '') +
    (up ? ` · biggest gain: @${up.name} (${signed(up.wk!.dov)})` : '')
  )
}

/** You against one friend: both rating shapes on one graph, and the difference subject by subject. */
function Compare({ me, them }: { me: Friend; them: Friend }) {
  const subs = HEX_ORDER.map(([k]) => k).filter(k => me.r[k] != null || them.r[k] != null)
  const acc = (f: Friend) => (f.st?.tu ? Math.round((f.st.ok / f.st.tu) * 100) + '%' : '–'),
    negs = (f: Friend) => (f.st?.tu ? ((f.st.neg / f.st.tu) * 100).toFixed(1) + '%' : '–')
  const line = (label: string, a: string, b: string, d?: number | null) => (
    <div
      key={label}
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr) 62px 62px 62px',
        gap: 6,
        padding: '3px 0',
        borderTop: '1px solid color-mix(in srgb, var(--mu) 18%, transparent)',
        fontSize: 13,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <span>{label}</span>
      <b style={{ textAlign: 'right' }}>{a}</b>
      <b style={{ textAlign: 'right' }}>{b}</b>
      <span style={{ textAlign: 'right', color: dcol(d) }}>{d === undefined ? '' : signed(d, 2)}</span>
    </div>
  )
  const diff = (a?: number | null, b?: number | null) => (a != null && b != null ? a - b : null)
  return (
    <div style={{ marginTop: 8 }}>
      {subs.length > 0 && (
        <Hex
          size={220}
          subjects={subs}
          series={[
            { name: 'You', color: 'var(--ac)', vals: me.r },
            { name: '@' + them.name, color: '#c026d3', vals: them.r },
          ]}
        />
      )}
      <div
        className="mu"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr) 62px 62px 62px',
          gap: 6,
          fontSize: 11.5,
          textTransform: 'uppercase',
        }}
      >
        <span />
        <span style={{ textAlign: 'right', color: 'var(--ac)' }}>You</span>
        <span style={{ textAlign: 'right', color: '#c026d3' }}>Them</span>
        <span style={{ textAlign: 'right' }}>Diff</span>
      </div>
      {line(
        'Overall',
        me.ov != null ? me.ov.toFixed(3) : '–',
        them.ov != null ? them.ov.toFixed(3) : '–',
        diff(me.ov, them.ov)
      )}
      {subs.map(k =>
        line(
          subName(k as any),
          me.r[k] != null ? (+me.r[k]).toFixed(3) : '–',
          them.r[k] != null ? (+them.r[k]).toFixed(3) : '–',
          diff(me.r[k], them.r[k])
        )
      )}
      {line('Toss-ups correct', acc(me), acc(them))}
      {line('Neg rate', negs(me), negs(them))}
    </div>
  )
}
