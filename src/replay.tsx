import { signed } from './pace'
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
import { readText, showWords, cleanAnswer } from './read'

const sec = (e: any, np: number) =>
  e.per > np ? `Overtime ${e.per - np}` : `${periodName(np)[0].toUpperCase() + periodName(np).slice(1)} ${e.per}`
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** Player messages, plus system notes about challenges, replacements, pauses and ending early. Scoring and joining notes are left out. */
export const keepChat = (c: any) =>
  !c.sys ||
  (!/got the toss-up|^Bonus (correct|missed)|\) (ran out|missed|negged|interrupted)/.test(c.text) &&
    /challeng|replacement|appeal|ruling|paused?\b|unpause|early|void|corrected toss-up|question stays|keeps the question/i.test(
      c.text
    ))

type Opt = { portrait: boolean; small: boolean; speed: number; chat: boolean; ratings: boolean }
type Data = { S: any; NM: Record<string, string>; np: number; log: any[]; chat: any[]; sel: number[] }
type Box = { id: string; x: number; y: number; w: number; h: number; key: string; node: () => any }

export const CSS = `.vid{color:var(--tx)}.vid .card{margin:0;box-shadow:none;box-sizing:border-box}
.vp{box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column}.vp table{width:100%;border-collapse:collapse}
.vp>.card{flex:1;width:100%;min-height:0;overflow:hidden}
.vbar{display:flex;height:100%;color:#fff;font-weight:800}.vteam{flex:1;min-width:0;display:flex;align-items:center;padding:0 44px;gap:24px}
.vteam b{flex:1;min-width:0;overflow:hidden;white-space:nowrap;font-size:50px}.vteam i{font-style:normal;line-height:1;font-variant-numeric:tabular-nums}
.vclock{background:var(--sf);color:var(--tx);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;line-height:1.15;border-top:1px solid var(--bd);border-bottom:1px solid var(--bd)}
.vstage{position:relative;display:flex;flex-direction:column;padding:30px 36px}.vpill{background:var(--tx);color:var(--sf);border-radius:99px;padding:8px 20px;font-weight:800;font-size:25px;white-space:nowrap}
.vq{font-family:'Source Serif 4','Source Serif Pro',Literata,Georgia,serif;line-height:1.38;white-space:pre-line}
.vtile{display:flex;gap:.6em;border:2px solid var(--bd);border-radius:12px;padding:.22em .7em;margin-top:.3em;line-height:1.3}
.vtile.ok{border-color:var(--ok);background:color-mix(in srgb,var(--ok) 14%,var(--sf))}.vtile.no{border-color:var(--bad);background:color-mix(in srgb,var(--bad) 12%,var(--sf))}
.vanswer{margin-top:.6em;border:2px solid var(--ok);background:color-mix(in srgb,var(--ok) 12%,var(--sf));border-radius:12px;padding:.4em .8em;font-weight:700}
.vbuzz{margin-top:14px;border-left:8px solid;border-radius:10px;padding:14px 22px;font-size:30px}
.vtb{padding:14px 18px}.vtb th{white-space:nowrap;font-weight:600;color:var(--mu);text-align:right;padding:0 6px}.vtb td{text-align:right;padding:0 6px;font-variant-numeric:tabular-nums;border-bottom:1px solid var(--bd);white-space:nowrap}
.vtb th:first-child,.vtb td:first-child{text-align:left;width:100%;white-space:nowrap}
.vgraph .gchips i{max-width:none}.vtb tr.vteamrow td{font-weight:800;border-bottom:3px solid}
.vgraph{height:100%}.vgraph .gcard{height:100%;margin:0;box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column}.vgraph .gcard .gsvg{flex:1 1 0;min-height:0;width:100%;height:0}.vgraph .gcard{padding:10px 14px}.vgraph .ghead{flex-wrap:nowrap;gap:8px;margin:0}.vgraph .ghead>div:first-child{min-width:0}.vgraph .ghead .mu{font-size:11px!important;line-height:1.25}.vgraph .gchips{flex:none;margin:0}.vgraph .greadout{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}
.vp .sbt2{padding:8px 10px}.vp .sbt2 table{height:100%;font-size:var(--fs,18px)}.vp .sbt2 th,.vp .sbt2 td{padding:0 3px}`

/** The largest text (up to `max` times the usual size, down to 45%) at which the finished question fits, so it keeps one size while it is read. */
function FitText({ base, max, full, children }: { base: number; max: number; full: any; children: any }) {
  const box = useRef<HTMLDivElement>(null),
    ghost = useRef<HTMLDivElement>(null),
    shown = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const room = box.current!.clientHeight
    let z = max
    const g = ghost.current!
    g.style.fontSize = base * z + 'px'
    while (z > 0.45 && g.scrollHeight > room) g.style.fontSize = base * (z -= 0.05) + 'px'
    shown.current!.style.fontSize = g.style.fontSize
  })
  return (
    <div ref={box} style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
      <div ref={ghost} style={{ position: 'absolute', left: 0, right: 0, top: 0, visibility: 'hidden' }}>
        {full}
      </div>
      <div ref={shown}>{children}</div>
    </div>
  )
}
/** A real app graph laid out at 1/z of the panel and scaled up, so its labels are readable in the video.
 *  The plot is redrawn at exactly the room left under the title, so it is never shrunk to fit. */
