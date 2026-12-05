import { sourceGroup } from './engine'
import { useEffect, useRef, useState } from 'react'
import { bonusChoices, bonusD, readText, readTimes, showWords } from './read'
import { TypedBox } from './typed'
import { Tex } from './tex'
import { isRated, Match } from './match'
import { meme } from './memes'
import { coach, getCode, setCode, store } from './platform'
import { clamp, confOf, expected, gen, qMeta, topic, upd } from './engine'
import { cleanRules, DEFAULT_RULES, DEFAULT_TIMING, MODES, PERIOD_OPTS, periodLabel, periodName, picksPackets, rulesText, selectFromBank, TIMING_FIELDS, timingText, ysOf, type Rules, type Timing } from './rules'
import type { Question } from './types'
import { askText, toast } from './dialog'
import { invite, loadMods, sendReport, social, useUser, type Friend } from './account'
import { ModBadge } from './badge'
import { ALL_SUBJECTS, subName, type Profile } from './types'

const BASE = ((import.meta.env.VITE_AI_PROXY_URL as string) || '').replace(/^http/, 'ws').replace(/\/$/, '')
const ab: Record<string, string> = { math: 'math', physics: 'physics', biology: 'bio', chemistry: 'chem', 'earth-space': 'earth', energy: 'energy' }
const EMOJIS = ['😀', '😂', '🤣', '😊', '😎', '🤔', '😅', '😬', '😭', '😤', '🙌', '👏', '👍', '👎', '🔥', '⚡', '💯', '🎉', '🏆', '🧠', '💡', '🔬', '🧪', '🧬', '🧮', '🚀', '🌍', '⚛️', '❤️', '✅', '❌', '⏰']
const SHORT: [RegExp, string][] = [[/:\)/g, '🙂'], [/:D(?![a-z])/g, '😄'], [/:\(/g, '🙁'], [/;\)/g, '😉'], [/:P(?![a-z])/gi, '😛'], [/<3/g, '❤️'], [/:fire:/g, '🔥'], [/:brain:/g, '🧠'], [/:gg:/g, '🏆'], [/:clap:/g, '👏'], [/:lol:/g, '😂'], [/:ok:/g, '👍']]
/** Turns :) :D <3 :fire: and similar into emoji. */
const emo = (t: string) => SHORT.reduce((a, [r, e]) => a.replace(r, e), t)
const label = (s: string) => s.replace('-C', '-Captain')
const mm = (ms: number) => { const s = Math.ceil(Math.max(0, ms) / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }

export default function TeamGame({ P, user, auto, getP, mutate, exit }: { P: Profile; user: string; auto?: string; getP: () => Profile; mutate: (f: (P: Profile) => void) => void; exit: () => void }) {
  const [rc, setRc] = useState(''), [go, setGo] = useState<{ code: string; name: string } | null>(null)
  const join = async (c: string) => {
    if (!getCode()) { const a = await askText('Access password', 'Enter the site password.', 'password'); if (!a) return; setCode(a) }
    let n = user || P.name; if (!n) n = (await askText('Your name', 'Shown to other players.')) || ''; if (!n) return
    setGo({ code: c.toUpperCase(), name: n })
  }
  useEffect(() => { void loadMods(); if (auto) join(auto) }, [])
  if (go) return <Room {...go} getP={getP} mutate={mutate} exit={() => setGo(null)} />
  return <><div className="row"><button onClick={exit}>← Home</button></div><h1>Team game</h1>
    {!BASE ? <div className="card">Online team games need the Cloudflare server. Set the <code>AI_PROXY_URL</code> repository variable and redeploy.</div> :
      <div className="card"><div className="mu">Create a room and share the code, or enter one. Everyone can be on a different device. Up to 5 per team; the host sets team sizes and half length.</div>
        <div className="row" style={{ marginTop: 10 }}><button className="p" onClick={() => join(Math.random().toString(36).slice(2, 6))}>Create room</button><input placeholder="Room code" maxLength={8} value={rc} onChange={e => setRc(e.target.value)} /><button onClick={() => rc && join(rc)}>Join</button></div></div>}</>
}

const tabsDef: [string, string][] = [['game', '🎮 Game'], ['score', '📊 Scoreboard'], ['log', '📜 Question log'], ['rules', '⚙️ Rules & timing']]
const PERIOD_MIN = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30]
const reportedKeys = (): string[] => { try { return JSON.parse(localStorage.getItem('bl-reported-question-keys') || '[]') } catch { return [] } }
const ansLine = (q: any, k: any) => q.choices ? `${k}) ${q.choices[k] ?? ''}` : String(k)
const qText = (tu: string, ch?: Record<string, string> | null) => tu + (ch ? '\n' + Object.entries(ch).map(([k, v]) => `${k}) ${v}`).join('\n') : '')
/** A player's average rating over the subjects they have a rating in (shown next to their name). */
function EloTag({ v }: { v: number | null | undefined }) { return v == null ? null : <span className="elo" title="Average rating across this player's rated subjects">★{v.toFixed(2)}</span> }

