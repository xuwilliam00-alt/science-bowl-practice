import { useState } from 'react'
import { Advice } from './advice'
import { analyze } from './analysis'
import { loadHist } from './hist'
import { GameTrends, Headlines, RatingTrends, SubjectBreakdown } from './charts'
import { gamePoints, ratingLines } from './trends'
import { MISTAKES, buzzStats, mistakeMix, DAY } from './training'
import { subName, type Profile, type Sub, type QRec } from './types'

/** The questions Progress starts with: how you buzz, why you miss, and where to work next. Figures appear only once there is enough data. */
/** How long calculations take, by topic: the middle time of correct answers, from the start of the question to the buzz. */
function SolveTimes({ qs }: { qs: QRec[] }) {
  const by = new Map<string, number[]>()
  for (const q of qs)
    if (['math', 'physics', 'chemistry'].includes(q.sub) && q.ok && !q.noBuzz && !q.botWon && !q.idk && q.at > 0) {
      const key = q.sub + ':' + q.topic
      by.set(key, [...(by.get(key) || []), q.at])
    }
  const rows = [...by]
    .filter(([, v]) => v.length >= 3)
    .map(([k, v]) => {
      const x = [...v].sort((a, b) => a - b),
        m = x.length >> 1
      return {
        sub: k.slice(0, k.indexOf(':')),
        topic: k.slice(k.indexOf(':') + 1),
        n: x.length,
        med: x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2,
      }
    })
    .sort((a, b) => b.med - a.med)
    .slice(0, 12)
  return (
    <div className="card">
      <b>Calculation speed</b>
      <div className="mu">
        Typical time to a correct buzz in math, physics and chemistry, slowest topics first. A topic appears after 3
        correct answers.
      </div>
      {rows.length ? (
        <table className="btable">
          <thead>
            <tr>
              <th>Topic</th>
              <th>Subject</th>
              <th>Seconds</th>
              <th>Answers</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.sub + r.topic}>
                <td>{r.topic}</td>
                <td>{subName(r.sub as Sub)}</td>
                <td>
                  <b>{r.med.toFixed(1)}</b>
                </td>
                <td>{r.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mu">No topic has 3 correct answers yet.</p>
      )}
    </div>
  )
}

export type ProgressView = 'progress' | 'trends' | 'subjects' | 'coach'
const TITLES: Record<ProgressView, string> = {
  progress: 'progress',
  trends: 'trends',
  subjects: 'subjects',
  coach: 'coaching',
}
let lastDays = 30 // the chosen period carries across the tabs