function Graph({
  kind,
  w,
  h,
  z,
  S,
  log,
  NM,
}: {
  kind: 'wp' | 'sq' | 'mo'
  w: number
  h: number
  z: number
  S: any
  log: any[]
  NM: Record<string, string>
}) {
  const cw = w / z,
    ch = h / z,
    r = useRef<HTMLDivElement>(null),
    [video, setVideo] = useState({ w: Math.round(cw - 30), h: 120 })
  useLayoutEffect(() => {
    const el = r.current!.querySelector<SVGSVGElement>('.gsvg')
    if (!el) return
    const nw = Math.round(el.clientWidth),
      nh = Math.max(80, Math.round(el.clientHeight))
    if (nw && (nw !== video.w || nh !== video.h)) setVideo({ w: nw, h: nh })
  })
  const P = { S, log, NM, video }
  return (
    <div style={{ width: w, height: h, overflow: 'hidden' }}>
      <div
        ref={r}
        className="vgraph"
        style={{ width: cw, height: ch, transform: `scale(${z})`, transformOrigin: 'top left' }}
      >
        {kind === 'wp' ? <WinProb {...P} /> : kind === 'mo' ? <Momentum {...P} /> : <ScoreByQ {...P} />}
      </div>
    </div>
  )
}

/** The largest font size, up to `px`, at which a name fits in `width` pixels: names in videos are shrunk, never cut off. */
const fitName = (name: string, px: number, width: number) =>
  Math.min(px, Math.floor(width / Math.max(1, [...name].length * 0.62)))
const botName = (p: any) => (p?.bot && !/^🤖/.test(p.name) ? '🤖 ' : '') + (p?.name ?? '')
const tone = (T: string) => (T === 'A' ? 'var(--ta)' : 'var(--tb)')
/** The choice an answer picked: its letter, or the choice whose text was typed. */
const pick = (k: any, opts: { key: string; text: string }[]) => {
  const s = String(k ?? '')
      .trim()
      .toLowerCase(),
    m = s.match(/^\(?([wxyz]|\d)(?:\)|\.|$|\s)/)
  return opts.find(o => (m ? o.key.toLowerCase() === m[1] : o.text.toLowerCase() === s))?.key
}
/** Choices as they have been read so far (the text above them holds only the question). */
const optsOf = (rx: ReturnType<typeof readText>, n: number) =>
  rx.starts
    .map((s, i) => ({
      key: rx.words[s].replace(/\)$/, ''),
      at: s,
      text: rx.words.slice(s + 1, Math.min(n, rx.starts[i + 1] ?? rx.words.length)).join(' '),
    }))
    .filter(o => o.at < n)