function Room({ code, name, getP, mutate, exit }: { code: string; name: string; getP: () => Profile; mutate: (f: (P: Profile) => void) => void; exit: () => void }) {
  const ws = useRef<WebSocket>(), [me, setMe] = useState(''), [S, setS] = useState<any>(null), [pv, setPv] = useState<any>(null), [rv, setRv] = useState<any>(null), [tuv, setTuv] = useState<any>(null), [tuAns, setTuAns] = useState('')
  const [ex, setEx] = useState(''), [ping, setPing] = useState(0), [err, setErr] = useState(''), [chat, setChat] = useState<any[]>([]), [text, setText] = useState(''), [, tk] = useState(0), [panel, setPanel] = useState<string | null>(null), [emoOpen, setEmoOpen] = useState(false), [res, setRes] = useState<any>(null)
  const [tab, setTab] = useState<'main' | 'team'>('main'), user = useUser(), [un, setUn] = useState({ main: 0, team: 0, mm: 0, tm: 0 })
  const [page, setPage] = useState('game'), [qlog, setQlog] = useState<any[]>([]), [rd, setRd] = useState<Record<string, { from: number; to: number; n: number }>>({}), [reported, setReported] = useState<number[]>([]), [auto, setAuto] = useState(() => { try { return localStorage.getItem('bl-chat-auto') !== '0' } catch { return true } })
  const recv = useRef(performance.now()), R = useRef<any>({}), src = useRef<Match>(), chatBox = useRef<HTMLDivElement>(null), gidRef = useRef(0), applied = useRef<Record<number, { sub: string; dr: number; dn: number; tu: number; ok: number; neg: number; tm: number }>>({}), myEloSent = useRef<any>(undefined)
  R.current = { S, me, tab, page }
  const send = (m: any) => { if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m)) }
  const used = useRef(new Set<string>()), cnt = useRef(0), aiq = useRef<Record<string, Question[]>>({})
  /** Host's browser picks the next question from the rules both captains agreed on. */
  const pickQ = async (R: Rules, rep?: any): Promise<Question | undefined> => {
    const ok = store.allowed().map(x => x[0]), want = R.subs.filter(s => ok.includes(s)), subs = rep ? [rep.sub] : want.length ? want : store.subjects(), sub0 = subs[cnt.current++ % subs.length]
    const order = [sub0, ...subs.filter(s => s !== sub0)], useBank = R.mode === 'bank' || picksPackets(R) || !!rep || Math.random() < .5
    const hit = useBank && !(R.mode === 'ai' && !rep) ? selectFromBank(R, store.bank(), order, used.current, qMeta, rep) : undefined
    if (hit) return hit
    // nothing in the bank fits (or AI-only): have the AI write one at the requested difficulty (flagged 🤖)
    const sub = sub0, full = R.dMin <= 1 && R.dMax >= 10, mid = Math.round((R.dMin + R.dMax) / 2)
    const diffs = rep ? [Math.round(rep.d)] : full ? (src.current ||= new Match({ kind: 'prac', getP, mutate })).diffs(sub) : [R.dMin, mid, mid, R.dMax], key = sub + R.dMin + R.dMax
    if (rep) return (await gen(sub, diffs))[0]
    const Q = (aiq.current[key] ||= []); if (!Q.length) Q.push(...await gen(sub, diffs)); else if (Q.length < 2) gen(sub, diffs).then(a => Q.push(...a)).catch(() => {})
    return Q.shift()
  }
  const hostNeed = async (rules?: any, rep?: any) => {
    setErr(''); let q: any = null
    try { q = await pickQ(cleanRules(rules || R.current.S?.rules), rep) } catch { /* handled below */ }
    if (q) { used.current.add(q.tu); send({ t: rep ? 'rq' : 'q', q }) } else setErr('Couldn’t get a question (check your connection / Groq setup).')
  }
  /** True when a chat message pings this player: @name, @first-name, @A-1 / @A-C / @A-Captain (your seat), or @all / @everyone / @here. */
  const mine = (txt: string) => { const { S: s, me: id } = R.current, seat = s?.players.find((p: any) => p.id === id)?.seat, low = name.toLowerCase()
    const tags = [low, low.split(/\s+/)[0], ...(seat ? [label(seat).toLowerCase(), String(seat).toLowerCase()] : []), 'all', 'everyone', 'here'].filter(Boolean)
    return [...txt.toLowerCase().matchAll(/@([\w-]+)/g)].some(x => tags.includes(x[1])) }
  const beep = () => { try { const A = new (window.AudioContext || (window as any).webkitAudioContext)(), o = A.createOscillator(), g = A.createGain(); o.type = 'sine'; o.frequency.value = 880; g.gain.value = .08; o.connect(g); g.connect(A.destination); o.start(); o.frequency.setValueAtTime(1175, A.currentTime + .09); o.stop(A.currentTime + .2); setTimeout(() => A.close(), 400) } catch { /* sound is optional */ } }
  /** The game's final ruling on a question arrived: update THIS player's ratings from what they did on it (toss-up buzzes, and the bonus if they were captain). */
  const applyElo = (m: any) => {
    const id = R.current.me, mineEv = (m.evs || []).filter((e: any) => e.pid === id), mineMiss = (m.miss || []).filter((e: any) => e.pid === id), q = m.q
    if (m.gid !== gidRef.current) { gidRef.current = m.gid; setRd({}); applied.current = {} }
    if ((!mineEv.length && !mineMiss.length) || !isRated(q)) return
    const a = { sub: q.sub, dr: 0, dn: 0, tu: 0, ok: 0, neg: 0, tm: 0 }; let first: number | null = null, last = 0
    mutate(P => {
      const run = (kind: string, ok: boolean, neg: boolean, early: number, wf: number) => {
        const r0 = P.r[q.sub] ?? 5, n = P.n[q.sub] || 0; if (first === null) first = r0
        if (kind === 'tu') {
          const sp = early < 1 ? .55 + .45 * (1 - early) : .4 * (1 - wf), k = .6 / (1 + n / 18)
          P.st.tu++; P.st.tm += sp; if (ok) P.st.ok++; if (neg) P.st.neg++; a.tu++; a.tm += sp; if (ok) a.ok++; if (neg) a.neg++; topic(P, q.sub, q.topic, ok)
          if (ok) upd(P, q.sub, q.d, Math.max(expected(r0, q.d), .55 + .45 * sp), k); else upd(P, q.sub, q.d, neg ? -.12 : .05, k)
          P.confidence ||= {}; P.confidence[q.sub] = confOf(P.n[q.sub] || 0); a.dn++
        } else { const e = expected(r0, bonusD(q)); P.r[q.sub] = +clamp(r0 + (.45 / (1 + n / 18)) * ((ok ? .9 : .05) - e), 0, 10).toFixed(3) }
        last = P.r[q.sub] ?? 5
      }
      for (const e of mineEv) run(e.kind, !!e.ok, !!e.neg, typeof e.early === 'number' ? e.early : 1, e.wf || 0)
      for (const e of mineMiss) run(e.kind, false, false, 1, 1)
    })
    if (first === null) return
    a.dr = +(last - first).toFixed(3); applied.current[m.qn] = a
    setRd(o => ({ ...o, [q.sub]: { from: o[q.sub]?.from ?? first!, to: last, n: (o[q.sub]?.n || 0) + 1 } }))
  }
  const doReport = async (m: any) => {
    const rep = { ...m.rep, note: m.rep.note }, keys = reportedKeys()
    try { const l = JSON.parse(localStorage.getItem('bl-question-reports') || '[]'); l.push(rep); localStorage.setItem('bl-question-reports', JSON.stringify(l)) } catch { /* storage full */ }
    if (!keys.includes(rep.tu)) { keys.push(rep.tu); try { localStorage.setItem('bl-reported-question-keys', JSON.stringify(keys)) } catch { /* ignore */ } }
    let sent = false; try { await sendReport(rep); sent = true } catch { /* server not reachable: the local copy remains */ }
    let rev = 0; const a = applied.current[m.qn]  // a rating change this question already caused is taken back
    if (a) { rev = a.dr; mutate(P => { P.r[a.sub] = +clamp((P.r[a.sub] ?? 5) - a.dr, 0, 10).toFixed(3); P.n[a.sub] = Math.max(0, (P.n[a.sub] || 0) - a.dn); P.st.tu = Math.max(0, P.st.tu - a.tu); P.st.ok = Math.max(0, P.st.ok - a.ok); P.st.neg = Math.max(0, P.st.neg - a.neg); P.st.tm = Math.max(0, P.st.tm - a.tm) }); delete applied.current[m.qn]; setRd(o => o[a.sub] ? { ...o, [a.sub]: { ...o[a.sub], to: o[a.sub].to - a.dr } } : o) }
    setReported(r => [...r, m.qn * 10 + (m.w === 'bn' ? 1 : 0)])
    toast((rev ? `Reported; your rating change of ${rev >= 0 ? '+' : ''}${rev.toFixed(3)} was reversed.` : 'Question reported.') + (sent ? ' Moderators can see it.' : ' Saved in this browser (the server was not reachable).'))
  }
  const reportQ = async (qn: number, w: 'tu' | 'bn', tu: string) => {
    if (reported.includes(qn * 10 + (w === 'bn' ? 1 : 0))) return toast('You already reported this.')
    const note = await askText(w === 'tu' ? 'Report this toss-up' : 'Report this bonus', 'Describe the issue (incorrect answer, typo, ambiguity, difficulty, etc.). Your rating change from this question, if any, is reversed.'); if (note === null) return
    send({ t: 'rep', qn, w, note })
  }
  useEffect(() => {
    const w = new WebSocket(`${BASE}/room/${code}?c=${encodeURIComponent(getCode() || '')}&n=${encodeURIComponent(name)}`); ws.current = w
    w.onmessage = e => {
      const m = JSON.parse(e.data)
      if (m.t === 'hello') { setMe(m.id); R.current.me = m.id }
      else if (m.t === 'state') { recv.current = performance.now(); setS(m); if (m.phase === 'over' && R.current.S?.phase !== 'over') setPage('recap') }
      else if (m.t === 'read') { setPv(m); setRv(null); setEx(''); if (m.kind === 'tu' && !m.reread) { setTuv(m); setTuAns('') } }
      else if (m.t === 'reveal') { setRv(m); setTuAns(m.q.choices ? `${m.q.ans}) ${m.q.choices[m.q.ans]}` : String(m.q.ans)); const { S: s, me: id } = R.current
        if (s?.host === id) coach(`Explain to a high-school Science Bowl student how to solve this ${m.q.sub} question step by step, with a speed tip. Write formulas as $...$ LaTeX with ordinary single backslashes (\\frac, not \\\\frac), never put LaTeX outside $...$, and write everything else as plain text, under 150 words.\nQuestion: ${m.q.tu}\nChoices: ${m.q.choices ? Object.entries(m.q.choices).map(([k, v]) => `${k}) ${v}`).join(' ') : 'none'}\nCorrect: ${m.q.ans}\nReference: ${m.q.ex || ''}`).then(t => send({ t: 'ex', text: t })).catch(() => {}) }
      else if (m.t === 'res') { setRes({ ok: m.ok, name: m.name, neg: m.neg, k: m.k, qn: R.current.S?.qn }); if (m.ok && m.ans) setTuAns(m.ans); if (m.neg) meme('neg', m.name); else if (m.ok && m.early < 1) meme(m.early < .3 ? 'fast' : 'interrupt', m.name) }
      else if (m.t === 'ex') setEx(m.text)
      else if (m.t === 'err') setErr(m.text)
      else if (m.t === 'need') hostNeed(m.rules, m.replace)
      else if (m.t === 'pong') setPing(Math.round(performance.now() - m.c))
      else if (m.t === 'logs') setQlog(m.list || [])
      else if (m.t === 'log') setQlog(l => { const i = l.findIndex(x => x.qn === m.e.qn); return i < 0 ? [...l, m.e].sort((a, b) => a.qn - b.qn) : l.map((x, j) => j === i ? m.e : x) })
      else if (m.t === 'logdel') setQlog(l => l.filter(x => x.qn !== m.qn))
      else if (m.t === 'final') applyElo(m)
      else if (m.t === 'repq') doReport(m)
      else if (m.t === 'reset') { setPv(null); setRv(null); setTuv(null); setTuAns(''); setRes(null); setEx(''); setQlog([]); setRd({}); setReported([]); applied.current = {}; setPage('game') }
      else if (m.t === 'chat') {
        const ping = !m.sys && m.from !== name && mine(m.text), other = R.current.tab !== m.scope || R.current.page !== 'game'
        setChat(c => [...c.slice(-200), m]); if (ping) beep()
        if (other) setUn(u => ({ ...u, [m.scope]: u[m.scope as 'main'] + 1, ...(ping ? { [m.scope === 'main' ? 'mm' : 'tm']: u[m.scope === 'main' ? 'mm' : 'tm'] + 1 } : {}) }))
      }
    }
    w.onclose = () => setErr('Couldn’t connect or the connection dropped. Check the password and that this site is allowed in wrangler.toml.')
    const a = setInterval(() => send({ t: 'ping', c: performance.now() }), 3000), b = setInterval(() => tk(x => x + 1), 100)
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) { e.preventDefault(); send({ t: 'buzz' }) } }
    addEventListener('keydown', kd); return () => { clearInterval(a); clearInterval(b); removeEventListener('keydown', kd); w.close() }
  }, [])
  // average rating of every subject this player has a rating in, shared so it shows next to their name
  const myElo = (() => { const P = getP(), ok = store.allowed().map(x => x[0]).filter(s => P.diag?.[s] || (P.n[s] || 0) > 0); return ok.length ? +(ok.reduce((a, s) => a + (P.r[s] ?? 5), 0) / ok.length).toFixed(2) : null })()
  useEffect(() => { if (me && myEloSent.current !== myElo + '|' + me) { myEloSent.current = myElo + '|' + me; send({ t: 'elo', v: myElo }) } })
  useEffect(() => { if (auto && chatBox.current) chatBox.current.scrollTop = chatBox.current.scrollHeight }, [chat.length, tab, auto, page, S?.phase])
  const setAutoP = (v: boolean) => { setAuto(v); try { localStorage.setItem('bl-chat-auto', v ? '1' : '0') } catch { /* ignore */ } }
  if (!S) return <><div className="row"><button onClick={exit}>← Leave</button></div><div className="card mu">{err || 'Connecting…'}</div></>
  const pl: any[] = S.players, my = pl.find(p => p.id === me), seat: string | null = my?.seat || null, mt = seat?.[0], isCap = !!seat?.endsWith('-C'), isHost = S.host === me
  const NM: Record<string, string> = S.names || { A: 'Team A', B: 'Team B' }, np: number = S.np || 2, eloOf = (n: string) => pl.find(p => p.name === n)?.elo
  const running = ['read', 'win', 'ans', 'bgap', 'bonus'].includes(S.st) && !S.paused
  const el = S.el + (running ? performance.now() - recv.current : 0), clock = S.clock - (S.run ? performance.now() - recv.current : 0)
  const rx = readText(pv?.q.tu || '', pv?.q.choices || null), words = rx.words, times = readTimes(rx.text, S.cfg.wpm)
  const n = S.st === 'ans' && S.intr ? S.bi : S.st === 'read' || S.st === 'bonus' ? times.filter(x => x <= el).length : words.length
  const shown = ['read', 'win', 'ans', 'bgap', 'bonus', 'gap'].includes(S.st) ? showWords(words, n, rx.starts) : ''
  const canBuzz = !!seat && ['read', 'win'].includes(S.st) && !S.locked.includes(mt) && !S.paused
  const cfg = (k: string, v: number) => send({ t: 'cfg', cfg: { ...S.cfg, [k]: v } })
  const dot = ping < 100 ? '#2fb344' : ping < 250 ? '#e0a800' : '#d64545'
  const seatsOf = (T: string) => Array.from({ length: T === 'A' ? S.cfg.sizeA : S.cfg.sizeB }, (_, i) => T + '-' + (i || 'C'))
  const amAns = S.st === 'ans' && S.buzzer === me, capBonus = S.st === 'bonus' && isCap && mt === S.won, readDone = el >= (S.rd || 0)
  const elig = (S.items || []).filter((it: any) => !it.ch && ((it.team === mt && !it.ok) || (it.team !== mt && it.ok)))
  const doChallenge = async (it: any) => { const reason = await askText('Challenge', 'Briefly say why this ruling is wrong (optional). The game clock is paused until the AI rules.'); if (reason !== null) { send({ t: 'challenge', id: it.id, reason }); setPanel(null) } }
  const chPanel = <div style={{ marginTop: 8 }}>{S.reviewing ? <span className="mu">⚖ The AI is reviewing a challenge…</span> : elig.length ? elig.map((it: any) => <button key={it.id} className="seatbtn" style={{ borderColor: it.team === 'A' ? 'var(--ta)' : 'var(--tb)', color: it.team === 'A' ? 'var(--ta)' : 'var(--tb)' }} onClick={() => doChallenge(it)}>{ab[it.sub] || it.sub} {it.kind === 'tu' ? 't/u' : 'bonus'} · {it.team === mt ? 'your team’s' : `${NM[it.team]}’s`} answer ({it.ok ? 'marked correct' : 'marked incorrect'})</button>) : <span className="mu">Nothing to challenge. You can challenge your team’s incorrect answers or the other team’s correct ones.</span>}</div>
  const rpPanel = <div style={{ marginTop: 8 }}><div className="row"><button onClick={() => send({ t: 'replace', kind: 'tu' })}>Replace toss-up</button><button disabled={!S.won} onClick={() => send({ t: 'replace', kind: 'bonus' })}>Replace bonus</button></div><div className="mu" style={{ marginTop: 6 }}>Both captains must pick the same one. {NM.A}: {S.rq.A || '—'} · {NM.B}: {S.rq.B || '—'}{S.repl ? ' · finding a question…' : ''}</div></div>
  const msgs = chat.filter(c => c.scope === tab), pick = (t: 'main' | 'team') => { setTab(t); setUn(u => ({ ...u, [t]: 0, [t === 'main' ? 'mm' : 'tm']: 0 })) }
  const bub = (a: number, r: number) => <>{a > 0 && <span className="bub y">{a}</span>}{r > 0 && <span className="bub r">{r}</span>}</>
  const goPage = (p: string) => { setPage(p); if (p === 'game') setUn(u => ({ ...u, [tab]: 0, [tab === 'main' ? 'mm' : 'tm']: 0 })) }
  const over = S.phase === 'over', pages = over ? [...tabsDef, ['recap', '🏁 Match recap']] : tabsDef
  const clockNote = S.paused ? 'PAUSED' : S.reviewing ? 'clock stopped · challenge review' : S.repl ? 'clock stopped · replacing question' : S.phase === 'play' && !S.run && ['gap', 'load', 'wait'].includes(S.st) ? (S.st === 'gap' ? `clock stopped between questions (under 2:00 left)` : 'clock stopped') : ''
  const rptBusy = (qn: number, w: 'tu' | 'bn') => reported.includes(qn * 10 + (w === 'bn' ? 1 : 0))
  /** Compact scoreboard: team totals and the player table. */
  const scoreHead = <div className="card"><div className="row" style={{ textAlign: 'center' }}><div style={{ color: 'var(--ta)' }}><div className="big">{S.score.A}</div>{NM.A}</div><div><div className="big">{S.phase === 'lobby' ? 'Lobby' : S.phase === 'over' ? 'Final' : mm(S.phase === 'break' ? S.rem : clock)}</div><div className="mu">{S.phase === 'play' ? periodLabel(np, S.half) : S.phase === 'break' ? 'Break' : ''}{clockNote ? (S.phase === 'play' ? ' · ' : '') + clockNote : ''}</div></div><div style={{ color: 'var(--tb)' }}><div className="big">{S.score.B}</div>{NM.B}</div></div></div>
  const playerTable = (full: boolean) => <div className="card sbt2"><table><thead><tr><th>Player</th><th title="Toss-ups answered correctly">TU</th><th title="Negs (wrong interrupts)">Neg</th>{full && <th title="Average rating">★</th>}<th title="Points scored">Pts</th></tr></thead>
    {(['A', 'B'] as const).map(T => <tbody key={T} className={'t' + T}><tr className="th"><td colSpan={full ? 4 : 3}><b>{NM[T]}</b><span className="mu"> · {T === 'A' ? 'red' : 'blue'} · bonus {S.bp?.[T] || 0} pts</span></td><td className="tot">{S.score[T]}</td></tr>
      {pl.filter((p: any) => p.seat?.[0] === T).length ? pl.filter((p: any) => p.seat?.[0] === T).map((p: any) => <tr key={p.id} className={p.id === me ? 'me' : ''}><td><span className="seat">{p.seat.endsWith('-C') ? 'C' : p.seat.slice(2)}</span>{p.name}<ModBadge name={p.name} />{!full && <> <EloTag v={p.elo} /></>}{p.id === me ? <span className="mu"> (you)</span> : ''}</td><td>{S.ps[p.id]?.tu || 0}</td><td>{S.ps[p.id]?.neg || 0}</td>{full && <td>{p.elo == null ? '—' : p.elo.toFixed(2)}</td>}<td>{S.ps[p.id]?.pts || 0}</td></tr>) : <tr><td colSpan={full ? 5 : 4} className="mu">No players seated</td></tr>}</tbody>)}</table></div>

  const gamePage = <div className="two"><div>
    {scoreHead}
    {S.phase !== 'lobby' && S.ps && playerTable(false)}
    {S.phase === 'lobby' && <div className="card"><b>Game setup</b>{isHost ? <><div className="row" style={{ margin: '8px 0' }}>
      {([['sizeA', `${NM.A} size`, [1, 2, 3, 4, 5].map(v => [v, '' + v])], ['sizeB', `${NM.B} size`, [1, 2, 3, 4, 5].map(v => [v, '' + v])], ['np', 'Game is played in', PERIOD_OPTS], ['perMin', 'Minutes per period', PERIOD_MIN.map(v => [v, '' + v])], ['wpm', 'Words/min', [100, 130, 160, 190, 220, 260].map(v => [v, '' + v])]] as [string, string, [number, string][]][]).map(([k, l, o]) => <label key={k} className="mu">{l}<select style={{ width: '100%' }} value={S.cfg[k]} onChange={e => cfg(k, +e.target.value)}>{o.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>)}</div>
      <button className="p" onClick={() => send({ t: 'start' })}>Start game</button><div className="mu" style={{ marginTop: 6 }}>Both captains must be seated first. Captains agree on question rules and timing in the <b>Rules &amp; timing</b> tab.</div></> : <div className="mu">{S.cfg.sizeA}v{S.cfg.sizeB} · {np} {periodName(np, true)} of {S.cfg.perMin} minutes · {S.cfg.wpm} wpm. Waiting for the host to start…</div>}</div>}
    {user && S.phase === 'lobby' && <Invite code={code} />}
    {S.phase !== 'lobby' && !over && <div className="card">{res && res.qn === S.qn && ['gap', 'bgap', 'bonus'].includes(S.st) && <div className={'card ' + (res.ok ? 'ok' : '')} style={{ margin: '0 0 8px' }}><b>{res.ok ? `✅ ${res.name} got the toss-up right!` : `❌ ${res.name} ${res.neg ? 'negged' : 'missed'}.`}</b>{res.ok && tuAns && <> Answer: <Tex s={tuAns} /></>}{res.ok && S.st === 'bgap' && <div className="mu">The bonus starts in {Math.ceil(S.rem / 1000)}s.</div>}</div>}<div className="mu">{pv ? `${subName(pv.q.sub)} · ${pv.q.topic}${pv.q.ai ? ' · 🤖 AI-generated' : ''} · ${pv.kind === 'bonus' ? 'bonus 10 pts' : 'toss-up 4 pts'}` : ''}{pv && <> · <span className={'fmt ' + (pv.kind === 'bonus' ? 'bn' : 'tu')} style={{ marginRight: 0 }}>{pv.kind === 'bonus' ? 'Bonus' : 'Toss-up'} · {(pv.kind === 'bonus' ? pv.q.bc : pv.q.choices) ? 'Multiple choice' : 'Short answer'}</span></>}</div>
      <div className="q"><Tex s={shown} /></div><div className="mu">{S.note || (S.st === 'ans' ? `${pl.find(p => p.id === S.buzzer)?.name || ''} is answering… ${Math.ceil(S.rem / 1000)}s` : S.st === 'win' ? `Buzz now! ${Math.ceil(S.rem / 1000)}s` : S.st === 'bgap' ? `Bonus for ${NM[S.won]} in ${Math.ceil(S.rem / 1000)}s` : S.st === 'gap' ? `Next question in ${Math.ceil(S.rem / 1000)}s` : S.st === 'bonus' && !(isCap && mt === S.won) ? `${NM[S.won]}’s captain is answering the bonus` : '')}</div></div>}
    {over && <div className="card"><b>Game over.</b> Final score {NM.A} {S.score.A} – {NM.B} {S.score.B}. <button className="p" onClick={() => setPage('recap')}>Open the match recap</button></div>}
    {canBuzz && <button className="p buzz" onClick={() => send({ t: 'buzz' })}>BUZZ (space)</button>}
    {amAns && !S.typed && pv?.q.choices && <div className="ch">{Object.entries(pv.q.choices).map(([k, v]) => <button key={k} onClick={() => send({ t: 'ans', k })}>{k}) <Tex s={v as string} /></button>)}</div>}
    {amAns && S.typed && !S.judging && <TypedBox key={S.qn + 'a' + S.buzzer} label={pv?.q.choices ? `You buzzed before the choices were fully read. Type your answer (or the letter). ${S.as || ''} s` : `Type your answer. ${S.as || ''} s`} auto={S.as || 7.8} onSubmit={t => send({ t: 'ans', txt: t })} />}
    {capBonus && !S.bsa && readDone && <div className="ch">{Object.entries(pv.q.choices || {}).map(([k, v]) => <button key={k} onClick={() => send({ t: 'bans', k })}>{k}) <Tex s={v as string} /></button>)}</div>}
    {capBonus && S.bsa && readDone && !S.bt && <button className="p buzz" onClick={() => send({ t: 'bsub' })}>Submit answer ({Math.ceil(S.rem / 1000)}s left to press)</button>}
    {capBonus && S.bsa && S.bt && !S.judging && <TypedBox key={S.qn + 'b'} label={`Type your answer. You have ${S.as || 5} seconds!`} auto={S.as || 5} onSubmit={t => send({ t: 'btxt', txt: t })} />}
    {rv && S.st === 'gap' && <div className="card"><b>{rv.msg}</b> <Tex s={'Answer: ' + (rv.q.choices ? `${rv.q.ans}) ${rv.q.choices[rv.q.ans]}` : rv.q.ans)} />{rv.q.bn && S.won ? ` · Bonus answer: ${bonusChoices(rv.q) ? rv.q.ba + ') ' + bonusChoices(rv.q)![rv.q.ba] : rv.q.ba}` : ''}</div>}
    {S.reviewing && <div className="card">⚖ Challenge under review… the game clock is stopped until the AI rules.</div>}
    {S.st === 'gap' && rv && <div className="card"><div className="row"><button disabled={rptBusy(S.qn, 'tu')} onClick={() => reportQ(S.qn, 'tu', rv.q.tu)}>{rptBusy(S.qn, 'tu') ? '🚩 Toss-up reported' : '🚩 Report toss-up'}</button>{rv.q.bn && <button disabled={rptBusy(S.qn, 'bn')} onClick={() => reportQ(S.qn, 'bn', rv.q.tu)}>{rptBusy(S.qn, 'bn') ? '🚩 Bonus reported' : '🚩 Report bonus'}</button>}</div></div>}
    {ex && <div className="card ex"><Tex s={ex} auto /></div>}
  </div><div>
    {tuv && ['bgap', 'bonus'].includes(S.st) && <div className="card tuside"><div className="lbl">Toss-up · {subName(tuv.q.sub)} · {tuv.q.topic}</div>
      <div className="q"><Tex s={qText(tuv.q.tu, tuv.q.choices)} /></div>
      {tuAns && <div className="mu" style={{ marginTop: 6 }}>Answer: <b><Tex s={tuAns} /></b></div>}
      <button style={{ marginTop: 8 }} disabled={rptBusy(S.qn, 'tu')} onClick={() => reportQ(S.qn, 'tu', tuv.q.tu)}>{rptBusy(S.qn, 'tu') ? '🚩 Toss-up reported' : '🚩 Report this toss-up'}</button>
      <div className="mu" style={{ marginTop: 4 }}>You can report the toss-up while the bonus is going on; the bonus can be reported once it is over.</div></div>}
    <div className="row" style={{ alignItems: 'stretch' }}>{(['A', 'B'] as const).map(T => <div key={T} className={`card tcol tm-${T.toLowerCase()}`} style={{ margin: 0 }}><b style={{ color: 'var(--tc)' }}>{NM[T]} {T === 'A' ? '(red)' : '(blue)'}</b>
      {isCap && mt === T && <button className="seatbtn" style={{ borderStyle: 'dashed' }} onClick={async () => { const v = await askText('Team name', 'Name your team (up to 24 characters).'); if (v !== null) send({ t: 'tname', name: v }) }}>✏️ Rename team</button>}
      {seatsOf(T).map(id => { const o = pl.find(p => p.seat === id); return <button key={id} className="seatbtn" disabled={!!o && o.id !== me} onClick={() => send({ t: o?.id === me ? 'up' : 'seat', seat: id })}>{label(id)}: {o ? (o.id === me ? 'You · get up' : <>{o.name} <EloTag v={o.elo} /></>) : 'Open'}</button> })}</div>)}</div>
    {pl.filter(p => !p.seat).length > 0 && <div className="mu" style={{ margin: '6px 0' }}>Watching: {pl.filter(p => !p.seat).map(p => p.name).join(', ')}</div>}
    <div className="card"><div className="row"><button className={tab === 'main' ? 'p' : ''} onClick={() => pick('main')}>Main chat{bub(un.main, un.mm)}</button><button className={tab === 'team' ? 'p' : ''} disabled={!mt} onClick={() => pick('team')}>Team chat{bub(un.team, un.tm)}</button></div>
      <div className="chat" ref={chatBox}>{msgs.map((c, i) => <div key={i} className={c.sys ? 'mu' : !c.sys && c.from !== name && mine(c.text) ? 'mention' : ''} style={c.team ? { color: 'inherit' } : {}}>{c.sys ? c.text : <><b style={{ color: c.team === 'A' ? 'var(--ta)' : c.team === 'B' ? 'var(--tb)' : 'inherit' }}>{c.seat ? label(c.seat) + ' ' : ''}{c.from}<ModBadge name={c.from} /><EloTag v={eloOf(c.from)} />:</b> {c.text}</>}</div>)}</div>
      <label className="mu" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '0 0 6px' }}><input type="checkbox" checked={auto} onChange={e => setAutoP(e.target.checked)} style={{ width: 'auto', flex: 'none' }} /> Auto-scroll to new messages</label>
      {emoOpen && <div className="emj">{EMOJIS.map(x => <button type="button" key={x} onClick={() => setText(t => t + x)} aria-label={x}>{x}</button>)}</div>}
      <form className="row" onSubmit={e => { e.preventDefault(); const t = emo(text).trim(); if (t) { send({ t: 'chat', scope: tab, text: t }); setText('') } }}><button type="button" aria-label="Emoji" title="Emoji" onClick={() => setEmoOpen(o => !o)}>😊</button><input value={text} onChange={e => setText(e.target.value)} placeholder={tab === 'team' ? 'Message your team… (@A-1, @name, @all)' : 'Message everyone… (@A-1, @name, @all)'} style={{ flex: 3 }} /><button type="submit">Send</button></form></div>
    {isCap && S.phase !== 'lobby' && S.phase !== 'over' && <div className="card"><b>Captain controls</b><div className="row" style={{ marginTop: 8 }}>
      {S.st === 'bgap' && mt === S.won && <button className="p" onClick={() => send({ t: 'proceed' })}>Go to bonus now</button>}
      {S.st === 'gap' && <button className="p" onClick={() => send({ t: 'proceed' })}>Next question now ({S.req.proceed.length}/2 captains ready)</button>}
      {S.phase === 'break' && <button className="p" onClick={() => send({ t: 'brk' })}>End break</button>}
      {S.phase === 'play' && !S.paused && <button onClick={() => send({ t: 'pause' })}>Pause ({S.req.pause.length}/2 agree)</button>}
      {S.paused && <button className="p" onClick={() => send({ t: 'resume' })}>Resume ({S.req.resume.length}/2 agree)</button>}
      {S.st === 'gap' && <><button onClick={() => setPanel(panel === 'ch' ? null : 'ch')}>Challenge ({S.chFail[mt]}/2 failed)</button><button onClick={() => setPanel(panel === 'rp' ? null : 'rp')}>Replace</button></>}</div>
      {S.st === 'gap' && panel === 'ch' && chPanel}{S.st === 'gap' && panel === 'rp' && rpPanel}
      <div className="mu" style={{ marginTop: 6 }}>Pausing, rules and timing can be changed in <b>Rules &amp; timing</b> while paused or on a break.</div></div>}
  </div></div>

  const scorePage = <div className="two"><div>{scoreHead}{playerTable(true)}</div><div><PeriodTable S={S} NM={NM} np={np} /><SubjectTable log={qlog} NM={NM} /></div></div>
  const logPage = <LogPage log={qlog} NM={NM} np={np} S={S} reportQ={reportQ} rptBusy={rptBusy} />
  const rulesPage = <div className="two"><div>
    <div className="card"><b>Game format</b><div className="mu" style={{ marginTop: 4 }}>{np} {periodName(np, true)} of {S.cfg.perMin} minutes · {S.cfg.wpm} words/min · {S.cfg.sizeA}v{S.cfg.sizeB}. The clock runs between questions until there are fewer than 2 minutes left in a {periodName(np)}; it stops while a challenge is being reviewed and restarts when the AI rules.</div></div>
    <RulesCard S={S} isCap={isCap} mt={mt} send={send} editable={S.phase === 'lobby' || S.phase === 'break' || S.paused} />
  </div><div><TimingCard S={S} isCap={isCap} mt={mt} send={send} editable={S.phase === 'lobby' || S.phase === 'break' || S.paused} NM={NM} /></div></div>
  const recapPage = <Recap S={S} NM={NM} np={np} log={qlog} rd={rd} isHost={isHost} send={send} exit={exit} />

  return <>
    <div className="row"><button onClick={exit}>← Leave</button><div className="mu" style={{ textAlign: 'right' }}>Room <b>{code.toUpperCase()}</b> · <span style={{ color: dot }}>●</span> {ping || '…'} ms{myElo != null && <> · you <EloTag v={myElo} /></>}</div></div>
    {err && <div className="card no">{err} {isHost && S.st === 'load' && <button onClick={() => hostNeed()}>Retry question</button>}</div>}
    <div className="rtabs">{pages.map(([k, l]) => <button key={k} className={page === k ? 'p' : ''} onClick={() => goPage(k)}>{l}{k === 'game' && page !== 'game' && bub(un.main + un.team, un.mm + un.tm)}</button>)}</div>
    {page === 'game' ? gamePage : page === 'score' ? scorePage : page === 'log' ? logPage : page === 'rules' ? rulesPage : recapPage}
  </>
}

