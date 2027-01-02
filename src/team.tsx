import { ExView } from './exview'
import { otherAnswers } from './distractors'
import { Eye, useRoomPresence } from './live'
import { sourceGroup, hasRating } from './engine'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { stemOnly, listed, bonusChoices, bonusD, qtypeLabel, qtypeOf, readText, readTimes, showWords } from './read'
import { TypedBox } from './typed'
import {
  BotDialog,
  BreakScreen,
  ChallengeDialog,
  ChoiceGrid,
  Chips,
  Kbd,
  LevelSelect,
  Rosters,
  RosterCard,
  hostRunsBots,
  STYLE_NAMES,
  Sheet,
  TeamHome,
} from './teamui'
import { SaveRecording } from './replay'
import { Tex } from './tex'
import { isRated, Match } from './match'
import { meme } from './memes'
import { coach, getCode, setCode, store } from './platform'
import { fmtP6, momentum, PACE_MIN, p6, playerRuns, proj, signed, trend } from './pace'
import { Advice } from './advice'
import { analyze, fromLog } from './analysis'
import { clamp, confOf, expected, qMeta, takeHids, topic, unrate, upd } from './engine'
import { genChecked } from './gencheck'
import { noteDay } from './goals'
import { exArgs } from './read'
import {
  dRange,
  weightedSub,
  ruleSubs,
  sourceMatches,
  tpKey,
  cleanRules,
  clockRuleText,
  DEFAULT_RULES,
  DEFAULT_TIMING,
  gapStops,
  MODES,
  PERIOD_OPTS,
  periodLabel,
  periodName,
  picksPackets,
  remainingInBank,
  packetRest,
  rulesText,
  selectFromBank,
  TIMING_FIELDS,
  timingText,
  ysOf,
  type Rules,
  type Timing,
} from './rules'
import type { Question } from './types'
import { autoFixReports } from './autofix'
import { addToReview } from './home'
import { matchAwards } from './awards'
import { askText, confirmBox, toast } from './dialog'
import {
  exApi,
  saveNow,
  invite,
  loadMods,
  sendReport,
  sessionToken,
  social,
  takeScrim,
  useUser,
  type Friend,
} from './account'
import { KindBanner, ModBadge } from './badge'
import { GraphPanel, ScoreByQ } from './graphs'
import { RoomPress, SubsCard } from './extras'
import { pressStats, type PressLine } from './press'
import { bestLineup, LSUBS, readySubjects, topTwo } from './lineup'
import { answerD, perfRating, type PAns } from './perf'
import { Hex } from './hex'
import { keepAll } from './hist'
import { mySummary, putSnapshot, takeSnapshot } from './snapshots'
import { ALL_SUBJECTS, subName, type GameRec, type Profile, type QRec } from './types'

const BASE = ((import.meta.env.VITE_AI_PROXY_URL as string) || '').replace(/^http/, 'ws').replace(/\/$/, '')
/** A private key kept in this browser: it lets the room recognise you if you leave and come back (same stats, same seat if free). Others only ever see a hash of it. */
const clientKey = () => {
  try {
    let k = localStorage.getItem('bl-client-key')
    if (!k) {
      k = crypto.randomUUID().replace(/-/g, '')
      localStorage.setItem('bl-client-key', k)
    }
    return k
  } catch {
    return ''
  }
}
/** What this browser already did to its ratings in a room's game, so coming back to the room never counts a question twice. */
const ROOMMEM = new Map<string, { gid: number; applied: any; recQ: any; game: any; qd: any }>()
const short: Record<string, string> = {
  math: 'MATH',
  physics: 'PHYS',
  biology: 'BIO',
  chemistry: 'CHEM',
  'earth-space': 'E&S',
  energy: 'NRG',
}
const ab: Record<string, string> = {
  math: 'math',
  physics: 'physics',
  biology: 'bio',
  chemistry: 'chem',
  'earth-space': 'earth',
  energy: 'energy',
}
const EMOJIS = [
  '😀',
  '😂',
  '🤣',
  '😊',
  '😎',
  '🤔',
  '😅',
  '😬',
  '😭',
  '😤',
  '🙌',
  '👏',
  '👍',
  '👎',
  '🔥',
  '⚡',
  '💯',
  '🎉',
  '🏆',
  '🧠',
  '💡',
  '🔬',
  '🧪',
  '🧬',
  '🧮',
  '🚀',
  '🌍',
  '⚛️',
  '❤️',
  '✅',
  '❌',
  '⏰',
]
const SHORT: [RegExp, string][] = [
  [/:\)/g, '🙂'],
  [/:D(?![a-z])/g, '😄'],
  [/:\(/g, '🙁'],
  [/;\)/g, '😉'],
  [/:P(?![a-z])/gi, '😛'],
  [/<3/g, '❤️'],
  [/:fire:/g, '🔥'],
  [/:brain:/g, '🧠'],
  [/:gg:/g, '🏆'],
  [/:clap:/g, '👏'],
  [/:lol:/g, '😂'],
  [/:ok:/g, '👍'],
]
/** Turns :) :D <3 :fire: and similar into emoji. */
const emo = (t: string) => SHORT.reduce((a, [r, e]) => a.replace(r, e), t)
const label = (s: string) => s.replace('-C', '-Captain')
let AC: AudioContext | null = null
/** Browsers only let a page make sound after the player has touched it, so one context is made and woken on the first tap or key press. */
function audio() {
  try {
    const A = window.AudioContext || (window as any).webkitAudioContext
    if (!A) return null
    AC ||= new A()
    if (AC!.state === 'suspended') void AC!.resume()
    return AC
  } catch {
    return null
  }
}
/** The way a name is typed after @: no robot, no spaces. */
const handle = (n: string) => String(n).replace(/🤖/g, '').replace(/\s+/g, '').trim()
const mm = (ms: number) => {
  const s = Math.ceil(Math.max(0, ms) / 1000)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

import { ACTIVE, activeRoom, weightedElo } from './overall'
export { activeRoom, weightedElo }
const rememberRoom = (code: string | null) => {
  try {
    if (code) localStorage.setItem(ACTIVE, JSON.stringify({ code, at: Date.now() }))
    else localStorage.removeItem(ACTIVE)
  } catch {
    /* private mode */
  }
}
export const forgetRoom = () => rememberRoom(null)
export default function TeamGame({
  P,
  user,
  auto,
  duel,
  getP,
  mutate,
  exit,
  hidden = false,
  minimize,
  onRoom,
  saveGame,
  restore,
  friends,
}: {
  friends?: () => void
  restore?: () => void
  P: Profile
  user: string
  auto?: string
  duel?: 'A' | 'B'
  getP: () => Profile
  mutate: (f: (P: Profile) => void) => void
  exit: () => void
  hidden?: boolean
  minimize?: () => void
  onRoom?: (code: string | null) => void
  saveGame?: (g: GameRec) => void
}) {
  const [go, setGo] = useState<{ code: string; name: string; bots?: boolean; duel?: 'A' | 'B' } | null>(null)
  const join = async (c0: string, side?: 'A' | 'B') => {
    const bots = c0.endsWith('~bots'),
      c = bots ? c0.slice(0, -5) : c0
    if (!getCode()) {
      const a = await askText('Access password', 'Enter the site password.', 'password')
      if (!a) return
      setCode(a)
    }
    let n = user || P.name
    if (!n) n = (await askText('Your name', 'Shown to other players.')) || ''
    if (!n) return
    setGo({ code: c.toUpperCase(), name: n, bots, duel: side })
  }
  useEffect(() => {
    void loadMods()
    if (auto) join(auto)
  }, [])
  useEffect(() => {
    onRoom?.(go ? go.code : null)
    if (go) rememberRoom(go.code)
  }, [go])
  if (go)
    return (
      <Room
        key={go.code}
        {...go}
        duel={go.duel || (go.code === auto?.toUpperCase() ? duel : undefined)}
        getP={getP}
        mutate={mutate}
        exit={() => {
          rememberRoom(null)
          setGo(null)
        }}
        hidden={hidden}
        minimize={minimize}
        restore={restore}
        saveGame={saveGame}
      />
    )
  return <TeamHome user={user} online={!!BASE} rejoin={activeRoom()} join={join} friends={friends} exit={exit} />
}

const shuf = <T,>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const tabsDef: [string, string][] = [
  ['game', 'Game'],
  ['score', 'Scoreboard'],
  ['perf', 'Performance'],
  ['log', 'Question log'],
  ['rules', 'Rules & timing'],
]
const PERIOD_MIN = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30]
const reportedKeys = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem('bl-reported-question-keys') || '[]')
  } catch {
    return []
  }
}
const ansLine = (q: any, k: any) => (q.choices ? `${k}) ${q.choices[k] ?? ''}` : String(k))
const qText = (tu: string, ch?: Record<string, string> | null) =>
  (ch ? stemOnly(tu, ch) : listed(tu)) +
  (ch
    ? '\n' +
      Object.entries(ch)
        .map(([k, v]) => `${k}) ${v}`)
        .join('\n')
    : '')
/** A player's average rating over the subjects they have a rating in (shown next to their name). */
function EloTag({ v }: { v: number | null | undefined }) {
  return v == null ? null : (
    <span
      className="elo"
      title="Overall rating (confidence-weighted across rated subjects). It updates after every question."
    >
      Rating {v.toFixed(3)}
    </span>
  )
}

/** A player's overall rating: the cube root of the confidence²-weighted average of the cubed subject ratings. Subjects with no rating (0% confidence) are left out. Shown next to their name. */
const tierOf = (rel: number, intr: boolean, ok = true) =>
  !intr
    ? 'After the full read'
    : !ok && rel < 0.5
      ? 'Early buzz'
      : rel <= 0.25
        ? '⚡ Lightning'
        : rel < 0.5
          ? 'Fast'
          : rel < 0.75
            ? 'Steady'
            : 'Late'
const sg = (x: number, d = 3) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d)

/** Hotkeys players can change (saved in this browser). A key can be one key or two quick presses (like "cc"). */
const HK: [string, string, string][] = [
  ['buzz', 'Buzz', ' '],
  ['pause', 'Pause / unpause (captain)', 'pp'],
  ['resume', 'Unpause (captain)', 'u'],
  ['challenge', 'Open challenge (captain)', 'cc'],
  ['endbreak', 'End break (captain)', 'e'],
  ['next', 'Next question / go to bonus (captain)', 'n'],
  ['ready', 'Ready to start (captain)', 'g'],
  ['W', 'Choose W', 'w'],
  ['X', 'Choose X', 'x'],
  ['Y', 'Choose Y', 'y'],
  ['Z', 'Choose Z', 'z'],
  ['bsub', 'Submit short-answer bonus (captain)', ' '],
  ['chat', 'Jump to the chat box', '/'],
  ['tabprev', 'Previous tab', '['],
  ['tabnext', 'Next tab', ']'],
  ['return', 'Return: step out of the room screen, or back into it', 'rr'],
  ['leave', 'Leave room', 'll'],
]
const loadKeys = (): Record<string, string> => {
  let o: any = {}
  try {
    o = JSON.parse(localStorage.getItem('bl-hotkeys') || '{}')
  } catch {
    /* defaults */
  }
  if (o.resume === 'r' && !o.return) delete o.resume /* the old default would swallow the first press of RR */
  if (o.pause === 'p') delete o.pause // the old default: a single stray press paused the game
  return Object.fromEntries(
    HK.map(([k, , d]) => [k, typeof o[k] === 'string' && o[k].length >= 1 && o[k].length <= 2 ? o[k] : d])
  )
}
const keyName = (k: string) => (k === ' ' ? 'space' : k)
function HotkeyCard({ keys, setKeys }: { keys: Record<string, string>; setKeys: (k: Record<string, string>) => void }) {
  const [cap, setCap] = useState<string | null>(null),
    buf = useRef('')
  useEffect(() => {
    if (!cap) return
    buf.current = ''
    let t: any
    const kd = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setCap(null)
      const k = e.key === ' ' ? ' ' : e.key.length === 1 ? e.key.toLowerCase() : ''
      if (!k) return
      buf.current = (buf.current + k).slice(0, 2)
      clearTimeout(t)
      const done = () => {
        const n = { ...keys, [cap]: buf.current }
        setKeys(n)
        try {
          localStorage.setItem('bl-hotkeys', JSON.stringify(n))
        } catch {
          /* ignore */
        }
        setCap(null)
      }
      if (buf.current.length === 2) done()
      else t = setTimeout(done, 650)
    }
    addEventListener('keydown', kd, true)
    return () => {
      removeEventListener('keydown', kd, true)
      clearTimeout(t)
    }
  }, [cap])
  const dup = (k: string) =>
    HK.some(([o]) => o !== k && keys[o] === keys[k] && !(['buzz', 'bsub'].includes(o) && ['buzz', 'bsub'].includes(k)))
  return (
    <div className="card">
      <b>Hotkeys</b>
      <div className="mu" style={{ margin: '4px 0 8px' }}>
        Click a key, then press the new key (press two keys quickly for a two-press hotkey such as “cc”; Esc cancels).
        Number keys 1–6 also jump straight to a tab. Hotkeys don’t work while you are typing in a box.
      </div>
      {HK.map(([k, l]) => (
        <div key={k} className="olist ohk">
          <span>{l}</span>
          <button className={cap === k ? 'p' : ''} onClick={() => setCap(cap === k ? null : k)}>
            {cap === k ? 'press a key…' : <b>{keyName(keys[k]).toUpperCase()}</b>}
          </button>
          {dup(k) && (
            <span className="mu" title="Two actions share this key">
              ⚠ shared
            </span>
          )}
        </div>
      ))}
      <button
        style={{ marginTop: 8 }}
        onClick={() => {
          const n = Object.fromEntries(HK.map(([k, , d]) => [k, d]))
          setKeys(n)
          try {
            localStorage.removeItem('bl-hotkeys')
          } catch {
            /* ignore */
          }
        }}
      >
        Reset to defaults
      </button>
    </div>
  )
}

/** After a question: its difficulty, the earliest realistic buzz point, how each toss-up buzz compared, and how your rating moved. */
function QInfo({ e, qd, wpm, NM }: { e: any; qd?: any; wpm: number; NM: Record<string, string> }) {
  const rx = readText(e.tu, e.choices || null),
    times = readTimes(rx.text, wpm),
    rated = !!e.dr && !e.ai,
    dtxt = (x: any) => (e.ai ? `${Number(x).toFixed(1)} (AI-estimated)` : rated ? Number(x).toFixed(3) : 'unrated')
  const tus = e.ev.filter((x: any) => x.kind === 'tu'),
    ei = e.ei || 0,
    w = rx.words,
    near = ei > 0 ? w.slice(Math.max(0, ei - 4), ei).join(' ') : ''
  return (
    <div className="card" style={{ margin: '8px 0' }}>
      <div>
        <b>Difficulty</b>: toss-up {dtxt(e.d)}
        {e.bn ? <> · bonus {dtxt(e.bd ?? e.d)}</> : ''}
      </div>
      {ei > 0 && (
        <div className="mu">
          Earliest realistic buzz point: word {ei} of {e.nw || w.length}
          {near ? <> (after “…{near}”)</> : ''}
        </div>
      )}
      {tus.map((x: any, i: number) => {
        const lag =
          x.intr && x.wi && ei && times[x.wi - 1] != null && times[ei - 1] != null
            ? (times[x.wi - 1] - times[ei - 1]) / 1000
            : null
        return (
          <div key={i} className="mu">
            <b style={{ color: x.team === 'A' ? 'var(--ta)' : 'var(--tb)' }}>{x.name}</b> ({NM[x.team]}){' '}
            {x.ok ? '✅' : '❌'}
            {x.neg ? ' neg' : ''} ·{' '}
            {x.intr ? `buzzed at word ${x.wi} of ${e.nw || w.length}` : 'buzzed after the full read'}
            {x.rel != null ? ` · ${tierOf(x.rel, !!x.intr, !!x.ok)}` : ''}
            {lag != null ? ` · ${lag < 0 ? '−' : '+'}${Math.abs(lag).toFixed(1)} s vs the earliest point` : ''}
          </div>
        )
      })}
      {qd ? (
        <div style={{ marginTop: 6 }}>
          <b>Your rating</b> ({subName(qd.sub)}): {qd.e0.toFixed(3)} → {qd.e1.toFixed(3)}{' '}
          <b style={{ color: qd.e1 - qd.e0 >= 0 ? 'var(--ok)' : 'var(--bad)' }}>({sg(qd.e1 - qd.e0)})</b>
          {qd.tu && (
            <div className="mu">
              Toss-up {sg(qd.tu.e1 - qd.tu.e0)}
              {qd.tu.sb ? ` (of which speed ${sg(qd.tu.sb)})` : ''}
            </div>
          )}
          {qd.bn && <div className="mu">Bonus {sg(qd.bn.e1 - qd.bn.e0)}</div>}
          {qd.a0 != null && qd.a1 != null && (
            <div className="mu">
              Overall (weighted by confidence): {qd.a0.toFixed(3)} → {qd.a1.toFixed(3)} ({sg(qd.a1 - qd.a0, 3)})
            </div>
          )}
        </div>
      ) : (
        <div className="mu" style={{ marginTop: 6 }}>
          No rating change for you on this question{e.ai ? '' : rated ? '' : ' (unrated question)'}.
        </div>
      )}
    </div>
  )
}