/** Every panel of one video frame. A panel is only redrawn when its key changes. */
export function panels(
  D: Data,
  o: Opt,
  qi: number,
  ms: number,
  F: ReturnType<typeof frames>,
  sec_: number,
  final: boolean
): Box[] {
  const { log, np, NM } = D,
    e = log.find(x => x.qn === D.sel[qi]),
    at = log.indexOf(e)
  const f: any = final
    ? { end: true, done: [] as any[], n: F.rx.words.length, m: 0 }
    : [...F.out].reverse().find(x => x.t <= ms) || F.out[0]
  const before = log.slice(0, at),
    past = final ? log : f.end ? [...before, e] : before
  const score: Record<string, number> = { A: before.at(-1)?.score?.A || 0, B: before.at(-1)?.score?.B || 0 }
  if (final) Object.assign(score, D.S.score)
  else if (f.end) Object.assign(score, e.score)
  else
    for (const x of f.done) {
      if (x.ok) score[x.team] += x.kind === 'tu' ? 4 : 10
      else if (x.neg) score[x.team === 'A' ? 'B' : 'A'] += 4
    }
  const players = D.S.players
    .filter((p: any) => p.seat)
    .sort(
      (a: any, b: any) =>
        a.seat[0].localeCompare(b.seat[0]) ||
        +b.seat.endsWith('-C') - +a.seat.endsWith('-C') ||
        a.seat.localeCompare(b.seat)
    )
  const prev = before.at(-1),
    start = e.clk0 ?? (prev?.per === e.per ? prev.clk : e.per > np ? e.clk : D.S.cfg.perMin * 60000)
  const now = start - (start - e.clk) * Math.min(1, ms / (F.out.find((x: any) => x.end)?.t || 1))
  const S = {
    np,
    cfg: D.S.cfg,
    half: e.per,
    clock: now,
    rules: D.S.rules,
    timing: D.S.timing,
    phase: final ? 'over' : 'play',
    score,
    players,
    psnap: D.S.psnap?.slice(0, e.per - 1),
    ps: {},
  }
  const seen = (final ? log.flatMap(x => x.ev) : [...before.flatMap(x => x.ev), ...f.done]).filter(
    (x: any) => x.kind === 'tu' && x.ch !== 'voided'
  )
  const g = `${past.length}|${final}|${score.A}|${score.B}|${Math.floor(now / 2000)}`,
    P = o.portrait,
    W = P ? 1080 : 1920
  const stats = (p: any) => {
    const m = seen.filter((x: any) => x.pid === p.id),
      tu = m.filter((x: any) => x.ok).length
    return { tu, neg: m.filter((x: any) => x.neg).length }
  }

  const bar = (h: number): Box => {
    const mid = P ? 250 : 360,
      when = final ? `${log.length} question${log.length === 1 ? '' : 's'}` : sec(e, np)
    const team = (T: 'A' | 'B') => {
      const name = (
          <b
            key="n"
            style={
              P
                ? { flex: 'none', maxWidth: '100%', fontSize: fitName(NM[T], 40, (W - mid) / 2 - 40) }
                : { textAlign: T === 'A' ? 'left' : 'right', fontSize: fitName(NM[T], 50, (W - mid) / 2 - 300) }
            }
          >
            {NM[T]}
          </b>
        ),
        pts = (
          <i key="s" style={{ fontSize: P ? 150 : 124 }}>
            {score[T]}
          </i>
        )
      return (
        <div
          className="vteam"
          style={{
            background: `color-mix(in srgb, ${tone(T)} 86%, #000)`,
            ...(P ? { flexDirection: 'column', justifyContent: 'center', gap: 6, padding: '0 20px' } : {}),
          }}
        >
          {P || T === 'A' ? [name, pts] : [pts, name]}
        </div>
      )
    }
    return {
      id: 'head',
      x: 0,
      y: 0,
      w: W,
      h,
      key: `${score.A}|${score.B}|${final ? 'f' : clock(now) + e.per}`,
      node: () => (
        <div className="vbar">
          {team('A')}
          <div className="vclock" style={{ width: mid }}>
            <div style={{ fontSize: P ? 66 : 80 }}>{final ? 'Final' : clock(now)}</div>
            <div className="mu" style={{ fontSize: 25, fontWeight: 600 }}>
              {when}
            </div>
          </div>
          {team('B')}
        </div>
      ),
    }
  }

  const table = (x: number, y: number, w: number, h: number, big = 27): Box => {
    const size = Math.max(11, Math.min(big, (h - 32) / (players.length + 4.2) / 1.45))
    return {
      id: 'pl',
      x,
      y,
      w,
      h,
      key: `${seen.length}|${score.A}|${score.B}`,
      node: () => (
        <div className="card vtb">
          <table style={{ fontSize: size, lineHeight: 1.45 }}>
            <thead>
              <tr>
                <th>Player</th>
                <th>TU</th>
                <th>Neg</th>
                <th>Pts</th>
              </tr>
            </thead>
            <tbody>
              {(['A', 'B'] as const).flatMap(T => [
                <tr key={T} className="vteamrow">
                  <td colSpan={4} style={{ color: tone(T), borderColor: tone(T), textAlign: 'left' }}>
                    {NM[T]}
                  </td>
                </tr>,
                ...players
                  .filter((p: any) => p.seat[0] === T)
                  .map((p: any) => {
                    const s = stats(p)
                    return (
                      <tr key={p.id}>
                        <td>
                          <span
                            style={{
                              fontSize: fitName(botName(p), size, w - size * 9 - (o.ratings ? size * 3.6 : 0) - 40),
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {botName(p)}
                          </span>
                          {o.ratings && p.elo != null && (
                            <span className="mu" style={{ fontSize: '.75em' }}>
                              {' '}
                              {p.elo.toFixed(3)}
                            </span>
                          )}
                        </td>
                        <td>{s.tu}</td>
                        <td>{s.neg}</td>
                        <td>
                          <b>{signed(s.tu * 4 - s.neg * 4)}</b>
                        </td>
                      </tr>
                    )
                  }),
              ])}
            </tbody>
          </table>
        </div>
      ),
    }
  }

  const graph = (
    kind: 'wp' | 'sq' | 'mo',
    x: number,
    y: number,
    w: number,
    h: number,
    z: number,
    id: string = kind
  ): Box => ({
    id,
    x,
    y,
    w,
    h,
    key: `${kind}|${g}`,
    node: () => <Graph kind={kind} w={w} h={h} z={z} S={S} log={past} NM={NM} />,
  })

  if (final) {
    const lead = score.A === score.B ? null : score.A > score.B ? 'A' : 'B',
      best = Math.max(0, ...players.map((p: any) => stats(p).tu))
    const top = players.filter((p: any) => best && stats(p).tu === best)
    const verdict = (x: number, y: number, w: number, h: number): Box => ({
      id: 'verdict',
      x,
      y,
      w,
      h,
      key: 'v',
      node: () => (
        <div
          className="card"
          style={{
            display: 'flex',
            flexDirection: P ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: P ? 'center' : 'space-between',
            gap: 8,
            padding: '0 30px',
          }}
        >
          <b style={{ fontSize: P ? 46 : 42, color: lead ? tone(lead) : undefined }}>
            {lead ? `${NM[lead]} wins by ${Math.abs(score.A - score.B)}` : `Tied at ${score.A}`}
          </b>
          <span style={{ fontSize: 23, textAlign: 'center' }}>
            {top.length ? (
              <>
                Top scorer{top.length > 1 ? 's' : ''}: <b>{top.map(botName).join(', ')}</b> with {best} toss-up
                {best > 1 ? 's' : ''}
                {top.length > 1 ? ' each' : ''}
              </>
            ) : (
              'No toss-ups were answered'
            )}
          </span>
        </div>
      ),
    })
    const subjects = (x: number, y: number, w: number, h: number): Box => ({
      id: 'subj',
      x,
      y,
      w,
      h,
      key: 's',
      node: () => (
        <div
          style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            ['--fs' as any]: (w < 560 ? 15 : 18) + 'px',
          }}
        >
          <SubjectTable log={past} NM={{ A: NM.A, B: NM.B }} />
        </div>
      ),
    })
    const buzz = (x: number, y: number, w: number, h: number): Box => ({
      id: 'buzz',
      x,
      y,
      w,
      h,
      key: 'b',
      node: () => (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', padding: '12px 18px' }}>
          <b style={{ fontSize: 22 }}>Where the buzzes came</b>
          <div className="mu" style={{ fontSize: 16 }}>
            Start of the question to the end
          </div>
          {players.map((p: any) => (
            <div
              key={p.id}
              style={{
                flex: 1,
                minHeight: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                fontSize: Math.min(18, ((h - 80) / players.length) * 0.7),
              }}
            >
              <span
                style={{
                  width: Math.min(220, w * 0.42),
                  flex: 'none',
                  whiteSpace: 'nowrap',
                  fontSize: fitName(
                    botName(p),
                    Math.min(18, ((h - 80) / players.length) * 0.7),
                    Math.min(220, w * 0.42)
                  ),
                  color: tone(p.seat[0]),
                }}
              >
                {botName(p)}
              </span>
              <div style={{ flex: 1, position: 'relative', height: 2, background: 'var(--bd)', marginRight: 10 }}>
                {past.flatMap((q: any) =>
                  q.ev
                    .filter((x: any) => x.kind === 'tu' && x.pid === p.id && x.ch !== 'voided' && q.nw)
                    .map((x: any) => (
                      <span
                        key={q.qn}
                        style={{
                          position: 'absolute',
                          top: '-.75em',
                          left: `${Math.min(1, x.wi / q.nw) * 96}%`,
                          color: x.ok ? 'var(--ok)' : 'var(--bad)',
                          lineHeight: 1.4,
                        }}
                      >
                        {x.ok ? '●' : '✕'}
                      </span>
                    ))
                )}
              </div>
            </div>
          ))}
        </div>
      ),
    })
    if (P)
      return [
        bar(250),
        verdict(18, 262, 1044, 126),
        table(18, 400, 1044, 390, 24),
        graph('sq', 18, 802, 1044, 330, 1.7),
        graph('wp', 18, 1144, 516, 380, 1.2),
        graph('mo', 546, 1144, 516, 380, 1.2),
        subjects(18, 1536, 640, 366),
        buzz(670, 1536, 392, 366),
      ]
    return [
      bar(170),
      verdict(24, 186, 1872, 84),
      table(24, 286, 613, 456, 23),
      buzz(24, 754, 613, 308),
      graph('wp', 653, 286, 614, 382, 1.3),
      graph('mo', 653, 680, 614, 382, 1.3),
      graph('sq', 1283, 286, 613, 382, 1.3),
      subjects(1283, 680, 613, 382),
    ]
  }

  // the stage shows the toss-up until the bonus starts being read
  const stage = (x: number, y: number, w: number, h: number): Box => {
    const bonus = f.m > 0,
      rx = bonus ? F.bx! : F.rx,
      n = bonus ? f.m : f.n,
      qtext = (k: number) => showWords(rx.words, Math.min(k, rx.nq), [])
    const won = e.ev.find((v: any) => v.kind === 'tu' && v.ok && v.ch !== 'voided')
    const ansText = (letter: any, ch: any, plain: any) =>
      ch && ch[letter] != null ? `${letter}) ${cleanAnswer(ch[letter])}` : cleanAnswer(String(plain ?? ''))
    const correct = ansText(e.ans, e.choices, e.ans),
      badd = e.bn ? ansText(e.ba, e.bc, e.ba) : ''
    const body = (words: number, end: boolean, done: any[]) => {
      const opts = optsOf(rx, words),
        tries = done.filter((v: any) => v.kind === (bonus ? 'bn' : 'tu')),
        key = String((bonus ? e.ba : e.ans) ?? '')
          .trim()
          .toLowerCase()
      return (
        <>
          {bonus && (
            <div style={{ fontSize: '.68em', marginBottom: '.5em' }} className="mu">
              Toss-up answer: <Tex s={correct} />
              {won && ` · ${botName(D.S.players.find((p: any) => p.id === won.pid) || won)}`}
            </div>
          )}
          <div className="vq">
            <Tex s={qtext(words)} />
          </div>
          <div style={{ fontSize: '.82em', marginTop: opts.length ? '.3em' : 0 }}>
            {opts.map(v => (
              <div
                key={v.key}
                className={
                  'vtile' +
                  ((end && v.key.toLowerCase() === key) || tries.some((t: any) => t.ok && pick(t.k, opts) === v.key)
                    ? ' ok'
                    : tries.some((t: any) => !t.ok && pick(t.k, opts) === v.key)
                      ? ' no'
                      : '')
                }
              >
                <b>{v.key}</b>
                <span>
                  <Tex s={v.text} />
                </span>
              </div>
            ))}
          </div>
          {tries.length > 0 && (
            <div style={{ fontSize: '.75em', marginTop: '.5em' }}>
              {tries.map((t: any) => {
                const k = pick(t.k, opts),
                  op = opts.find(v => v.key === k)
                return (
                  <div key={t.id} style={{ color: t.ok ? 'var(--ok)' : 'var(--bad)', fontWeight: 700 }}>
                    {t.ok ? '✓' : '✕'} {botName(D.S.players.find((p: any) => p.id === t.pid) || t)}
                    {'  '}
                    <span style={{ color: 'var(--tx)', fontWeight: 500 }}>
                      {op ? (
                        <>
                          {op.key}) <Tex s={op.text} />
                        </>
                      ) : t.k ? (
                        <Tex s={String(t.k)} />
                      ) : (
                        'no answer'
                      )}
                    </span>
                    {t.neg ? ' · neg, −4 swing' : ''}
                  </div>
                )
              })}
            </div>
          )}
          {end && (
            <div className="vanswer" style={{ fontSize: '.8em' }}>
              <div>
                Answer: <Tex s={correct} />
              </div>
              {bonus && (
                <div>
                  Bonus answer: <Tex s={badd} />
                </div>
              )}
            </div>
          )}
        </>
      )
    }
    const final_ = body(
      rx.words.length,
      true,
      e.ev.filter((v: any) => v.ch !== 'voided').map((v: any) => ({ ...v, k: v.k }))
    )
    const who = f.buzz && D.S.players.find((p: any) => p.id === f.buzz.pid)
    return {
      id: 'q',
      x,
      y,
      w,
      h,
      key: `${e.qn}|${f.t}`,
      node: () => (
        <div className="card vstage">
          <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginBottom: 22 }}>
            <span className="vpill">{bonus ? 'Bonus · 10' : 'Toss-up · 4'}</span>
            <b style={{ fontSize: 27 }}>{subName(e.sub)}</b>
            <span className="mu" style={{ marginLeft: 'auto', fontSize: 24 }}>
              Question {e.qn}
            </span>
          </div>
          <FitText base={P ? 42 : 40} max={P ? 1.6 : 1.4} full={final_}>
            {body(n, !!f.end, f.done)}
          </FitText>
          {f.buzz && !f.end && (
            <div
              className="vbuzz"
              style={{
                borderLeftColor: tone(f.buzz.team),
                background: `color-mix(in srgb, ${tone(f.buzz.team)} 10%, var(--sf))`,
              }}
            >
              <b style={{ color: tone(f.buzz.team) }}>
                {botName(who || f.buzz)}
                {f.buzz.kind === 'tu' ? ' buzzed' : ', bonus'}
              </b>
              <div style={{ minHeight: 42 }}>{f.typed ?? f.buzz.k}</div>
            </div>
          )}
        </div>
      ),
    }
  }
  const said = D.chat
    .filter(
      c => !c.qn || (c.qn < e.qn && D.sel.includes(c.qn)) || (c.qn === e.qn && Math.min(c.at || 0, F.len - 500) <= ms)
    )
    .slice(-3)
  const chat = (x: number, y: number, w: number, h: number): Box => ({
    id: 'chat',
    x,
    y,
    w,
    h,
    key: said.map(c => c.text).join('¦'),
    node: () => (
      <div
        className="card"
        style={{
          fontSize: P ? 22 : 21,
          lineHeight: 1.35,
          display: 'flex',
          flexDirection: 'column',
          padding: '10px 18px',
        }}
      >
        <b style={{ fontSize: 18 }}>Main chat</b>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
          }}
        >
          {said.map((c, i) => (
            <div
              key={i}
              className={c.sys ? 'mu' : ''}
              style={{ flexShrink: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {c.sys ? '' : <b>{c.from}: </b>}
              {c.text}
            </div>
          ))}
        </div>
      </div>
    ),
  })
  const turn = Math.floor(sec_ / 8) % 2 ? 'sq' : 'wp' // one graph at a time
  if (P)
    return o.chat
      ? [
          bar(250),
          stage(18, 262, 1044, 798),
          chat(18, 1072, 1044, 130),
          table(18, 1214, 1044, 376),
          graph(turn, 18, 1602, 1044, 306, 1.6, 'g'),
        ]
      : [bar(250), stage(18, 262, 1044, 898), table(18, 1172, 1044, 390), graph(turn, 18, 1574, 1044, 334, 1.6, 'g')]
  return o.chat
    ? [
        bar(170),
        stage(24, 198, 1240, 854),
        table(1288, 198, 608, 368),
        chat(1288, 578, 608, 150),
        graph(turn, 1288, 740, 608, 312, 1.3, 'g'),
      ]
    : [bar(170), stage(24, 198, 1240, 854), table(1288, 198, 608, 440), graph(turn, 1288, 650, 608, 402, 1.35, 'g')]
}

