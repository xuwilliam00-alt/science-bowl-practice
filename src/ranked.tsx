// The Ranked tab. The first screen answers three things: where you stand, what is next and what holds you back.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { rankedApi, sendReport } from './account'
import { showWords } from './read'
import { subName, type Sub } from './types'
import { Tex } from './tex'
import './ranked.css'
import { Duels } from './duels'
import { seasonDaysLeft } from './season'

interface Res { sub: string; ok: boolean; buzzed: boolean; pts: number; id: string; qk: string; d: number }
interface Full extends Res { before: number; after: number; at: number | null; topic: string; typed?: string; question: string; answer: string }
interface SetRow { at: number; pts: number; ok: number; of: number; ov: number | null; from?: number | null; ch?: Record<string, number>; qs?: { sub: string; pts: number; at: number | null }[]; place?: number | null; from_place?: number | null }
interface You { ov: number | null; r: Record<string, number>; conf: Record<string, number>; season: { id: string; sets: number; pts: number }; division: string; placed: number; sets: SetRow[]; board: boolean; cls: string }
interface Now { i: number; of: number; sub: string; mc: boolean; pts: number; duel: boolean; right: number; wrong: number; passed: number; track: { sub: string; pts: number | null }[]; usual: number | null }
type Shown = { result: Res | null; late: boolean; duel: boolean; offline?: boolean; answer: string; question: string; typed: string; set: { pts: number; ok: number; of: number } | null; review: Full[] | null }
type Phase = 'lobby' | 'ready' | 'reading' | 'answer' | 'grading' | 'result'
type Tab = 'overview' | 'ladder' | 'h2h' | 'history' | 'how'
interface Row { name: string; ov: number; pts: number; sets: number; division: string; place?: number }
interface Board { rows: Row[]; around: Row[]; me: string; place: number | null; total: number }
type Who = 'all' | 'class' | 'team'

const POLL = 800, AFTER = 5000
const SUBS = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
const LINES: [number, string][] = [[3, 'Silver'], [4.5, 'Gold'], [6, 'Platinum'], [7.5, 'Diamond']]
const TABS: [Tab, string][] = [['overview', 'Overview'], ['ladder', 'Ladder'], ['h2h', 'Head-to-head'], ['history', 'History'], ['how', 'How it works']]
const f3 = (n: number | null | undefined) => n == null ? '—' : n.toFixed(3)
const signed = (n: number, d = 3) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(d)
const pts = (n: number) => n > 0 ? '+' + n : n < 0 ? '−' + -n : '0'
const nth = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')
const name = (s: string) => subName(s as Sub)
const mean = (l: number[]) => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null

