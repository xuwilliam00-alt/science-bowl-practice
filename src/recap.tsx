import { useState } from 'react'
import { Advice } from './advice'
import { analyze } from './analysis'
import { weightedElo } from './overall'
import { Tex } from './tex'
import { threeFixes } from './training'
import { subName, type Profile, type QRec } from './types'
import type { LogRow } from './match'
import { SoloPress } from './extras'

export interface Ended {
  n: number
  ok: number
  neg: number
  subs: { sub: string; from: number; to: number; n: number }[]
}
const pts = (cell: string) =>
  ((cell.match(/[+−]\d+/g) || []) as string[]).reduce<number>(
    (a, x) => a + (x[0] === '−' ? -1 : 1) * Number(x.slice(1)),
    0
  )

function ScoreLine({ log, bot }: { log: LogRow[]; bot: boolean }) {
  const series: number[][] = (bot ? [0, 1] : [0]).map(i => {
    const out = [0]
    for (const l of log) out.push(out[out.length - 1] + pts(l.cells[i] || ''))
    return out
  })
  const all = series.flat(),
    lo = Math.min(0, ...all),
    hi = Math.max(10, ...all),
    W = 600,
    H = 210,
    n = Math.max(1, log.length)
  const x = (i: number) => 8 + (i / n) * (W - 70),
    y = (v: number) => H - 14 - ((v - lo) / (hi - lo)) * (H - 30)
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: '100%', height: 'auto' }}
      role="img"
      aria-label={`Score by toss-up: you ${series[0][series[0].length - 1]}${bot ? `, bot ${series[1][series[1].length - 1]}` : ''}`}
    >
      {[0, 0.25, 0.5, 0.75, 1].map(f => (
        <line key={f} x1={8} x2={W - 8} y1={14 + f * (H - 28)} y2={14 + f * (H - 28)} stroke="var(--bd)" />
      ))}
      {series.map((s, k) => (
        <g key={k}>
          <polyline
            fill="none"
            stroke={k ? 'var(--warn)' : 'var(--ac)'}
            strokeWidth={2.5}
            points={s.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
          />
          <text
            x={x(s.length - 1) + 6}
            y={y(s[s.length - 1]) + (k ? 14 : -2)}
            fontSize={13}
            fontWeight={700}
            fill={k ? 'var(--warn)' : 'var(--ac)'}
          >
            {k ? 'Bot' : 'You'} {s[s.length - 1]}
          </text>
        </g>
      ))}
    </svg>
  )
}
const Tile = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div className="card tile">
    <div className="lbl mu">{label}</div>
    <div className="tval">{value}</div>
    <div className="mu">{sub}</div>
  </div>
)