/** The width and height a video file will actually be shown at. */
const shownSize = (blob: Blob) =>
  new Promise<{ w: number; h: number } | null>(done => {
    const v = document.createElement('video'),
      url = URL.createObjectURL(blob),
      end = (r: { w: number; h: number } | null) => {
        clearTimeout(to)
        URL.revokeObjectURL(url)
        done(r)
      },
      to = setTimeout(() => end(null), 8000)
    v.preload = 'metadata'
    v.muted = true
    v.onloadedmetadata = () => end(v.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : null)
    v.onerror = () => end(null)
    v.src = url
  })

type Enc = { codec: 'avc' | 'vp9'; full: string; hw: 'prefer-software' | 'no-preference' }
/** Makes a one-frame file with an encoder: false if it fails or hands the picture back turned on its side. */
async function keepsShape(c: Enc, base: any): Promise<boolean> {
  let enc: VideoEncoder | null = null
  try {
    const mux = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: c.codec, width: base.width, height: base.height },
      fastStart: 'in-memory',
    })
    let fail = false
    enc = new VideoEncoder({
      output: (x, m) => mux.addVideoChunk(x, m),
      error: () => {
        fail = true
      },
    })
    enc.configure({ ...base, codec: c.full, hardwareAcceleration: c.hw })
    const cv = document.createElement('canvas')
    cv.width = base.width
    cv.height = base.height
    cv.getContext('2d')!.fillRect(0, 0, base.width, base.height)
    const v = new VideoFrame(cv, { timestamp: 0, duration: 1e6 / base.framerate })
    enc.encode(v, { keyFrame: true })
    v.close()
    await enc.flush()
    if (fail) return false
    mux.finalize()
    const got = await shownSize(new Blob([mux.target.buffer], { type: 'video/mp4' }))
    return !got || got.w > got.h === base.width > base.height
  } catch {
    return false
  } finally {
    if (enc && enc.state !== 'closed') enc.close()
  }
}