function Room({
  restore,
  code,
  name,
  bots,
  duel,
  getP,
  mutate,
  exit,
  hidden = false,
  minimize,
  saveGame,
}: {
  restore?: () => void
  code: string
  name: string
  bots?: boolean
  duel?: 'A' | 'B'
  getP: () => Profile
  mutate: (f: (P: Profile) => void) => void
  exit: () => void
  hidden?: boolean
  minimize?: () => void
  saveGame?: (g: GameRec) => void
}) {
  useRoomPresence(code)
  const ws = useRef<WebSocket>(),
    [me, setMe] = useState(''),
    [S, setS] = useState<any>(null),
    [pv, setPv] = useState<any>(null),
    [rv, setRv] = useState<any>(null),
    [tuv, setTuv] = useState<any>(null),
    [tuAns, setTuAns] = useState('')
  const exSeq = useRef(0),
    exLatest = useRef<Record<number, number>>({})
  const [qOpen, setQOpen] = useState(false),
    [ex, setEx] = useState(''),
    [ping, setPing] = useState(0),
    [err, setErr] = useState(''),
    [chat, setChat] = useState<any[]>([]),
    [text, setText] = useState(''),
    [, tk] = useState(0),
    [panel, setPanel] = useState<string | null>(null),
    [emoOpen, setEmoOpen] = useState(false),
    [res, setRes] = useState<any>(null)
  const [lv, setLv] = useState<number | null>(null),
    [botSeat, setBotSeat] = useState<string | null>(null),
    [seatsOpen, setSeatsOpen] = useState(false),
    botSetup = useRef(0)
  const [tab, setTab] = useState<'main' | 'team'>('main'),
    user = useUser(),
    [un, setUn] = useState({ main: 0, team: 0, mm: 0, tm: 0 })
  const [page, setPage] = useState('game'),
    [qlog, setQlog] = useState<any[]>([]),
    [qd, setQd] = useState<Record<number, any>>({}),
    [bres, setBres] = useState<any>(null),
    [kbLive, setKbLive] = useState<any>(null),
    [press, setPress] = useState<{ lines: PressLine[]; busy: boolean; note?: string }>({ lines: [], busy: false }),
    [keys, setKeys] = useState(loadKeys),
    [reported, setReported] = useState<number[]>([]),
    [auto, setAuto] = useState(() => {
      try {
        return localStorage.getItem('bl-chat-auto') !== '0'
      } catch {
        return true
      }
    })
  const recv = useRef(performance.now()),
    R = useRef<any>({}),
    src = useRef<Match>(),
    chatBox = useRef<HTMLDivElement>(null),
    gidRef = useRef(0),
    applied = useRef<
      Record<
        number,
        { sub: string; dr: number; dn: number; tu: number; ok: number; neg: number; tm: number; hids?: string[] }
      >
    >({}),
    myEloSent = useRef<any>(undefined),
    qdRef = useRef<Record<number, any>>({}),
    logRef = useRef<any[]>([]),
    recQ = useRef<Record<number, QRec>>({}),
    gameRef = useRef<GameRec | null>(null),
    chatIn = useRef<HTMLInputElement>(null),
    pvRef = useRef<any>(null),
    kb = useRef({ s: '', t: 0 }),
    act = useRef<(a: string) => void>(() => {})
  R.current = { S, me, tab, page, hidden, keys, sg: saveGame }
  const remember = () => {
    ROOMMEM.set(code, {
      gid: gidRef.current,
      applied: applied.current,
      recQ: recQ.current,
      game: gameRef.current,
      qd: qdRef.current,
    })
  }
  const send = (m: any) => {
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m))
  }
  const exRef = useRef<Record<number, string>>({}),
    lowSent = useRef(-1),
    used = useRef(new Set<string>()),
    cnt = useRef(0),
    aiq = useRef<Record<string, Question[]>>({})
  /** Host's browser picks the next question from the rules both captains agreed on. */
  const pickQ = async (R: Rules, rep?: any, forced?: string, strict = false): Promise<Question | undefined> => {
    // the captains choose the subjects: every subject in the bank is available, whatever this host's own account has switched on
    const want = ruleSubs(R),
      subs = rep ? [rep.sub] : forced ? [forced] : want.length ? want : ALL_SUBJECTS.map(x => x[0]) // the server picks the subject of each toss-up (a balanced bag), so only that subject is searched
    // normally the server has already chosen the subject (forced); this fallback draws by the same shares as the question rules
    const sub0 = rep || forced ? subs[0] : weightedSub(R, subs)
    const order = strict ? [sub0] : [sub0, ...shuf(subs.filter(s => s !== sub0))], // strict: this stands in for a voided question, so it stays in that subject
      useBank = R.mode === 'bank' || picksPackets(R) || !!rep || Math.random() < 0.5
    const hit =
      useBank && !(R.mode === 'ai' && !rep)
        ? selectFromBank(R, store.roomBank(), order, used.current, qMetaC, rep)
        : undefined
    if (hit) {
      if (!rep) {
        const left =
          remainingInBank(R, store.roomBank(), want.length ? want : ALL_SUBJECTS.map(x => x[0]), used.current, qMetaC) -
          1
        if (left <= 10 && (R.mode === 'bank' || picksPackets(R)) && lowSent.current !== left) {
          lowSent.current = left
          send({ t: 'low', n: Math.max(0, left) })
        }
      }
      return hit
    }
    // nothing in the bank fits (or AI-only): have the AI write one at the requested difficulty (flagged 🤖)
    const sub = sub0,
      tpl = R.tps.filter(k => k.startsWith(sub + ':')).map(k => k.slice(sub.length + 1)),
      tp = tpl.length ? tpl[Math.floor(Math.random() * tpl.length)] : undefined,
      [lo, hi] = dRange(R, sub),
      full = lo <= 1 && hi >= 10,
      mid = Math.round((lo + hi) / 2)
    const diffs = rep
        ? [Math.round(rep.d)]
        : full
          ? (src.current ||= new Match({ kind: 'prac', getP, mutate })).diffs(sub)
          : [lo, mid, mid, hi],
      key = sub + lo + hi + (tp || '')
    const fits = (q: Question) => !R.po || !!q.bn // "pairs only": an AI question that lost its bonus is skipped
    if (rep) return (await genChecked(sub, diffs, tp)).find(fits)
    const Q = (aiq.current[key] ||= [])
    if (!Q.length) Q.push(...(await genChecked(sub, diffs, tp)))
    else if (Q.length < 2)
      genChecked(sub, diffs, tp)
        .then(a => Q.push(...a))
        .catch(() => {})
    let i = Q.findIndex(fits)
    if (i < 0) {
      Q.push(...(await genChecked(sub, diffs, tp)))
      i = Q.findIndex(fits)
    }
    const g = i < 0 ? undefined : Q.splice(i, 1)[0]
    return g ? { ...g, sub } : g // whatever the AI labelled it, it was written for this subject
  }
  /** The server has no question bank, so the browser that supplies questions tells it what the queued packets still hold. */
  const pkSent = useRef('')
  const sendPacketRest = () => {
    const s = R.current.S
    if (!s || s.feed !== R.current.me) return void (pkSent.current = '')
    const rules = cleanRules(s.rules),
      rest = packetRest(rules, store.roomBank(), used.current)
    if (!rest) return void (pkSent.current = '')
    const msg = { t: 'pk', ...rest, key: rules.pk.join('\n') },
      sig = JSON.stringify(msg)
    // sent again if the server lost it (a new game or a restart), not only when it changes
    if (sig !== pkSent.current || !s.pk) {
      pkSent.current = sig
      send(msg)
    }
  }
  const hostNeed = async (rules?: any, rep?: any, sub?: string, strict?: boolean) => {
    setErr('')
    let q: any = null
    try {
      q = await pickQ(cleanRules(rules || R.current.S?.rules), rep, sub, strict)
    } catch {
      /* handled below */
    }
    if (q) {
      used.current.add(q.tu)
      if (!q.choices) q = { ...q, alts: otherAnswers(store.roomBank(), q) }
      if (q.bn && !bonusChoices(q))
        q = {
          ...q,
          balts: otherAnswers(
            store
              .roomBank()
              .filter((x: Question) => x.bn && !bonusChoices(x))
              .map((x: Question) => ({ sub: x.sub, topic: x.topic, ans: String(x.ba ?? ''), tu: x.bn! })),
            { sub: q.sub, topic: q.topic, ans: String(q.ba ?? ''), tu: q.bn }
          ),
        }
      send({ t: rep ? 'rq' : 'q', q })
      sendPacketRest()
    } else setErr('Couldn’t get a question (check your connection / Gemini setup).')
  }
  /** True when a chat message pings this player: @name, @first-name, @A-1 / @A-C / @A-Captain (your seat), or @all / @everyone / @here. */
  const mine = (txt: string) => {
    const { S: s, me: id } = R.current,
      seat = s?.players.find((p: any) => p.id === id)?.seat,
      low = name.toLowerCase(),
      team = seat ? handle(s.names?.[seat[0]] || 'Team' + seat[0]).toLowerCase() : ''
    const tags = [
      low,
      low.split(/\s+/)[0],
      handle(low).toLowerCase(),
      ...(seat ? [label(seat).toLowerCase(), String(seat).toLowerCase(), team] : []),
      'all',
      'everyone',
      'here',
    ].filter(Boolean)
    return [...txt.toLowerCase().matchAll(/@([\p{L}\p{N}_.\-]+)/gu)].some(x => tags.includes(x[1].replace(/\.+$/, '')))
  }
  const beep = () => {
    try {
      const c = audio()
      if (!c) return
      const o = c.createOscillator(),
        g = c.createGain(),
        at = c.currentTime
      o.type = 'sine'
      o.frequency.setValueAtTime(880, at)
      o.frequency.setValueAtTime(1175, at + 0.1)
      g.gain.setValueAtTime(0.18, at)
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.32)
      o.connect(g)
      g.connect(c.destination)
      o.start(at)
      o.stop(at + 0.34)
      navigator.vibrate?.(120)
    } catch {
      /* sound is optional */
    }
  }
  /** Takes back what one question did to this player's ratings (a challenge changed the ruling, the question was replaced, or it was reported). */
  const undoQ = (qn: number) => {
    const a = applied.current[qn]
    delete applied.current[qn]
    delete recQ.current[qn]
    if (a)
      mutate(P => {
        if (!(a.hids?.length && unrate(P, a.sub, a.hids))) {
          P.r[a.sub] = +clamp((P.r[a.sub] ?? 5) - a.dr, 0, 10).toFixed(3)
          P.n[a.sub] = Math.max(0, (P.n[a.sub] || 0) - a.dn)
        }
        P.st.tu = Math.max(0, P.st.tu - a.tu)
        P.st.ok = Math.max(0, P.st.ok - a.ok)
        P.st.neg = Math.max(0, P.st.neg - a.neg)
        P.st.tm = Math.max(0, P.st.tm - a.tm)
      })
    setQd(o => {
      const n = { ...o }
      delete n[qn]
      qdRef.current = n
      return n
    })
    remember()
    return a
  }
  const saveRec = (label?: string) => {
    const g = gameRef.current,
      sg = R.current.sg
    if (!g || !sg) return
    g.qs = Object.keys(recQ.current)
      .map(Number)
      .sort((x, y) => x - y)
      .map(k => recQ.current[k])
    g.subs = [...new Set(g.qs.map(x => x.sub))]
    if (label) g.label = label
    if (g.qs.length) sg({ ...g })
  }
  /** A finished game goes into History with the whole match, so its graphs can be drawn again later. */
  const saveEnd = (m: any) => {
    const label = `Online · ${m.names.A} ${m.score.A} – ${m.score.B} ${m.names.B} · room ${code.toUpperCase()}`
    const log = logRef.current,
      id = R.current.me,
      sg = R.current.sg
    if (!sg || !log.length) return saveRec(label)
    const mine = recQ.current && Object.keys(recQ.current).length > 0
    const watched = !mine && !m.heard?.[id]
    // a game you only watched is kept when "save every bot game" is on and bots played in it
    if (watched && !(keepAll() && m.players.some((p: any) => p.bot))) return
    if (watched)
      gameRef.current = {
        id: `watch-${code}-${log.length}-${m.score.A}-${m.score.B}-${log[0].tu.length}`,
        ts: Date.now(),
        mode: 'room',
        label,
        subs: [],
        qs: [],
        watched: true,
      }
    const g = gameRef.current
    if (!g) return
    g.label = label
    g.qs = Object.keys(recQ.current)
      .map(Number)
      .sort((x, y) => x - y)
      .map(k => recQ.current[k])
    g.subs = [...new Set(log.map((e: any) => e.sub))]
    if (!watched) g.me = mySummary(m, log, id)
    const snap = takeSnapshot(m, log, m.names, id)
    void putSnapshot(user, g.id, snap)
      .then(() => {
        g.snap = true
        sg({ ...g })
      })
      .catch(() => sg({ ...g }))
  }
  /** The game's ruling on a question arrived (sent when the question ends, and again if a challenge changes it): update THIS player's ratings from what they did on it, and keep the match in History. */
  const applyElo = (m: any) => {
    const id = R.current.me,
      // a bonus is a team answer: everyone who was on the floor shares it, each getting a smaller share the more there were
      myTeam = (R.current.S?.players.find((p: any) => p.id === id)?.seat || '')[0],
      onFloor = !!myTeam && !!m.in?.includes(id),
      share = (e: any) => (e.kind === 'bn' ? onFloor && e.team === myTeam : e.pid === id),
      floor = Math.max(1, m.floor?.[myTeam] || 1),
      mineEv = (m.evs || []).filter(share),
      mineMiss = (m.miss || []).filter(share),
      q = m.q,
      wpm = R.current.S?.cfg?.wpm || 160
    if (m.gid !== gidRef.current) {
      gidRef.current = m.gid
      applied.current = {}
      recQ.current = {}
      setQd({})
      qdRef.current = {}
      setReported([])
      gameRef.current = {
        id: `room-${code}-${m.gid}-${Date.now().toString(36)}`,
        ts: Date.now(),
        mode: 'room',
        label: `Online room ${code.toUpperCase()}`,
        subs: [],
        qs: [],
      }
    }
    if (applied.current[m.qn]) undoQ(m.qn) // an earlier version of this ruling: replace it
    if (!mineEv.length && !mineMiss.length) return
    const rated = isRated(q) && !reportedKeys().includes(q.tu),
      e0 = { v: 0 },
      step: any = {}
    let a0: number | null = null,
      a1: number | null = null,
      first: number | null = null,
      last = 0
    const a = { sub: q.sub, dr: 0, dn: 0, tu: 0, ok: 0, neg: 0, tm: 0, hids: [] as string[] }
    takeHids()
    mutate(P => {
      a0 = weightedElo(P)
      first = P.r[q.sub] ?? 5
      last = first
      for (const e of [...mineEv, ...mineMiss.map((x: any) => ({ ...x, ok: false, neg: false, miss: true }))]) {
        const r0 = P.r[q.sub] ?? 5,
          n = P.n[q.sub] || 0
        if (e.kind === 'tu') {
          const intr = !!e.intr,
            rel = typeof e.rel === 'number' ? e.rel : 1,
            sp = intr ? 0.55 + 0.45 * (1 - clamp(rel, 0, 1)) : 0.4 * (1 - (e.wf || 0)),
            k = 0.6 / (1 + n / 18)
          P.st.tu++
          noteDay(P, e.ok)
          P.st.tm += sp
          if (e.ok) P.st.ok++
          if (e.neg) P.st.neg++
          a.tu++
          a.tm += sp
          if (e.ok) a.ok++
          if (e.neg) a.neg++
          topic(P, q.sub, q.topic, !!e.ok)
          if (rated) {
            if (e.ok) upd(P, q.sub, q.d, 0.55 + 0.45 * sp, k, { mc: !!q.choices })
            else upd(P, q.sub, q.d, 0, k, { mc: !!q.choices })
            P.confidence ||= {}
            P.confidence[q.sub] = confOf(P.n[q.sub] || 0)
            a.dn++
          }
          step.tu = {
            e0: r0,
            e1: P.r[q.sub] ?? 5,
            ok: !!e.ok,
            neg: !!e.neg,
            intr,
            rel,
            wi: e.wi,
            sb: e.ok && rated ? 0.6 * 0.45 * (sp - 0.6) : 0,
            k: e.k ?? null,
            hid: takeHids(),
          }
        } else {
          const ok = !!e.ok
          if (q.bt) topic(P, q.sub, q.bt, ok)
          if (rated) upd(P, q.sub, bonusD(q), ok ? 1 : 0, 0, { w: 0.6 / floor, mc: !!bonusChoices(q) })
          step.bn = { e0: r0, e1: P.r[q.sub] ?? 5, ok, k: e.k ?? null, hid: takeHids() }
        }
        last = P.r[q.sub] ?? 5
      }
      a1 = weightedElo(P)
    })
    a.hids = [...(step.tu?.hid || []), ...(step.bn?.hid || [])]
    saveNow() // friends see the new rating and overall right away
    void e0
    a.dr = +(last - (first ?? last)).toFixed(3)
    if (rated) {
      applied.current[m.qn] = a
      setQd(o => {
        const n = { ...o, [m.qn]: { sub: q.sub, e0: first, e1: last, a0, a1, ...step } }
        qdRef.current = n
        return n
      })
    }
    remember()
    // the match goes into History (like a solo game) with this question's buzz, tier and rating change
    const le = logRef.current.find(x => x.qn === m.qn),
      tu = step.tu,
      nw = m.nw || le?.nw || 0,
      ei = m.ei || le?.ei || 0
    const times = le ? readTimes(readText(le.tu, le.choices || null).text, wpm) : [],
      lag =
        tu?.intr && tu.wi && ei && times[tu.wi - 1] != null && times[ei - 1] != null
          ? +((times[tu.wi - 1] - times[ei - 1]) / 1000).toFixed(2)
          : undefined
    const bcs = le ? le.bc : null
    recQ.current[m.qn] = {
      ex: exRef.current[m.qn],
      sub: q.sub,
      topic: q.topic,
      d: rated ? q.d : null,
      ai: q.ai,
      src: q.ai ? 'AI Generated' : undefined,
      tu: q.tu,
      choices: le?.choices || null,
      ans: String(le?.ans ?? ''),
      given: tu?.k ?? null,
      ok: !!tu?.ok,
      neg: !!tu?.neg,
      noBuzz: !tu || undefined,
      at: 0,
      frac: tu?.wi && nw ? +Math.min(1, tu.wi / nw).toFixed(3) : 1,
      tier: tu ? tierOf(tu.rel, tu.intr, !!tu.ok) : 'No buzz',
      rel: tu?.rel ?? 1,
      e0: tu ? tu.e0 : (step.bn?.e0 ?? first ?? 5),
      e1: tu ? tu.e1 : (step.bn?.e1 ?? last),
      speed: tu ? +tu.sb.toFixed(3) : 0,
      pts: tu?.ok ? 4 : 0,
      rated,
      hid: tu?.hid,
      wi: tu?.wi,
      ei,
      nq: m.nq || le?.nq,
      nw,
      mc: !!le?.choices,
      lag,
      ...(step.bn && le?.bn
        ? {
            bonus: {
              ok: step.bn.ok,
              given: step.bn.k,
              ba: String(le.ba ?? ''),
              bn: le.bn,
              choices: bcs,
              e0: step.bn.e0,
              e1: step.bn.e1,
              rated,
              hid: step.bn.hid,
            },
          }
        : {}),
    } as QRec
    saveRec()
  }
  const doReport = async (m: any) => {
    const rep = { ...m.rep, note: m.rep.note, hids: applied.current[m.qn]?.hids || [] },
      keys = reportedKeys()
    try {
      const l = JSON.parse(localStorage.getItem('bl-question-reports') || '[]')
      l.push(rep)
      localStorage.setItem('bl-question-reports', JSON.stringify(l))
    } catch {
      /* storage full */
    }
    if (!keys.includes(rep.tu)) {
      keys.push(rep.tu)
      try {
        localStorage.setItem('bl-reported-question-keys', JSON.stringify(keys))
      } catch {
        /* ignore */
      }
    }
    let sent = false
    try {
      await sendReport(rep)
      sent = true
    } catch {
      /* server not reachable: the local copy remains */
    }
    void autoFixReports()
      .then(n => {
        if (n) toast('AI repaired the reported question’s formatting/answer (wording untouched).')
      })
      .catch(() => {}) // moderators: the AI starts reviewing it while the match goes on
    saveRec()
    setReported(r => [...r, m.qn * 10 + (m.w === 'bn' ? 1 : 0)])
    toast(
      'Question reported. Your rating changes only if a moderator upholds it.' +
        (sent ? '' : ' Saved in this browser (the server was not reachable).')
    )
  }
  const reportQ = async (qn: number, w: 'tu' | 'bn', tu: string) => {
    if (reported.includes(qn * 10 + (w === 'bn' ? 1 : 0))) return toast('You already reported this.')
    const note = await askText(
      w === 'tu' ? 'Report this toss-up' : 'Report this bonus',
      'Describe the issue (incorrect answer, typo, ambiguity, difficulty, etc.). Your rating changes only if a moderator upholds the report.'
    )
    if (note === null) return
    send({ t: 'rep', qn, w, note })
  }
  useEffect(() => {
    const mm = ROOMMEM.get(code)
    if (mm) {
      gidRef.current = mm.gid
      applied.current = mm.applied
      recQ.current = mm.recQ
      gameRef.current = mm.game
      qdRef.current = mm.qd
      setQd(mm.qd)
    }
  }, []) // back in a room after leaving it: pick up where the ratings left off
  useEffect(() => {
    let dead = false,
      tries = 0,
      retry: any = 0
    const onMsg = (e: MessageEvent) => {
      const m = JSON.parse(e.data)
      if (m.t === 'hello') {
        setMe(m.id)
        R.current.me = m.id
        myEloSent.current = ''
      } else if (m.t === 'state') {
        recv.current = performance.now()
        setS(m)
        if (m.phase === 'over' && R.current.S?.phase !== 'over') {
          setPage('recap')
          saveEnd(m)
        }
      } else if (m.t === 'read') {
        pvRef.current = m
        setPv(m)
        setRv(null)
        setEx('')
        if (m.kind === 'tu' && !m.reread) {
          setTuv(m)
          setTuAns('')
          setBres(null)
        }
      } else if (m.t === 'reveal') {
        setRv(m)
        setTuAns(m.q.choices ? `${m.q.ans}) ${m.q.choices[m.q.ans]}` : String(m.q.ans))
        const { S: s, me: id } = R.current
        if (s?.feed === id) {
          const qn0 = s.qn,
            q = m.q,
            bonus = !!(q.bn && m.bnRead),
            ch = (c: any) =>
              c
                ? Object.entries(c)
                    .map(([k, v]) => `${k}) ${v}`)
                    .join(' ')
                : 'none',
            bc = q.bc || bonusChoices(q)
          // the toss-up and the bonus are written by separate requests, so one long (or forgetful) reply can't lose the bonus. A newer ruling on the same question replaces an older request still in flight.
          const mine = ++exSeq.current
          exLatest.current[qn0] = mine
          const write = async (what: string, stem: string, c: any, ans: any, ref: any) => {
            const key = exArgs(stem, typeof c === 'object' ? c : null, String(ans)),
              shared = await exApi.get(...key)
            if (shared) return shared
            const prompt = `Explain to a high-school Science Bowl student how to solve this ${what} (${q.sub}), step by step. Then add, each on its own line: the clue that first makes the answer certain; the tempting wrong answer and why it is wrong; a short speed tip; and one related fact likely to be asked next. Write formulas as $...$ LaTeX with ordinary single backslashes (\\frac, not \\\\frac), never put LaTeX outside $...$, and write everything else as plain text. Under ${bonus ? 200 : 260} words.\nQuestion: ${stem}\nChoices: ${ch(c)}\nCorrect: ${ans}\nReference: ${ref || ''}`
            for (const wait of [0, 3000, 10000]) {
              // the AI is sometimes busy or returns nothing: try again
              if (wait) await new Promise(r => setTimeout(r, wait))
              if (exLatest.current[qn0] !== mine) return ''
              try {
                const t = (await coach(prompt)).trim()
                if (t) {
                  exApi.put(...key, t)
                  return t
                }
              } catch {
                /* try again */
              }
            }
            return ''
          }
          void Promise.all([
            write('toss-up', q.tu, q.choices, q.ans, q.ex),
            bonus ? write('bonus', q.bn, bc, q.ba, q.bx) : Promise.resolve(''),
          ]).then(([a, b]) => {
            if (exLatest.current[qn0] !== mine || (!a && !b)) return
            const failed = 'The explanation couldn’t be written (the AI did not answer).'
            send({ t: 'ex', qn: qn0, text: bonus ? `Toss-up:\n${a || failed}\n\nBonus:\n${b || failed}` : a })
          })
        }
      } else if (m.t === 'res') {
        setRes({
          ok: m.ok,
          name: m.name,
          neg: m.neg,
          k: m.k,
          ch: pvRef.current?.q?.choices || null,
          qn: R.current.S?.qn,
        })
        if (m.ok && m.ans) setTuAns(m.ans)
        if (m.neg) meme('neg', m.name)
        else if (m.ok && m.early < 1) meme(m.early < 0.3 ? 'fast' : 'interrupt', m.name)
      } else if (m.t === 'bres') setBres({ ...m, ch: pvRef.current?.q?.choices || null, qn: R.current.S?.qn })
      else if (m.t === 'ex') {
        setEx(m.text)
        if (typeof m.qn === 'number' && m.text) {
          exRef.current[m.qn] = m.text
          const r = recQ.current[m.qn]
          if (r && r.ex !== m.text) {
            r.ex = m.text
            saveRec()
          }
        }
      } else if (m.t === 'err') {
        setErr(m.text)
        setTimeout(() => setErr(c => (c === m.text ? '' : c)), 7000)
      } else if (m.t === 'authed') {
        const sc = takeScrim(code)
        if (sc) send({ t: 'scrim', ...sc })
      } else if (m.t === 'need') {
        for (const k of m.used || []) used.current.add(k)
        hostNeed(m.rules, m.replace, m.sub, m.strict)
      } else if (m.t === 'pong') setPing(Math.round(performance.now() - m.c))
      else if (m.t === 'logs') {
        logRef.current = m.list || []
        setQlog(logRef.current)
        const have = new Set(logRef.current.map((x: any) => x.qn))
        if (Object.keys(applied.current).some(k => !have.has(+k))) {
          applied.current = {}
          recQ.current = {}
          qdRef.current = {}
          setQd({})
          gameRef.current = null
          gidRef.current = 0
          remember()
        }
      } // a different game from the one remembered: start clean
      else if (m.t === 'log') {
        const l = logRef.current,
          i = l.findIndex(x => x.qn === m.e.qn)
        logRef.current = i < 0 ? [...l, m.e].sort((a, b) => a.qn - b.qn) : l.map((x, j) => (j === i ? m.e : x))
        setQlog(logRef.current)
      } else if (m.t === 'logdel') {
        logRef.current = logRef.current.filter(x => x.qn !== m.qn)
        setQlog(logRef.current)
      } else if (m.t === 'final') applyElo(m)
      else if (m.t === 'unfinal') {
        undoQ(m.qn)
        saveRec()
        saveNow()
      } else if (m.t === 'repq') doReport(m)
      else if (m.t === 'reset') {
        setPress({ lines: [], busy: false })
        exLatest.current = {}
        exRef.current = {}
        qdRef.current = {}
        setPv(null)
        setRv(null)
        setTuv(null)
        setTuAns('')
        setRes(null)
        setEx('')
        logRef.current = []
        setQlog([])
        setQd({})
        setBres(null)
        setReported([])
        applied.current = {}
        recQ.current = {}
        gameRef.current = null
        setPage('game')
      } else if (m.t === 'kb') setKbLive(m)
      else if (m.t === 'press') setPress({ lines: m.lines, busy: m.busy, note: m.note })
      else if (m.t === 'chat') {
        const ping = !m.sys && m.from !== name && mine(m.text),
          other = R.current.tab !== m.scope || R.current.page !== 'game'
        setChat(c => [...c.slice(-1500), m])
        if (ping) {
          beep()
          toast(`${m.from} pinged you: ${String(m.text).slice(0, 90)}`)
        }
        if (other)
          setUn(u => ({
            ...u,
            [m.scope]: u[m.scope as 'main'] + 1,
            ...(ping ? { [m.scope === 'main' ? 'mm' : 'tm']: u[m.scope === 'main' ? 'mm' : 'tm'] + 1 } : {}),
          }))
      }
    }
    // the connection can drop (Wi-Fi blip, phone sleep): reconnect on its own. The server keeps the seat for a while, so you come back to the same seat and score.
    const connect = () => {
      const w = new WebSocket(
        `${BASE}/room/${code}?c=${encodeURIComponent(getCode() || '')}&n=${encodeURIComponent(name)}&k=${clientKey()}${duel ? '&d=' + duel : ''}`
      )
      ws.current = w
      w.onmessage = onMsg
      w.onopen = () => {
        tries = 0
        setErr(e => (e.startsWith('Reconnecting') ? '' : e))
        const tk_ = sessionToken()
        if (tk_) send({ t: 'auth', tok: tk_ })
      }
      w.onclose = () => {
        if (dead || ws.current !== w) return
        if (tries < 40) {
          tries++
          setErr(`Reconnecting… (attempt ${tries})`)
          retry = setTimeout(connect, Math.min(500 * tries, 4000))
        } else
          setErr(
            'Couldn’t connect or the connection dropped. Check the password and that this site is allowed in wrangler.toml.'
          )
      }
    }
    connect()
    const a = setInterval(() => send({ t: 'ping', c: performance.now() }), 3000),
      b = setInterval(() => tk(x => x + 1), 100)
    const kd = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return
      const k = e.key === ' ' ? ' ' : e.key.length === 1 ? e.key.toLowerCase() : ''
      if (!k) return
      const now = performance.now(),
        b = kb.current
      b.s = now - b.t > 700 ? k : (b.s + k).slice(-2)
      b.t = now
      const hit = Object.entries(R.current.keys as Record<string, string>)
        .filter(([, v]) => b.s.endsWith(v))
        .sort((x, y) => y[1].length - x[1].length)[0]
      if (R.current.hidden && hit?.[0] !== 'return' && hit?.[0] !== 'leave') return // away from the room, only Return and Leave work
      if (hit) {
        e.preventDefault()
        b.s = ''
        act.current(hit[0])
      } else if (/^[1-6]$/.test(k)) {
        e.preventDefault()
        b.s = ''
        act.current('tab' + k)
      } // number keys jump straight to a tab
    }
    addEventListener('keydown', kd)
    addEventListener('keydown', audio)
    addEventListener('pointerdown', audio)
    return () => {
      clearInterval(a)
      clearInterval(b)
      removeEventListener('keydown', kd)
      removeEventListener('keydown', audio)
      removeEventListener('pointerdown', audio)
      dead = true
      clearTimeout(retry)
      ws.current?.close()
    }
  }, [])
  // average rating of every subject this player has a rating in, shared so it shows next to their name
  const myElo = weightedElo(getP()),
    mySr = Object.fromEntries(ALL_SUBJECTS.filter(([k]) => hasRating(getP(), k)).map(([k]) => [k, getP().r[k]]))
  useEffect(() => {
    if (me && myEloSent.current !== JSON.stringify([myElo, mySr, me])) {
      myEloSent.current = JSON.stringify([myElo, mySr, me])
      send({ t: 'elo', v: myElo, sr: mySr })
    }
  })
  useEffect(() => {
    if ((panel === 'ch' || panel === 'rp') && S && !['gap', 'bgap', 'bonus'].includes(S.st)) setPanel(null)
  })
  useEffect(sendPacketRest, [S?.feed, S?.qn, S?.st, S?.phase, (S?.rules?.pk || []).join('\n'), S?.rules?.ino])
  useEffect(() => {
    if (auto && chatBox.current) chatBox.current.scrollTop = chatBox.current.scrollHeight
  }, [chat.length, tab, auto, page, S?.phase])
  const setAutoP = (v: boolean) => {
    setAuto(v)
    try {
      localStorage.setItem('bl-chat-auto', v ? '1' : '0')
    } catch {
      /* ignore */
    }
  }
  const [exOpen, setExOpen] = useState(false) // stays open or closed from question to question
  const exBox = useRef<HTMLDetailsElement>(null)
  // bring an open explanation into view by scrolling its own column, never the whole page
  useEffect(() => {
    const e = exBox.current,
      c = e?.parentElement
    if (!exOpen || !ex || !e || !c || c.scrollHeight <= c.clientHeight) return
    const a = e.getBoundingClientRect(),
      b = c.getBoundingClientRect(),
      by = Math.min(a.bottom - b.bottom + 4, a.top - b.top)
    if (by > 0) c.scrollTop += by
  }, [ex, exOpen])
  const fitRef = useRef<HTMLDivElement>(null),
    mainRef = useRef<HTMLDivElement>(null)
  // the three-column game screen is as tall as what is left of the window under the header
  useEffect(() => {
    const e = fitRef.current
    if (e) e.style.setProperty('--top', Math.round(e.getBoundingClientRect().top + scrollY) + 'px')
  })
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [S?.qn, S?.st === 'bonus'])
  useEffect(() => {
    if (!bots || !S || !me || S.phase !== 'lobby' || S.host !== me) return
    const mineSeat = S.players.find((p: any) => p.id === me)?.seat
    if (botSetup.current === 0 && !S.players.some((p: any) => p.seat)) {
      botSetup.current = 1
      send({ t: 'seat', seat: 'A-C' })
    } else if (botSetup.current === 1 && mineSeat) {
      botSetup.current = 2
      send({ t: 'addbot', seat: 'all', level: Math.min(10, Math.max(1, Math.round((myElo ?? 5) * 2) / 2)) })
    }
  }, [bots, S, me])
  if (!S)
    return (
      <>
        <div className="row toprow">
          <button onClick={exit}>← Leave</button>
        </div>
        <div className="card mu">{err || 'Connecting…'}</div>
      </>
    )
  const pl: any[] = S.players,
    my = pl.find(p => p.id === me),
    seat: string | null = my?.seat || null,
    mt = seat?.[0],
    isCap = !!seat?.endsWith('-C'),
    isHost = S.host === me
  const NM: Record<string, string> = S.names || { A: 'Team A', B: 'Team B' },
    np: number = S.np || 2,
    eloOf = (n: string) => pl.find(p => p.name === n)?.elo
  const running = ['read', 'win', 'ans', 'bgap', 'bonus'].includes(S.st) && !S.paused
  const el = S.el + (running ? performance.now() - recv.current : 0),
    clock = S.clock - (S.run ? performance.now() - recv.current : 0)
  const held = (S.st === 'gap' && !!(S.hold || S.reviewing || S.repl || S.decide)) || (S.st === 'bgap' && !!S.decide) // the server is holding this countdown
  const remMs = () => (S.paused || held ? S.rem : Math.max(0, S.rem - (performance.now() - recv.current))),
    visMs = () => Math.max(0, remMs() - (S.gr || 0)),
    secs = () => Math.ceil(visMs() / 1000) // what the player sees: counted down live, without the hidden network grace
  const barTot =
    S.st === 'ans'
      ? (S.as || 5) * 1000
      : S.st === 'win'
        ? S.timing.win * 1000
        : S.st === 'bgap'
          ? S.timing.bgap * 1000
          : S.st === 'gap'
            ? S.timing.gap * 1000
            : S.st === 'bonus'
              ? S.bt
                ? (S.as || 5) * 1000
                : S.timing.bonus * 1000
              : 0
  const barPct = S.phase === 'play' && barTot > 0 ? Math.max(0, Math.min(100, (visMs() / barTot) * 100)) : 0
  const rx = readText(pv?.q.tu || '', pv?.q.choices || null),
    words = rx.words,
    times = readTimes(rx.text, S.cfg.wpm)
  const n =
    S.st === 'ans' && (S.intr || S.cut)
      ? S.bi
      : S.st === 'read' || S.st === 'bonus'
        ? times.filter(x => x <= el).length
        : words.length
  // The question text and the game state arrive as separate messages, in either order. Only show the text that belongs to the current state, so
  // the bonus never flashes in full while the toss-up is still being wrapped up (or the old text partly while the next one starts).
  const sameQ = pv && (pv.qn == null || pv.qn === S.qn),
    pvOk =
      !!pv &&
      (['read', 'win', 'ans'].includes(S.st)
        ? pv.kind === 'tu' && sameQ
        : S.st === 'bonus'
          ? pv.kind === 'bonus' && sameQ
          : S.st === 'bgap'
            ? pv.kind === 'tu'
            : true)
  const shown =
    pvOk && ['read', 'win', 'ans', 'bgap', 'bonus', 'gap'].includes(S.st) ? showWords(words, n, rx.starts) : ''
  const canBuzz =
    !!seat &&
    !S.players.find((p: any) => p.id === me)?.bench &&
    ['read', 'win'].includes(S.st) &&
    !S.locked.includes(mt) &&
    !S.paused
  const cfg = (k: string, v: number) => send({ t: 'cfg', cfg: { ...S.cfg, [k]: v } })
  const dot = ping < 100 ? '#2fb344' : ping < 250 ? '#e0a800' : '#d64545'
  const seatsOf = (T: string) =>
    Array.from({ length: T === 'A' ? S.cfg.sizeA : S.cfg.sizeB }, (_, i) => T + '-' + (i || 'C'))
  const amAns = S.st === 'ans' && S.buzzer === me,
    capBonus = S.st === 'bonus' && isCap && mt === S.won,
    readDone = el >= (S.rd || 0)
  const live = ['bgap', 'bonus'].includes(S.st),
    chOpen = S.st === 'gap' || live,
    items: any[] = S.items || []
  const rulable = items.filter(it => !it.ch && ((it.team === mt && !it.ok) || (it.team !== mt && it.ok))),
    appealable = items.filter(it => it.ch && it.ch !== 'voided' && !it.ap)
  const chOk = ['gap', 'bgap', 'bonus'].includes(S.st)
  const closeCh = () => {
    setPanel(null)
    if (chOk) send({ t: 'chclose' })
  }
  const openDlg = (k: 'ch' | 'rp') => {
    if (panel === k) return closeCh()
    setPanel(k)
    if (chOk) send({ t: 'chopen' })
  } // between questions the clock and countdown wait while it is written
  const openCh = () => openDlg('ch'),
    openRp = () => openDlg('rp')
  const msgs = chat.filter(c => c.scope === tab),
    pick = (t: 'main' | 'team') => {
      setTab(t)
      setUn(u => ({ ...u, [t]: 0, [t === 'main' ? 'mm' : 'tm']: 0 }))
    }
  const bub = (a: number, r: number) => (
    <>
      {a > 0 && <span className="bub y">{a}</span>}
      {r > 0 && <span className="bub r">{r}</span>}
    </>
  )
  const goPage = (p: string) => {
    setPage(p)
    if (p === 'game') setUn(u => ({ ...u, [tab]: 0, [tab === 'main' ? 'mm' : 'tm']: 0 }))
  }
  const over = S.phase === 'over',
    pages = over ? [...tabsDef, ['recap', 'Match recap']] : tabsDef
  const clockNote = S.paused
    ? 'PAUSED'
    : S.reviewing
      ? 'clock stopped · challenge review'
      : S.hold && !['bgap', 'bonus'].includes(S.st)
        ? 'clock stopped · a captain is preparing a challenge'
        : S.decide
          ? 'clock stopped · waiting for a captain’s decision'
          : S.repl
            ? 'clock stopped · replacing question'
            : S.phase === 'play' &&
                !S.run &&
                ['gap', 'load', 'wait'].includes(S.st) &&
                (S.st === 'wait' || gapStops(np, S.half))
              ? S.st === 'wait'
                ? 'clock stopped · waiting for captains'
                : `clock stopped (under 2:00 left in this ${periodName(np)})`
              : ''
  const rptBusy = (qn: number, w: 'tu' | 'bn') => reported.includes(qn * 10 + (w === 'bn' ? 1 : 0))
  // names in buzzing text carry their team's colour
  const teamByName = new Map<string, string>(pl.filter((p: any) => p.seat).map((p: any) => [p.name, p.seat[0]]))
  const nameRx = teamByName.size
    ? new RegExp(
        `(${[...teamByName.keys()]
          .sort((a, b) => b.length - a.length)
          .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('|')})`,
        'gu'
      )
    : null
  const who = (n: string, t = teamByName.get(n)) => (
    <b style={{ color: t === 'A' ? 'var(--ta)' : t === 'B' ? 'var(--tb)' : undefined }}>{n}</b>
  )
  const tinted = (text: string) =>
    nameRx
      ? String(text)
          .split(nameRx)
          .map((x, i) => (i % 2 ? <span key={i}>{who(x)}</span> : x))
      : text
  const given = (k: any, ch: any) =>
    k === null || k === undefined || k === '' ? 'no answer' : ch && ch[k] ? `${k}) ${ch[k]}` : String(k)
  const botLevel = lv ?? Math.min(10, Math.max(1, Math.round((myElo ?? 5) * 2) / 2))
  const logE = qlog.find(x => x.qn === S.qn),
    letters = (c: any) => Object.keys(c || {})
  act.current = (a: string) => {
    if (a === 'chat') {
      setPage('game')
      setTimeout(() => chatIn.current?.focus(), 30)
      return
    }
    if (a === 'return') return void (hidden ? restore?.() : minimize?.())
    if (a === 'leave') {
      if (!seat) return exit()
      void confirmBox('Leave the room?', 'You will give up your seat and leave the room.', 'Leave').then(ok => {
        if (ok) {
          send({ t: 'up' })
          exit()
        }
      })
      return
    }
    if (a.startsWith('tab')) {
      ;(document.activeElement as HTMLElement | null)?.blur()
      const i = pages.findIndex(p => p[0] === page),
        n =
          a === 'tabprev'
            ? (i - 1 + pages.length) % pages.length
            : a === 'tabnext'
              ? (i + 1) % pages.length
              : +a.slice(3) - 1
      if (pages[n]) goPage(pages[n][0])
      return
    }
    if (a === 'buzz') {
      if (isCap && capBonus && S.bsa && readDone && !S.bt) return void send({ t: 'bsub' })
      return void (canBuzz && send({ t: 'buzz' }))
    } // space also submits the bonus answer
    if (['W', 'X', 'Y', 'Z'].includes(a)) {
      if (amAns && !S.typed && pv?.q.choices?.[a]) send({ t: 'ans', k: a })
      else if (capBonus && !S.bsa && readDone && pv?.q.choices?.[a]) send({ t: 'bans', k: a })
      return
    }
    if (!isCap) return
    if (a === 'pause' && S.phase === 'play')
      send({ t: S.paused ? 'resume' : 'pause' }) // the same key pauses and unpauses
    else if (a === 'resume' && S.paused) send({ t: 'resume' })
    else if (a === 'challenge' && ['gap', 'bgap', 'bonus'].includes(S.st) && panel !== 'ch') {
      setPage('game')
      openCh()
    } else if (a === 'endbreak' && S.phase === 'break') send({ t: 'brk' })
    else if (a === 'next' && !S.pm && ((S.st === 'bgap' && mt === S.won) || S.st === 'gap')) send({ t: 'proceed' })
    else if (a === 'ready' && S.phase === 'lobby') send({ t: 'start' })
    else if (a === 'bsub' && capBonus && S.bsa && readDone && !S.bt) send({ t: 'bsub' })
  }
  const kn = (k: string) => keyName(keys[k] || '').toUpperCase()
  // a challenge can reverse a ruling after its banner was shown: the banner follows the log and says so
  const flipped = (kind: 'tu' | 'bn', name: string) =>
    logRef.current
      .find(e => e.qn === S.qn)
      ?.ev.find((x: any) => x.kind === kind && x.name === name && x.ch === 'overturned')
  const resFlip = res && flipped('tu', res.name),
    resOk = resFlip ? resFlip.ok : res?.ok
  const bresFlip = bres && flipped('bn', bres.name),
    bresOk = bresFlip ? bresFlip.ok : bres?.ok
  const overturnedNote = <div className="ovt">⚖ Challenge overturned this ruling.</div>
  const resBanner = res && res.qn === S.qn && S.phase === 'play' && (
    <div className={'card ' + (resOk ? 'ok' : 'no')} style={{ margin: '0 0 8px' }}>
      <b>
        {resOk ? '✅ ' : '❌ '}
        {who(res.name)}
        {resOk ? ' got the toss-up right' : res.neg && !resFlip ? ' negged' : ' missed'}
      </b>{' '}
      — answered{' '}
      <b>
        <Tex s={given(res.k, res.ch)} />
      </b>
      {res.ok && S.st === 'bgap' && !resFlip && <div className="mu">The bonus starts in {secs()}s.</div>}
      {resFlip && overturnedNote}
    </div>
  )
  const bresBanner = bres && bres.qn === S.qn && S.phase === 'play' && ['gap'].includes(S.st) && (
    <div className={'card ' + (bresOk ? 'ok' : 'no')} style={{ margin: '0 0 8px' }}>
      {bresFlip && overturnedNote}
      <b>
        {bresOk ? '✅' : '❌'} {who(bres.name)}’s bonus answer
      </b>
      :{' '}
      <b>
        <Tex s={given(bres.k, bres.ch)} />
      </b>{' '}
      —{' '}
      {bresOk ? (
        'correct'
      ) : (
        <>
          {bres.k === null ? 'time ran out' : 'incorrect'}. The answer was{' '}
          <b>
            <Tex s={bres.ans} />
          </b>
        </>
      )}
    </div>
  )
  const tuSide = tuv && ['bgap', 'bonus'].includes(S.st) && (
    <div className={'card tuside' + (qOpen ? ' open' : '')}>
      <button className="qtab" onClick={() => setQOpen(v => !v)} aria-expanded={qOpen}>
        <span className="qic" aria-hidden="true">
          📖
        </span>
        <span className="qlbl">
          <b>Previous toss-up</b>
          <small>{subName(tuv.q.sub)}</small>
        </span>
        <span className="qpill">
          {qOpen ? 'Hide' : 'Show'}
          <i aria-hidden="true" />
        </span>
      </button>
      {qOpen && (
        <div className="qbody">
          <div className="q">
            <Tex s={qText(tuv.q.tu, tuv.q.choices)} />
          </div>
          {tuAns && (
            <div className="qans">
              <small>Answer</small>
              <b>
                <Tex s={tuAns} />
              </b>
            </div>
          )}
        </div>
      )}
      <div className="qfoot">
        <span className="mu">The bonus can be reported once it is over.</span>
        <button className="qrep" disabled={rptBusy(S.qn, 'tu')} onClick={() => reportQ(S.qn, 'tu', tuv.q.tu)}>
          {rptBusy(S.qn, 'tu') ? '🚩 Toss-up reported' : '🚩 Report toss-up'}
        </button>
      </div>
    </div>
  )
  const inGame = S.phase !== 'lobby' && !over
  const watching = pl.filter(p => !p.seat).length > 0 && (
    <div className="mu" style={{ margin: '6px 0' }}>
      Watching:{' '}
      {pl
        .filter(p => !p.seat)
        .map(p => p.name)
        .join(', ')}
    </div>
  )
  // Captain controls: the same six buttons in the same places all game. Ones that don't apply right now are greyed out, so nothing jumps around.
  const half = S.half > np ? 'overtime' : periodName(np),
    rulingOpen = live || S.st === 'gap'
  const cbtn = (cls: string, title: string, sub: string, on: boolean, fn: () => void, tip = '') => (
    <button className={cls} disabled={!on} onClick={fn} title={tip || `${title} · ${sub}`}>
      <b>{title}</b>
      <small>{sub}</small>
    </button>
  )
  const endBtn = (kind: 'sec' | 'game', what: string, req: string[]) =>
    cbtn(
      'ce',
      S.endReq === kind ? 'Ending after this one' : req.includes(mt!) ? `Keep the ${what} going` : `End ${what} early`,
      S.endReq === kind ? 'click to cancel' : `${req.length}/2 captains agree`,
      S.phase === 'play',
      async () => {
        // asking (or agreeing) needs a second click; taking it back does not
        const backingOut = S.endReq === kind || req.includes(mt!)
        if (
          !backingOut &&
          !(await confirmBox(
            `End ${what} early?`,
            kind === 'game'
              ? 'The game finishes after the current question, with the score as it then stands.'
              : `The ${what} finishes after the current question.`,
            `End ${what}`,
            'Keep playing'
          ))
        )
          return
        send({ t: 'endearly', kind })
      }
    )
  const goBonus = S.st === 'bgap' && mt === S.won
  const decideBox = S.decide && (
    <div>
      <b>Replacement request rejected by the AI</b>
      <div className="mu">{S.decide.reason}</div>
      {mt === S.decide.t ? (
        <div className="row" style={{ marginTop: 6 }}>
          <button className="p" onClick={() => send({ t: 'decide', ok: true })}>
            Replace it anyway
          </button>
          <button onClick={() => send({ t: 'decide', ok: false })}>Keep the question</button>
          <span className="mu">{Math.ceil(S.decide.left / 1000)}s</span>
        </div>
      ) : (
        <div className="mu">The game is paused until the {NM[S.decide.t]} captain decides.</div>
      )}
    </div>
  )
  const popup = decideBox
  const captain = isCap && inGame && (
    <div className="card cap">
      <div className="caph">
        <b>Captain controls</b>
        <span className="mu">Hotkeys: Rules &amp; timing tab</span>
      </div>
      <div className="capgrid">
        {S.phase === 'break'
          ? cbtn(
              'p c1',
              S.req.brk.includes(mt) ? 'Cancel end break' : 'End break',
              `${S.req.brk.length}/2 captains agree · ${kn('endbreak')}`,
              true,
              () => send({ t: 'brk' })
            )
          : cbtn(
              'p c1',
              goBonus ? 'Go to bonus now' : 'Next question now',
              goBonus
                ? kn('next')
                : S.st === 'gap'
                  ? `${S.req.proceed.length}/2 captains ready · ${kn('next')}`
                  : 'available between questions',
              (goBonus || S.st === 'gap') && !S.pm,
              () => send({ t: 'proceed' }),
              S.pm ? 'The game was paused in the middle of a question: unpause first' : ''
            )}
        {S.paused
          ? cbtn('c2 p', 'Unpause', `${S.req.resume.length}/2 · ${kn('pause')}`, true, () => send({ t: 'resume' }))
          : cbtn(
              'c2',
              S.req.pause.includes(mt) ? 'Cancel pause' : 'Pause',
              `${S.req.pause.length}/2 · ${kn('pause')}`,
              S.phase === 'play',
              () => send({ t: 'pause' })
            )}
        {cbtn('c2', 'Challenge', `${S.chFail[mt]}/2 failed · ${kn('challenge')}`, rulingOpen, openCh)}
        {cbtn('c2', 'Replace question', 'captains', rulingOpen, openRp)}
        {endBtn('sec', half, S.req.endsec)}
        {endBtn('game', 'game', S.req.endgame)}
      </div>
      {popup && <div className="cappop">{popup}</div>}
    </div>
  )
  const atWord = /(?:^|\s)@([\p{L}\p{N}_-]*)$/u.exec(text)?.[1]
  const atList: string[] =
    atWord === undefined
      ? []
      : [
          ...new Set<string>([
            ...pl
              .filter((p: any) => p.id !== me && (tab === 'main' || p.seat?.[0] === mt))
              .map((p: any) => handle(p.name)),
            'all',
            ...(tab === 'main' ? [handle(NM.A), handle(NM.B)] : []),
          ]),
        ]
          .filter(x => x.toLowerCase().startsWith(atWord.toLowerCase()) && x.toLowerCase() !== atWord.toLowerCase())
          .slice(0, 8)
  const complete = (x: string) => {
    setText(t => t.replace(/@[\p{L}\p{N}_-]*$/u, '@' + x + ' '))
    chatIn.current?.focus()
  }
  const chatCard = (
    <div className="card chatcard">
      <div className="seg" role="group" aria-label="Chat">
        <button aria-pressed={tab === 'main'} onClick={() => pick('main')}>
          All{bub(un.main, un.mm)}
        </button>
        <button aria-pressed={tab === 'team'} disabled={!mt} onClick={() => pick('team')}>
          Team{bub(un.team, un.tm)}
        </button>
      </div>
      <div className="chat" ref={chatBox}>
        {msgs.map((c, i) => (
          <div
            key={i}
            className={
              'cm ' +
              (c.sys
                ? 'sys mu'
                : (c.team === 'A' ? 'ta' : c.team === 'B' ? 'tb' : 'tn') +
                  (c.from === name ? ' own' : '') +
                  (c.from !== name && mine(c.text) ? ' mention' : ''))
            }
          >
            {c.sys ? (
              tinted(c.text)
            ) : (
              <>
                <b style={{ color: c.team === 'A' ? 'var(--ta)' : c.team === 'B' ? 'var(--tb)' : 'inherit' }}>
                  {c.seat ? label(c.seat) + ' ' : ''}
                  {c.from}
                  <ModBadge name={c.from} />
                  <EloTag v={eloOf(c.from)} />:
                </b>{' '}
                {c.text}
              </>
            )}
          </div>
        ))}
      </div>
      <label className="mu" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '0 0 6px' }}>
        <input
          type="checkbox"
          checked={auto}
          onChange={e => setAutoP(e.target.checked)}
          style={{ width: 'auto', flex: 'none' }}
        />{' '}
        Auto-scroll to new messages
      </label>
      {atList.length > 0 && (
        <div className="atl">
          {atList.map(x => (
            <button type="button" key={x} onClick={() => complete(x)}>
              @{x}
            </button>
          ))}
        </div>
      )}
      {emoOpen && (
        <div className="emj">
          {EMOJIS.map(x => (
            <button type="button" key={x} onClick={() => setText(t => t + x)} aria-label={x}>
              {x}
            </button>
          ))}
        </div>
      )}
      <form
        className="row"
        onSubmit={e => {
          e.preventDefault()
          const t = emo(text).trim()
          if (t) {
            send({ t: 'chat', scope: tab, text: t })
            setText('')
          }
        }}
      >
        <button type="button" aria-label="Emoji" title="Emoji" onClick={() => setEmoOpen(o => !o)}>
          😊
        </button>
        <input
          ref={chatIn}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Tab' && atList.length) {
              e.preventDefault()
              complete(atList[0])
            }
          }}
          placeholder="Message…"
          title="Mention with @name, @A-1 or @all"
          style={{ flex: 3 }}
        />
        <button type="submit">Send</button>
      </form>
    </div>
  )
  const foe = mt === 'A' ? 'B' : 'A',
    qsub = pv ? subName(pv.q.sub) : ''
  const isBonus = pv?.kind === 'bonus',
    isMc = !!pv && !!(isBonus ? bonusChoices(pv.q) : pv.q.choices)
  const status =
    S.note ||
    (S.st === 'read'
      ? isBonus
        ? 'Reading the bonus…'
        : seat
          ? `Reading… Interrupting and missing gives ${NM[foe]} 4 points and the question again.`
          : 'Reading…'
      : S.st === 'ans'
        ? S.buzzer === me
          ? `You buzzed · ${secs()}s to answer`
          : `${pl.find(p => p.id === S.buzzer)?.name || ''} is answering… ${secs()}s`
        : S.st === 'win'
          ? `Buzz now! ${secs()}s`
          : S.st === 'bgap'
            ? `Bonus for ${NM[S.won]} in ${secs()}s`
            : S.st === 'bonus'
              ? isCap && mt === S.won
                ? 'Your team may discuss in chat or voice. Only you, the captain, submit.'
                : `${NM[S.won]} may discuss. Only their captain submits.`
              : S.st === 'load'
                ? 'Getting the next question…'
                : '')
  const nextIn = held
    ? `Next question in ${secs()}s · on hold while ${S.hold ? `a captain prepares a challenge (up to ${Math.max(0, Math.ceil((S.holdLeft - (performance.now() - recv.current)) / 1000))}s)` : S.reviewing ? 'the challenge is reviewed' : S.repl ? 'the question is replaced' : 'a captain decides'}`
    : `Next question in ${secs()}s`
  const gap = S.st === 'gap' && !!rv && S.phase === 'play'
  const gapWin = logE?.ev.find((x: any) => x.kind === 'tu' && x.ok && x.ch !== 'voided'),
    gapBn = logE?.ev.find((x: any) => x.kind === 'bn')
  const gapSummary = gap && (
    <div className={'oban ' + (gapWin ? 'ok' : 'no')}>
      <div>
        <b className="serif">
          {gapWin ? `${NM[gapWin.team]} +${(logE.tuD?.[gapWin.team] || 0) + (logE.bnD?.[gapWin.team] || 0)}` : rv.msg}
        </b>
        <div>
          Toss-up:{' '}
          <b>
            <Tex s={rv.q.choices ? `${rv.q.ans}) ${rv.q.choices[rv.q.ans]}` : rv.q.ans} />
          </b>
          {gapWin ? ` (${gapWin.name})` : ''}
          {logE?.ev.some((x: any) => x.ch === 'overturned') && <span className="ovt"> · ⚖ Challenge overturned</span>}
          {rv.q.bn && S.won ? (
            <>
              {' '}
              · Bonus:{' '}
              <b>
                <Tex s={bonusChoices(rv.q) ? rv.q.ba + ') ' + bonusChoices(rv.q)![rv.q.ba] : rv.q.ba} />
              </b>
              {gapBn ? ` (${gapBn.ok ? 'correct' : 'missed'})` : ''}
            </>
          ) : (
            ''
          )}
        </div>
      </div>
      <span className="mu">{nextIn}</span>
    </div>
  )
  const buzzPoint = () => {
    if (!logE) return null
    const rx0 = readText(logE.tu, logE.choices || null),
      tm = readTimes(rx0.text, S.cfg.wpm),
      nw = logE.nw || rx0.words.length,
      end = tm[tm.length - 1] || 1
    const b = gapWin || logE.ev.find((x: any) => x.kind === 'tu' && x.ch !== 'voided'),
      at = (i: number) => (tm[Math.max(0, Math.min(tm.length - 1, i - 1))] || 0) / 1000
    const frac = !b ? null : b.intr && b.wi ? Math.min(1, b.wi / nw) : 1,
      early = logE.ei > 0 ? at(logE.ei) : null
    return (
      <div className="buzzpt">
        <span className="olbl">Buzz point</span>
        <div className="bpbar">
          {early != null && (
            <em style={{ left: Math.min(100, (early / (end / 1000)) * 100) + '%' }} title="Earliest fair buzz point" />
          )}
          {frac != null && <i style={{ width: frac * 100 + '%' }} />}
        </div>
        <div className="mu">
          {b ? (
            <>
              {who(b.name, b.team)} {`buzzed ${b.intr && b.wi ? `at ${at(b.wi).toFixed(1)} s` : 'after the full read'}`}
            </>
          ) : (
            'Nobody buzzed'
          )}
          {early != null ? ` · earliest fair point ${early.toFixed(1)} s` : ''}
        </div>
      </div>
    )
  }
  const questionArea = (
    <>
      {gapSummary}
      {!gap && resBanner}
      {bresBanner}
      {S.phase === 'play' && !gap && (
        <div className="card qcard">
          {pv && (
            <Chips
              items={[
                qsub,
                [isBonus ? 'Bonus · 10 points' : 'Toss-up · 4 points', 'kind'],
                isMc ? 'Multiple choice' : 'Short answer',
                qtypeOf(pv.q) !== 'pair' && 'No bonus',
                !!pv.q.ai && '🤖 AI-generated',
              ]}
            />
          )}
          <div className="q">
            <Tex s={shown} />
          </div>
          {barTot > 0 && !S.judging && (
            <div className="track" title="time left">
              <i style={{ width: barPct + '%' }} />
            </div>
          )}
          <div className="mu">{tinted(status)}</div>
        </div>
      )}
      {gap && (
        <div className="card qcard">
          <Chips
            items={[
              rv.q.sub ? subName(rv.q.sub) : qsub,
              !!rv.q.topic && rv.q.topic,
              logE && !!logE.dr && `Difficulty ${Number(logE.d).toFixed(1)}`,
            ]}
          />
          <div className="q small">
            <Tex s={rv.q.tu} />
          </div>
          {rv.q.choices && <ChoiceGrid choices={rv.q.choices} ans={rv.q.ans} />}
          {buzzPoint()}
        </div>
      )}
      {over && (
        <div className="card">
          <b>Game over.</b> Final score {NM.A} {S.score.A} – {NM.B} {S.score.B}.{' '}
          <button className="p" onClick={() => setPage('recap')}>
            Open the match recap
          </button>
        </div>
      )}
      {canBuzz && (
        <>
          <button className="p buzz obuzz" onClick={() => send({ t: 'buzz' })}>
            Buzz <Kbd k={kn('buzz')} />
          </button>
          {isMc && (
            <div className="mu ohint">
              Answer with W, X, Y or Z once the choices are read. Earlier buzzes type the answer.
            </div>
          )}
        </>
      )}
      {kbLive &&
        kbLive.qn === S.qn &&
        !amAns &&
        (kbLive.k !== 'tu' || kbLive.pid === S.buzzer) &&
        !capBonus &&
        ((kbLive.k === 'tu' && S.st === 'ans') || (kbLive.k === 'bn' && S.st === 'bonus')) && (
          <div className="card obox">
            <div className="mu">{kbLive.name} is typing</div>
            <input readOnly aria-label="Live answer" value={kbLive.v} />
          </div>
        )}
      {amAns && !S.typed && pv?.q.choices && (
        <div className="ch">
          {Object.entries(pv.q.choices).map(([k, v]) => (
            <button key={k} onClick={() => send({ t: 'ans', k })}>
              {k}) <Tex s={v as string} />
            </button>
          ))}
        </div>
      )}
      {amAns && S.typed && !S.judging && (
        <div className="obox-wrap">
          <TypedBox
            onChange={v => send({ t: 'kb', v })}
            key={S.qn + 'a' + S.buzzer}
            label={
              pv?.q.choices
                ? 'You buzzed before the choices were read. Type the letter or the exact choice.'
                : 'Type your answer. Everyone sees it as you type.'
            }
            ms={visMs}
            tot={(S.as || 5) * 1000}
            lead={ping / 2 + 120}
            onSubmit={t => send({ t: 'ans', txt: t })}
          />
        </div>
      )}
      {capBonus && !S.bsa && readDone && (
        <div className="ch">
          {Object.entries(pv.q.choices || {}).map(([k, v]) => (
            <button key={k} onClick={() => send({ t: 'bans', k })}>
              {k}) <Tex s={v as string} />
            </button>
          ))}
        </div>
      )}
      {capBonus && S.bsa && readDone && !S.bt && (
        <button className="p buzz obuzz" onClick={() => send({ t: 'bsub' })}>
          Submit answer <Kbd k={kn('bsub')} /> · {secs()}s left
        </button>
      )}
      {capBonus && S.bsa && S.bt && !S.judging && (
        <div className="obox-wrap">
          <TypedBox
            onChange={v => send({ t: 'kb', v })}
            key={S.qn + 'b'}
            label="Type your answer."
            ms={visMs}
            tot={(S.as || 5) * 1000}
            lead={ping / 2 + 120}
            onSubmit={t => send({ t: 'btxt', txt: t })}
          />
        </div>
      )}
      {S.reviewing && (
        <div className="card">⚖ Challenge under review… the game clock is stopped until the AI rules.</div>
      )}
      {S.sr && !S.reviewing && (
        <div className="card">
          ⚖ A toss-up ruling is under review. The bonus carries on; it only changes if the initial ruling is overturned.
        </div>
      )}
      {gap && ex && (
        <div className="card why">
          <b>Why</b>
          <ExView text={ex} />
        </div>
      )}
      {S.st !== 'gap' && ['bgap', 'bonus'].includes(S.st) && ex && (
        <details className="card why">
          <summary>Why (previous toss-up)</summary>
          <ExView text={ex} />
        </details>
      )}
      {tuSide}
      {gap && logE && (
        <details className="card why">
          <summary>Buzzes and your rating on this question</summary>
          <QInfo e={logE} qd={qd[S.qn]} wpm={S.cfg.wpm} NM={NM} />
        </details>
      )}
      {gap && (
        <div className="row orep">
          <button disabled={rptBusy(S.qn, 'tu')} onClick={() => reportQ(S.qn, 'tu', rv.q.tu)}>
            {rptBusy(S.qn, 'tu') ? '🚩 Toss-up reported' : 'Report toss-up'}
          </button>
          {rv.q.bn && (
            <button disabled={rptBusy(S.qn, 'bn')} onClick={() => reportQ(S.qn, 'bn', rv.q.tu)}>
              {rptBusy(S.qn, 'bn') ? '🚩 Bonus reported' : 'Report bonus'}
            </button>
          )}
          {isCap && <span className="mu">Challenge or replace from the captain panel.</span>}
        </div>
      )}
    </>
  )
  const humanCap = pl.some((p: any) => p.seat?.endsWith('-C') && !p.bot),
    botCaps = ['A-C', 'B-C'].every(x => pl.some((p: any) => p.seat === x && p.bot)),
    direct = isHost && !humanCap
  const anyBot = pl.some((p: any) => p.bot),
    hostName = pl.find((p: any) => p.id === S.host)?.name
  const req = S.botReq,
    botBar =
      req &&
      (req.need.includes(me) ? (
        <div className="card breq">
          <span>
            <b>{req.byName}</b> asks to {req.text}.
          </span>
          <button className="p" onClick={() => send({ t: 'botok', id: req.id, ok: true })}>
            Approve
          </button>
          <button onClick={() => send({ t: 'botok', id: req.id, ok: false })}>Decline</button>
        </div>
      ) : (
        req.by === me && (
          <div className="card breq">
            <span>Waiting for approval to {req.text}.</span>
            <button onClick={() => send({ t: 'botcancel' })}>Withdraw</button>
          </div>
        )
      ))
  const styleTool = anyBot && (hostRunsBots(S, me) || (isCap && pl.some((p: any) => p.bot && p.seat?.[0] === mt))) && (
    <label className="mu olvl">
      {hostRunsBots(S, me) ? 'Every bot plays' : 'My bots play'}{' '}
      <select
        aria-label="Bot playstyle"
        value=""
        onChange={e =>
          e.target.value && send({ t: 'botstyle', seat: hostRunsBots(S, me) ? 'all' : mt, style: e.target.value })
        }
      >
        <option value="">style…</option>
        {STYLE_NAMES.map(([k, n]) => (
          <option key={k} value={k}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
  const botTools = isHost && anyBot && (
    <>
      <label className="mu olvl">
        Set every bot to{' '}
        <select
          aria-label="Set every bot to this level"
          value=""
          onChange={e => e.target.value && send({ t: 'botset', seat: 'all', level: +e.target.value })}
        >
          <option value="">level…</option>
          {Array.from({ length: 19 }, (_, i) => 1 + i / 2).map(x => (
            <option key={x} value={x}>
              {x.toFixed(1)}
            </option>
          ))}
        </select>
      </label>
      <label className="mu olvl">
        <input
          type="checkbox"
          checked={S.talk !== false}
          onChange={e => send({ t: 'bottalk', on: e.target.checked })}
        />{' '}
        Bots chat and trash talk
      </label>
      <label className="mu olvl">
        <input type="checkbox" checked={!!S.hostBreak} onChange={e => send({ t: 'hostbreak', on: e.target.checked })} />{' '}
        Only I end breaks early
      </label>
    </>
  )
  const hostCard = direct && !isCap && inGame && (
    <div className="card cap">
      <div className="caph">
        <b>Host controls</b>
        <span className="mu">both captains are bots</span>
      </div>
      <div className="row">
        {S.phase === 'break' ? (
          <button className="p" onClick={() => send({ t: 'brk' })}>
            End break
          </button>
        ) : (
          <button className={S.paused ? 'p' : ''} onClick={() => send({ t: S.paused ? 'resume' : 'pause' })}>
            {S.paused ? 'Unpause' : 'Pause'}
          </button>
        )}
        <button onClick={() => setSeatsOpen(true)}>Change bots</button>
        <button onClick={() => goPage('rules')}>Rules and timing</button>
      </div>
    </div>
  )
  const rosterProps = { S, me, NM, send, isHost, isCap, level: botLevel, editBot: setBotSeat }
  const rosterCards = (
    <>
      <RosterCard T="A" {...rosterProps} />
      <RosterCard T="B" {...rosterProps} />
      {mt && <SubsCard S={S} mt={mt} can={isCap || direct} send={send} />}
      {S.phase === 'lobby' && user && (isHost || isCap) && (
        <button onClick={() => send({ t: 'teambots' })} title="The bots saved on your team, with their own ratings">
          Add team bots
        </button>
      )}
    </>
  )
  const leaveBtn = seat ? null : (
    <button onClick={exit} title="Leave the room for good">
      Leave room <Kbd k={kn('leave')} />
    </button>
  )
  const gamePage = inGame ? (
    S.phase === 'break' ? (
      <>
        <BreakScreen
          S={S}
          NM={NM}
          np={np}
          log={qlog}
          mt={mt}
          isCap={isCap}
          isHost={isHost}
          send={send}
          period={i => periodLabel(np, i)}
          endKey={kn('endbreak')}
          endBreak={() => send({ t: 'brk' })}
          secs={Math.ceil(Math.max(0, S.rem) / 1000)}
          onSeats={() => setSeatsOpen(true)}
          goPage={goPage}
        />
        <div className="obreak-more">
          {captain || hostCard}
          {chatCard}
        </div>
      </>
    ) : (
      <div className="og" ref={fitRef}>
        <div className="og-l">
          {S.ps && (
            <Rosters
              S={S}
              NM={NM}
              me={me}
              onSeats={() => setSeatsOpen(true)}
              onLeave={exit}
              leaveKey={kn('leave')}
              seated={!!seat}
            />
          )}
          {watching}
        </div>
        <div className="og-c" ref={mainRef}>
          {questionArea}
        </div>
        <div className="og-r">
          {captain}
          {hostCard}
          {chatCard}
        </div>
      </div>
    )
  ) : (
    <div className="olobby">
      <div className="olobby-h">
        <div>
          <h1>{over ? 'Game over' : 'Lobby'}</h1>
          <div className="mu">
            Room <b>{code.toUpperCase()}</b>
            {isHost ? ` · you are host${isCap ? ' and captain' : ''}` : isCap ? ' · you are a captain' : ''}
          </div>
        </div>
        <div className="row">
          {user && S.phase === 'lobby' && <button onClick={() => setPanel('inv')}>Invite friends</button>}
          {leaveBtn}
        </div>
      </div>
      <div className="olobby-g">
        <div className="olobby-l">
          {rosterCards}
          {S.phase === 'lobby' && chatCard}
        </div>
        <div className="olobby-s">
          {S.phase === 'lobby' && (
            <div className="card osetup">
              <b>Game setup</b>
              {isHost ? (
                (
                  [
                    ['sizeA', `${NM.A} size`, [1, 2, 3, 4, 5].map(v => [v, '' + v])],
                    ['sizeB', `${NM.B} size`, [1, 2, 3, 4, 5].map(v => [v, '' + v])],
                    ['np', 'Played in', PERIOD_OPTS],
                    ['perMin', 'Minutes per period', PERIOD_MIN.map(v => [v, '' + v])],
                    ['wpm', 'Words per minute', [100, 130, 160, 190, 220, 260].map(v => [v, '' + v])],
                  ] as [string, string, [number, string][]][]
                ).map(([k, l, o]) => (
                  <label key={k}>
                    <span>{l}</span>
                    <select value={S.cfg[k]} onChange={e => cfg(k, +e.target.value)}>
                      {o.map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                ))
              ) : (
                <div className="mu">
                  {S.cfg.sizeA}v{S.cfg.sizeB} · {np} {periodName(np, true)} of {S.cfg.perMin} minutes · {S.cfg.wpm} wpm
                  (set by the host).
                </div>
              )}
              {isHost && !S.scrim && (
                <label>
                  <span>Subs</span>
                  <select
                    value={S.cfg.sub === undefined ? '' : S.cfg.sub ? '1' : '0'}
                    onChange={e =>
                      send({
                        t: 'cfg',
                        cfg: { ...S.cfg, sub: e.target.value === '' ? undefined : e.target.value === '1' },
                      })
                    }
                  >
                    {S.cfg.sub === undefined && <option value="">Standard (5 a side: 4 play, 1 sits)</option>}
                    <option value="1">One player per team sits out</option>
                    <option value="0">Everyone plays</option>
                  </select>
                </label>
              )}
              {(isHost || isCap) && (
                <label>
                  <span>New bot level</span>
                  <LevelSelect label="Level for bots you add" v={botLevel} on={setLv} />
                </label>
              )}
              <div className="mu">
                Question rules and timing are under{' '}
                <button className="link" onClick={() => goPage('rules')}>
                  Rules
                </button>
                ; {direct ? 'you set them while both captains are bots' : 'captains agree changes'}.
              </div>
              {botTools}
              {styleTool}
            </div>
          )}
          {S.phase === 'lobby' && S.scrim && (
            <div className="card" role="status">
              <b>
                {S.scrim.test ? 'Test match' : 'Team match'} against {S.scrim.name}
              </b>
              <div className="mu">
                {S.scrim.waiting.length
                  ? `Waiting for ${S.scrim.waiting.map((n: string) => '@' + n).join(', ')}. Teammates join from the card in your team chat.`
                  : 'Everyone is in.'}
                {S.scrim.test ? ' Test matches are not saved.' : ' Listed under AI matches in your team’s stats.'}
              </div>
            </div>
          )}
          {S.phase === 'lobby' && (
            <div className="card oready">
              {(['A', 'B'] as const).map(T => (
                <div key={T} className="olist">
                  <span>{NM[T]} captain</span>
                  <span className={'obadge ' + (S.req.start.includes(T) ? 'ok' : '')}>
                    {!pl.some(p => p.seat === T + '-C')
                      ? 'NEEDED'
                      : pl.some(p => p.seat === T + '-C' && p.bot)
                        ? 'BOT'
                        : S.req.start.includes(T)
                          ? 'READY'
                          : 'NOT READY'}
                  </span>
                </div>
              ))}
              {botCaps ? (
                isHost ? (
                  <button className="p" onClick={() => send({ t: 'start' })}>
                    Start game
                  </button>
                ) : (
                  <div className="mu">
                    Both captains are bots: waiting for the host{hostName ? `, ${hostName},` : ''} to start.
                  </div>
                )
              ) : isCap ? (
                <button className="p" onClick={() => send({ t: 'start' })}>
                  {S.req.start.includes(mt) ? 'Cancel ready' : 'Ready to start'} <Kbd k={kn('ready')} />
                </button>
              ) : (
                <div className="mu">{seat ? 'Waiting for the captains…' : 'Sit down in a seat to play.'}</div>
              )}
            </div>
          )}
          {over && questionArea}
          {watching}
          {S.phase !== 'lobby' && chatCard}
        </div>
      </div>
    </div>
  )
  // the finished questions plus the one in progress, so the figures move as soon as a buzz is ruled on
  const glog = S.live && !qlog.some(x => x.qn === S.live.qn) ? [...qlog, S.live] : qlog
  const scorePage = (
    <div className="osb">
      <div>
        <div className="card">
          <b>Players</b>
          <div className="oscroll">
            <table className="otable players">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Team</th>
                  <th title="Toss-ups">TU</th>
                  <th title="Negs">Neg</th>
                  <th title="Team bonus points, shown on the captain">Bonus pts</th>
                  <th>Rating</th>
                  <th title="Net points: +4 for each correct toss-up, −4 for each neg">Net pts</th>
                  <th title="Average net points per 6 toss-ups played">P6</th>
                  <th title="P6 as it stands now: the last 6 toss-ups, the newest counting most, with negs counting half. Green: above P6. Red: below P6.">
                    Momentum
                  </th>
                  <th title="Net points projected for the whole game, from P6 and momentum">PROJ</th>
                </tr>
              </thead>
              <tbody>
                {pl
                  .filter(p => p.seat)
                  .sort(
                    (a, b) =>
                      a.seat[0].localeCompare(b.seat[0]) ||
                      (a.seat.endsWith('C') ? '0' : a.seat).localeCompare(b.seat.endsWith('C') ? '0' : b.seat)
                  )
                  .map(p => (
                    <tr key={p.id} className={p.id === me ? 'me' : ''}>
                      <td>
                        {p.name}
                        {p.id === me ? ' (you)' : ''}
                        <ModBadge name={p.name} />
                      </td>
                      <td style={{ color: p.seat[0] === 'A' ? 'var(--ta)' : 'var(--tb)' }}>{NM[p.seat[0]]}</td>
                      <td>{S.ps[p.id]?.tu || 0}</td>
                      <td>{S.ps[p.id]?.neg || 0}</td>
                      <td>{p.seat.endsWith('-C') ? S.bp?.[p.seat[0]] || 0 : '—'}</td>
                      <td>{p.elo == null ? '—' : p.elo.toFixed(3)}</td>
                      <td>
                        <b>{signed(S.ps[p.id]?.pts || 0)}</b>
                      </td>
                      <td>{fmtP6(p6(S.ps[p.id]?.pts || 0, S.heard?.[p.id] || 0, S.phase === 'over'))}</td>
                      {(() => {
                        const m = momentum(playerRuns(glog, p.id), S.phase === 'over'),
                          t = trend(m, p6(S.ps[p.id]?.pts || 0, S.heard?.[p.id] || 0, S.phase === 'over'))
                        return (
                          <td
                            className={t ? 'mom ' + t : 'mom'}
                            title={t ? (t === 'up' ? 'Above their P6' : 'Below their P6') : undefined}
                          >
                            {t === 'up' ? '▲ ' : t === 'down' ? '▼ ' : ''}
                            {fmtP6(m)}
                          </td>
                        )
                      })()}
                      <td>
                        {S.phase === 'lobby'
                          ? '—'
                          : signed(
                              proj(
                                S.ps[p.id]?.pts || 0,
                                S.heard?.[p.id] || 0,
                                S.left || 0,
                                S.phase === 'over',
                                momentum(playerRuns(glog, p.id), S.phase === 'over')
                              )
                            )}
                      </td>
                    </tr>
                  ))}
                {!pl.some(p => p.seat) && (
                  <tr>
                    <td colSpan={9} className="mu">
                      No players seated
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="mu" style={{ fontSize: 12.5, marginTop: 6 }}>
            Net points count negs as −4. P6 is net points per 6 toss-ups the player was in for. MOMENTUM is P6 over the
            last 6 of those, each counting twice as much as the one before: green ▲ is above the player’s P6, red ▼
            below. PROJ is the projected final net total, with the rest of the game paced 60% by P6 and 40% by momentum;
            it shows a dash for the first {PACE_MIN - 1} toss-ups and equals the real total at the end.
          </div>
        </div>
        <ScoreByQ S={S} log={glog} NM={NM} />
      </div>
      <div>
        <PeriodTable S={S} NM={NM} np={np} />
        <SubjectTable log={glog} NM={NM} />
      </div>
    </div>
  )
  const perfPage = <PerfPage S={S} log={glog} NM={NM} me={me} />
  const rdD = (() => {
    const P = getP(),
      o: Record<string, { from: number; to: number; n: number }> = {}
    for (const a of Object.values(applied.current) as any[]) {
      const r = (o[a.sub] ||= { from: 0, to: P.r[a.sub] ?? 5, n: 0 })
      r.from -= a.dr
      r.n++
    }
    for (const k of Object.keys(o)) o[k].from += o[k].to
    return o
  })()
  const qk = Object.keys(qd)
      .map(Number)
      .sort((a, b) => a - b),
    overall = qk.length && qd[qk[0]].a0 != null && myElo != null ? { from: qd[qk[0]].a0 as number, to: myElo } : null
  const logPage = (
    <LogPage mt={mt} log={qlog} NM={NM} np={np} S={S} reportQ={reportQ} rptBusy={rptBusy} qd={qd} wpm={S.cfg.wpm} />
  )
  const canEdit = S.phase === 'lobby' || S.phase === 'break' || S.paused
  const rulesPage = (
    <div className="orules">
      <div>
        <div className="card">
          <b>Game format</b>
          <div className="mu" style={{ marginTop: 4 }}>
            {np} {periodName(np, true)} of {S.cfg.perMin} minutes · {S.cfg.wpm} words per minute · {S.cfg.sizeA} v{' '}
            {S.cfg.sizeB}. {clockRuleText(np)} It also stops while a challenge is being prepared or reviewed.
          </div>
        </div>
        <RulesCard S={S} isCap={isCap || direct} direct={direct} mt={mt} send={send} editable={canEdit} />
      </div>
      <div>
        <TimingCard S={S} isCap={isCap || direct} direct={direct} mt={mt} send={send} editable={canEdit} NM={NM} />
      </div>
      <div>
        <HotkeyCard keys={keys} setKeys={setKeys} />
      </div>
    </div>
  )
  const pressCard = over && (
    <RoomPress
      lines={press.lines}
      busy={press.busy}
      note={press.note}
      canSpeak={!!S.players.find((p: any) => p.id === me)?.seat}
      send={send}
      me={S.players.find((p: any) => p.id === me)?.name || 'You'}
      facts={{
        teams: `${NM.A} v ${NM.B}`,
        score: `${S.score.A}-${S.score.B}`,
        players: S.players
          .filter((p: any) => p.seat)
          .map((p: any) => ({
            name: p.name,
            team: NM[p.seat[0]],
            side: p.seat[0],
            bot: p.id.startsWith('bot'),
            pts: S.ps[p.id]?.pts || 0,
            negs: S.ps[p.id]?.neg || 0,
            heard: S.heard?.[p.id] || 0,
            ...pressStats(qlog, p.id),
          })),
      }}
    />
  )
  const recapPage = (
    <Recap
      press={pressCard}
      openLog={() => goPage('log')}
      S={S}
      NM={NM}
      np={np}
      log={qlog}
      rd={rdD}
      overall={overall}
      isHost={isHost}
      send={send}
      exit={exit}
      me={me}
      chat={chat}
    />
  )

  return (
    <div className={'oroom' + ((inGame || over) && !hidden ? ' on' : '')}>
      <div className="obar">
        <div className="rtabs">
          {pages.map(([k, l]) => (
            <button
              key={k}
              className={page === k ? 'on' : ''}
              aria-current={page === k ? 'page' : undefined}
              onClick={() => goPage(k)}
            >
              {l}
              {k === 'game' && page !== 'game' && bub(un.main + un.team, un.mm + un.tm)}
            </button>
          ))}
        </div>
        <div className="obar-score">
          {S.phase !== 'lobby' && (
            <>
              <span style={{ color: 'var(--ta)' }}>
                <b>{S.score.A}</b> {NM.A}
              </span>
              <span className="obar-clock">
                <b>{over ? 'Final' : mm(S.phase === 'break' ? S.rem : clock)}</b>
                <small>
                  {S.phase === 'play'
                    ? `${periodLabel(np, S.half)} · question ${S.qn}`
                    : S.phase === 'break'
                      ? 'Break'
                      : ''}
                  {clockNote ? ` · ${clockNote}` : ''}
                </small>
              </span>
              <span style={{ color: 'var(--tb)' }}>
                {NM.B} <b>{S.score.B}</b>
              </span>
            </>
          )}
        </div>
        <div className="obar-r">
          <span className="mu">
            {code.toUpperCase()} · <span style={{ color: dot }}>●</span> {ping || '…'} ms
          </span>
          {(isHost || isCap) && anyBot && <button onClick={() => setSeatsOpen(true)}>Bots</button>}
          {S.phase !== 'lobby' && <Eye names={pl.filter((p: any) => !p.seat && p.id !== me).map((p: any) => p.name)} />}
          {minimize && (
            <button onClick={minimize} title="Go to the rest of the app while the game keeps running">
              Return <Kbd k={kn('return')} />
            </button>
          )}
        </div>
      </div>
      {botBar}
      {seatsOpen && (
        <Sheet title="Seats and team names" wide onClose={() => setSeatsOpen(false)}>
          <div className="oseats">{rosterCards}</div>
          <div className="osheet-f">
            {(isHost || isCap) && (
              <label className="mu olvl">
                New bot level <LevelSelect label="Level for bots you add" v={botLevel} on={setLv} />
              </label>
            )}
            {botTools}
            {styleTool}
            <span className="grow" />
            {leaveBtn}
            <button className="p" onClick={() => setSeatsOpen(false)}>
              Done
            </button>
          </div>
        </Sheet>
      )}
      {botSeat && <BotDialog key={botSeat} S={S} me={me} seat={botSeat} send={send} onClose={() => setBotSeat(null)} />}
      {panel === 'inv' && (
        <Sheet title="Invite friends" onClose={() => setPanel(null)}>
          <Invite code={code} />
          <div className="osheet-f">
            <span className="grow" />
            <button onClick={() => setPanel(null)}>Done</button>
          </div>
        </Sheet>
      )}
      {(panel === 'ch' || panel === 'rp') && chOk && isCap && (
        <ChallengeDialog
          key={panel}
          S={S}
          NM={NM}
          mt={mt!}
          rulable={rulable}
          appealable={appealable}
          mode0={panel === 'ch' ? 'ruling' : 'replace'}
          leftMs={S.hold && S.holdLeft ? Math.max(0, S.holdLeft - (performance.now() - recv.current)) : null}
          onClose={closeCh}
          onSend={m => {
            send(m)
            setPanel(null)
          }}
        />
      )}
      {err && (
        <div className="card no">
          {err} {S.feed === me && S.st === 'load' && <button onClick={() => hostNeed()}>Retry question</button>}
        </div>
      )}
      {page === 'game' ? (
        gamePage
      ) : page === 'score' ? (
        scorePage
      ) : page === 'perf' ? (
        perfPage
      ) : page === 'log' ? (
        logPage
      ) : page === 'rules' ? (
        rulesPage
      ) : (
        <>{recapPage}</>
      )}
    </div>
  )
}

/** Live performance rating (0-10): the rating whose expected score on the questions a player answered matches what actually happened. Two average questions are added so that a few results cannot send it to 0 or 10. */
/** How much a toss-up answer says about a player, by when they buzzed: a right answer early in the question counts as beating a harder question, a late one as beating an easier one; an early wrong buzz is a worse miss than a late one. Bonuses have no buzz. */
/** What a team's silence says, used only for a subject it has not answered in: a dead toss-up counts as a partial miss (heard in full, nobody got it);
 *  one the other team took counts as a smaller miss, and less the earlier they buzzed, since this team got less of a chance. */
const silent = (log: any[], team: string, sub: string) => {
  const out: { d: number; s: number; w: number }[] = []
  for (const e of log) {
    if (e.sub !== sub || !(e.dr || e.ai) || typeof e.d !== 'number') continue
    const tu = e.ev.filter((x: any) => x.kind === 'tu' && x.ch !== 'voided'),
      win = tu.find((x: any) => x.ok)
    if (tu.some((x: any) => x.team === team)) continue
    if (!win) out.push({ d: e.d, s: 0, w: 0.5 })
    else if (win.team !== team)
      out.push({ d: e.d, s: 0, w: 0.1 + 0.3 * (win.intr ? Math.min(1, Math.max(0, win.early ?? 1)) : 1) })
  }
  return out
}
/** One player's silence, used only for a subject they never answered in: a dead toss-up is a partial miss, one somebody else took a smaller one.
 *  Toss-ups their own teammate took or missed count least, since the team's one chance was used. */
const idle = (log: any[], id: string, team: string, sub: string) => {
  const out: { d: number; s: number; w: number }[] = []
  for (const e of log) {
    if (e.sub !== sub || !(e.dr || e.ai) || typeof e.d !== 'number') continue
    const tu = e.ev.filter((x: any) => x.kind === 'tu' && x.ch !== 'voided'),
      win = tu.find((x: any) => x.ok)
    if (tu.some((x: any) => x.pid === id) || (e.in && !e.in.includes(id))) continue
    out.push({
      d: e.d,
      s: 0,
      w: tu.some((x: any) => x.team === team)
        ? 0.2
        : !win
          ? 0.5
          : 0.1 + 0.3 * (win.intr ? Math.min(1, Math.max(0, win.early ?? 1)) : 1),
    })
  }
  return out
}
/** A performance rating overall, combined exactly like the profile's overall rating: the cube root of the confidence²-weighted average of the cubed subject ratings. */
const combine = (l: { v: number | null; n: number }[]): number | null => {
  let a = 0,
    w = 0
  for (const x of l) {
    if (x.v == null) continue
    const c = confOf(x.n)
    if (c <= 0) continue
    a += x.v * x.v * x.v * c * c
    w += c * c
  }
  return w > 0 ? +Math.cbrt(a / w).toFixed(3) : null
}
/** A team's rating in a subject: from its answers, or (marked estimated) from the questions it let go. */
const teamRating = (answers: PAns[], log: any[], team: string, sub: string) => {
  if (answers.length) return { v: perfRating(answers), n: answers.reduce((a, x) => a + (x.w ?? 1), 0), est: false }
  const q = silent(log, team, sub)
  return { v: perfRating(q), n: q.reduce((a, x) => a + x.w, 0), est: true }
}
/** Each player's performance rating in this match so far, overall and by subject, from the answers they gave (toss-ups and bonuses) against the difficulty of each question. */
type PerfProps = { S: any; log: any[]; NM: Record<string, string>; me: string }
/** The whole Performance tab on one page: the two graphs across the top, then the ratings with the subject chart under
 *  them and the lineup beside. One against one has no lineup, so the chart takes its place. */
function PerfPage(p: PerfProps) {
  const duel = ['A', 'B'].every(T => (p.S.players || []).filter((x: any) => x.seat?.[0] === T).length < 2)
  const chart = (
    <div className="card gcard pv-sub">
      <b>Performance by subject</b>
      <PerfHex S={p.S} log={p.log} NM={p.NM} />
    </div>
  )
  return (
    <div className={'pv' + (duel ? ' duel' : '')}>
      <GraphPanel S={p.S} log={p.log} NM={p.NM} noScore />
      <div className="pv-low">
        <div className="pv-side">
          <PerfTable {...p} part="table" />
          {!duel && chart}
        </div>
        {duel ? chart : <PerfTable {...p} part="lineup" />}
      </div>
    </div>
  )
}
export function PerfTable({ S, log, NM, me, part }: PerfProps & { part?: 'table' | 'lineup' }) {
  type R = PAns & { sub: string }
  const by = new Map<string, { name: string; team: string; seat?: string; rs: R[] }>()
  for (const e of log) {
    if (!(e.dr || e.ai) || typeof e.d !== 'number') continue // questions without a difficulty can't be rated
    for (const x of e.ev) {
      if (!x.pid || x.ch === 'voided') continue
      const o = by.get(x.pid) || { name: x.name, team: x.team, seat: x.seat, rs: [] as R[] }
      o.name = x.name
      o.team = x.team
      o.seat = x.seat || o.seat
      if (x.kind === 'bn') {
        by.set(x.pid, o)
        continue // a bonus is shared out below
      }
      o.rs.push({
        sub: e.sub,
        d: answerD(e.d, !!x.ok, x.intr, x.early, x.wf),
        s: x.ok ? 1 : 0,
        mc: !!e.choices,
      })
      by.set(x.pid, o)
    }
  }
  for (const p of S.players || [])
    if (p.seat) {
      const o = by.get(p.id)
      if (o) o.seat = p.seat
      else by.set(p.id, { name: p.name, team: p.seat[0], seat: p.seat, rs: [] })
    }
  // a bonus is a team answer: everyone on the floor for that question shares it, as their ratings do
  for (const e of log) {
    if (!(e.dr || e.ai) || typeof e.d !== 'number') continue
    for (const x of e.ev) {
      if (x.kind !== 'bn' || x.ch === 'voided') continue
      const floor = ((e.in as string[]) || []).filter(id => by.get(id)?.team === x.team),
        who = floor.length ? floor : [x.pid]
      for (const id of who)
        by.get(id)?.rs.push({
          sub: e.sub,
          d: typeof e.bd === 'number' ? e.bd : e.d,
          s: x.ok ? 1 : 0,
          w: 0.6 / who.length,
          mc: !!e.bc,
        })
    }
  }
  const benched = new Set<string>((S.players || []).filter((p: any) => p.bench).map((p: any) => p.id))
  const subs = ALL_SUBJECTS.map(x => x[0] as string)
  /** A player's rating in each subject: from their answers, or (marked estimated) from the questions they sat out. */
  const perSub = (rs: R[], id: string, team: string) =>
    subs.map(x => {
      const l = rs.filter(r => r.sub === x),
        q = l.length ? [] : idle(log, id, team, x)
      return {
        x,
        v: perfRating(l.length ? l : q),
        n: (l.length ? l : q).reduce((a, y) => a + (y.w ?? 1), 0),
        est: !l.length,
      }
    })
  const playerCells = (rs: R[], id: string, team: string) => {
    const l = perSub(rs, id, team),
      o = combine(l)
    return (
      <>
        <td title="combined like your overall rating; subjects sat out count against it">
          {o == null ? '—' : <b>{o.toFixed(3)}</b>}
        </td>
        {l.map(t => (
          <td
            key={t.x}
            className={t.est ? 'est' : ''}
            title={
              t.v == null ? 'no questions yet' : t.est ? 'never buzzed in this subject' : `${+t.n.toFixed(1)} answers`
            }
          >
            {t.v == null ? '—' : t.v.toFixed(t.est ? 1 : 2)}
          </td>
        ))}
      </>
    )
  }
  const teamSubs = (rs: R[], T: string) =>
    subs.map(x => ({
      x,
      ...teamRating(
        rs.filter(r => r.sub === x),
        log,
        T,
        x
      ),
    }))
  const teamCells = (rs: R[], T: string) => {
    const l = teamSubs(rs, T),
      o = combine(l)
    return (
      <>
        <td title="combined like an overall rating">{o == null ? '—' : <b>{o.toFixed(3)}</b>}</td>
        {l.map(t => (
          <td
            key={t.x}
            className={t.est ? 'est' : ''}
            title={t.v == null ? 'no questions yet' : t.est ? '' : `${+t.n.toFixed(1)} answers`}
          >
            {t.v == null ? '—' : t.v.toFixed(t.est ? 1 : 2)}
          </td>
        ))}
      </>
    )
  }
  /** Who should be on the floor and who takes each subject, going by exactly the performance ratings in the table.
   *  Nobody's profile subject ratings are used; overall rating, which everyone can see, stands in until there is a figure. */
  const lineup = (T: string) => {
    const team: any[] = (S.players || []).filter((p: any) => p.seat?.[0] === T)
    if (team.length < 2) return null
    const floor = team.filter(p => !p.bench).length,
      ready = readySubjects(new Set(team.map(p => p.id)), log),
      figures = new Map(
        team.map(p => {
          const l = perSub(by.get(p.id)?.rs || [], p.id, T)
          return [p.id as string, { l, all: combine(l) }]
        })
      )
    // someone with no figures yet is marked down a point, so they come in only for a player doing clearly worse
    const unproven = (p: { base?: number | null }) => (p.base ?? 5) - 1
    const of = (p: { id: string; base?: number | null }, sub: string) => {
      const f = figures.get(p.id)!
      return f.l.find(x => x.x === sub)?.v ?? f.all ?? unproven(p)
    }
    const everyone = team.map(p => ({ id: p.id as string, name: p.name as string, base: p.elo as number })),
      overall = (p: { id: string; base?: number | null }) => figures.get(p.id)!.all ?? unproven(p)
    // a benched player with nothing to show only comes into it when someone on the floor is doing clearly worse
    const onFloor = everyone.filter(p => !team.find(t => t.id === p.id)!.bench),
      weakest = Math.min(...onFloor.map(overall)),
      players = everyone.filter(p => onFloor.includes(p) || figures.get(p.id)!.all != null || weakest < unproven(p))
    const { four } = bestLineup(
      players,
      log,
      Math.min(4, floor),
      // until a subject has enough questions, it is judged by performance overall
      (p, sub) => (ready.includes(sub) ? of(p, sub) : overall(p))
    )
    const sits = everyone.filter(p => !four.some(x => x.id === p.id))
    // only people with something to show for this match are named for a subject
    const shown = four.filter(p => figures.get(p.id)!.all != null)
    return { four, sits, ready, picks: ready.map(sub => ({ sub, ids: topTwo(shown, sub, log, of) })) }
  }
  if (!by.size)
    return part === 'lineup' ? null : <div className="card mu">Performance ratings appear after the first answers.</div>
  return (
    <div className="card sbt2 perf">
      {part !== 'lineup' && (
        <div className="pv-scroll">
          <table>
            <thead>
              <tr>
                <th>Performance</th>
                <th title="Overall">All</th>
                {subs.map(x => (
                  <th key={x} title={subName(x as any)}>
                    {ab[x].slice(0, 3)}
                  </th>
                ))}
              </tr>
            </thead>
            {(['A', 'B'] as const).map(T => {
              const rows = [...by.entries()]
                  .filter(([, v]) => v.team === T)
                  .sort((a, b) => seatNo(a[1].seat) - seatNo(b[1].seat)),
                all = rows.flatMap(([, v]) => v.rs)
              return (
                <tbody key={T} className={'t' + T}>
                  <tr className="th">
                    <td>
                      <b>{NM[T]}</b>
                    </td>
                    {teamCells(all, T)}
                  </tr>
                  {rows.map(([id, v]) => (
                    <tr key={id} className={[id === me ? 'me' : '', benched.has(id) ? 'sit' : ''].join(' ').trim()}>
                      <td>
                        <span className="pv-seat">{v.seat?.split('-')[1] || ''}</span>
                        {v.name}
                        {id === me ? <span className="mu"> (you)</span> : ''}
                        {benched.has(id) ? <span className="mu"> (sits)</span> : ''}
                      </td>
                      {playerCells(v.rs, id, T)}
                    </tr>
                  ))}
                </tbody>
              )
            })}
          </table>
        </div>
      )}
      {part !== 'table' && (
        <div className="lu">
          {(['A', 'B'] as const).map(T => {
            const l = lineup(T)
            if (!l) return null
            // a change is suggested only when there is something to go on and the floor can differ from the best four
            const inn = l.four.filter(p => benched.has(p.id)),
              out = l.sits.filter(p => !benched.has(p.id)),
              swap = S.phase !== 'over' && l.ready.length > 0 && inn.length > 0 && out.length > 0
            const waiting = LSUBS.filter(x => !l.ready.includes(x))
            return (
              <section key={T} className={'lu-team t' + T}>
                <h4>{NM[T]}: best lineup</h4>
                {swap && (
                  <div className="lu-swap" title={`Suggested sub: ${inn[0].name} in for ${out[0].name}`}>
                    Suggested sub: <b>{inn[0].name}</b> in for <b>{out[0].name}</b>
                  </div>
                )}
                <ul>
                  {l.four.map(p => {
                    const mine = [0, 1].flatMap(rank =>
                      l.picks.filter(o => o.ids[rank] === p.id).map(o => ({ sub: o.sub, rank }))
                    )
                    return (
                      <li key={p.id}>
                        <span className="lu-name">{p.name}</span>
                        <span className="lu-subs">
                          {mine.map(o => (
                            <span
                              key={o.sub}
                              className={'lu-chip ' + (o.rank ? 'second' : 'first')}
                              title={`${subName(o.sub as any)}: ${o.rank ? 'second' : 'first'} choice`}
                            >
                              {short[o.sub]}
                            </span>
                          ))}
                          {!mine.length && <span className="mu">{l.ready.length ? 'Backup' : '—'}</span>}
                        </span>
                      </li>
                    )
                  })}
                  {l.sits.map(p => (
                    <li key={p.id} className="lu-sit">
                      <span className="lu-name">{p.name}</span>
                      <span className="mu">Sits</span>
                    </li>
                  ))}
                </ul>
                {waiting.length > 0 && (
                  <div className="mu lu-open">Needs more questions: {waiting.map(x => short[x]).join(', ')}</div>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
/** Each team's performance rating per subject in this match so far, as a hexagon. */
export function PerfHex({ S, log, NM }: { S: any; log: any[]; NM: Record<string, string> }) {
  const rs: Record<string, Record<string, PAns[]>> = { A: {}, B: {} }
  for (const e of log) {
    if (!(e.dr || e.ai) || typeof e.d !== 'number') continue
    for (const x of e.ev) {
      if (!x.pid || x.ch === 'voided' || (x.team !== 'A' && x.team !== 'B')) continue
      ;(rs[x.team][e.sub] ||= []).push({
        d: x.kind === 'bn' ? (typeof e.bd === 'number' ? e.bd : e.d) : answerD(e.d, !!x.ok, x.intr, x.early, x.wf),
        s: x.ok ? 1 : 0,
        w: x.kind === 'bn' ? 0.6 : 1,
        mc: !!(x.kind === 'bn' ? e.bc : e.choices),
      })
    }
  }
  const vals = (T: string) =>
    Object.fromEntries(ALL_SUBJECTS.map(([k]) => [k, teamRating(rs[T][k] || [], log, T, k).v]))
  // a subject joins the graph once its first question pair is over: 1 = a line, 2 = a line through the centre, 3 = a triangle, 4 = a square…
  const seen = [...new Set(log.map(e => e.sub as string))]
  if (!seen.length) return <div className="mu hexnone">Subjects appear here after their first question.</div>
  return (
    <Hex
      size={250}
      subjects={seen}
      series={[
        { name: NM.A, color: 'var(--ta)', vals: vals('A') },
        { name: NM.B, color: 'var(--tb)', vals: vals('B') },
      ]}
    />
  )
}
/** Team scores period by period (end-of-period snapshots from the server). */
export function PeriodTable({ S, NM, np }: { S: any; NM: Record<string, string>; np: number }) {
  const snap: { A: number; B: number }[] = S.psnap || [],
    rows = Array.from({ length: Math.max(np, snap.length, S.phase === 'lobby' ? 0 : S.half) }, (_, i) => {
      const end = snap[i] || (S.phase !== 'lobby' && S.half === i + 1 ? S.score : null),
        st = i ? snap[i - 1] : { A: 0, B: 0 }
      return {
        i: i + 1,
        a: end ? end.A - (st?.A || 0) : null,
        b: end ? end.B - (st?.B || 0) : null,
        live: !snap[i] && !!end,
      }
    })
  return (
    <div className="card sbt2">
      <table>
        <thead>
          <tr>
            <th>Period</th>
            <th style={{ color: 'var(--ta)' }}>{NM.A}</th>
            <th style={{ color: 'var(--tb)' }}>{NM.B}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.i}>
              <td>
                {periodLabel(np, r.i)}
                {r.live ? ' (so far)' : ''}
              </td>
              <td>{r.a ?? '—'}</td>
              <td>{r.b ?? '—'}</td>
            </tr>
          ))}
          <tr>
            <td>
              <b>Total</b>
            </td>
            <td>
              <b>{S.score.A}</b>
            </td>
            <td>
              <b>{S.score.B}</b>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
/** Toss-ups won and bonus points by subject, from the question log. */
export function SubjectTable({ log, NM }: { log: any[]; NM: Record<string, string> }) {
  const by: Record<string, { A: number; B: number; bA: number; bB: number; dead: number; nA: number; nB: number }> =
    Object.fromEntries(ALL_SUBJECTS.map(([k]) => [k, { A: 0, B: 0, bA: 0, bB: 0, dead: 0, nA: 0, nB: 0 }])) // every subject is listed from the start
  for (const e of log) {
    const o = (by[e.sub] ||= { A: 0, B: 0, bA: 0, bB: 0, dead: 0, nA: 0, nB: 0 })
    for (const x of e.ev) if (x.kind === 'tu' && x.neg && x.ch !== 'voided') o[x.team === 'A' ? 'nA' : 'nB']++
    const w = e.ev.find((x: any) => x.kind === 'tu' && x.ok)
    if (w) o[w.team as 'A'] += 1
    else o.dead++
    o.bA += e.bnD?.A || 0
    o.bB += e.bnD?.B || 0
  }
  const rows = Object.entries(by)
  return (
    <div className="card sbt2">
      <table>
        <thead>
          <tr>
            <th>Subject</th>
            <th title={`${NM.A} toss-ups`} style={{ color: 'var(--ta)' }}>
              A TU
            </th>
            <th title={`${NM.B} toss-ups`} style={{ color: 'var(--tb)' }}>
              B TU
            </th>
            <th title="Bonus points A / B">Bonus</th>
            <th title={`${NM.A} negs`} style={{ color: 'var(--ta)' }}>
              A negs
            </th>
            <th title={`${NM.B} negs`} style={{ color: 'var(--tb)' }}>
              B negs
            </th>
            <th title="Toss-ups nobody got">Dead</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([s, o]) => (
            <tr key={s}>
              <td>{subName(s)}</td>
              <td>{o.A}</td>
              <td>{o.B}</td>
              <td>
                {o.bA}/{o.bB}
              </td>
              <td>{o.nA}</td>
              <td>{o.nB}</td>
              <td>{o.dead}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
/** Every question played so far, with rulings, challenges, points and a report button. */
function ReviewButton({ tu }: { tu: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      disabled={done}
      onClick={() => {
        addToReview(tu)
        setDone(true)
      }}
    >
      {done ? '✓ On your review list' : 'Add to my review list'}
    </button>
  )
}
function LogPage({
  log,
  NM,
  np,
  S,
  reportQ,
  rptBusy,
  qd,
  wpm,
  mt,
}: {
  mt?: string
  log: any[]
  NM: Record<string, string>
  np: number
  S: any
  reportQ: (qn: number, w: 'tu' | 'bn', tu: string) => void
  rptBusy: (qn: number, w: 'tu' | 'bn') => boolean
  qd: Record<number, any>
  wpm: number
}) {
  const [flt, setFlt] = useState('all'),
    [fsub, setFsub] = useState('')
  if (!log.length)
    return (
      <div className="card mu">
        No questions have finished yet. Each question appears here once its answer is revealed.
      </div>
    )
  const missed = (e: any) => !!mt && !e.ev.some((x: any) => x.kind === 'tu' && x.ok && x.team === mt)
  const tests: [string, string, (e: any) => boolean][] = [
    ['all', 'All questions', () => true],
    ...(mt ? [['miss', 'Missed by my team', missed] as [string, string, (e: any) => boolean]] : []),
    ['neg', 'Negs', e => e.ev.some((x: any) => x.neg)],
    ['ch', 'Challenged or reported', e => e.ev.some((x: any) => x.ch) || rptBusy(e.qn, 'tu') || rptBusy(e.qn, 'bn')],
  ]
  const test = tests.find(t => t[0] === flt)?.[2] || tests[0][2],
    shown = [...log].reverse().filter(e => test(e) && (!fsub || e.sub === fsub))
  return (
    <div className="olog">
      <div className="card ofilter">
        <b>Filter</b>
        {tests.map(([k, l, f]) => (
          <button key={k} aria-pressed={flt === k} onClick={() => setFlt(k)}>
            <span>{l}</span>
            <span className="mu">{log.filter(f).length}</span>
          </button>
        ))}
        <label className="olbl" htmlFor="ofsub">
          Subject
        </label>
        <select id="ofsub" value={fsub} onChange={e => setFsub(e.target.value)}>
          <option value="">All subjects</option>
          {ALL_SUBJECTS.map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <div>
        {!shown.length && <div className="card mu">No questions match this filter.</div>}
        {shown.map(e => {
          const w = e.ev.find((x: any) => x.kind === 'tu' && x.ok),
            tuPts = (e.tuD?.A || 0) + (e.tuD?.B || 0),
            bn = e.ev.find((x: any) => x.kind === 'bn')
          return (
            <details key={e.qn} className="card logq" open={e.qn === S.qn && S.st === 'gap'}>
              <summary>
                <span className={'obadge ores' + (w ? ' t' + w.team : '')}>
                  {w ? `${NM[w.team]} +${(e.tuD?.[w.team] || 0) + (e.bnD?.[w.team] || 0)}` : 'DEAD'}
                </span>
                <b>Q{e.qn}</b>{' '}
                <span className="mu">
                  · {periodLabel(np, e.per)} · {subName(e.sub)} · {e.topic}
                  {e.ai ? ' · 🤖' : ''}
                </span>{' '}
                ·{' '}
                {w ? (
                  <b style={{ color: w.team === 'A' ? 'var(--ta)' : 'var(--tb)' }}>
                    {NM[w.team]} ✓{bn ? (bn.ok ? ' +bonus' : ' bonus ✗') : e.won && e.bto ? ' bonus timed out' : ''}
                  </b>
                ) : (
                  <span className="mu">dead</span>
                )}{' '}
                <span className="mu">
                  · {NM.A} {e.score?.A ?? 0} – {NM.B} {e.score?.B ?? 0}
                </span>
              </summary>
              <div className="q" style={{ marginTop: 8, minHeight: 0 }}>
                <Tex s={qText(e.tu, e.choices)} />
              </div>
              <div style={{ margin: '6px 0' }}>
                Answer:{' '}
                <b>
                  <Tex s={ansLine(e, e.ans)} />
                </b>
              </div>
              <div className="mu">
                Toss-up:{' '}
                {e.ev
                  .filter((x: any) => x.kind === 'tu')
                  .map((x: any, i: number) => (
                    <span key={i} style={{ marginRight: 10 }}>
                      {x.ok ? '✅' : '❌'} {x.name} ({NM[x.team]}){x.neg ? ' neg' : ''} answered “
                      {x.k === null ? 'no answer' : x.k}”{x.ch ? ` · challenge ${x.ch}` : ''}
                    </span>
                  ))}
                {!e.ev.some((x: any) => x.kind === 'tu') && 'no buzz'}
                {tuPts ? ` · +${e.tuD.A} / +${e.tuD.B}` : ''}
              </div>
              {e.bn && w && (
                <div style={{ marginTop: 8 }}>
                  <div className="lbl">Bonus</div>
                  <div style={{ whiteSpace: 'pre-wrap' }}>
                    <Tex s={qText(e.bn, e.bc)} />
                  </div>
                  <div style={{ margin: '4px 0' }}>
                    Answer:{' '}
                    <b>
                      <Tex s={e.bc ? `${e.ba}) ${e.bc[e.ba] ?? ''}` : String(e.ba)} />
                    </b>
                  </div>
                  <div className="mu">
                    {bn ? (
                      <>
                        {bn.ok ? '✅' : '❌'} {bn.name} answered{' '}
                        {bn.k ? <Tex s={e.bc && e.bc[bn.k] ? `${bn.k}) ${e.bc[bn.k]}` : String(bn.k)} /> : null}
                        {bn.ch ? ` · challenge ${bn.ch}` : ''}
                      </>
                    ) : e.bto ? (
                      '⏰ Time ran out'
                    ) : (
                      ''
                    )}{' '}
                    {e.bnD?.A || e.bnD?.B ? ` · +${e.bnD.A} / +${e.bnD.B}` : ''}
                  </div>
                </div>
              )}
              {e.ex && (
                <div className="card ex" style={{ marginTop: 8 }}>
                  <b>AI explanation</b>
                  <div style={{ marginTop: 4 }}>
                    <ExView text={e.ex} />
                  </div>
                </div>
              )}
              <QInfo e={e} qd={qd[e.qn]} wpm={wpm} NM={NM} />
              <div className="row" style={{ marginTop: 8 }}>
                <ReviewButton tu={e.tu} />
                <button disabled={rptBusy(e.qn, 'tu')} onClick={() => reportQ(e.qn, 'tu', e.tu)}>
                  {rptBusy(e.qn, 'tu') ? '🚩 Reported' : '🚩 Report toss-up'}
                </button>
                {e.bn && w && (
                  <button disabled={rptBusy(e.qn, 'bn')} onClick={() => reportQ(e.qn, 'bn', e.tu)}>
                    {rptBusy(e.qn, 'bn') ? '🚩 Reported' : '🚩 Report bonus'}
                  </button>
                )}
              </div>
            </details>
          )
        })}
      </div>
    </div>
  )
}
/** Everything about the finished match in one place. */
function Recap({
  press,
  openLog,
  chat,
  S,
  NM,
  np,
  log,
  rd,
  overall,
  isHost,
  send,
  exit,
  me,
}: {
  press: React.ReactNode
  openLog: () => void
  chat: any[]
  me: string
  S: any
  NM: Record<string, string>
  np: number
  log: any[]
  rd: Record<string, { from: number; to: number; n: number }>
  overall: { from: number; to: number } | null
  isHost: boolean
  send: (m: any) => void
  exit: () => void
}) {
  const [recOpen, setRecOpen] = useState(false),
    [tab, setTab] = useState('summary'),
    A = S.score.A,
    B = S.score.B,
    win = A === B ? null : A > B ? 'A' : 'B',
    pl: any[] = S.players,
    seated = pl.filter(p => p.seat).sort(bySeat),
    awards = matchAwards(seated, S.ps, win, log),
    top = awards.find(a => a.title === 'Star player')?.p
  const bonusStats = (T: string) => {
    let tries = 0,
      got = 0
    for (const e of log)
      if (e.won === T && e.bn) {
        tries++
        if (e.ev.some((x: any) => x.kind === 'bn' && x.ok)) got++
      }
    return { tries, got }
  }
  const tuWon = (T: string) => log.filter(e => e.ev.some((x: any) => x.kind === 'tu' && x.ok && x.team === T)).length,
    negs = (T: string) => seated.filter(p => p.seat[0] === T).reduce((a, p) => a + (S.ps[p.id]?.neg || 0), 0)
  const ch = log.flatMap(e => e.ev).filter((x: any) => x.ch === 'overturned' || x.ch === 'upheld'),
    sus = ch.filter((x: any) => x.ch === 'overturned').length,
    den = ch.filter((x: any) => x.ch === 'upheld').length
  const rows = Object.entries(rd),
    avg = (k: 'from' | 'to') => (rows.length ? rows.reduce((a, [, v]) => a + v[k], 0) / rows.length : 0)
  const sw = (T: string) => ({ color: T === 'A' ? 'var(--ta)' : 'var(--tb)' })
  const extra = (S.psnap?.length || 0) - np
  const board = [...seated].sort((a, b) => (S.ps[b.id]?.pts || 0) - (S.ps[a.id]?.pts || 0)),
    others = awards.filter(a => a.p !== top || a.title !== 'Star player')
  const side = (T: 'A' | 'B') => (
    <div className={'rc-side t' + T + (win === T ? ' won' : '')}>
      <span className="rc-team" style={sw(T)}>
        {NM[T]}
      </span>
      <b className="rc-score">{S.score[T]}</b>
      {win === T && <span className="rc-win">Winner</span>}
    </div>
  )
  /** Team figures as a pair of numbers with bars meeting in the middle. */
  const bars: [string, number, number, string?, string?][] = [
    ['Toss-ups won', tuWon('A'), tuWon('B')],
    ['Toss-up points', A - (S.bp?.A || 0), B - (S.bp?.B || 0)],
    ['Bonus points', S.bp?.A || 0, S.bp?.B || 0],
    [
      'Bonuses correct',
      bonusStats('A').got,
      bonusStats('B').got,
      `${bonusStats('A').got}/${bonusStats('A').tries}`,
      `${bonusStats('B').got}/${bonusStats('B').tries}`,
    ],
    ['Negs', negs('A'), negs('B')],
  ]
  const tabs: [string, string][] = [
    ['summary', 'Summary'],
    ['press', 'Press conference'],
    ['players', 'Players'],
    ['graphs', 'Graphs'],
    ['you', 'Your match'],
  ]
  return (
    <div className="recap">
      <div className="card rc-hero">
        <span className="olbl">
          Final · {np} {periodName(np, true)}
          {extra > 0 ? ` + ${extra} overtime` : ''} · {log.length} questions
        </span>
        <h1
          className="rc-board"
          aria-label={win ? `${NM[win]} win ${Math.max(A, B)} to ${Math.min(A, B)}` : `Tie, ${A} all`}
        >
          {side('A')}
          <span className="rc-dash">{win ? '–' : 'Tie'}</span>
          {side('B')}
        </h1>
        <div className="rc-actions">
          {isHost ? (
            <button
              className="p"
              onClick={() => send({ t: 'again' })}
              title="Back to the lobby, where bots, ratings and settings can be changed"
            >
              Play again or change bots
            </button>
          ) : (
            <span className="mu">The host can start another game.</span>
          )}
          <button onClick={openLog}>Question log</button>
          <button aria-expanded={recOpen} onClick={() => setRecOpen(v => !v)}>
            Save recording
          </button>
          <button onClick={exit}>Leave room</button>
        </div>
      </div>
      {recOpen && <SaveRecording S={S} NM={NM} np={np} log={log} chat={chat} />}
      <div className="rc-tabs" role="tablist" aria-label="Match report">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? 'on' : ''}
            onClick={() => setTab(k)}
          >
            {l}
          </button>
        ))}
      </div>
      {tab === 'summary' && (
        <>
          {top && (
            <div className={'card rc-star t' + top.seat[0]}>
              <span className="rc-icon" aria-hidden="true">
                ⭐
              </span>
              <div>
                <span className="olbl">Star player</span>
                <b style={sw(top.seat[0])}>{top.name}</b>
                <div className="mu">{awards.find(a => a.title === 'Star player')?.why}</div>
              </div>
            </div>
          )}
          {others.length > 0 && (
            <div className="awards">
              {others.map(a => (
                <div key={a.title} className="card">
                  <span className="olbl">
                    {a.icon} {a.title}
                  </span>
                  <b style={sw(a.p.seat[0])}>{a.p.name}</b>
                  <div className="mu">{a.why}</div>
                </div>
              ))}
            </div>
          )}
          <div className="rc-cols">
            <div className="card">
              <b>Team comparison</b>
              {bars.map(([label, a, b, sa, sb]) => {
                const max = Math.max(1, Math.abs(a), Math.abs(b))
                return (
                  <div key={label} className="rc-bar">
                    <b>{sa ?? a}</b>
                    <span className="rc-track left">
                      <i style={{ width: `${(Math.max(0, a) / max) * 100}%`, background: 'var(--ta)' }} />
                    </span>
                    <span className="mu">{label}</span>
                    <span className="rc-track">
                      <i style={{ width: `${(Math.max(0, b) / max) * 100}%`, background: 'var(--tb)' }} />
                    </span>
                    <b>{sb ?? b}</b>
                  </div>
                )
              })}
              {ch.length > 0 && (
                <div className="mu">
                  ⚖ {ch.length} challenge{ch.length > 1 ? 's' : ''}: overturned {sus}, upheld {den}.
                </div>
              )}
            </div>
            <div className="card">
              <b>Scoreboard</b>
              <table className="otable rc-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Toss-ups</th>
                    <th>Negs</th>
                    <th>Points</th>
                  </tr>
                </thead>
                <tbody>
                  {board.map(p => (
                    <tr key={p.id} className={p.id === me ? 'me' : ''}>
                      <td>
                        <span
                          className="rc-dot"
                          style={{ background: p.seat[0] === 'A' ? 'var(--ta)' : 'var(--tb)' }}
                        />
                        {p.name}
                        <span className="vh"> ({NM[p.seat[0]]})</span>
                      </td>
                      <td>{S.ps[p.id]?.tu || 0}</td>
                      <td>{S.ps[p.id]?.neg || 0}</td>
                      <td>
                        <b>{S.ps[p.id]?.pts || 0}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <PeriodTable S={S} NM={NM} np={np} />
        </>
      )}
      {/* always mounted, so a conference isn't lost by looking at another tab */}
      <div hidden={tab !== 'press'}>{press}</div>
      {tab === 'players' && (
        <>
          <PerfTable S={S} log={log} NM={NM} me={me} />
          <SubjectTable log={log} NM={NM} />
        </>
      )}
      {tab === 'graphs' && <GraphPanel S={S} log={log} NM={NM} hex={<PerfHex S={S} log={log} NM={NM} />} />}
      {tab === 'you' && (
        <>
          <div className="card">
            <b>Your rating</b>
            {rows.length ? (
              <table className="otable">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Before</th>
                    <th>After</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([s, v]) => (
                    <tr key={s}>
                      <td>
                        {subName(s)} ({v.n})
                      </td>
                      <td>{v.from.toFixed(3)}</td>
                      <td>
                        <b style={{ color: v.to - v.from >= 0 ? 'var(--ok)' : 'var(--bad)' }}>{v.to.toFixed(3)}</b>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td>Overall</td>
                    <td>{(overall?.from ?? avg('from')).toFixed(3)}</td>
                    <td>
                      <b>{(overall?.to ?? avg('to')).toFixed(3)}</b>
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <p className="mu">No rating changes for you in this match.</p>
            )}
            <WorkOnNext log={log} me={me} />
          </div>
          <MatchAdvice S={S} log={log} me={me} NM={NM} />
        </>
      )}
    </div>
  )
}
/** Your own play in this match, analyzed, with your pace and your team's alongside. */
function MatchAdvice({ S, log, me, NM }: { S: any; log: any[]; me: string; NM: Record<string, string> }) {
  const p = S.players.find((x: any) => x.id === me)
  if (!p?.seat) return null
  const T = p.seat[0],
    pace = (id: string) => {
      const pts = S.ps[id]?.pts || 0,
        n = S.heard?.[id] || 0
      return `${signed(pts)} net points in ${n} toss-ups, ${fmtP6(p6(pts, n, true))} per 6`
    }
  const mates = S.players.filter((x: any) => x.seat?.[0] === T && x.id !== me)
  const extra = [
    `Your pace: ${pace(me)}.`,
    ...mates.map((m: any) => `Teammate ${m.name}: ${pace(m.id)}.`),
    `Final score: ${NM.A} ${S.score.A}, ${NM.B} ${S.score.B}. The player is on ${NM[T]}. Bonus figures are the team’s, answered by the captain.`,
  ]
  return (
    <Advice
      title="Analysis of your match"
      what="one online team match, for one player"
      a={analyze(fromLog(log, me, T), extra)}
    />
  )
}
/** Seat order inside a team: captain first, then players 1 to 4. */
const seatNo = (s?: string) => (!s ? 9 : s.endsWith('-C') ? 0 : +s.slice(2) || 9)
const bySeat = (a: { seat: string }, b: { seat: string }) =>
  a.seat[0].localeCompare(b.seat[0]) || seatNo(a.seat) - seatNo(b.seat)
/** Your own misses from this match, ready to send to the review list. */
function WorkOnNext({ log, me }: { log: any[]; me: string }) {
  const [added, setAdded] = useState(false)
  const mine = log.filter(e => e.ev.some((x: any) => x.kind === 'tu' && x.pid === me && !x.ok)),
    negs = log.filter(e => e.ev.some((x: any) => x.kind === 'tu' && x.pid === me && x.neg)).length
  if (!mine.length) return null
  return (
    <div className="owork">
      <span className="olbl">Work on next</span>
      <div style={{ margin: '6px 0' }}>
        {negs
          ? `${negs} of your ${mine.length} miss${mine.length > 1 ? 'es were negs' : ' was a neg'}. Wait for the clue that rules out the other answers.`
          : `You missed ${mine.length} toss-up${mine.length > 1 ? 's' : ''}: ${[...new Set(mine.map(e => subName(e.sub)))].join(', ')}.`}
      </div>
      <button
        disabled={added}
        onClick={() => {
          mine.forEach(e => addToReview(e.tu))
          setAdded(true)
        }}
      >
        {added ? '✓ Added. Find them under Review on Today.' : 'Add my misses to review'}
      </button>
    </div>
  )
}
/** Captains agree on the pauses and answer times. Same propose / accept flow as the question rules. */
function TimingCard({
  S,
  isCap,
  mt,
  send,
  editable,
  NM,
  direct,
}: {
  direct?: boolean
  S: any
  isCap: boolean
  mt?: string
  send: (m: any) => void
  editable: boolean
  NM: Record<string, string>
}) {
  const [d, setD] = useState<Timing | null>(null),
    cur: Timing = S.timing || DEFAULT_TIMING,
    prop = S.tprop as { by: string; timing: Timing } | null
  return (
    <>
      <div className="card">
        <b>Timing</b>
        {TIMING_FIELDS.map(([k, l]) => (
          <div key={k} className="olist">
            <span>{l}</span>
            <b>{k === 'brk' && cur[k] % 60 === 0 ? cur[k] / 60 + ' min' : cur[k] + ' s'}</b>
          </div>
        ))}
        {!isCap && <div className="mu">Only the two captains can change these, and both have to agree.</div>}
        {isCap && !editable && (
          <div className="mu">Timing can be changed in the lobby, during a break, or while the game is paused.</div>
        )}
        {isCap && editable && !d && (
          <button onClick={() => setD(cur)}>{direct ? 'Change timing' : 'Propose different timing'}</button>
        )}
        {isCap && editable && d && (
          <div>
            {TIMING_FIELDS.map(([k, l, a, b, st, help]) => (
              <label key={k} className="mu" style={{ display: 'block', margin: '8px 0' }}>
                {l}: <b>{d[k]}s</b>
                <input
                  type="range"
                  min={a}
                  max={b}
                  step={st}
                  value={d[k]}
                  onChange={e => setD({ ...d, [k]: +e.target.value })}
                  style={{ width: '100%' }}
                />
                <span style={{ fontSize: 12 }}>{help}</span>
              </label>
            ))}
            <div className="row">
              <button
                className="p"
                onClick={() => {
                  send({ t: 'timing', timing: d })
                  setD(null)
                }}
              >
                {direct ? 'Apply' : 'Send proposal'}
              </button>
              <button onClick={() => setD(null)}>Close</button>
              <button onClick={() => setD({ ...DEFAULT_TIMING })}>Defaults</button>
            </div>
          </div>
        )}
      </div>
      {prop && (
        <div className="card" style={{ borderColor: prop.by === 'A' ? 'var(--ta)' : 'var(--tb)' }}>
          <b>Waiting for agreement</b>
          <div className="mu">
            {NM[prop.by]}’s captain proposes{' '}
            {TIMING_FIELDS.filter(([k]) => prop.timing[k] !== cur[k])
              .map(([k, l]) => `${l.toLowerCase()} ${prop.timing[k]} s`)
              .join(', ') || 'the same timing'}
            .
          </div>
          {isCap && editable && (
            <div className="row" style={{ marginTop: 6 }}>
              {prop.by !== mt && (
                <button className="p" onClick={() => send({ t: 'timing', do: 'accept' })}>
                  Accept
                </button>
              )}
              <button onClick={() => send({ t: 'timing', do: 'decline' })}>
                {prop.by === mt ? 'Withdraw' : 'Decline'}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

function Multi({
  label,
  opts,
  val,
  on,
}: {
  label: string
  opts: [string, string][]
  val: string[]
  on: (v: string[]) => void
}) {
  return (
    <details className="dd">
      <summary>
        {label}: {val.length ? val.map(v => opts.find(o => o[0] === v)?.[1] || v).join(', ') : 'any'} ▾
      </summary>
      <div className="pop">
        {opts.length ? (
          opts.map(([k, n]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={val.includes(k)}
                onChange={() => on(val.includes(k) ? val.filter(x => x !== k) : [...val, k])}
              />{' '}
              {n}
            </label>
          ))
        ) : (
          <label className="mu">None available</label>
        )}
      </div>
    </details>
  )
}
/** Captains agree on where questions come from: one proposes, the other accepts. Everyone can see the current rules. */
/** Per-question source info, worked out once (the bank has thousands of questions and is scanned for every pick and every redraw of the rules). */
const MC = new WeakMap<object, ReturnType<typeof qMeta>>()
const qMetaC = (q: Question) => {
  let m = MC.get(q)
  if (!m) {
    m = qMeta(q)
    MC.set(q, m)
  }
  return m
}
interface Facets {
  srcs: string[]
  ys: string[]
  rounds: string[]
  tps: { key: string; sub: string; label: string; n: number }[]
}
const FC = new WeakMap<object, Facets>()
/** The choices offered in the rules card, counted once per version of the bank. */
function facets(bank: Question[]): Facets {
  let f = FC.get(bank)
  if (f) return f
  const a = new Set<string>(),
    b = new Set<string>(),
    c = new Set<string>(),
    t = new Map<string, { key: string; sub: string; label: string; n: number }>()
  for (const q of bank) {
    const m = qMetaC(q)
    a.add(sourceGroup(m.src))
    b.add(ysOf(m))
    if (m.rnd) c.add(m.rnd)
    const k = tpKey(q),
      e = t.get(k)
    if (e) e.n++
    else t.set(k, { key: k, sub: q.sub, label: k.slice(k.indexOf(':') + 1), n: 1 })
  }
  const so = (x: Set<string>) => [...x].filter(Boolean).sort()
  f = { srcs: so(a), ys: so(b), rounds: so(c), tps: [...t.values()].sort((x, y) => x.label.localeCompare(y.label)) }
  FC.set(bank, f)
  return f
}
/** Years/sets and rounds that really exist in the chosen sources (and years), so picking a source narrows the other lists. */
function narrow(bank: Question[], srcs: string[], ys: string[]) {
  const y = new Set<string>(),
    rn = new Set<string>()
  for (const q of bank) {
    const m = qMetaC(q)
    if (srcs.length && !srcs.some(x => sourceMatches(m.src, x))) continue
    const k = ysOf(m)
    y.add(k)
    if (ys.length && !ys.includes(k)) continue
    if (m.rnd) rn.add(m.rnd)
  }
  return { ys: [...y].filter(Boolean).sort(), rounds: [...rn].filter(Boolean).sort() }
}
/** Search box + checkboxes for subtopics, with how many questions each one has. Only a screenful of matches is drawn at a time so it stays fast. */
function TopicPick({ F, val, subs, on }: { F: Facets; val: string[]; subs: string[]; on: (v: string[]) => void }) {
  const [q, setQ] = useState(''),
    t = q.trim().toLowerCase()
  const inSubs = (x: { sub: string }) => !subs.length || subs.includes(x.sub)
  const hits = F.tps.filter(
      x =>
        inSubs(x) &&
        (!t ||
          x.label.toLowerCase().includes(t) ||
          subName(x.sub as any)
            .toLowerCase()
            .includes(t))
    ),
    shown = hits.slice(0, 60)
  const toggle = (k: string) => on(val.includes(k) ? val.filter(x => x !== k) : [...val, k])
  const byKey = new Map(F.tps.map(x => [x.key, x] as const)),
    total = val.reduce((n, k) => n + (byKey.get(k)?.n || 0), 0)
  return (
    <details className="dd">
      <summary>
        Subtopics: {val.length ? `${val.length} selected (${total.toLocaleString()} questions)` : 'any'} ▾
      </summary>
      <div className="pop" style={{ minWidth: 260, maxHeight: 340, overflowY: 'auto' }}>
        <input
          style={{ width: '100%', boxSizing: 'border-box' }}
          placeholder="Search subtopics (e.g. genetics, kinematics)"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        {val.length > 0 && (
          <div className="row" style={{ margin: '6px 0' }}>
            {val.map(k => (
              <button type="button" key={k} className="pill" onClick={() => toggle(k)} title="Remove">
                {byKey.get(k)?.label || k.slice(k.indexOf(':') + 1)} ✕
              </button>
            ))}
            <button type="button" onClick={() => on([])}>
              Clear all
            </button>
          </div>
        )}
        <div className="mu" style={{ margin: '4px 0' }}>
          {hits.length.toLocaleString()} subtopic{hits.length === 1 ? '' : 's'}
          {subs.length ? ' in the chosen subjects' : ''}
          {hits.length > shown.length ? ` · showing the first ${shown.length}; type to narrow` : ''}
        </div>
        {shown.map(x => (
          <label key={x.key}>
            <input type="checkbox" checked={val.includes(x.key)} onChange={() => toggle(x.key)} /> {x.label}{' '}
            <span className="mu">
              · {subName(x.sub as any)} · {x.n.toLocaleString()} question{x.n === 1 ? '' : 's'}
            </span>
          </label>
        ))}
        {!hits.length && <label className="mu">No subtopic matches.</label>}
      </div>
    </details>
  )
}
/** Packets in order: the captain filters packets (source, year, round) the same way as for a normal game, then queues them. They are played one after another, each in its own question order. */
function PacketQueue({
  d,
  set,
  hidden,
  secret,
  setSecret,
}: {
  d: Rules
  set: (p: Partial<Rules>) => void
  hidden: string[]
  secret: string[]
  setSecret: (a: string[]) => void
}) {
  const [lo, setLo] = useState(1),
    [hi, setHi] = useState(10),
    masked = (k: string) => hidden.includes(k) || secret.includes(k)
  const [q, setQ] = useState(''),
    bank = store.roomBank(),
    t = q.trim().toLowerCase()
  const all = useMemo(() => {
    const m = new Map<string, { n: number; sum: number; nd: number; m: ReturnType<typeof qMetaC> }>()
    for (const x of bank) {
      const k = x.pk || ''
      if (!k) continue
      let e = m.get(k)
      if (!e) m.set(k, (e = { n: 0, sum: 0, nd: 0, m: qMetaC(x) }))
      e.n++
      if (typeof x.d === 'number') {
        e.sum += x.d
        e.nd++
      }
    }
    return m
  }, [bank])
  const hits = [...all]
      .filter(
        ([k, v]) =>
          (!d.srcs.length || d.srcs.some(s => sourceMatches(v.m.src, s))) &&
          (!d.ys.length || d.ys.includes(ysOf(v.m))) &&
          (!d.rounds.length || d.rounds.includes(v.m.rnd || '')) &&
          (!t || k.toLowerCase().includes(t))
      )
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' })),
    shown = hits.slice(0, 50)
  // random pick: packets passing the filters whose average difficulty is in range (at least 10 rated questions, so the average means something)
  const pool = hits.filter(
      ([k, v]) =>
        !d.pk.includes(k) && v.nd >= 10 && v.sum / v.nd >= Math.min(lo, hi) && v.sum / v.nd <= Math.max(lo, hi)
    ),
    steps = Array.from({ length: 19 }, (_, i) => 1 + i / 2)
  const roll = () => {
    if (!pool.length) return
    const k = pool[Math.floor(Math.random() * pool.length)][0]
    setSecret([...secret, k])
    set({ pk: [...d.pk, k] })
  }
  const add = (k: string) => (d.pk.includes(k) ? undefined : set({ pk: [...d.pk, k] })),
    del = (i: number) => set({ pk: d.pk.filter((_, j) => j !== i) }),
    mv = (i: number, by: number) => {
      const a = [...d.pk],
        j = i + by
      if (j < 0 || j >= a.length) return
      ;[a[i], a[j]] = [a[j], a[i]]
      set({ pk: a })
    }
  const total = d.pk.reduce((n, k) => n + (all.get(k)?.n || 0), 0)
  return (
    <div className="card" style={{ margin: '6px 0' }}>
      <b>Queue</b>{' '}
      <span className="mu">
        ·{' '}
        {d.pk.length
          ? `${d.pk.length} packet${d.pk.length === 1 ? '' : 's'}${d.pk.some(masked) ? '' : `, ${total.toLocaleString()} questions`}`
          : 'empty: add packets below'}
        . Subjects, subtopics and difficulty are locked; Source / Year / Round only help you find packets.
      </span>
      {d.pk.map((k, i) => (
        <div key={k} className="row" style={{ margin: '3px 0', alignItems: 'center' }}>
          <span className="mu" style={{ width: 22 }}>
            {i + 1}.
          </span>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {masked(k) ? (
              <i>Hidden packet</i>
            ) : (
              <>
                {k} <span className="mu">· {all.get(k)?.n ?? 0} Q</span>
              </>
            )}
          </span>
          <button type="button" title="Move up" disabled={!i} onClick={() => mv(i, -1)}>
            ▲
          </button>
          <button type="button" title="Move down" disabled={i === d.pk.length - 1} onClick={() => mv(i, 1)}>
            ▼
          </button>
          <button type="button" title="Remove" onClick={() => del(i)}>
            ✕
          </button>
        </div>
      ))}
      <div className="row" style={{ margin: '8px 0 0', alignItems: 'center' }}>
        <span className="mu">Random packet, average difficulty</span>
        <select value={lo} onChange={e => setLo(+e.target.value)} aria-label="Lowest average difficulty">
          {steps.map(x => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <span className="mu" style={{ flex: 'none' }}>
          to
        </span>
        <select value={hi} onChange={e => setHi(+e.target.value)} aria-label="Highest average difficulty">
          {steps.map(x => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <button type="button" disabled={!pool.length} onClick={roll}>
          🎲 Add one ({pool.length.toLocaleString()} fit)
        </button>
      </div>
      <input
        style={{ width: '100%', boxSizing: 'border-box', margin: '8px 0 4px' }}
        placeholder="Search packets by name"
        value={q}
        onChange={e => setQ(e.target.value)}
      />
      <div className="mu">
        {hits.length.toLocaleString()} packet{hits.length === 1 ? '' : 's'} match the filters
        {hits.length > shown.length ? ` · showing the first ${shown.length}; narrow the filters or search` : ''}
      </div>
      <div style={{ maxHeight: 260, overflowY: 'auto' }}>
        {shown.map(([k, v]) => (
          <div key={k} className="row" style={{ margin: '2px 0', alignItems: 'center' }}>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {k}{' '}
              <span className="mu">
                · {v.n} Q{v.nd ? ` · avg ${(v.sum / v.nd).toFixed(1)}` : ''}
              </span>
            </span>
            <button type="button" disabled={d.pk.includes(k) && !masked(k)} onClick={() => add(k)}>
              {d.pk.includes(k) && !masked(k) ? 'Queued' : '＋ Add'}
            </button>
          </div>
        ))}
      </div>
      {hits.length > 0 && (
        <button
          type="button"
          style={{ marginTop: 6 }}
          onClick={() => set({ pk: [...d.pk, ...hits.map(h => h[0]).filter(k => !d.pk.includes(k))].slice(0, 80) })}
        >
          Add all {hits.length > 80 ? 'first 80 ' : ''}matching
        </button>
      )}
    </div>
  )
}
function RulesCardInner({
  S,
  isCap,
  mt,
  send,
  editable = true,
  direct,
}: {
  direct?: boolean
  S: any
  isCap: boolean
  mt?: string
  send: (m: any) => void
  editable?: boolean
}) {
  const [secret, setSecret] = useState<string[]>([]),
    [d, setD] = useState<Rules | null>(null),
    rules: Rules = S.rules || DEFAULT_RULES,
    prop = S.prop as { by: string; rules: Rules } | null
  const F = facets(store.roomBank()),
    NR = d ? narrow(store.roomBank(), d.srcs, d.ys) : { ys: F.ys, rounds: F.rounds },
    opts = (a: string[], cur: string[]) =>
      [...new Set([...a, ...cur].filter(Boolean))]
        .sort((x, y) => x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }))
        .map(x => [x, x] as [string, string])
  const set = (p: Partial<Rules>) => setD({ ...d!, ...p }),
    lv = Array.from({ length: 19 }, (_, i) => 1 + i / 2)
  return (
    <div className="card">
      <b>Question rules</b>
      {(
        [
          ['Source', MODES.find(m => m[0] === rules.mode)?.[1] || rules.mode],
          ['Subjects', rules.subs.length ? rules.subs.map(x => subName(x as any)).join(', ') : 'All six'],
          ['Source set · year · round', [...rules.srcs, ...rules.ys, ...rules.rounds].join(', ') || 'Any'],
          ['Subtopics', rules.tps.length ? `${rules.tps.length} chosen` : 'Any'],
          ['Difficulty', `${rules.dMin} to ${rules.dMax}`],
          ['Order', rules.ino ? 'Packets in order' : 'Random'],
          ['Queued packets', rules.ino && rules.pk?.length ? String(rules.pk.length) : 'None'],
        ] as [string, string][]
      ).map(([l, v]) => (
        <div key={l} className="orow">
          <b>{l}</b>
          <div className="mu">{v}</div>
        </div>
      ))}
      {prop && (
        <div className="card" style={{ borderColor: prop.by === 'A' ? 'var(--ta)' : 'var(--tb)' }}>
          <div className="mu">
            {S.names?.[prop.by] || 'Team ' + prop.by}’s captain proposes: {rulesText(prop.rules)}
          </div>
          {isCap && editable && (
            <div className="row" style={{ marginTop: 6 }}>
              {prop.by !== mt && (
                <button className="p" onClick={() => send({ t: 'rules', do: 'accept' })}>
                  Accept
                </button>
              )}
              <button onClick={() => send({ t: 'rules', do: 'decline' })}>
                {prop.by === mt ? 'Withdraw' : 'Decline'}
              </button>
            </div>
          )}
        </div>
      )}
      {isCap && !d && editable && (
        <button onClick={() => setD(rules)}>{direct ? 'Change rules' : 'Propose different rules'}</button>
      )}
      {isCap && !editable && (
        <div className="mu">
          Question rules can be changed in the lobby, during a break, or while the game is paused.
        </div>
      )}
      {!isCap && <div className="mu">Only the two captains can change these, and both have to agree.</div>}
      {isCap && editable && d && (
        <div>
          <label style={{ display: 'block', margin: '6px 0' }}>
            <input type="checkbox" checked={d.ino} onChange={e => set({ ino: e.target.checked })} />{' '}
            <b>Play packets in order</b>{' '}
            <span className="mu">
              · pick packets with the filters below and queue them; each is read in its own order, then the next
            </span>
          </label>
          <fieldset
            disabled={d.ino}
            style={{ border: 0, padding: 0, margin: 0, opacity: d.ino ? 0.45 : 1 }}
            title={d.ino ? 'Locked while playing packets in order' : undefined}
          >
            <div className="row" style={{ margin: '6px 0' }}>
              <select value={d.mode} onChange={e => set({ mode: e.target.value as Rules['mode'] })}>
                {MODES.map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
              <Multi label="Subjects" opts={ALL_SUBJECTS as any} val={d.subs} on={v => set({ subs: v })} />
            </div>
          </fieldset>
          <div className="row" style={{ margin: '6px 0' }}>
            <Multi
              label="Source"
              opts={opts(F.srcs, d.srcs)}
              val={d.srcs}
              on={v => {
                const n = narrow(store.roomBank(), v, []),
                  ys = d.ys.filter(x => !v.length || n.ys.includes(x)),
                  n2 = narrow(store.roomBank(), v, ys)
                set({ srcs: v, ys, rounds: d.rounds.filter(x => !v.length || n2.rounds.includes(x)) })
              }}
            />
            <Multi
              label="Year/set"
              opts={opts(d.srcs.length || d.ys.length ? NR.ys : F.ys, d.ys)}
              val={d.ys}
              on={v => {
                const n2 = narrow(store.roomBank(), d.srcs, v)
                set({ ys: v, rounds: d.rounds.filter(x => !v.length || n2.rounds.includes(x)) })
              }}
            />
            <Multi
              label="Round"
              opts={opts(d.srcs.length || d.ys.length ? NR.rounds : F.rounds, d.rounds)}
              val={d.rounds}
              on={v => set({ rounds: v })}
            />
            <fieldset
              disabled={d.ino}
              style={{ display: 'inline-block', border: 0, padding: 0, margin: 0, opacity: d.ino ? 0.45 : 1 }}
              title={d.ino ? 'Locked while playing packets in order' : undefined}
            >
              <TopicPick F={F} val={d.tps} subs={d.subs} on={v => set({ tps: v })} />
            </fieldset>
          </div>
          {d.ino && (
            <PacketQueue
              d={d}
              set={set}
              hidden={[...(rules.pk || []), ...(prop?.rules.pk || [])]}
              secret={secret}
              setSecret={setSecret}
            />
          )}
          <fieldset
            disabled={d.ino}
            style={{ border: 0, padding: 0, margin: 0, opacity: d.ino ? 0.45 : 1 }}
            title={d.ino ? 'Locked while playing packets in order' : undefined}
          >
            <div className="row" style={{ margin: '6px 0' }}>
              <label className="mu">
                Easiest
                <select style={{ width: '100%' }} value={d.dMin} onChange={e => set({ dMin: +e.target.value })}>
                  {lv.map(x => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label className="mu">
                Hardest
                <select style={{ width: '100%' }} value={d.dMax} onChange={e => set({ dMax: +e.target.value })}>
                  {lv.map(x => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <details style={{ margin: '6px 0' }}>
              <summary className="mu">Per-subject mix and difficulty (optional)</summary>
              <div className="mu" style={{ margin: '4px 0' }}>
                “Share” is the relative share of toss-ups from that subject (leave empty for equal shares; 0 = never). A
                subject’s own range replaces the general range for that subject.
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Share %</th>
                    <th>Easiest</th>
                    <th>Hardest</th>
                  </tr>
                </thead>
                <tbody>
                  {ruleSubs(d).map(sb => {
                    const rg = d.sd[sb]
                    return (
                      <tr key={sb}>
                        <td>{subName(sb)}</td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            style={{ width: 70 }}
                            value={d.mix[sb] ?? ''}
                            placeholder="rest"
                            onChange={e => {
                              const m = { ...d.mix }
                              if (e.target.value === '') delete m[sb]
                              else m[sb] = +e.target.value
                              set({ mix: m })
                            }}
                          />
                        </td>
                        {[0, 1].map(i => (
                          <td key={i}>
                            <select
                              value={rg ? rg[i] : ''}
                              onChange={e => {
                                const sd = { ...d.sd },
                                  cur: [number, number] = sd[sb] ? ([...sd[sb]] as [number, number]) : [d.dMin, d.dMax]
                                if (e.target.value === '') delete sd[sb]
                                else {
                                  cur[i] = +e.target.value
                                  sd[sb] = cur
                                }
                                set({ sd })
                              }}
                            >
                              <option value="">general</option>
                              {lv.map(x => (
                                <option key={x} value={x}>
                                  {x}
                                </option>
                              ))}
                            </select>
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <button onClick={() => set({ sd: {}, mix: {} })}>Reset per-subject settings</button>
            </details>
          </fieldset>
          <label style={{ display: 'block', margin: '8px 0' }}>
            <input type="checkbox" checked={!!d.po} onChange={e => set({ po: e.target.checked })} />{' '}
            <b>Only toss-up + bonus pairs</b> <span className="mu">· skip toss-ups that have no bonus</span>
          </label>
          <label style={{ display: 'block', margin: '8px 0' }}>
            <input type="checkbox" checked={!!d.to} onChange={e => set({ to: e.target.checked })} />{' '}
            <b>Toss-ups only</b>{' '}
            <span className="mu">· no bonuses are played: a correct toss-up goes straight to the next one</span>
          </label>
          <div className="row">
            <button
              className="p"
              onClick={() => {
                send({ t: 'rules', rules: d })
                setD(null)
              }}
            >
              {direct ? 'Apply' : 'Send proposal'}
            </button>
            <button onClick={() => setD(null)}>Close</button>
          </div>
          <div className="mu" style={{ marginTop: 6 }}>
            Any subject can be chosen (even ones you can’t play alone); the host’s browser picks the questions. Choosing
            subtopics limits play to those subtopics (and only the subjects they belong to). If no uploaded question
            fits, an AI-written one (🤖) is used instead.
          </div>
        </div>
      )}
    </div>
  )
}

/** The rules card only redraws when something it shows changes, not on every clock tick of the game. */
export const RulesCard = memo(
  RulesCardInner,
  (a, b) =>
    a.editable === b.editable &&
    a.isCap === b.isCap &&
    a.direct === b.direct &&
    a.mt === b.mt &&
    JSON.stringify([a.S.rules, a.S.prop, a.S.names]) === JSON.stringify([b.S.rules, b.S.prop, b.S.names])
)

/** Lets a signed-in player invite friends; they see it on their home screen (invites expire after 10 minutes). */
function Invite({ code }: { code: string }) {
  const [fr, setFr] = useState<Friend[] | null>(null),
    [sent, setSent] = useState<string[]>([]),
    [err, setErr] = useState('')
  const load = () =>
    social()
      .then(s => {
        setFr(s.friends)
        setErr('')
      })
      .catch(e => setErr(e.message))
  useEffect(() => {
    load()
  }, [])
  const send = async (n: string) => {
    try {
      await invite(n, code)
      setSent(x => [...x, n])
    } catch (e: any) {
      setErr(e.message)
    }
  }
  return (
    <details className="oinv" open>
      <summary>
        <b>Your friends</b>
      </summary>
      {err && (
        <div className="no" style={{ border: 0, fontSize: 14 }}>
          {err}
        </div>
      )}
      {!fr ? (
        <div className="mu">Loading…</div>
      ) : !fr.length ? (
        <div className="mu">You have no friends added yet. Add some from the Friends screen on the home page.</div>
      ) : (
        fr.map(f => (
          <div key={f.name} className="row" style={{ margin: '6px 0' }}>
            <span style={{ flex: 3 }}>
              <span style={{ color: f.online ? 'var(--ok)' : 'var(--mu)' }}>●</span> @{f.name}
              <ModBadge name={f.name} /> <span className="mu">{f.online ? 'online' : 'offline'}</span>
            </span>
            <button disabled={sent.includes(f.name)} onClick={() => send(f.name)}>
              {sent.includes(f.name) ? 'Invited' : 'Invite'}
            </button>
          </div>
        ))
      )}
      <button style={{ marginTop: 6 }} onClick={load}>
        Refresh
      </button>
    </details>
  )
}