export function MatchRecap({
  kind,
  title,
  ended,
  sc,
  log,
  qs,
  P,
  ov0,
  drillPts,
  series,
  rematch,
  drill,
  exit,
}: {
  kind: 'bot' | 'prac'
  title: string
  ended: Ended
  sc: [number, number]
  log: LogRow[]
  qs: QRec[]
  P: Profile
  ov0: number | null
  drillPts?: number
  series?: { you: number; bot: number; best: number }
  rematch?: () => void
  drill?: () => void
  exit: () => void
}) {
  const [tab, setTab] = useState('summary')
  const bot = kind === 'bot',
    won = sc[0] > sc[1],
    tied = sc[0] === sc[1]
  const bonuses = qs.filter(q => q.bonus),
    inter = qs.filter(q => !q.noBuzz && !q.botWon && (q.wi ?? 0) < (q.nw ?? 0)),
    ov = weightedElo(P),
    missed = qs.filter(q => !q.ok),
    fixes = threeFixes(qs)
  const over = series && (series.you > series.best / 2 || series.bot > series.best / 2)
  return (
    <div className="mrecap">
      <div className="rhead">
        <div>
          <div className="lbl mu">{title} · final</div>
          <h1 className={bot ? (won ? 'won' : tied ? '' : 'lost') : ''}>
            {bot
              ? `${won ? 'You won' : tied ? 'Tied' : 'The bot won'} ${sc[0]} – ${sc[1]}`
              : drillPts !== undefined
                ? `${drillPts} drill points`
                : `${ended.ok} of ${ended.n} correct`}
          </h1>
          {series && (
            <div className="mu">
              Best of {series.best}: you {series.you}, bot {series.bot}
              {over ? ` · ${series.you > series.bot ? 'you take the series' : 'the bot takes the series'}` : ''}
            </div>
          )}
        </div>
        <div className="rbtns">
          {rematch && (
            <button className="p" onClick={rematch}>
              {series && !over ? 'Next game in the series' : 'Rematch'}
            </button>
          )}
          <button onClick={exit}>Back to Today</button>
        </div>
      </div>
      <div className="rc-tabs" role="tablist" aria-label="Match report">
        {[
          ['summary', 'Summary'],
          ...(bot ? [['press', 'Press conference']] : []),
          ['analysis', 'Analysis'],
          ['misses', `Misses (${missed.length})`],
        ].map(([k, l]) => (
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
      <div className="tiles" hidden={tab !== 'summary'}>
        <Tile
          label="Toss-ups"
          value={`${ended.ok} / ${ended.n}`}
          sub={
            bot
              ? `bot took ${log.reduce((n, l) => n + Math.max(0, (l.cells[1]?.match(/\+4\b/g) || []).length - (/neg/.test(l.cells[0] || '') ? 1 : 0)), 0)}`
              : 'answered correctly'
          }
        />
        <Tile
          label="Bonuses"
          value={bonuses.length ? `${bonuses.filter(q => q.bonus!.ok).length} / ${bonuses.length}` : '—'}
          sub={
            bonuses.length
              ? `${Math.round((bonuses.filter(q => q.bonus!.ok).length / bonuses.length) * 100)}% converted`
              : 'none played'
          }
        />
        <Tile
          label="Interrupts"
          value={inter.length ? `${inter.filter(q => q.ok).length} of ${inter.length}` : '—'}
          sub={`${ended.neg} neg${ended.neg === 1 ? '' : 's'}`}
        />
        <Tile
          label="Overall rating"
          value={ov === null ? '—' : ov.toFixed(3)}
          sub={
            ov !== null && ov0 !== null
              ? `was ${ov0.toFixed(3)} (${ov - ov0 >= 0 ? '+' : ''}${(ov - ov0).toFixed(3)})`
              : 'first rated answers'
          }
        />
      </div>
      <div className="rcols" hidden={tab !== 'summary'}>
        <div className="card">
          <b>Score by toss-up</b>
          <ScoreLine log={log} bot={bot} />
          <b>Rating changes</b>
          {ended.subs.length ? (
            ended.subs.map(s => (
              <div key={s.sub} className="rrow">
                <span>{subName(s.sub)}</span>
                <span>
                  {s.from.toFixed(3)} → <b>{s.to.toFixed(3)}</b>{' '}
                  <span style={{ color: s.to - s.from >= 0 ? 'var(--ok)' : 'var(--bad)' }}>
                    ({s.to - s.from >= 0 ? '+' : ''}
                    {(s.to - s.from).toFixed(3)})
                  </span>
                </span>
              </div>
            ))
          ) : (
            <div className="mu">No rated questions were answered.</div>
          )}
        </div>
        <div className="card">
          <b>
            {fixes.length
              ? `${fixes.length === 1 ? 'One thing' : fixes.length === 2 ? 'Two things' : 'Three things'} to fix`
              : 'Nothing to fix'}
          </b>
          {fixes.map(f => (
            <div className="fix" key={f.title}>
              <b>{f.title}</b>
              <div className="mu">{f.text}</div>
            </div>
          ))}
          {!fixes.length && <p className="mu">No misses in this match.</p>}
          {drill && missed.length > 0 && (
            <button className="p" onClick={drill}>
              Drill these · {missed.length} question{missed.length === 1 ? '' : 's'}
            </button>
          )}
        </div>
      </div>
      <div hidden={tab !== 'press'}>
        {bot && (
          <SoloPress
            me="You"
            facts={{
              teams: 'You v the bot',
              score: `${sc[0]}-${sc[1]}`,
              players: [
                { name: 'You', team: 'You', bot: false, pts: sc[0], negs: ended.neg, heard: ended.n },
                { name: 'The bot', team: 'Bot', bot: true, pts: sc[1], negs: 0, heard: ended.n },
              ],
            }}
          />
        )}
      </div>
      {tab === 'analysis' && <Advice title="Analysis of this match" what="one solo match" a={analyze(qs)} />}
      {tab === 'misses' && !missed.length && <div className="card mu">You didn’t miss any.</div>}
      {tab === 'misses' && missed.length > 0 && (
        <div className="card misses">
          <b>What you missed</b>
          {missed.map((q, i) => (
            <details key={i}>
              <summary>
                {subName(q.sub)} · {q.topic || 'question'}
                {q.neg ? ' · neg' : q.botWon ? ' · outbuzzed' : q.noBuzz ? ' · no buzz' : ''}
              </summary>
              <div>
                <Tex s={q.tu} />
              </div>
              <div className="mu">
                Answer: <Tex s={String(q.choices ? `${q.ans}) ${q.choices[q.ans]}` : q.ans)} />
              </div>
            </details>
          ))}
        </div>
      )}
      <div className="mu">
        The match is saved in History, question by question. Missed questions come back for review tomorrow.
      </div>
    </div>
  )
}