export function Ranked({ practice }: { practice: (sub: string, topic: string) => void }) {
  const [you, setYou] = useState<You | null>(null), [now, setNow] = useState<Now | null>(null), [phase, setPhase] = useState<Phase>('lobby')
  const [text, setText] = useState(''), [typed, setTyped] = useState(''), [left, setLeft] = useState(0), [shown, setShown] = useState<Shown | null>(null)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [tab, setTab] = useState<Tab>('overview')
  const [board, setBoard] = useState<Board | null>(null), [who, setWho] = useState<Who>('all'), [cls, setCls] = useState('')
  const rd = useRef({ words: [] as string[], times: [] as number[], starts: [] as number[], done: false, t0: 0, polled: 0, asking: false, n: -1 })
  const ph = useRef<Phase>('lobby'), ans = useRef(''), deadline = useRef(0)
  const go = (p: Phase) => { ph.current = p; setPhase(p) }
  const fail = (e: any) => setErr(String(e?.message || e))

  const loadBoard = useCallback((w: Who, c: string) => {
    setWho(w)
    if (w === 'class' && !c) return setBoard({ rows: [], around: [], me: '', place: null, total: 0 })
    void rankedApi<Board>('board', w === 'team' ? { team: true } : { cls: w === 'class' ? c : '' }).then(setBoard).catch(fail)
  }, [])
  const refresh = useCallback(() => rankedApi<{ you: You; now: Now | null }>('status').then(j => { setYou(j.you); setNow(j.now); setCls(j.you.cls) }).catch(fail), [])
  useEffect(() => { void refresh(); loadBoard('all', '') }, [refresh, loadBoard])

  const read = async () => {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const j = await rankedApi<any>('read')
      if (j.skipped) { setNow(j.now); setErr('The question you left was counted as a miss.'); if (j.now) go('ready'); else { go('lobby'); void refresh() } } else {
        rd.current = { words: j.words, times: j.times, starts: j.starts, done: j.done, t0: performance.now(), polled: performance.now(), asking: false, n: -1 }
        setNow(j.now); setText(''); setTyped(''); ans.current = ''; setShown(null); go('reading')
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
      setShown({ ...j, typed: path === 'answer' ? ans.current : '' }); if (j.you) setYou(j.you); setNow(j.now)
      if (ph.current === 'grading') go('result') // not if they left the set while it was being graded
      if (!j.now) loadBoard(who, cls)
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
    const k = (e: KeyboardEvent) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) && ph.current === 'reading') { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.(); void buzz() } }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [buzz])

  const join = async (on: boolean) => { setYou(y => y && { ...y, board: on }); try { const j = await rankedApi<{ you: You }>('join', { board: on, cls }); setYou(j.you); setCls(j.you.cls); loadBoard(who, j.you.cls) } catch (e) { fail(e) } }
  const lobby = (t: Tab = 'overview') => { setShown(null); setTab(t); go('lobby'); void refresh(); loadBoard(who, cls) }
  const leave = () => lobby()

  if (phase !== 'lobby') {
    const duel = now?.duel ?? shown?.duel ?? false, of = now?.of ?? shown?.set?.of ?? 12
    // while the answer to a question is on screen, the header still names that question
    const n = now ? now.i + (phase === 'result' ? 0 : 1) : of
    const over = !!(shown?.set && shown.review)
    return <div className="ranked">
      <div className="rk-head"><div><h2>{over ? (duel ? 'Game finished' : 'Set finished') : `Question ${n} of ${of}`}</h2>{!over && now && <div className="mu">{duel ? 'Head-to-head · ' : ''}{name(phase === 'result' && shown?.result ? shown.result.sub : now.sub)} · toss-up · {now.mc ? 'multiple choice' : 'short answer'}</div>}</div>
        {!over && <button onClick={leave}>Leave set</button>}</div>
      {now && !over && <ol className="rk-track" aria-label="Set so far">{now.track.map((t, i) => <li key={i} className={t.pts != null ? (t.pts > 0 ? 'ok' : t.pts < 0 ? 'no' : 'zero') : i === now.i ? 'now' : ''}><span>{name(t.sub).split(' ')[0].slice(0, 5)}</span><b>{t.pts != null ? pts(t.pts) : i === now.i ? 'now' : ''}</b></li>)}</ol>}
      {err && <div className="card no" role="alert">{err}</div>}
      {over && shown ? <Results shown={shown} you={you} practice={practice} back={() => lobby()} again={duel ? () => lobby('h2h') : start} duel={duel} busy={busy} /> : <div className="rk-play">
        <div className="rk-col">
          {phase === 'ready' && now && <div className="card rk-mid"><h2>{name(now.sub)}</h2><div className="mu">The clock and the reading run on the server. Once a question starts, leaving it counts as a miss.</div><button className="p buzz" disabled={busy} autoFocus onClick={read}>Start question</button></div>}
          {(phase === 'reading' || phase === 'answer' || phase === 'grading') && <>
            <div className="card rk-q"><Tex s={text} /></div>
            {phase === 'reading' && <button className="p buzz" onClick={() => void buzz()}>Buzz <kbd>Space</kbd></button>}
            {phase === 'answer' && <form className="card rk-ans" onSubmit={e => { e.preventDefault(); void finish('answer') }}><label className="lbl mu" htmlFor="rk-a">Your answer · {left}s</label><div className="row"><input id="rk-a" autoFocus autoComplete="off" value={typed} maxLength={200} onChange={e => { setTyped(e.target.value); ans.current = e.target.value }} /><button className="p">Submit</button></div></form>}
            {phase === 'grading' && <div className="card mu" role="status">Grading…</div>}
            <div className="mu">After you buzz you have 8 seconds to type. A wrong interrupt is −4.</div>
          </>}
          {phase === 'result' && shown && <><Answered shown={shown} onError={fail} /><button className="p buzz" autoFocus disabled={busy} onClick={now ? read : () => lobby()}>{now ? 'Next question' : 'Done'}</button></>}
        </div>
        {now && <aside className="rk-col rk-side">
          <div className="card"><div className="lbl mu">This set</div><div className="rk-mediumbig">{now.pts} pts</div><div className="mu">{now.right} right · {now.wrong} wrong · {now.passed} passed</div></div>
          {!duel && now.usual != null && <div className="card"><div className="lbl mu">Usual pace</div><div>Your average after {now.i} question{now.i === 1 ? '' : 's'} is <b>{now.usual} pts</b>.</div></div>}
          <div className="mu">{duel ? 'Head-to-head games do not move your subject ratings.' : 'Ratings are shown when the set ends.'}</div>
        </aside>}
      </div>}
    </div>
  }

  const season = you?.season, days = seasonDaysLeft(Date.now())
  const placing = !!you && you.season.sets < you.placed
  const next = you?.ov != null ? LINES.find(l => l[0] > you.ov!) : undefined
  const play = <button className="p buzz rk-go" disabled={busy || !you} onClick={now ? () => go('ready') : start}>{now ? `Resume ${now.duel ? 'head-to-head game' : 'set'} · question ${now.i + 1} of ${now.of}` : <>Play ranked set<small>12 toss-ups · 2 per subject · about 6 minutes</small></>}</button>
  const sure = you ? SUBS.filter(s => you.r[s] != null && (you.conf[s] || 0) >= .5).sort((a, b) => you.r[b] - you.r[a]) : []
  const worst = sure.length > 1 ? sure[sure.length - 1] : undefined
  const lastCh = you?.sets.find(s => s.ch)?.ch
  const subject = (s: string) => {
    const r = you?.r[s], unsure = (you?.conf[s] || 0) < .5, c = lastCh?.[s]
    return <div key={s} className={'card rk-sub' + (s === worst ? ' weak rk-keep' : '')}><div className="mu">{name(s)}</div><b className={unsure ? 'unsure' : ''}>{r == null ? '—' : r.toFixed(unsure ? 1 : 2)}</b>
      <div className="rk-subline"><span className={c ? (c > 0 ? 'up' : 'down') : 'mu'}>{c ? signed(c, 2) : ''}</span><span className="mu">{r == null ? 'no answers yet' : unsure ? 'still measuring' : s === worst ? 'holding you back' : s === sure[0] ? 'your best' : 'solid'}</span></div></div>
  }
  const ladderCard = (full: boolean) => {
    const list = board ? (full ? board.rows.map((r, i) => ({ ...r, place: i + 1 })) : board.around) : []
    return <div className="card"><div className="rk-head"><h3>Ladder</h3><div className="rk-seg" role="group" aria-label="Who to list">{([['all', 'Everyone'], ['class', 'My class'], ['team', 'My team']] as [Who, string][]).map(([k, t]) => <button key={k} className={who === k ? 'p' : ''} aria-pressed={who === k} onClick={() => loadBoard(k, cls)}>{t}</button>)}</div></div>
      {who === 'class' && <form className="row" onSubmit={e => { e.preventDefault(); void join(!!you?.board).then(() => loadBoard('class', cls.toLowerCase().replace(/[^a-z0-9-]/g, ''))) }}><input aria-label="Class code" placeholder="Class code" value={cls} maxLength={24} onChange={e => setCls(e.target.value)} /><button>Save code</button></form>}
      {!board ? <div className="mu">Loading…</div> : !list.length ? <div className="mu">{who === 'class' && !cls ? 'Enter your class code to see your class.' : 'No one is listed yet. A player appears after opting in and finishing three sets this season.'}</div>
        : <div className="rk-list">{list.map(r => <div key={r.name} className={'rk-row' + (r.name === board.me ? ' you' : '')}><span>{r.place}. {r.name}</span><span className="mu">{r.division}</span><b>{f3(r.ov)}</b></div>)}</div>}
      <label className="rk-check"><input type="checkbox" checked={!!you?.board} onChange={e => void join(e.target.checked)} /> Show my name on the ladder</label>
    </div>
  }
  const sets = (limit: number) => !you?.sets.length ? <div className="mu">No sets finished yet.</div> : <div className="oscroll"><table className="otable rk-table"><thead><tr><th>Date</th><th>Points</th><th>Right</th><th>Change</th></tr></thead><tbody>{you.sets.slice(0, limit).map((s, i) => { const prev = s.from ?? you.sets[i + 1]?.ov, c = s.ov != null && prev != null ? s.ov - prev : null
    return <tr key={s.at}><td>{new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</td><td>{s.pts < 0 ? '−' + -s.pts : s.pts}</td><td>{s.ok} of {s.of}</td><td className={c ? (c > 0 ? 'up' : 'down') : ''}>{c == null ? '—' : signed(c)}</td></tr> })}</tbody></table></div>

  return <div className="ranked">
    <div className="rk-head"><div><h1>Ranked</h1><div className="mu">Season {season?.id ?? '…'}{days <= 7 ? ` · ends ${days <= 1 ? 'today' : `in ${days} days`}` : ''}</div></div><button onClick={() => setTab('h2h')}>Challenge a friend</button></div>
    <div className="ptabs rk-tabs" role="tablist" aria-label="Ranked sections">{TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
    {err && <div className="card no" role="alert">{err}</div>}
    {tab === 'overview' && <>
      <div className="rk-grid">
        <div className="card rk-stand"><div className="lbl mu">Ranked rating</div><div className="rk-standline"><div className="rk-big">{f3(you?.ov)}</div>
          {placing ? <div className="rk-place"><b>Placement: {you!.season.sets} of {you!.placed} sets</b><div className="rk-bar"><i style={{ width: you!.season.sets / you!.placed * 100 + '%' }} /></div></div>
            : <div><b>{you?.division ?? '…'}{board?.place && who === 'all' ? ` · ${nth(board.place)}` : ''}</b><div className="mu">{next ? `${(next[0] - you!.ov!).toFixed(3)} to ${next[1]}` : you?.ov != null ? 'Top division' : ''}</div></div>}</div>
          {play}</div>
        <div className="card rk-desk"><div className="lbl mu">Rating history · last 12 sets</div><Chart sets={you?.sets || []} /></div>
      </div>
      <div className="rk-subs">{SUBS.map(subject)}</div>
      <div className="rk-grid">
        <div className="rk-desk">{ladderCard(false)}</div>
        <Duels onPlay={n => { setNow(n); setShown(null); go('ready') }} />
      </div>
      <div className="card rk-desk"><div className="rk-head"><h3>Recent sets</h3><button className="link" onClick={() => setTab('history')}>All history</button></div>{sets(5)}</div>
    </>}
    {tab === 'ladder' && ladderCard(true)}
    {tab === 'h2h' && <Duels challenge onPlay={n => { setNow(n); setShown(null); go('ready') }} />}
    {tab === 'history' && <><div className="card"><h3>Rating history</h3><Chart sets={you?.sets || []} /></div><div className="card"><h3>Last 12 sets</h3>{sets(12)}<div className="mu">Season so far: {season?.sets ?? 0} sets, {season?.pts ?? 0} points.</div></div></>}
    {tab === 'how' && <div className="card rk-how">
      <h3>A set</h3><p>12 toss-ups, two per subject, chosen and graded by the server. A right answer is +4. A wrong interrupt is −4. After you buzz you have 8 seconds to type.</p>
      <h3>Your rating</h3><p>Each answer moves that subject’s ranked rating; how much depends on the question’s difficulty and how early you buzzed. The overall figure is worked out from the six subjects, counting the ones with more answers for more. Ranked ratings are separate from your practice estimates.</p>
      <h3>Divisions</h3><p>Bronze below 3, Silver from 3, Gold from 4.5, Platinum from 6, Diamond from 7.5. You are placed after three sets in a season.</p>
      <h3>Seasons</h3><p>A season is a calendar quarter. Your ratings carry over; set counts and points start again.</p>
      <h3>Leaving</h3><p>You can leave a set and come back to it. A question you leave while it is being read counts as a miss.</p>
    </div>}
  </div>
}

/** What just happened on one question. */
function Answered({ shown, onError }: { shown: Shown; onError: (e: unknown) => void }) {
  const [reported, setReported] = useState(false), r = shown.result
  const report = async () => {
    if (!r) return
    try { await sendReport({ sub: r.sub, rid: r.id, key: r.qk, question: shown.question, answer: shown.answer, typed: shown.typed, d: r.d, note: 'Reported from ranked play' }); setReported(true) } catch (e) { onError(e) }
  }
  return <>{r && <div className={'card ' + (r.ok ? 'ok' : 'no')} role="status"><h2>{r.ok ? 'Correct' : shown.late ? 'Out of time' : r.buzzed ? 'Incorrect' : 'No buzz'} {r.pts ? pts(r.pts) : ''}</h2>
    {shown.offline && <p className="mu">⚠️ Graded offline: the AI grader could not be reached, so a simple text match decided this.</p>}
    {shown.typed && <div>Your answer: {shown.typed}</div>}<div>Correct answer: <Tex s={shown.answer} /></div></div>}
    <div className="card rk-q"><Tex s={shown.question} /><button disabled={reported} onClick={report}>{reported ? 'Reported' : 'Report this question'}</button></div></>
}

function Results({ shown, you, practice, back, again, duel, busy }: { shown: Shown; you: You | null; practice: (sub: string, topic: string) => void; back: () => void; again: () => void; duel: boolean; busy: boolean }) {
  const set = shown.set!, review = shown.review!, [open, setOpen] = useState<string | null>(null), [reported, setReported] = useState<Set<string>>(new Set()), [err, setErr] = useState('')
  const rec = duel ? undefined : you?.sets[0], ch = rec?.ch || {}
  const buzz = mean(review.flatMap(r => r.at != null ? [r.at] : [])), usual = mean((you?.sets.slice(1) || []).flatMap(s => (s.qs || []).flatMap(q => q.at != null ? [q.at] : [])))
  const change = rec && rec.ov != null && rec.from != null ? rec.ov - rec.from : null
  const moved = rec?.place != null && rec.from_place != null ? rec.from_place - rec.place : null
  // one thing to fix: the miss in the subject that cost the most rating
  const miss = review.filter(r => !r.ok).sort((a, b) => (ch[a.sub] ?? 0) - (ch[b.sub] ?? 0) || a.pts - b.pts)[0]
  const word = (r: Full) => r.ok ? 'Right' : r.pts < 0 ? 'Early and wrong' : r.buzzed ? 'Wrong' : 'No buzz'
  const report = async (r: Full) => { try { await sendReport({ sub: r.sub, rid: r.id, key: r.qk, question: r.question, answer: r.answer, typed: r.typed || '', d: r.d, note: 'Reported from ranked play' }); setReported(s => new Set(s).add(r.id)) } catch (e: any) { setErr(e.message) } }
  const tile = (label: string, value: ReactNode, sub: ReactNode) => <div className="card rk-tile"><div className="mu">{label}</div><b>{value}</b><div className="mu">{sub}</div></div>
  return <>
    {shown.offline && <div className="card mu">⚠️ The last answer was graded offline: the AI grader could not be reached, so a simple text match decided it.</div>}
    {err && <div className="card no" role="alert">{err}</div>}
    <div className="rk-tiles">
      {tile('Points', set.pts < 0 ? '−' + -set.pts : set.pts, `${set.ok} right of ${set.of}`)}
      {!duel && tile('Rating', change == null ? f3(rec?.ov) : signed(change), change == null ? 'your first ranked rating' : `from ${f3(rec!.from)} to ${f3(rec!.ov)}`)}
      {!duel && tile('Ladder', rec?.place ? nth(rec.place) : '—', rec?.place ? (moved ? `${moved > 0 ? 'up' : 'down'} ${Math.abs(moved)} place${Math.abs(moved) === 1 ? '' : 's'}` : moved === 0 ? 'no change' : 'new on the ladder') : you?.board ? 'placed after three sets' : 'not listed on the ladder')}
      {tile('Average buzz point', buzz == null ? '—' : Math.round(buzz * 100) + '%', usual == null || duel ? 'of the question read' : `usually ${Math.round(usual * 100)}%`)}
    </div>
    <div className="card"><h3>Question by question</h3><div className="oscroll"><table className="otable rk-table"><thead><tr><th>#</th><th>Subject</th><th>Topic</th><th>Result</th><th>Buzzed at</th><th></th></tr></thead>
      <tbody>{review.map((r, i) => [<tr key={r.id}><td>{i + 1}</td><td>{name(r.sub)}</td><td>{r.topic || '—'}</td><td className={r.ok ? 'up' : r.pts < 0 ? 'down' : ''}>{word(r)} {pts(r.pts)}</td><td>{r.at == null ? '—' : r.at >= 1 ? 'after read' : Math.round(r.at * 100) + '%'}</td><td><button className="link" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>Review</button></td></tr>,
        open === r.id && <tr key={r.id + 'x'} className="rk-rev"><td colSpan={6}><div className="rk-serif"><Tex s={r.question} /></div>{r.typed && <div>Your answer: {r.typed}</div>}<div>Correct answer: <Tex s={r.answer} /></div><button disabled={reported.has(r.id)} onClick={() => void report(r)}>{reported.has(r.id) ? 'Reported' : 'Report this question'}</button></td></tr>])}</tbody></table></div></div>
    <div className="rk-grid">
      {!duel && <div className="card"><h3>What moved your rating</h3><div className="rk-list">{SUBS.filter(s => ch[s] != null).sort((a, b) => ch[b] - ch[a]).map(s => <div key={s} className="rk-row"><span>{name(s)}</span><span className="mu">{f3(you?.r[s])}</span><b className={ch[s] > 0 ? 'up' : ch[s] < 0 ? 'down' : ''}>{signed(ch[s])}</b></div>)}</div></div>}
      {miss && <div className="card"><h3>One thing to fix</h3><p>Question {review.indexOf(miss) + 1}: {name(miss.sub)}{miss.topic ? ` · ${miss.topic}` : ''}. {miss.pts < 0 ? 'You buzzed early and missed.' : miss.buzzed ? 'You buzzed and missed.' : 'You did not buzz.'}</p><button onClick={() => practice(miss.sub, miss.topic)}>Practice 10 like it</button></div>}
    </div>
    <div className="row"><button onClick={back}>Back to Ranked</button><button className="p" disabled={busy} onClick={again}>{duel ? 'Head-to-head' : 'Play another'}</button></div>
  </>
}

/** Rating after each of the last sets, with the division lines that fall in view. */
function Chart({ sets }: { sets: SetRow[] }) {
  const v = sets.slice(0, 12).reverse().flatMap(s => s.ov == null ? [] : [s.ov])
  if (v.length < 2) return <div className="mu">The line appears after two finished sets.</div>
  const lo = Math.max(0, Math.min(...v) - .4), hi = Math.min(10, Math.max(...v) + .4), W = 420, H = 140
  const x = (i: number) => 4 + i * (W - 70) / (v.length - 1), y = (r: number) => H - 6 - (r - lo) / (hi - lo || 1) * (H - 12)
  return <svg className="rk-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Rating over the last ${v.length} sets: from ${v[0].toFixed(3)} to ${v[v.length - 1].toFixed(3)}`}>
    {LINES.filter(l => l[0] > lo && l[0] < hi).map(([r, t]) => <g key={t}><line x1="0" x2={W - 58} y1={y(r)} y2={y(r)} /><text x={W - 52} y={y(r) + 4}>{t} {r}</text></g>)}
    <polyline points={v.map((r, i) => `${x(i)},${y(r)}`).join(' ')} />
    {v.map((r, i) => <circle key={i} cx={x(i)} cy={y(r)} r={i === v.length - 1 ? 4 : 2.5}><title>{r.toFixed(3)}</title></circle>)}
  </svg>
}
