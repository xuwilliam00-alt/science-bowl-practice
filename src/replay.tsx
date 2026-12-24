import { useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { toCanvas, getFontEmbedCSS } from 'html-to-image'
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import { Tex } from './tex'
import { Momentum, WinProb, ScoreByQ } from './graphs'
import { SubjectTable } from './team'
import { periodName } from './rules'
import { subName } from './types'

const sec = (e: any, np: number) => e.per > np ? `Overtime ${e.per - np}` : `${periodName(np)[0].toUpperCase() + periodName(np).slice(1)} ${e.per}`
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** Player messages, plus system notes about challenges, replacements, pauses and ending early. Scoring and joining notes are left out. */
export const keepChat = (c: any) => !c.sys || (!/got the toss-up|^Bonus (correct|missed)|\) (ran out|missed|negged|interrupted)/.test(c.text) && /challeng|replacement|appeal|ruling|paused?\b|unpause|early|void|corrected toss-up|question stays|keeps the question/i.test(c.text))

type Opt = { portrait: boolean; small: boolean; speed: number; chat: boolean; ratings: boolean }
type Data = { S: any; NM: Record<string, string>; np: number; log: any[]; chat: any[]; sel: number[] }
type Box = { id: string; x: number; y: number; w: number; h: number; key: string; node: () => any }

const CSS = `.vid{color:var(--ink,inherit)}.vid .card{margin:0;box-shadow:none;box-sizing:border-box}
.vp{box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column}.vp table{width:100%;border-collapse:collapse}
.vp>.sbt2,.vp>.fill{flex:1;margin:0}.vp>.sbt2 table{height:100%}.vid .q{margin:8px 0}`

/** Draws a real app graph at whatever width makes its shape match the panel, then scales it to fill. */
function Fit({ w, h, children }: { w: number; h: number; children: any }) {
  const r = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const d = r.current!, c = d.firstElementChild as HTMLElement | null; if (!c) return
    c.style.minHeight = ''; let nw = 440
    for (let i = 0; i < 8; i++) { d.style.width = nw + 'px'; nw = Math.max(300, Math.min(900, (nw + w / h * c.offsetHeight) / 2)) }
    d.style.width = nw + 'px'; const k = Math.min(w / nw, h / c.offsetHeight)
    c.style.minHeight = h / k + 'px'; d.style.width = w / k + 'px'; d.style.transform = `scale(${k})`
  })
  return <div style={{ width: w, height: h, overflow: 'hidden' }}><div ref={r} style={{ transformOrigin: 'top left' }}>{children}</div></div>
}
/** Long questions get smaller text instead of being cut off. */
function Shrink({ children }: { children: any }) {
  const r = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const d = r.current!; let z = 1; d.style.zoom = '1'; while (z > .45 && d.scrollHeight * z > d.parentElement!.clientHeight - 36) d.style.zoom = String(z -= .05) })
  return <div className="card fill" style={{ overflow: 'hidden' }}><div ref={r}>{children}</div></div>
}