export function Insights({
  P,
  user,
  drill,
  view,
}: {
  P: Profile
  user: string
  view: ProgressView
  drill: (s: Sub, topic: string) => void
}) {
  const [days, setPeriod] = useState(lastDays),
    [trend, setTrend] = useState<'games' | 'ratings'>('games')
  const setDays = (v: number) => {
    lastDays = v
    setPeriod(v)
  }
  const saved = loadHist(user),
    all = saved.filter(g => g.mode !== 'room'),
    now = Date.now()
  const within = (from: number, to: number) => saved.filter(g => g.ts > now - from * DAY && g.ts <= now - to * DAY)
  const games = days ? within(days, 0) : saved,
    points = gamePoints(games),
    before = days ? gamePoints(within(days * 2, days)) : null
  const slice = (from: number, to: number) =>
    all.filter(g => g.ts > now - from * DAY && g.ts <= now - to * DAY).flatMap(g => g.qs)
  const cur = days ? slice(days, 0) : all.flatMap(g => g.qs),
    a = buzzStats(cur),
    b = days ? buzzStats(slice(days * 2, days)) : null,
    mix = mistakeMix(cur),
    misses = mix.reduce((n, x) => n + x.n, 0)
  const topics = Object.entries(P.t || {})
    .map(([k, v]) => ({ sub: k.slice(0, k.indexOf(':')), name: k.slice(k.indexOf(':') + 1), ...v }))
    .filter(x => x.name && x.a > 0)
    .sort((x, y) => +(y.a >= 4) - +(x.a >= 4) || (x.c + 1) / (x.a + 2) - (y.c + 1) / (y.a + 2))
    .slice(0, 15)
  const rows: [string, keyof NonNullable<typeof a>, string][] = [
    ['Interrupt rate', 'interruptRate', '%'],
    ['Interrupts correct', 'interruptOk', '%'],
    ['Neg rate', 'negRate', '%'],
    ['Seconds after fair point', 'lag', ' s'],
    ['Points per toss-up', 'points', ''],
  ]
  const f = (v: number | null | undefined, u: string) => (v === null || v === undefined ? '—' : v + u)
  return (
    <>
      <div className="prog-head">
        <h1>
          {P.name ? P.name + '’s' : 'Your'} {TITLES[view]}
        </h1>
        <div className="seg" role="group" aria-label="Period">
          {(
            [
              [7, '7 days'],
              [30, '30 days'],
              [0, 'All'],
            ] as const
          ).map(([v, t]) => (
            <button key={v} aria-pressed={days === v} onClick={() => setDays(v)}>
              {t}
            </button>
          ))}
        </div>
      </div>
      {view === 'progress' && (
        <>
          <Headlines now={points} before={before} />
          <GameTrends points={points} only={['p6', 'accuracy']} />
        </>
      )}
      {view === 'trends' && (
        <>
          <div className="seg" role="group" aria-label="What to chart">
            {(
              [
                ['games', 'By game'],
                ['ratings', 'Ratings'],
              ] as const
            ).map(([v, t]) => (
              <button key={v} aria-pressed={trend === v} onClick={() => setTrend(v)}>
                {t}
              </button>
            ))}
          </div>
          {trend === 'games' ? (
            <GameTrends points={points} />
          ) : ratingLines(games).length ? (
            <RatingTrends games={games} />
          ) : (
            <p className="mu">Ratings are charted after two rated questions in a subject.</p>
          )}
        </>
      )}
      {view === 'subjects' && (
        <>
          <SubjectBreakdown games={games} ratings={P.r} />
          <Advice
            key={days}
            what={days ? `a player’s solo play over the last ${days} days` : 'all of a player’s saved solo play'}
            a={analyze(cur)}
          />
          <div className="card">
            <b>Topic map</b>
            <div className="mu">Weakest first. Select a topic to drill it.</div>
            {topics.length ? (
              <div className="tmap">
                {topics.map(t => {
                  const p = Math.round((t.c / t.a) * 100),
                    known = t.a >= 4
                  return (
                    <button
                      key={t.sub + t.name}
                      className={'tcell' + (known ? (p < 45 ? ' lo' : p < 70 ? ' mid' : ' hi') : '')}
                      onClick={() => drill(t.sub as Sub, t.name)}
                    >
                      <span>{t.name}</span>
                      <b>{known ? p + '%' : '·'}</b>
                      <span className="mu">
                        {subName(t.sub)} · {known ? `${t.c} of ${t.a}` : 'not enough data'}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="mu">Topics appear as you answer questions.</p>
            )}
          </div>
        </>
      )}
      {view === 'coach' && (
        <>
          <div className="two">
            <div className="card">
              <b>Buzzing</b>
              {a ? (
                <table className="btable">
                  <thead>
                    <tr>
                      <th></th>
                      <th>This period</th>
                      {days > 0 && <th>Before</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(([t, k, u]) => (
                      <tr key={k}>
                        <td>{t}</td>
                        <td>
                          <b>{f(a[k], u)}</b>
                        </td>
                        {days > 0 && <td>{f(b?.[k], u)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="mu">Shown after 20 toss-ups in the period. You have {cur.length}.</p>
              )}
            </div>
            <div className="card">
              <b>Why you miss</b>
              {misses >= 5 ? (
                mix.map(x => (
                  <div key={x.k} className="fix">
                    <div className="rrow">
                      <b>{MISTAKES[x.k][0]}</b>
                      <span>
                        {x.n} of {misses} · {Math.round((x.n / misses) * 100)}%
                      </span>
                    </div>
                    <div className="mu">{MISTAKES[x.k][1]}</div>
                  </div>
                ))
              ) : (
                <p className="mu">Shown after 5 misses in the period. You have {misses}.</p>
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