/** Team scores period by period (end-of-period snapshots from the server). */
function PeriodTable({ S, NM, np }: { S: any; NM: Record<string, string>; np: number }) {
  const snap: { A: number; B: number }[] = S.psnap || [], rows = Array.from({ length: np }, (_, i) => { const end = snap[i] || (S.phase !== 'lobby' && S.half === i + 1 ? S.score : null), st = i ? snap[i - 1] : { A: 0, B: 0 }; return { i: i + 1, a: end ? end.A - (st?.A || 0) : null, b: end ? end.B - (st?.B || 0) : null, live: !snap[i] && !!end } })
  return <div className="card sbt2"><table><thead><tr><th>Period</th><th style={{ color: 'var(--ta)' }}>{NM.A}</th><th style={{ color: 'var(--tb)' }}>{NM.B}</th></tr></thead><tbody>{rows.map(r => <tr key={r.i}><td>{periodLabel(np, r.i)}{r.live ? ' (so far)' : ''}</td><td>{r.a ?? '—'}</td><td>{r.b ?? '—'}</td></tr>)}<tr><td><b>Total</b></td><td><b>{S.score.A}</b></td><td><b>{S.score.B}</b></td></tr></tbody></table></div>
}
/** Toss-ups won and bonus points by subject, from the question log. */
function SubjectTable({ log, NM }: { log: any[]; NM: Record<string, string> }) {
  const by: Record<string, { A: number; B: number; bA: number; bB: number; dead: number }> = {}
  for (const e of log) { const o = (by[e.sub] ||= { A: 0, B: 0, bA: 0, bB: 0, dead: 0 }); const w = e.ev.find((x: any) => x.kind === 'tu' && x.ok); if (w) o[w.team as 'A'] += 1; else o.dead++; o.bA += e.bnD?.A || 0; o.bB += e.bnD?.B || 0 }
  const rows = Object.entries(by); if (!rows.length) return <div className="card mu">Subject breakdown appears after the first question.</div>
  return <div className="card sbt2"><table><thead><tr><th>Subject</th><th title={`${NM.A} toss-ups`} style={{ color: 'var(--ta)' }}>A TU</th><th title={`${NM.B} toss-ups`} style={{ color: 'var(--tb)' }}>B TU</th><th title="Bonus points A / B">Bonus</th><th title="Toss-ups nobody got">Dead</th></tr></thead><tbody>{rows.map(([s, o]) => <tr key={s}><td>{subName(s)}</td><td>{o.A}</td><td>{o.B}</td><td>{o.bA}/{o.bB}</td><td>{o.dead}</td></tr>)}</tbody></table></div>
}
/** Every question played so far, with rulings, challenges, points and a report button. */
function LogPage({ log, NM, np, S, reportQ, rptBusy }: { log: any[]; NM: Record<string, string>; np: number; S: any; reportQ: (qn: number, w: 'tu' | 'bn', tu: string) => void; rptBusy: (qn: number, w: 'tu' | 'bn') => boolean }) {
  if (!log.length) return <div className="card mu">No questions have finished yet. Each question appears here once its answer is revealed.</div>
  return <div>{[...log].reverse().map(e => { const w = e.ev.find((x: any) => x.kind === 'tu' && x.ok), tuPts = (e.tuD?.A || 0) + (e.tuD?.B || 0), bn = e.ev.find((x: any) => x.kind === 'bn')
    return <details key={e.qn} className="card logq" open={e.qn === S.qn && S.st === 'gap'}><summary><b>Q{e.qn}</b> <span className="mu">· {periodLabel(np, e.per)} · {subName(e.sub)} · {e.topic}{e.ai ? ' · 🤖' : ''}</span> · {w ? <b style={{ color: w.team === 'A' ? 'var(--ta)' : 'var(--tb)' }}>{NM[w.team]} ✓{bn ? (bn.ok ? ' +bonus' : ' bonus ✗') : e.won && e.bto ? ' bonus timed out' : ''}</b> : <span className="mu">dead</span>} <span className="mu">· {NM.A} {e.score?.A ?? 0} – {NM.B} {e.score?.B ?? 0}</span></summary>
      <div className="q" style={{ marginTop: 8, minHeight: 0 }}><Tex s={qText(e.tu, e.choices)} /></div><div style={{ margin: '6px 0' }}>Answer: <b><Tex s={ansLine(e, e.ans)} /></b></div>
      <div className="mu">Toss-up: {e.ev.filter((x: any) => x.kind === 'tu').map((x: any, i: number) => <span key={i} style={{ marginRight: 10 }}>{x.ok ? '✅' : '❌'} {x.name} ({NM[x.team]}){x.neg ? ' neg' : ''}{x.ch ? ` · challenge ${x.ch}` : ''}</span>)}{!e.ev.some((x: any) => x.kind === 'tu') && 'no buzz'}{tuPts ? ` · +${e.tuD.A} / +${e.tuD.B}` : ''}</div>
      {e.bn && w && <div style={{ marginTop: 8 }}><div className="lbl">Bonus</div><div style={{ whiteSpace: 'pre-wrap' }}><Tex s={qText(e.bn, e.bc)} /></div><div style={{ margin: '4px 0' }}>Answer: <b><Tex s={e.bc ? `${e.ba}) ${e.bc[e.ba] ?? ''}` : String(e.ba)} /></b></div>
        <div className="mu">{bn ? <>{bn.ok ? '✅' : '❌'} {bn.name} answered {bn.k ? <Tex s={String(bn.k)} /> : null}{bn.ch ? ` · challenge ${bn.ch}` : ''}</> : e.bto ? '⏰ Time ran out' : ''} {e.bnD?.A || e.bnD?.B ? ` · +${e.bnD.A} / +${e.bnD.B}` : ''}</div></div>}
      <div className="row" style={{ marginTop: 8 }}><button disabled={rptBusy(e.qn, 'tu')} onClick={() => reportQ(e.qn, 'tu', e.tu)}>{rptBusy(e.qn, 'tu') ? '🚩 Reported' : '🚩 Report toss-up'}</button>{e.bn && w && <button disabled={rptBusy(e.qn, 'bn')} onClick={() => reportQ(e.qn, 'bn', e.tu)}>{rptBusy(e.qn, 'bn') ? '🚩 Reported' : '🚩 Report bonus'}</button>}</div></details> })}</div>
}
/** Everything about the finished match in one place. */
function Recap({ S, NM, np, log, rd, isHost, send, exit }: { S: any; NM: Record<string, string>; np: number; log: any[]; rd: Record<string, { from: number; to: number; n: number }>; isHost: boolean; send: (m: any) => void; exit: () => void }) {
  const A = S.score.A, B = S.score.B, win = A === B ? null : A > B ? 'A' : 'B', pl: any[] = S.players, seated = pl.filter(p => p.seat), top = [...seated].sort((x, y) => (S.ps[y.id]?.pts || 0) - (S.ps[x.id]?.pts || 0))[0]
  const bonusStats = (T: string) => { let tries = 0, got = 0; for (const e of log) if (e.won === T && e.bn) { tries++; if (e.ev.some((x: any) => x.kind === 'bn' && x.ok)) got++ } return { tries, got } }
  const tuWon = (T: string) => log.filter(e => e.ev.some((x: any) => x.kind === 'tu' && x.ok && x.team === T)).length, negs = (T: string) => seated.filter(p => p.seat[0] === T).reduce((a, p) => a + (S.ps[p.id]?.neg || 0), 0)
  const ch = log.flatMap(e => e.ev).filter((x: any) => x.ch), sus = ch.filter((x: any) => x.ch === 'sustained').length, den = ch.filter((x: any) => x.ch === 'denied').length
  const rows = Object.entries(rd), avg = (k: 'from' | 'to') => rows.length ? rows.reduce((a, [, v]) => a + v[k], 0) / rows.length : 0
  const sw = (T: string) => ({ color: T === 'A' ? 'var(--ta)' : 'var(--tb)' })
  return <div className="recap">
    <div className="card" style={{ textAlign: 'center' }}><div className="lbl">Final score</div>
      <div className="row" style={{ alignItems: 'center', margin: '8px 0' }}><div style={sw('A')}><div className="big">{A}</div><b>{NM.A}</b>{win === 'A' && <div>🏆 Winner</div>}</div><div className="mu">vs</div><div style={sw('B')}><div className="big">{B}</div><b>{NM.B}</b>{win === 'B' && <div>🏆 Winner</div>}</div></div>
      <div className="mu">{win ? `${NM[win]} won by ${Math.abs(A - B)}.` : 'The game ended in a tie.'} {log.length} questions over {np} {periodName(np, true)}.</div></div>
    <div className="two"><div>
      <PeriodTable S={S} NM={NM} np={np} />
      <div className="card sbt2"><table><thead><tr><th>Team stats</th><th style={sw('A')}>{NM.A}</th><th style={sw('B')}>{NM.B}</th></tr></thead><tbody>
        <tr><td>Toss-ups won</td><td>{tuWon('A')}</td><td>{tuWon('B')}</td></tr><tr><td>Negs</td><td>{negs('A')}</td><td>{negs('B')}</td></tr>
        <tr><td>Bonuses correct</td><td>{bonusStats('A').got}/{bonusStats('A').tries}</td><td>{bonusStats('B').got}/{bonusStats('B').tries}</td></tr>
        <tr><td>Bonus points</td><td>{S.bp?.A || 0}</td><td>{S.bp?.B || 0}</td></tr><tr><td>Toss-up points</td><td>{A - (S.bp?.A || 0)}</td><td>{B - (S.bp?.B || 0)}</td></tr></tbody></table></div>
      <SubjectTable log={log} NM={NM} />
    </div><div>
      {top && (S.ps[top.id]?.pts || 0) > 0 && <div className="card">⭐ <b>Top scorer:</b> {top.name} ({NM[top.seat[0]]}) with {S.ps[top.id].pts} points, {S.ps[top.id].tu} toss-ups{S.ps[top.id].neg ? `, ${S.ps[top.id].neg} neg${S.ps[top.id].neg > 1 ? 's' : ''}` : ''}.</div>}
      {playerRecap(S, NM, seated)}
      <div className="card"><b>Your rating changes</b>{rows.length ? <>{rows.map(([s, v]) => <div key={s} className="row" style={{ margin: '4px 0' }}><span>{subName(s)} <span className="mu">({v.n} Q)</span></span><span>{v.from.toFixed(3)} → <b>{v.to.toFixed(3)}</b> <span style={{ color: v.to - v.from >= 0 ? 'var(--ok)' : 'var(--no, #d64545)' }}>({v.to - v.from >= 0 ? '+' : ''}{(v.to - v.from).toFixed(3)})</span></span></div>)}<div className="mu">Average over these subjects: {avg('from').toFixed(2)} → <b>{avg('to').toFixed(2)}</b></div></> : <div className="mu">You didn’t play any rated toss-ups or bonuses this game, so your ratings didn’t change.</div>}</div>
      {ch.length > 0 && <div className="card mu">⚖ {ch.length} challenge{ch.length > 1 ? 's' : ''}: {sus} sustained, {den} denied.</div>}
      <div className="card"><div className="row">{isHost ? <button className="p" onClick={() => send({ t: 'again' })}>Play again (back to the lobby)</button> : <span className="mu">The host can start another game.</span>}<button onClick={exit}>Leave room</button></div></div>
    </div></div></div>
}
function playerRecap(S: any, NM: Record<string, string>, seated: any[]) {
  return <div className="card sbt2"><table><thead><tr><th>Player</th><th>TU</th><th>Neg</th><th>Pts</th></tr></thead>{(['A', 'B'] as const).map(T => <tbody key={T} className={'t' + T}><tr className="th"><td colSpan={3}><b>{NM[T]}</b></td><td className="tot">{S.score[T]}</td></tr>{seated.filter(p => p.seat[0] === T).map(p => <tr key={p.id}><td><span className="seat">{p.seat.endsWith('-C') ? 'C' : p.seat.slice(2)}</span>{p.name} <EloTag v={p.elo} /></td><td>{S.ps[p.id]?.tu || 0}</td><td>{S.ps[p.id]?.neg || 0}</td><td>{S.ps[p.id]?.pts || 0}</td></tr>)}</tbody>)}</table></div>
}
/** Captains agree on the pauses and answer times. Same propose / accept flow as the question rules. */
function TimingCard({ S, isCap, mt, send, editable, NM }: { S: any; isCap: boolean; mt?: string; send: (m: any) => void; editable: boolean; NM: Record<string, string> }) {
  const [d, setD] = useState<Timing | null>(null), cur: Timing = S.timing || DEFAULT_TIMING, prop = S.tprop as { by: string; timing: Timing } | null
  return <div className="card"><b>Timing</b>
    <div className="mu" style={{ margin: '4px 0' }}>{timingText(cur)}</div>
    {prop && <div className="card" style={{ borderColor: prop.by === 'A' ? 'var(--ta)' : 'var(--tb)' }}><div className="mu">{NM[prop.by]}’s captain proposes: {timingText(prop.timing)}</div>
      {isCap && editable && <div className="row" style={{ marginTop: 6 }}>{prop.by !== mt && <button className="p" onClick={() => send({ t: 'timing', do: 'accept' })}>Accept</button>}<button onClick={() => send({ t: 'timing', do: 'decline' })}>{prop.by === mt ? 'Withdraw' : 'Decline'}</button></div>}</div>}
    {!isCap && <div className="mu">Only the two captains can change these, and both have to agree.</div>}
    {isCap && !editable && <div className="mu">Timing can be changed in the lobby, during a break, or while the game is paused.</div>}
    {isCap && editable && !d && <button onClick={() => setD(cur)}>Propose different timing</button>}
    {isCap && editable && d && <div>{TIMING_FIELDS.map(([k, l, a, b, st, help]) => <label key={k} className="mu" style={{ display: 'block', margin: '8px 0' }}>{l}: <b>{d[k]}s</b><input type="range" min={a} max={b} step={st} value={d[k]} onChange={e => setD({ ...d, [k]: +e.target.value })} style={{ width: '100%' }} /><span style={{ fontSize: 12 }}>{help}</span></label>)}
      <div className="row"><button className="p" onClick={() => { send({ t: 'timing', timing: d }); setD(null) }}>Send proposal</button><button onClick={() => setD(null)}>Close</button><button onClick={() => setD({ ...DEFAULT_TIMING })}>Defaults</button></div></div>}
  </div>
}