/** Every panel of one video frame. A panel is only redrawn when its key changes. */
function panels(D: Data, o: Opt, qi: number, ms: number, F: any, sec_: number, final: boolean): Box[] {
  const { log, np, NM } = D, e = log.find(x => x.qn === D.sel[qi]), at = log.indexOf(e)
  const f = final ? { end: true, done: [] as any[] } as any : [...F.out].reverse().find(x => x.t <= ms) || F.out[0]
  const before = log.slice(0, at), past = final ? log : f.end ? [...before, e] : before
  const score: Record<string, number> = { A: before.at(-1)?.score?.A || 0, B: before.at(-1)?.score?.B || 0 }
  if (final) Object.assign(score, D.S.score); else if (f.end) Object.assign(score, e.score)
  else for (const x of f.done) { if (x.ok) score[x.team] += x.kind === 'tu' ? 4 : 10; else if (x.neg) score[x.team === 'A' ? 'B' : 'A'] += 4 }
  const players = D.S.players.filter((p: any) => p.seat).sort((a: any, b: any) => a.seat.localeCompare(b.seat))
  const prev = before.at(-1), start = e.clk0 ?? (prev?.per === e.per ? prev.clk : e.per > np ? e.clk : D.S.cfg.perMin * 60000)
  const now = start - (start - e.clk) * Math.min(1, ms / (F.out.find((x: any) => x.end)?.t || 1))
  const S = { np, cfg: D.S.cfg, half: e.per, clock: now, rules: D.S.rules, timing: D.S.timing, phase: final ? 'over' : 'play', score, players, psnap: D.S.psnap?.slice(0, e.per - 1), ps: {} }
  const seen = (final ? log.flatMap(x => x.ev) : [...before.flatMap(x => x.ev), ...f.done]).filter((x: any) => x.kind === 'tu')
  const g = `${past.length}|${final}|${score.A}|${score.B}|${Math.floor(now / 2000)}`, P = o.portrait, W = P ? 1080 : 1920
  const team = (T: 'A' | 'B') => <div style={{ color: T === 'A' ? 'var(--ta)' : 'var(--tb)', textAlign: 'center' }}><div style={{ fontSize: 36, fontWeight: 700 }}>{NM[T]}</div><div style={{ fontSize: P ? 140 : 92, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{score[T]}</div></div>
  const head = (h: number): Box => ({ id: 'head', x: 24, y: 24, w: W - 48, h, key: `${score.A}|${score.B}|${final ? 'f' : clock(now) + e.qn}`, node: () => <div className="card fill" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', alignItems: 'center', minHeight: 0, paddingTop: 4, paddingBottom: 4 }}>{team('A')}<div style={{ textAlign: 'center' }}><div style={{ fontSize: P ? 62 : 76, fontWeight: 800 }}>{final ? 'Final' : clock(now)}</div><div style={{ fontSize: 26 }}>{final ? '' : `${sec(e, np)}, question ${e.qn}`}</div></div>{team('B')}</div> })
  const size = Math.min(26, 190 / Math.max(5, players.length) * (P ? .75 : 1))
  const table = () => <div className="card sbt2"><table style={{ fontSize: size, textAlign: 'center' }}><thead><tr><th style={{ textAlign: 'left' }}>Player</th><th>Pts</th><th>TU</th><th>Negs</th></tr></thead><tbody>{players.map((p: any) => { const m = seen.filter((x: any) => x.pid === p.id), tu = m.filter((x: any) => x.ok).length
    return <tr key={p.id}><td style={{ textAlign: 'left', color: p.seat[0] === 'A' ? 'var(--ta)' : 'var(--tb)', fontWeight: 700 }}>{p.name}{o.ratings && p.elo != null && <span className="mu"> {p.elo.toFixed(2)}</span>}</td><td>{tu * 4}</td><td>{tu}</td><td>{m.filter((x: any) => x.neg).length}</td></tr> })}</tbody></table></div>
  const buzz = () => <div className="card fill" style={{ display: 'flex', flexDirection: 'column' }}><b style={{ fontSize: 22 }}>Buzz position</b><div className="mu">Start of question to end</div>{players.map((p: any) => <div key={p.id} style={{ flex: 1, display: 'flex', alignItems: 'center' }}><span style={{ width: 110, overflow: 'hidden', whiteSpace: 'nowrap' }}>{p.name}</span><div style={{ flex: 1, position: 'relative', height: 2, background: 'rgba(128,128,128,.35)' }}>{past.flatMap((q: any) => q.ev.filter((x: any) => x.kind === 'tu' && x.pid === p.id && q.nw).map((x: any) => <span key={q.qn} style={{ position: 'absolute', top: -12, left: `${Math.min(1, x.wi / q.nw) * 96}%`, color: x.ok ? 'var(--ok)' : 'var(--bad)' }}>{x.ok ? '●' : '✗'}</span>))}</div></div>)}</div>
  const graph = (k: number, x: number, y: number, w: number, h: number): Box => ({ id: 'g' + k, x, y, w, h, key: k === 5 ? g + seen.length : `${k}|${g}`, node: () => k === 3 ? <SubjectTable log={past} NM={NM} /> : k === 4 ? buzz() : k === 5 ? table() : <Fit w={w} h={h}>{k === 0 ? <Momentum S={S} log={past} NM={NM} /> : k === 1 ? <WinProb S={S} log={past} NM={NM} /> : <ScoreByQ S={S} log={past} NM={NM} />}</Fit> })
  if (final) return P ? [head(290), ...[5, 0, 1, 2, 3, 4].map((k, i) => graph(k, 24 + (i % 2) * 524, 330 + Math.floor(i / 2) * 526, 508, 510))]
    : [head(180), ...[5, 0, 1, 2, 3, 4].map((k, i) => graph(k, 24 + (i % 3) * 629, 220 + Math.floor(i / 3) * 426, 613, 410))]
  const question = (x: number, y: number, w: number, h: number): Box => ({ id: 'q', x, y, w, h, key: `${e.qn}|${f.t}`, node: () => <Shrink>
    <div className="mu" style={{ fontSize: 24 }}>Question {e.qn}: {subName(e.sub)}</div>
    <div className="q" style={{ fontSize: 36 }}><Tex s={F.words.slice(0, f.n).join(' ')} /></div>
    <div style={{ fontSize: 28 }}>
      {e.choices && (f.n >= F.words.length || f.end) && Object.entries(e.choices).map(([k, v]) => <div key={k}>{k}) <Tex s={v as string} /></div>)}
      {f.m > 0 && <div className="q"><b>Bonus: </b><Tex s={F.bn.slice(0, f.m).join(' ')} /></div>}
      {f.m >= F.bn.length && e.bc && Object.entries(e.bc).map(([k, v]) => <div key={k}>{k}) <Tex s={v as string} /></div>)}
      {f.buzz && !f.end && <div style={{ marginTop: 12 }}>{f.buzz.name}{f.buzz.kind === 'tu' ? ' buzzed' : ', bonus'}<div className="card" style={{ minHeight: 70 }}>{f.typed ?? f.buzz.k}</div></div>}
      {f.done.map((x: any) => <div key={x.id} style={{ color: x.ok ? 'var(--ok)' : 'var(--bad)', fontWeight: 700 }}>{x.ok ? '✓' : '✗'} {x.name}: {x.k ?? 'no answer'}{x.neg ? ' (neg)' : ''}</div>)}
      {f.end && <div style={{ marginTop: 10 }}><b>Answer: </b><Tex s={String(e.choices ? `${e.ans}) ${e.choices[e.ans]}` : e.ans)} />{e.bn && <div><b>Bonus answer: </b><Tex s={String(e.ba)} /></div>}</div>}
    </div></Shrink> })
  const said = D.chat.filter(c => !c.qn || (c.qn < e.qn && D.sel.includes(c.qn)) || (c.qn === e.qn && Math.min(c.at || 0, F.len - 500) <= ms)).slice(P ? -4 : -6)
  const chat = (x: number, y: number, w: number, h: number): Box => ({ id: 'chat', x, y, w, h, key: said.map(c => c.text).join('¦'), node: () => <div className="card fill" style={{ fontSize: 20, display: 'flex', flexDirection: 'column' }}><b>Main chat</b><div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>{said.map((c, i) => <div key={i} className={c.sys ? 'mu' : ''} style={{ flexShrink: 0 }}>{c.sys ? '' : c.from + ': '}{c.text}</div>)}</div></div> })
  if (P) { const gh = 1896 - (o.chat ? 1338 : 1154)
    return [head(290), question(24, 330, 1032, 500), { ...graph(5, 24, 846, 1032, 292), id: 'pl' }, ...(o.chat ? [chat(24, 1154, 1032, 168)] : []), graph([0, 1, 2, 3, 4][Math.floor(sec_ / 6) % 5], 24, 1896 - gh, 1032, gh)] }
  // landscape: two equal side columns around the question, then three equal panels
  return [head(180), { ...graph(5, 24, 220, 468, o.chat ? 292 : 500), id: 'pl' }, ...(o.chat ? [chat(24, 528, 468, 192)] : []), question(508, 220, 904, 500),
    graph(0, 1428, 220, 468, 242), graph(1, 1428, 478, 468, 242), graph(2, 24, 736, 613, 320), graph(3, 653, 736, 614, 320), graph(4, 1283, 736, 613, 320)]
}

async function exportVideo(D: Data, o: Opt, progress: (p: number) => void, stop: () => boolean) {
  const W = o.portrait ? 1080 : 1920, H = o.portrait ? 1920 : 1080, k = o.small ? 2 / 3 : 1, fps = 15
  if (!('VideoEncoder' in window)) throw new Error('This browser can’t create video. Try a current version of Chrome or Edge.')
  const base = { width: W * k, height: H * k, bitrate: o.small ? 1.8e6 : 3.5e6, framerate: fps }
  let pick: ['avc' | 'vp9', string] | null = null
  for (const c of [['avc', 'avc1.640028'], ['avc', 'avc1.4d0028'], ['vp9', 'vp09.00.40.08']] as ['avc' | 'vp9', string][]) if ((await VideoEncoder.isConfigSupported({ ...base, codec: c[1] })).supported) { pick = c; break }
  if (!pick) throw new Error('This browser can’t encode MP4 video. Try a current version of Chrome or Edge.')
  const mux = new Muxer({ target: new ArrayBufferTarget(), video: { codec: pick[0], width: base.width, height: base.height }, fastStart: 'in-memory' })
  let fail: any = null
  const enc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: x => { fail = x } }); enc.configure({ ...base, codec: pick[1] })
  const host = document.createElement('div'); host.style.cssText = `position:fixed;left:-20000px;top:0;width:${W}px;height:${H}px`; document.body.appendChild(host)
  const root = createRoot(host), cv = document.createElement('canvas'); cv.width = base.width; cv.height = base.height
  const ctx = cv.getContext('2d')!, bg = getComputedStyle(document.body).backgroundColor, cache: Record<string, { key: string; img: HTMLCanvasElement }> = {}
  try {
    let n = 0, fontCSS: string | undefined
    const frame = async (list: Box[]) => {
      if (stop()) throw new Error('cancelled'); if (fail) throw fail
      const sig = (b: Box) => `${b.key}|${b.w}x${b.h}|${b.x},${b.y}`, dirty = list.filter(b => cache[b.id]?.key !== sig(b))
      if (dirty.length) {
        flushSync(() => root.render(<div className="vid"><style>{CSS}</style>{dirty.map(b => <div key={b.id + sig(b)} style={{ position: 'absolute', left: b.x, top: b.y }}><div id={'v-' + b.id} className="vp" style={{ width: b.w, height: b.h }}>{b.node()}</div></div>)}</div>))
        await document.fonts.ready
        for (const b of dirty) { const el = host.querySelector<HTMLElement>('#v-' + b.id)!; fontCSS ??= await getFontEmbedCSS(host); cache[b.id] = { key: sig(b), img: await toCanvas(el, { pixelRatio: 1, width: b.w, height: b.h, fontEmbedCSS: fontCSS }) } }
      }
      ctx.setTransform(k, 0, 0, k, 0, 0); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H)
      for (const b of list) ctx.drawImage(cache[b.id].img, b.x, b.y, b.w, b.h)
      const v = new VideoFrame(cv, { timestamp: n * 1e6 / fps, duration: 1e6 / fps }); enc.encode(v, { keyFrame: n % (fps * 2) === 0 }); v.close(); n++
      while (enc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 10))
    }
    const Fs = D.sel.map(q => frames(D.log.find(x => x.qn === q), D.S.cfg.wpm, D.chat)), step = 1000 * o.speed / fps, total = Fs.reduce((a, F) => a + F.len, 0) / step + fps * 6
    for (let qi = 0; qi < Fs.length; qi++) for (let ms = 0; ms < Fs[qi].len; ms += step) { await frame(panels(D, o, qi, ms, Fs[qi], n / fps, false)); if (n % 5 === 0) { progress(n / total); await new Promise(r => setTimeout(r)) } }
    const last = panels(D, o, Fs.length - 1, Fs[Fs.length - 1].len, Fs[Fs.length - 1], 0, true)
    for (let i = 0; i < fps * 6; i++) await frame(last)
    await enc.flush(); if (fail) throw fail; mux.finalize()
    return { blob: new Blob([mux.target.buffer], { type: 'video/mp4' }), codec: pick[0] }
  } finally { root.unmount(); host.remove(); if (enc.state !== 'closed') enc.close() }
}

