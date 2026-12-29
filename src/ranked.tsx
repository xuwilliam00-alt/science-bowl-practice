import { useCallback, useEffect, useRef, useState } from 'react'
import { rankedApi, sendReport } from './account'
import { showWords } from './read'
import { subName, type Sub } from './types'
import { Tex } from './tex'
import './ranked.css'
import { Duels } from './duels'

interface Res { sub: string; ok: boolean; buzzed: boolean; pts: number; before: number; after: number; id: string; qk: string; d: number }
interface You { ov: number | null; r: Record<string, number>; conf: Record<string, number>; season: { id: string; sets: number; pts: number }; division: string; placed: number; sets: { at: number; pts: number; ok: number; of: number; ov: number | null }[]; board: boolean; cls: string }
interface Now { i: number; of: number; sub: string; pts: number; duel?: boolean }
type Shown = { result: Res | null; late: boolean; duel?: boolean; offline?: boolean; answer: string; question: string; typed: string; set: { pts: number; ok: number; of: number } | null; review: Res[] | null }
type Phase = 'lobby' | 'ready' | 'reading' | 'answer' | 'grading' | 'result'

const f3 = (n: number | null | undefined) => n == null ? '—' : n.toFixed(3)
const POLL = 800, AFTER = 5000

export function Ranked({ exit }: { exit: () => void }) {
  const [you, setYou] = useState<You | null>(null), [now, setNow] = useState<Now | null>(null), [phase, setPhase] = useState<Phase>('lobby')
  const [text, setText] = useState(''), [typed, setTyped] = useState(''), [left, setLeft] = useState(0), [shown, setShown] = useState<Shown | null>(null)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rows, setRows] = useState<any[] | null>(null), [cls, setCls] = useState(''), [me, setMe] = useState(''), [reported, setReported] = useState(false)
  const rd = useRef({ words: [] as string[], times: [] as number[], starts: [] as number[], done: false, t0: 0, polled: 0, asking: false, n: -1 })
  const ph = useRef<Phase>('lobby'), ans = useRef(''), deadline = useRef(0)
  const go = (p: Phase) => { ph.current = p; setPhase(p) }
  const fail = (e: any) => setErr(String(e?.message || e))

  const board = useCallback((c: string) => rankedApi<{ rows: any[]; me: string }>('board', { cls: c }).then(j => { setRows(j.rows); setMe(j.me) }).catch(fail), [])
  useEffect(() => { rankedApi<{ you: You; now: Now | null }>('status').then(j => { setYou(j.you); setNow(j.now); setCls(j.you.cls); void board(j.you.cls) }).catch(fail) }, [board])

  const read = async () => {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const j = await rankedApi<any>('read')
      if (j.skipped) { setNow(j.now); setYou(j.you); setErr('The question you left was counted as a miss.'); go(j.now ? 'ready' : 'lobby') } else {
        rd.current = { words: j.words, times: j.times, starts: j.starts, done: j.done, t0: performance.now(), polled: performance.now(), asking: false, n: -1 }
        setNow(j.now); setText(''); setTyped(''); ans.current = ''; setShown(null); setReported(false); go('reading')
      }
    } catch (e) { fail(e) }
    setBusy(false)
  }
  const start = async () => {
    setBusy(true); setErr('')
    try { const j = await rankedApi<{ now: Now }>('start'); setNow(j.now); setShown(null); go('ready') } catch (e) { fail(e) }
    setBusy(false)
  }
  const finish = async (path: 'answer' | 'pass') => {
    go('grading')
    try {
      const j = await rankedApi<any>(path, { typed: ans.current })
      setShown({ ...j, typed: path === 'answer' ? ans.current : '' }); setYou(j.you); setNow(j.now); go('result')
      if (!j.now) void board(cls)
    } catch (e) { fail(e); go('ready') }
  }
  const buzz = useCallback(async () => {
    if (ph.current !== 'reading') return
    const at = performance.now() - rd.current.t0
    go('answer'); deadline.current = performance.now() + 8000; setLeft(8)
    try { await rankedApi('buzz', { at }) } catch (e) { fail(e); go('ready') }
  }, [])

  useEffect(() => {
    if (phase !== 'reading' && phase !== 'answer') return
    const t = setInterval(() => {
      const r = rd.current, t1 = performance.now()
      if (ph.current === 'answer') { const s = Math.max(0, Math.ceil((deadline.current - t1) / 1000)); setLeft(s); if (!s) void finish('answer'); return }
      if (ph.current !== 'reading') return
      const el = t1 - r.t0; let n = 0; while (n < r.times.length && r.times[n] <= el) n++
      if (n !== r.n) { r.n = n; setText(showWords(r.words, n, r.starts)) }
      if (!r.done && !r.asking && t1 - r.polled >= POLL) {
        r.asking = true; r.polled = t1
        rankedApi<any>('words', { have: r.words.length }).then(j => { if (r !== rd.current || ph.current !== 'reading') return; if (j.from === r.words.length) { r.words.push(...j.words); r.times.push(...j.times); r.starts = j.starts; r.done = j.done } }).catch(() => {}).finally(() => { r.asking = false })
      }
      if (r.done && el > (r.times[r.times.length - 1] || 0) + AFTER) void finish('pass')
    }, 50)
    return () => clearInterval(t)
  }, [phase])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) && ph.current === 'reading') { e.preventDefault(); void buzz() } }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [buzz])

  const report = async () => {
    const r = shown?.result; if (!r || !shown) return
    try { await sendReport({ sub: r.sub, rid: r.id, key: r.qk, question: shown.question, answer: shown.answer, typed: shown.typed, d: r.d, note: 'Reported from ranked play' }); setReported(true) } catch (e) { fail(e) }
  }
  const join = async (on: boolean) => { setYou(y => y && { ...y, board: on }); try { const j = await rankedApi<{ you: You }>('join', { board: on, cls }); setYou(j.you); setCls(j.you.cls); await board(j.you.cls) } catch (e) { fail(e) } }

  if (phase !== 'lobby') return <div className="ranked">
    <div className="rk-head"><span className="lbl mu">{(now?.duel ?? shown?.duel) ? 'Head-to-head' : 'Ranked'} · question {Math.min((now?.i ?? (shown?.set?.of ?? 12) - 1) + (phase === 'result' && now ? 0 : 1), now?.of ?? shown?.set?.of ?? 12)} of {now?.of ?? shown?.set?.of ?? 12}</span><b>{now ? now.pts : shown?.set?.pts ?? 0} points</b></div>
    {err && <div className="card no" role="alert">{err}</div>}
    {phase === 'ready' && now && <div className="card rk-mid"><h2>{subName(now.sub as Sub)}</h2><div className="mu">The clock and the reading run on the server. Once a question starts, leaving it counts as a miss.</div><button className="p buzz" disabled={busy} autoFocus onClick={read}>Start question</button></div>}
    {(phase === 'reading' || phase === 'answer' || phase === 'grading') && <>
      <div className="card rk-q"><div className="lbl mu">{subName((now?.sub || '') as Sub)}</div><Tex s={text} /></div>
      {phase === 'reading' && <button className="p buzz" onClick={() => void buzz()}>Buzz (space)</button>}
      {phase === 'answer' && <form className="card rk-ans" onSubmit={e => { e.preventDefault(); void finish('answer') }}><label className="lbl mu" htmlFor="rk-a">Your answer · {left}s</label><div className="row"><input id="rk-a" autoFocus autoComplete="off" value={typed} maxLength={200} onChange={e => { setTyped(e.target.value); ans.current = e.target.value }} /><button className="p">Submit</button></div></form>}
      {phase === 'grading' && <div className="card mu" role="status">Grading…</div>}
    </>}
    {phase === 'result' && shown && <>
      {shown.result && <div className={'card ' + (shown.result.ok ? 'ok' : 'no')} role="status">
        <h2>{shown.result.ok ? 'Correct' : shown.late ? 'Out of time' : shown.result.buzzed ? 'Incorrect' : 'No buzz'} {shown.result.pts ? (shown.result.pts > 0 ? '+4' : '−4') : ''}</h2>
        {shown.offline && <p className="mu">⚠️ Graded offline: the AI grader could not be reached, so a simple text match decided this.</p>}
        {shown.typed && <div>Your answer: {shown.typed}</div>}<div>Correct answer: <Tex s={shown.answer} /></div>
        {!shown.duel && <div className="mu">{subName(shown.result.sub as Sub)} ranked rating {f3(shown.result.before)} → <b>{f3(shown.result.after)}</b></div>}
      </div>}
      <div className="card rk-q"><Tex s={shown.question} /><button disabled={reported} onClick={report}>{reported ? 'Reported' : 'Report this question'}</button></div>
      {shown.set && shown.review && <div className="card"><h3>{shown.duel ? 'Game' : 'Set'} finished: {shown.set.pts} points, {shown.set.ok} of {shown.set.of} right</h3>
        <div className="rk-list">{shown.review.map((r, i) => <div key={r.id} className="rk-row"><span>{i + 1}. {subName(r.sub as Sub)}</span><span className="mu">{r.ok ? 'correct' : r.buzzed ? 'missed' : 'no buzz'}</span><b>{shown.duel ? (r.pts > 0 ? '+4' : r.pts < 0 ? '−4' : '0') : f3(r.after)}</b></div>)}</div></div>}
      <button className="p buzz" autoFocus disabled={busy} onClick={now ? read : () => { go('lobby') }}>{now ? 'Next question' : 'Done'}</button>
    </>}
  </div>

  const season = you?.season
  return <div className="ranked">
    <div className="rk-head"><h1>Ranked</h1><button onClick={exit}>← Back</button></div>
    <div className="mu">12 toss-ups, two per subject, chosen and graded by the server. These ratings are separate from your practice estimates.</div>
    {err && <div className="card no" role="alert">{err}</div>}
    <div className="rk-grid">
      <div className="card"><div className="lbl mu">Ranked rating</div><div className="rk-big">{f3(you?.ov)}</div><div><b>{you?.division ?? '…'}</b>{you && season && season.sets < you.placed && <span className="mu"> · {you.placed - season.sets} more set{you.placed - season.sets === 1 ? '' : 's'} to be placed</span>}</div>
        <div className="mu">Season {season?.id ?? '…'}: {season?.sets ?? 0} sets, {season?.pts ?? 0} points</div>
        {you && Object.keys(you.r).length > 0 && <div className="rk-list">{Object.entries(you.r).map(([k, v]) => <div key={k} className="rk-row"><span>{subName(k as Sub)}</span><span className="mu">{Math.round((you.conf[k] || 0) * 100)}% sure</span><b>{f3(v)}</b></div>)}</div>}
        <button className="p buzz" disabled={busy || !you} onClick={now ? () => go('ready') : start}>{now ? `Resume ${now.duel ? 'head-to-head game' : 'set'} (question ${now.i + 1} of ${now.of})` : 'Start ranked set'}</button></div>
      <div className="card"><div className="lbl mu">Season leaderboard</div>
        <div className="row"><input aria-label="Class code" placeholder="Class code (optional)" value={cls} maxLength={24} onChange={e => setCls(e.target.value)} />
          <button onClick={() => void join(!!you?.board)}>Apply</button></div>
        <label className="rk-check"><input type="checkbox" checked={!!you?.board} onChange={e => void join(e.target.checked)} /> Show my name on the leaderboard</label>
        {rows === null ? <div className="mu">Loading…</div> : rows.length === 0 ? <div className="mu">No one is listed yet{cls ? ' for this class code' : ''}. A player appears after opting in and finishing three sets this season.</div>
          : <div className="rk-list">{rows.map((r, i) => <div key={r.name} className={'rk-row' + (r.name === me ? ' you' : '')}><span>{i + 1}. {r.name}</span><span className="mu">{r.division}</span><b>{f3(r.ov)}</b></div>)}</div>}
      </div>
    </div>
    <Duels onPlay={n => { setNow(n); setShown(null); go('ready') }} />
    {you && you.sets.length > 0 && <div className="card"><div className="lbl mu">Recent sets</div><div className="rk-list">{you.sets.map(s => <div key={s.at} className="rk-row"><span>{new Date(s.at).toLocaleDateString()}</span><span className="mu">{s.ok} of {s.of} right · {s.pts} points</span><b>{f3(s.ov)}</b></div>)}</div></div>}
  </div>
}