export async function exportVideo(
  D: Data,
  o: Opt,
  progress: (p: number) => void,
  stop: () => boolean
): Promise<{ blob: Blob; codec: string }> {
  const W = o.portrait ? 1080 : 1920,
    H = o.portrait ? 1920 : 1080,
    k = o.small ? 2 / 3 : 1,
    fps = 15
  if (!('VideoEncoder' in window))
    throw new Error('This browser can’t create video. Try a current version of Chrome or Edge.')
  const base = { width: W * k, height: H * k, bitrate: o.small ? 1.8e6 : 3.5e6, framerate: fps }
  // The software encoder is tried first: some phone hardware encoders hand back a landscape picture turned on its side.
  let pick: Enc | null = null,
    turned = false
  search: for (const hw of ['prefer-software', 'no-preference'] as const)
    for (const [codec, full] of [
      ['avc', 'avc1.640028'],
      ['avc', 'avc1.4d0028'],
      ['vp9', 'vp09.00.40.08'],
    ] as ['avc' | 'vp9', string][]) {
      if (!(await VideoEncoder.isConfigSupported({ ...base, codec: full, hardwareAcceleration: hw })).supported)
        continue
      if (await keepsShape({ codec, full, hw }, base)) {
        pick = { codec, full, hw }
        break search
      }
      turned = true
    }
  if (!pick)
    throw new Error(
      turned
        ? `none of this browser’s video encoders keeps a ${o.portrait ? 'portrait' : 'landscape'} picture the right way up. Try saving it on a computer.`
        : 'This browser can’t encode MP4 video. Try a current version of Chrome or Edge.'
    )
  const mux = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: pick.codec, width: base.width, height: base.height },
    fastStart: 'in-memory',
  })
  let fail: any = null
  const enc = new VideoEncoder({
    output: (c, m) => mux.addVideoChunk(c, m),
    error: x => {
      fail = x
    },
  })
  enc.configure({ ...base, codec: pick.full, hardwareAcceleration: pick.hw })
  const host = document.createElement('div')
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${W}px;height:${H}px`
  document.body.appendChild(host)
  const root = createRoot(host),
    cv = document.createElement('canvas')
  cv.width = base.width
  cv.height = base.height
  const ctx = cv.getContext('2d')!,
    bg = getComputedStyle(document.body).backgroundColor,
    cache: Record<string, { key: string; img: HTMLCanvasElement }> = {}
  try {
    let n = 0,
      fontCSS: string | undefined
    const frame = async (list: Box[]) => {
      if (stop()) throw new Error('cancelled')
      if (fail) throw fail
      const sig = (b: Box) => `${b.key}|${b.w}x${b.h}|${b.x},${b.y}`,
        dirty = list.filter(b => cache[b.id]?.key !== sig(b))
      if (dirty.length) {
        flushSync(() =>
          root.render(
            <div className="vid">
              <style>{CSS}</style>
              {dirty.map(b => (
                <div key={b.id + sig(b)} style={{ position: 'absolute', left: b.x, top: b.y }}>
                  <div id={'v-' + b.id} className="vp" style={{ width: b.w, height: b.h }}>
                    {b.node()}
                  </div>
                </div>
              ))}
            </div>
          )
        )
        await document.fonts.ready
        for (const b of dirty) {
          const el = host.querySelector<HTMLElement>('#v-' + b.id)!
          fontCSS ??= await getFontEmbedCSS(host)
          cache[b.id] = {
            key: sig(b),
            img: await toCanvas(el, { pixelRatio: 1, width: b.w, height: b.h, fontEmbedCSS: fontCSS }),
          }
        }
      }
      ctx.setTransform(k, 0, 0, k, 0, 0)
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, W, H)
      for (const b of list) ctx.drawImage(cache[b.id].img, b.x, b.y, b.w, b.h)
      const v = new VideoFrame(cv, { timestamp: (n * 1e6) / fps, duration: 1e6 / fps })
      enc.encode(v, { keyFrame: n % (fps * 2) === 0 })
      v.close()
      n++
      while (enc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 10))
    }
    const Fs = D.sel.map(q =>
        frames(
          D.log.find(x => x.qn === q),
          D.S.cfg.wpm,
          D.chat
        )
      ),
      step = (1000 * o.speed) / fps,
      total = Fs.reduce((a, F) => a + F.len, 0) / step + fps * 6
    for (let qi = 0; qi < Fs.length; qi++)
      for (let ms = 0; ms < Fs[qi].len; ms += step) {
        await frame(panels(D, o, qi, ms, Fs[qi], n / fps, false))
        if (n % 5 === 0) {
          progress(n / total)
          await new Promise(r => setTimeout(r))
        }
      }
    const last = panels(D, o, Fs.length - 1, Fs[Fs.length - 1].len, Fs[Fs.length - 1], 0, true)
    for (let i = 0; i < fps * 6; i++) await frame(last)
    await enc.flush()
    if (fail) throw fail
    mux.finalize()
    return { blob: new Blob([mux.target.buffer], { type: 'video/mp4' }), codec: pick.codec }
  } finally {
    root.unmount()
    host.remove()
    if (enc.state !== 'closed') enc.close()
  }
}

/** The last choices made in the Save video box, so that the next video starts from them. */
function videoOpts(): Opt {
  const d: Opt = { portrait: false, small: false, speed: 1, chat: false, ratings: true }
  try {
    const v = JSON.parse(localStorage.getItem('bl-video-opts') || '{}')
    return {
      portrait: v.portrait === true,
      small: v.small === true,
      speed: v.speed === 2 ? 2 : 1,
      chat: v.chat === true,
      ratings: v.ratings !== false,
    }
  } catch {
    return d
  }
}

export function SaveRecording({
  S,
  NM,
  np,
  log,
  chat,
}: {
  S: any
  NM: Record<string, string>
  np: number
  log: any[]
  chat: any[]
}) {
  const [open, setOpen] = useState(false),
    [some, setSome] = useState(false),
    [off, setOff] = useState<number[]>([])
  const [o, setOpt] = useState<Opt>(videoOpts),
    setO = (v: Opt) => {
      setOpt(v)
      try {
        localStorage.setItem('bl-video-opts', JSON.stringify(v))
      } catch {
        /* private mode: the choice lasts for this page only */
      }
    }
  const [pct, setPct] = useState<number | null>(null),
    [msg, setMsg] = useState(''),
    stop = useRef(false)
  const toggle = (ids: number[], on: boolean) =>
    setOff(v => (on ? v.filter(x => !ids.includes(x)) : [...v.filter(x => !ids.includes(x)), ...ids]))
  const sel = log.filter(e => !some || !off.includes(e.qn)).map(e => e.qn)
  const save = async () => {
    stop.current = false
    setPct(0)
    setMsg('')
    try {
      const { blob, codec } = await exportVideo(
        { S, NM, np, log, sel, chat: o.chat ? chat.filter(c => c.scope === 'main' && keepChat(c)) : [] },
        o,
        setPct,
        () => stop.current
      )
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `science-bowl-${o.portrait ? 'portrait' : 'landscape'}-${o.speed}x-${o.small ? '720p' : '1080p'}-${new Date().toISOString().slice(0, 10)}.mp4`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      const size = o.small ? (o.portrait ? '720×1280' : '1280×720') : o.portrait ? '1080×1920' : '1920×1080'
      const got = await shownSize(blob),
        turned = !!got && got.w > got.h === o.portrait
      setMsg(
        `${o.portrait ? 'Portrait' : 'Landscape'} video saved (${got ? `${got.w}×${got.h}` : size}) at ${o.speed}× speed.` +
          (turned ? ' Your browser reports it turned on its side; try saving it on a computer.' : '') +
          (codec === 'vp9' ? ' This browser used VP9 instead of H.264, so some players may not open it.' : '')
      )
    } catch (x: any) {
      setMsg(x.message === 'cancelled' ? 'Export cancelled.' : `The video couldn’t be made: ${x.message || x}`)
    }
    setPct(null)
  }
  const pickB = (on: boolean, label: string, f: () => void) => (
    <button type="button" aria-pressed={on} onClick={f}>
      {on ? '✓ ' : ''}
      {label}
    </button>
  )
  if (!open)
    return (
      <div className="card">
        <div className="row">
          <button className="p" onClick={() => setOpen(true)}>
            Save video
          </button>
        </div>
      </div>
    )
  if (pct !== null)
    return (
      <div className="card">
        Making your video: {Math.round(pct * 100)}%. Keep this tab open and visible.
        <progress value={pct} style={{ width: '100%' }} />
        <button
          onClick={() => {
            stop.current = true
          }}
        >
          Cancel
        </button>
      </div>
    )
  const seg = (label: string, x: any, y: any) => (
    <div className="opt">
      <b>{label}</b>
      <div className="seg">
        {x}
        {y}
      </div>
    </div>
  )
  return (
    <div className="card sv">
      {seg(
        'Shape',
        pickB(!o.portrait, 'Landscape (wide)', () => setO({ ...o, portrait: false })),
        pickB(o.portrait, 'Portrait (tall)', () => setO({ ...o, portrait: true }))
      )}
      {seg(
        'Include',
        pickB(!some, 'Whole game', () => setSome(false)),
        pickB(some, 'Select sections', () => setSome(true))
      )}
      {some && (
        <div>
          {[...new Set(log.map(e => e.per))].map(per => {
            const qs = log.filter(e => e.per === per),
              ids = qs.map(e => e.qn),
              n = ids.filter(i => !off.includes(i)).length
            return (
              <details key={per}>
                <summary>
                  <input
                    type="checkbox"
                    checked={n === ids.length}
                    ref={el => {
                      if (el) el.indeterminate = n > 0 && n < ids.length
                    }}
                    onChange={x => toggle(ids, x.target.checked)}
                  />{' '}
                  {sec(qs[0], np)} ({n} of {ids.length})
                </summary>
                {qs.map(e => (
                  <label key={e.qn} style={{ display: 'block', marginLeft: 24 }}>
                    <input
                      type="checkbox"
                      checked={!off.includes(e.qn)}
                      onChange={x => toggle([e.qn], x.target.checked)}
                    />{' '}
                    Question {e.qn}: {subName(e.sub)}
                  </label>
                ))}
              </details>
            )
          })}
        </div>
      )}
      {seg(
        'Speed',
        pickB(o.speed === 1, '1×', () => setO({ ...o, speed: 1 })),
        pickB(o.speed === 2, '2×', () => setO({ ...o, speed: 2 }))
      )}
      {seg(
        'Quality',
        pickB(!o.small, '1080p', () => setO({ ...o, small: false })),
        pickB(o.small, '720p', () => setO({ ...o, small: true }))
      )}
      <label className="opt">
        <input type="checkbox" checked={o.chat} onChange={e => setO({ ...o, chat: e.target.checked })} /> Include main
        chat
      </label>
      <label className="opt">
        <input type="checkbox" checked={o.ratings} onChange={e => setO({ ...o, ratings: e.target.checked })} /> Show
        ratings
      </label>
      <div className="acts">
        <button onClick={() => setOpen(false)}>Close</button>
        <button className="p" disabled={!sel.length} onClick={save}>
          Make {o.portrait ? 'portrait' : 'landscape'} video · {o.speed}× · {o.small ? '720p' : '1080p'}
        </button>
      </div>
      {msg && <div className="mu">{msg}</div>}
    </div>
  )
}

/** Turns one logged question into timed frames. Reading comes from the reading speed and buzz words; typing is as recorded. */
export function frames(e: any, wpm: number, chat: any[] = []) {
  const word = 60000 / (wpm || 180),
    rx = readText(e.tu, e.choices || null),
    bx = e.bn ? readText(e.bn, e.bc || null) : null,
    words = rx.words,
    bn = bx?.words || [],
    out: any[] = []
  let t = 0,
    n = 0,
    m = 0,
    done: any[] = []
  const put = (x: any = {}) => out.push({ t, n, m, done, ...x })
  const read = (to: number, bonus = false) => {
    while ((bonus ? m : n) < to) {
      bonus ? m++ : n++
      t += word
      put()
    }
  }
  const used = new Set<any>()
  const answer = (x: any) => {
    const kb = (e.kb || []).find((k: any) => !used.has(k) && k.k === x.kind && k.name === x.name)
    if (kb?.at) t = Math.max(t, Math.min(kb.at, t + 5000)) // line typing up with when it really happened, so chat matches
    put({ buzz: x, typed: '' })
    if (kb) {
      used.add(kb)
      const t0 = t
      for (const [ms, v] of kb.f) {
        t = t0 + ms
        put({ buzz: x, typed: v })
      }
      t += 500
    } else t += 1200
    done = [...done, x]
    put({ buzz: x, typed: kb?.f.at(-1)?.[1] })
    t += 1500
  }
  put()
  for (const x of e.ev.filter((x: any) => x.kind === 'tu')) {
    read(Math.min(x.wi, words.length))
    answer(x)
  }
  if (!done.some(x => x.ok)) read(words.length)
  const b = e.ev.find((x: any) => x.kind === 'bn')
  if (e.bn && (b || e.bto)) {
    read(bn.length, true)
    if (b) answer(b)
  }
  put({ end: true })
  t += 2500
  const late = Math.max(0, ...chat.filter(c => c.qn === e.qn).map(c => c.at || 0))
  t = Math.max(t, Math.min(late, t + 8000) + 500)
  put({ end: true })
  return { out, len: t, rx, bx }
}