export function SaveRecording({ S, NM, np, log, chat }: { S: any; NM: Record<string, string>; np: number; log: any[]; chat: any[] }) {
  const [open, setOpen] = useState(false), [some, setSome] = useState(false), [off, setOff] = useState<number[]>([])
  const [o, setO] = useState<Opt>({ portrait: false, small: false, speed: 1, chat: false, ratings: true }), [pct, setPct] = useState<number | null>(null), [msg, setMsg] = useState(''), stop = useRef(false)
  const toggle = (ids: number[], on: boolean) => setOff(v => on ? v.filter(x => !ids.includes(x)) : [...v.filter(x => !ids.includes(x)), ...ids])
  const sel = log.filter(e => !some || !off.includes(e.qn)).map(e => e.qn)
  const save = async () => {
    stop.current = false; setPct(0); setMsg('')
    try {
      const { blob, codec } = await exportVideo({ S, NM, np, log, sel, chat: o.chat ? chat.filter(c => c.scope === 'main' && keepChat(c)) : [] }, o, setPct, () => stop.current)
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `science-bowl-${o.portrait ? 'portrait' : 'landscape'}-${new Date().toISOString().slice(0, 10)}.mp4`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      setMsg(codec === 'vp9' ? 'Video saved. This browser used VP9 instead of H.264, so some players may not open it.' : 'Video saved.')
    } catch (x: any) { setMsg(x.message === 'cancelled' ? 'Export cancelled.' : `The video couldn’t be made: ${x.message || x}`) }
    setPct(null)
  }
  const pickB = (on: boolean, label: string, f: () => void) => <button className={on ? 'p' : ''} onClick={f}>{label}</button>
  if (!open) return <div className="card"><div className="row"><button className="p" onClick={() => setOpen(true)}>Save video</button></div></div>
  if (pct !== null) return <div className="card">Making your video: {Math.round(pct * 100)}%. Keep this tab open and visible.<progress value={pct} style={{ width: '100%' }} /><button onClick={() => { stop.current = true }}>Cancel</button></div>
  const seg = (label: string, x: any, y: any) => <div className="opt"><b>{label}</b><div className="seg">{x}{y}</div></div>
  return <div className="card sv">
    {seg('Shape', pickB(!o.portrait, 'Landscape', () => setO({ ...o, portrait: false })), pickB(o.portrait, 'Portrait', () => setO({ ...o, portrait: true })))}
    {seg('Include', pickB(!some, 'Whole game', () => setSome(false)), pickB(some, 'Select sections', () => setSome(true)))}
    {some && <div>{[...new Set(log.map(e => e.per))].map(per => { const qs = log.filter(e => e.per === per), ids = qs.map(e => e.qn), n = ids.filter(i => !off.includes(i)).length
      return <details key={per}><summary><input type="checkbox" checked={n === ids.length} ref={el => { if (el) el.indeterminate = n > 0 && n < ids.length }} onChange={x => toggle(ids, x.target.checked)} /> {sec(qs[0], np)} ({n} of {ids.length})</summary>
        {qs.map(e => <label key={e.qn} style={{ display: 'block', marginLeft: 24 }}><input type="checkbox" checked={!off.includes(e.qn)} onChange={x => toggle([e.qn], x.target.checked)} /> Question {e.qn}: {subName(e.sub)}</label>)}</details> })}</div>}
    {seg('Speed', pickB(o.speed === 1, '1×', () => setO({ ...o, speed: 1 })), pickB(o.speed === 2, '2×', () => setO({ ...o, speed: 2 })))}
    {seg('Quality', pickB(!o.small, '1080p', () => setO({ ...o, small: false })), pickB(o.small, '720p', () => setO({ ...o, small: true })))}
    <label className="opt"><input type="checkbox" checked={o.chat} onChange={e => setO({ ...o, chat: e.target.checked })} /> Include main chat</label>
    <label className="opt"><input type="checkbox" checked={o.ratings} onChange={e => setO({ ...o, ratings: e.target.checked })} /> Show ratings</label>
    <div className="acts"><button onClick={() => setOpen(false)}>Close</button><button className="p" disabled={!sel.length} onClick={save}>Make video</button></div>{msg && <div className="mu">{msg}</div>}</div>
}