function Multi({ label, opts, val, on }: { label: string; opts: [string, string][]; val: string[]; on: (v: string[]) => void }) {
  return <details className="dd"><summary>{label}: {val.length ? val.map(v => opts.find(o => o[0] === v)?.[1] || v).join(', ') : 'any'} ▾</summary>
    <div className="pop">{opts.length ? opts.map(([k, n]) => <label key={k}><input type="checkbox" checked={val.includes(k)} onChange={() => on(val.includes(k) ? val.filter(x => x !== k) : [...val, k])} /> {n}</label>) : <label className="mu">None available</label>}</div></details>
}
/** Captains agree on where questions come from: one proposes, the other accepts. Everyone can see the current rules. */
export function RulesCard({ S, isCap, mt, send, editable = true }: { S: any; isCap: boolean; mt?: string; send: (m: any) => void; editable?: boolean }) {
  const [d, setD] = useState<Rules | null>(null), rules: Rules = S.rules || DEFAULT_RULES, prop = S.prop as { by: string; rules: Rules } | null
  const rows = store.bank().map(qMeta), opts = (a: string[], cur: string[]) => [...new Set([...a, ...cur].filter(Boolean))].sort().map(x => [x, x] as [string, string])
  const set = (p: Partial<Rules>) => setD({ ...d!, ...p }), lv = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  return <div className="card"><b>Question rules</b>
    <div className="mu" style={{ margin: '4px 0' }}>{rulesText(rules)}</div>
    {prop && <div className="card" style={{ borderColor: prop.by === 'A' ? 'var(--ta)' : 'var(--tb)' }}><div className="mu">Team {prop.by} captain proposes: {rulesText(prop.rules)}</div>
      {isCap && editable && <div className="row" style={{ marginTop: 6 }}>{prop.by !== mt && <button className="p" onClick={() => send({ t: 'rules', do: 'accept' })}>Accept</button>}<button onClick={() => send({ t: 'rules', do: 'decline' })}>{prop.by === mt ? 'Withdraw' : 'Decline'}</button></div>}</div>}
    {isCap && !d && editable && <button onClick={() => setD(rules)}>Propose different rules</button>}
    {isCap && !editable && <div className="mu">Question rules can be changed in the lobby, during a break, or while the game is paused.</div>}
    {!isCap && <div className="mu">Only the two captains can change these, and both have to agree.</div>}
    {isCap && editable && d && <div><div className="row" style={{ margin: '6px 0' }}>
      <select value={d.mode} onChange={e => set({ mode: e.target.value as Rules['mode'] })}>{MODES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
      <Multi label="Subjects" opts={store.allowed()} val={d.subs} on={v => set({ subs: v })} /></div>
      <div className="row" style={{ margin: '6px 0' }}>
        <Multi label="Source" opts={opts(rows.map(m => sourceGroup(m.src)), d.srcs)} val={d.srcs} on={v => set({ srcs: v })} />
        <Multi label="Year/set" opts={opts(rows.map(ysOf), d.ys)} val={d.ys} on={v => set({ ys: v })} />
        <Multi label="Round" opts={opts(rows.map(m => m.rnd), d.rounds)} val={d.rounds} on={v => set({ rounds: v })} /></div>
      <div className="row" style={{ margin: '6px 0' }}><label className="mu">Easiest<select style={{ width: '100%' }} value={d.dMin} onChange={e => set({ dMin: +e.target.value })}>{lv.map(x => <option key={x}>{x}</option>)}</select></label>
        <label className="mu">Hardest<select style={{ width: '100%' }} value={d.dMax} onChange={e => set({ dMax: +e.target.value })}>{lv.map(x => <option key={x}>{x}</option>)}</select></label></div>
      <div className="row"><button className="p" onClick={() => { send({ t: 'rules', rules: d }); setD(null) }}>Send proposal</button><button onClick={() => setD(null)}>Close</button></div>
      <div className="mu" style={{ marginTop: 6 }}>Choices come from your question bank; the host’s browser picks the questions. If no uploaded question fits, an AI-written one (🤖) is used instead.</div></div>}
  </div>
}

/** Lets a signed-in player invite friends; they see it on their home screen (invites expire after 10 minutes). */
function Invite({ code }: { code: string }) {
  const [fr, setFr] = useState<Friend[] | null>(null), [sent, setSent] = useState<string[]>([]), [err, setErr] = useState('')
  const load = () => social().then(s => { setFr(s.friends); setErr('') }).catch(e => setErr(e.message))
  useEffect(() => { load() }, [])
  const send = async (n: string) => { try { await invite(n, code); setSent(x => [...x, n]) } catch (e: any) { setErr(e.message) } }
  return <details className="card"><summary style={{ cursor: 'pointer' }}><b>Invite friends</b></summary>
    {err && <div className="no" style={{ border: 0, fontSize: 14 }}>{err}</div>}
    {!fr ? <div className="mu">Loading…</div> : !fr.length ? <div className="mu">You have no friends added yet. Add some from the Friends screen on the home page.</div> : fr.map(f => <div key={f.name} className="row" style={{ margin: '6px 0' }}><span style={{ flex: 3 }}><span style={{ color: f.online ? 'var(--ok)' : 'var(--mu)' }}>●</span> @{f.name}<ModBadge name={f.name} /> <span className="mu">{f.online ? 'online' : 'offline'}</span></span><button disabled={sent.includes(f.name)} onClick={() => send(f.name)}>{sent.includes(f.name) ? 'Invited' : 'Invite'}</button></div>)}
    <button style={{ marginTop: 6 }} onClick={load}>Refresh</button></details>
}