/** Turns one logged question into timed frames. Reading comes from the reading speed and buzz words; typing is as recorded. */
export function frames(e: any, wpm: number, chat: any[] = []) {
  const word = 60000 / (wpm || 180), words = e.tu.split(/\s+/), bn = (e.bn || '').split(/\s+/), out: any[] = []
  let t = 0, n = 0, m = 0, done: any[] = []
  const put = (x: any = {}) => out.push({ t, n, m, done, ...x })
  const read = (to: number, bonus = false) => { while ((bonus ? m : n) < to) { bonus ? m++ : n++; t += word; put() } }
  const used = new Set<any>()
  const answer = (x: any) => {
    const kb = (e.kb || []).find((k: any) => !used.has(k) && k.k === x.kind && k.name === x.name)
    if (kb?.at) t = Math.max(t, Math.min(kb.at, t + 5000)) // line typing up with when it really happened, so chat matches
    put({ buzz: x, typed: '' })
    if (kb) { used.add(kb); const t0 = t; for (const [ms, v] of kb.f) { t = t0 + ms; put({ buzz: x, typed: v }) } t += 500 } else t += 1200
    done = [...done, x]; put({ buzz: x, typed: kb?.f.at(-1)?.[1] }); t += 1500
  }
  put()
  for (const x of e.ev.filter((x: any) => x.kind === 'tu')) { read(Math.min(x.wi, words.length)); answer(x) }
  if (!done.some(x => x.ok)) read(words.length)
  const b = e.ev.find((x: any) => x.kind === 'bn')
  if (e.bn && (b || e.bto)) { read(bn.length, true); if (b) answer(b) }
  put({ end: true }); t += 2500
  const late = Math.max(0, ...chat.filter(c => c.qn === e.qn).map(c => c.at || 0)); t = Math.max(t, Math.min(late, t + 8000) + 500); put({ end: true })
  return { out, len: t, words, bn }
}

