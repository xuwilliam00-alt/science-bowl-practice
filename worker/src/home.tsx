import { milestones, streak, week, WEEK_GOAL } from './goals'
import { useState, type ReactNode } from 'react'
import { PLACE_TIERS, confOf, levelName, tops } from './engine'
import { weightedElo } from './overall'
import { Hex } from './hex'
import { loadHist } from './hist'
import { lsGet, lsSet } from './platform'
import { DAY, dailySet, isCalc, nearPool, reviewQueue, tossupsOnly } from './training'
import { store } from './platform'
import { isMisc, subName, type Profile, type Question, type Sub, ALL_SUBJECTS } from './types'

/** The player's main subjects (only ones that are currently switched on). */
export const mainsOf = (P: Profile) => (P.p.mains || []).filter(s => store.subjects().includes(s))
/** Questions you added to review by hand ({question text: when}). */
export const addedReview = (): Record<string, number> => {
  try {
    return JSON.parse(lsGet('bl-review-add') || '{}')
  } catch {
    return {}
  }
}
export const addToReview = (tu: string) => {
  const a = addedReview()
  a[tu] = Date.now() - DAY
  lsSet('bl-review-add', JSON.stringify(a))
} // due straight away
/** Your review list for these subjects (all when empty): what is due now, and how many are waiting for later. */
export function review(user: string, subs: string[]) {
  const bank = new Map(
      store
        .bank()
        .filter(q => !isMisc(q))
        .map(q => [q.tu, q])
    ),
    now = Date.now()
  const all = reviewQueue(loadHist(user), addedReview())
    .filter(x => bank.has(x.tu) && (!subs.length || subs.includes(bank.get(x.tu)!.sub)))
    .map(x => ({ ...x, sub: bank.get(x.tu)!.sub }))
  const due = all.filter(x => x.due <= now)
  return {
    due,
    qs: due.slice(0, 40).map(x => bank.get(x.tu)!),
    later: all.length - due.length,
    next: all.find(x => x.due > now)?.due,
  }
}
const word = (c: number): [string, string] =>
  c >= 0.8
    ? ['High', 'var(--ok)']
    : c >= 0.5
      ? ['Medium', 'var(--ac)']
      : c >= 0.2
        ? ['Low', 'var(--warn)']
        : ['Very low', 'var(--bad)']
const n90 = Math.ceil(-11 * Math.log(1 - 0.9 / 1.02))
function Meter({ n }: { n: number }) {
  const c = confOf(n),
    [w, col] = word(c),
    more = n90 - n
  return (
    <div className="conf">
      <div className="h">
        <span style={{ color: col }}>{w} confidence</span>
        <span>{Math.round(c * 100)}%</span>
      </div>
      <div
        className="seg5"
        role="meter"
        aria-label="Rating confidence"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(c * 100)}
      >
        {[0, 1, 2, 3, 4].map(k => (
          <i
            key={k}
            style={{
              background: `linear-gradient(90deg,${col} ${Math.max(0, Math.min(1, c * 5 - k)) * 100}%,var(--sub2) 0)`,
            }}
          />
        ))}
      </div>
      <div className="sub">
        {n} answer{n === 1 ? '' : 's'}
        {more > 0 ? ` · ${more} more for 90%` : ' · well established'}
      </div>
    </div>
  )
}

/** Streak, this week's targets and the next milestones. */
function Goals({ P }: { P: Profile }) {
  const [goal, setGoal] = useState(() => +(lsGet('bl-week-goal') || '') || WEEK_GOAL)
  const s = streak(P),
    w = week(P, goal),
    ms = milestones(P),
    reached = ms.flatMap(m => m.reached)
  const bar = (have: number, need: number, label: string) => (
    <div style={{ margin: '6px 0' }}>
      <div className="mu" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span>{label}</span>
        <span>
          {Math.min(have, need).toLocaleString()} / {need.toLocaleString()}
        </span>
      </div>
      <div
        className="gbar-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={need}
        aria-valuenow={Math.min(have, need)}
      >
        <i style={{ width: Math.min(100, (have / need) * 100) + '%' }} />
      </div>
    </div>
  )
  return (
    <div className="card rec">
      <div className="rtop">
        <span className="chip">Goals</span>
        <span className="mu">
          {s.days}-day streak
          {s.today ? '' : s.days ? ` · ${s.left} more today to keep it` : ` · ${s.left} toss-ups today starts one`}
        </span>
      </div>
      {bar(w.n, goal, 'Toss-ups this week')}
      <div className="mu">
        {w.accGoal === null
          ? 'An accuracy target appears after a week with 20 or more toss-ups.'
          : `Accuracy this week: ${w.n ? Math.round(w.acc) + '%' : '—'} · target ${w.accGoal}%${w.accMet ? ' ✓' : ''}`}
      </div>
      {ms.map(m => m.next && <div key={m.next.name}>{bar(m.next.have, m.next.need, 'Next: ' + m.next.name)}</div>)}
      {reached.length > 0 && (
        <div className="mu">
          Reached:{' '}
          {ms
            .map(m => m.reached.at(-1))
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}
      <label className="mu" style={{ display: 'block', marginTop: 8 }}>
        Weekly target{' '}
        <select
          value={goal}
          onChange={e => {
            setGoal(+e.target.value)
            lsSet('bl-week-goal', e.target.value)
          }}
        >
          {[30, 60, 100, 200].map(n => (
            <option key={n} value={n}>
              {n} toss-ups
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function Today({
  P,
  user,
  can,
  mutate,
  place,
  skip,
  drill,
  start,
  progress,
  nav,
  extra,
}: {
  P: Profile
  user: string
  can: boolean
  mutate: (f: (P: Profile) => void) => void
  place: (s: Sub, n: number) => void
  skip: (l: string[]) => void
  drill: (s: Sub, topic?: string) => void
  start: (o: { pool: Question[]; label?: string; drill?: 'interrupt' | 'math' }) => void
  progress: () => void
  nav: (k: 'play' | 'setup' | 'team') => void
  extra: ReactNode
}) {
  const [pl, setPl] = useState<string | null>(null),
    [side, setSide] = useState<'plan' | 'goals'>('plan')
  const subs = store.subjects(),
    mains = mainsOf(P),
    ov = weightedElo(P)
  const toggle = (s: string) =>
    mutate(c => {
      const m = c.p.mains || []
      c.p.mains = m.includes(s) ? m.filter(x => x !== s) : [...m, s]
    })
  const weakest = tops(P),
    rv = mains.length ? review(user, mains) : null,
    placedMains = mains.filter(s => P.diag[s]),
    placed = subs.filter(s => P.diag[s])
  const fresh = !placed.length && !P.st.tu
  const run = (kind: 'daily' | 'interrupt' | 'math') => {
    const bank = store.bank(),
      on = placedMains.length ? placedMains : placed
    const pool =
      kind === 'daily'
        ? dailySet(bank, rv?.due || [], P.t, placedMains, P.r)
        : kind === 'interrupt'
          ? nearPool(bank, on, P.r, 10)
          : nearPool(
              bank,
              (on.some(s => /math|physics|chemistry/.test(s)) ? on : placed).filter(s =>
                /math|physics|chemistry/.test(s)
              ),
              P.r,
              10,
              q => isCalc(q.sub, q.tu) && !q.choices
            )
    if (pool.length)
      start({
        pool: tossupsOnly(pool),
        label: kind === 'daily' ? "Today's set" : undefined,
        drill: kind === 'daily' ? undefined : kind,
      })
  }
  const [level, setLevel] = useState(5)
  const firstQuestion = () => {
    skip(subs)
    start({
      pool: tossupsOnly(nearPool(store.bank(), subs, Object.fromEntries(subs.map(s => [s, level])), 1)),
      label: 'First question',
    })
  }
  if (fresh)
    return (
      <div className="today first">
        <div className="lbl mu">No account or AI key needed</div>
        <h1>How do you want to start?</h1>
        <p className="mu">
          Questions come from the built-in bank of past packets. AI features are optional and can be added later.
        </p>
        <div className="starts">
          <button className="opt on" onClick={firstQuestion}>
            <b>Play one question now</b>
            <span>
              Learn the buzz key on a real toss-up, then decide. Every subject starts at 5.000 with no confidence.
            </span>
          </button>
          <button className="opt" onClick={() => place(subs[0] as Sub, 5)}>
            <b>Quick placement</b>
            <span>Five {subName(subs[0])} questions, about 3 minutes. Other subjects from their cards afterwards.</span>
          </button>
          <button
            className="opt"
            onClick={() => {
              skip(subs)
              nav('team')
            }}
          >
            <b>Join my team</b>
            <span>Enter a room code from your coach or captain.</span>
          </button>
        </div>
        <div className="card lvl">
          <div>
            <b>Your level</b>
            <div className="mu">Sets how hard the first question is. Your rating takes over after that.</div>
          </div>
          <div className="seg" role="group" aria-label="Your level">
            {(
              [
                [3, 'New to Science Bowl'],
                [5, 'Regionals'],
                [7, 'Nationals'],
              ] as const
            ).map(([v, t]) => (
              <button key={v} aria-pressed={level === v} onClick={() => setLevel(v)}>
                {t}
              </button>
            ))}
          </div>
        </div>
        <button className="link" onClick={() => skip(subs)}>
          Skip and go to Today
        </button>
        {extra}
      </div>
    )
  const vals = Object.fromEntries(ALL_SUBJECTS.map(([k]) => [k, confOf(P.n[k] || 0) > 0 ? (P.r[k] ?? 5) : null]))
  return (
    <div className="today">
      <div className="thead">
        <div>
          <h1>Today</h1>
          <div className="mu">
            {mains.length
              ? 'Recommendations follow your main subjects.'
              : 'Star your main subjects to get recommendations.'}
          </div>
        </div>
        {mains.length > 0 && (
          <div className="mains">
            <span className="mu">Your mains</span>
            {mains.map(s => (
              <button key={s} className="chip" title="Remove from mains" onClick={() => toggle(s)}>
                ★ {subName(s)}
              </button>
            ))}
          </div>
        )}
      </div>
      {!can && (
        <div className="card" style={{ marginBottom: 14 }}>
          <b>Start here:</b> take a short placement test on a card below, or{' '}
          <button onClick={() => skip(subs)}>skip placement and start every subject at 5.000</button>
        </div>
      )}
      <div className="tgrid">
        <div>
          <div className="thead2">
            <h2>Your ratings</h2>
            <span className="mu">Select ☆ on a card to make it a main.</span>
          </div>
          <div className="rcards">
            <div className="rc all">
              <div className="t">
                <span>Overall</span>
              </div>
              <div className="num">{ov === null ? '—' : ov.toFixed(3)}</div>
              <div className="lv">{ov === null ? 'No rating yet' : levelName(ov) + ' · practice estimate'}</div>
              <div className="conf">
                <div className="sub">All rated subjects. Stronger and higher-confidence ones count more.</div>
                <button className="link" onClick={progress}>
                  How it is calculated
                </button>
              </div>
            </div>
            {subs.map(s => {
              const n = P.n[s] || 0,
                on = mains.includes(s),
                rated = confOf(n) > 0,
                placed = !!P.diag[s],
                r = P.r[s] ?? 5
              return (
                <div className={'rc' + (on ? ' main' : '') + (placed ? '' : ' un')} key={s}>
                  <div className="t">
                    <span>{subName(s)}</span>
                    <button
                      className="star"
                      aria-pressed={on}
                      aria-label={`${on ? 'Remove' : 'Make'} ${subName(s)} ${on ? 'from' : 'a'} main`}
                      onClick={() => toggle(s)}
                    >
                      {on ? '★' : '☆'}
                    </button>
                  </div>
                  {pl === s ? (
                    <div className="tiers">
                      {PLACE_TIERS.map(t => (
                        <button
                          key={t.n}
                          title={t.blurb}
                          onClick={() => {
                            setPl(null)
                            place(s, t.n)
                          }}
                        >
                          {t.name} · {t.n}
                        </button>
                      ))}
                      <button className="link" onClick={() => setPl(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : !placed ? (
                    <>
                      <div className="num dim">—</div>
                      <div className="lv">Not placed</div>
                      <div className="conf">
                        <button className="p" onClick={() => setPl(s)}>
                          Take placement
                        </button>
                        <button className="link" title="Start at 5.000 with no confidence" onClick={() => skip([s])}>
                          Skip
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={'num' + (confOf(n) < 0.2 ? ' dim' : '')}>{r.toFixed(3)}</div>
                      <div className="lv">{rated ? levelName(r, confOf(n)) : 'No answers yet'}</div>
                      <Meter n={n} />
                      <button className="link re" onClick={() => setPl(s)}>
                        {n ? 'Retake placement' : 'Take placement'}
                      </button>
                    </>
                  )}
                </div>
              )
            })}
            <div className="rc hexc">
              <div className="t">
                <span>By subject</span>
              </div>
              <Hex size={170} series={[{ name: 'You', color: 'var(--ac)', vals }]} />
            </div>
          </div>
          <div className="three tactions">
            <div className="card">
              <h3>Match vs bot</h3>
              <p className="mu">Choose length and opponent</p>
              <button disabled={!can} onClick={() => nav('play')}>
                Set up match
              </button>
            </div>
            <div className="card">
              <h3>Practice any subject</h3>
              <p className="mu">Mains or not, your choice</p>
              <button onClick={() => nav('setup')}>Choose</button>
            </div>
            <div className="card">
              <h3>Team game</h3>
              <p className="mu">Room code or invite</p>
              <button disabled={!can} onClick={() => nav('team')}>
                Create or join
              </button>
            </div>
          </div>
        </div>
        <div className="recs">
          <div className="seg rectabs" role="tablist" aria-label="Today panel">
            {(
              [
                ['plan', 'Recommended'],
                ['goals', 'Goals'],
              ] as const
            ).map(([v, t]) => (
              <button
                key={v}
                role="tab"
                aria-selected={side === v}
                aria-pressed={side === v}
                onClick={() => setSide(v)}
              >
                {t}
              </button>
            ))}
          </div>
          {side === 'goals' ? (
            <>
              <Goals P={P} />
              {extra}
            </>
          ) : (
            <>
              {placedMains.length > 0 && (
                <div className="card rec">
                  <div className="rtop">
                    <span className="chip">Daily plan</span>
                    <span className="mu">about 10 min</span>
                  </div>
                  <h3>Today’s set · 12 toss-ups</h3>
                  <p className="mu">
                    {rv?.qs.length ? `${Math.min(6, rv.qs.length)} due for review, then your` : 'Your'} weakest topics
                    and questions near your rating.
                  </p>
                  <button className="p" onClick={() => run('daily')}>
                    Start today’s set
                  </button>
                </div>
              )}
              {!mains.length && (
                <div className="card">
                  <p className="mu">Pick one or more main subjects. Only those are recommended.</p>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    {subs.map(s => (
                      <button key={s} onClick={() => toggle(s)}>
                        ☆ {subName(s)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(mains.length > 0 || (rv && rv.qs.length > 0)) && (
                <div className="card reclist">
                  {rv && rv.qs.length > 0 && (
                    <div className="recrow">
                      <div>
                        <b>
                          Review {rv.qs.length} missed question{rv.qs.length === 1 ? '' : 's'}
                        </b>
                        <div className="mu">about {Math.max(1, Math.round(rv.qs.length * 0.6))} min</div>
                      </div>
                      <button onClick={() => start({ pool: tossupsOnly(rv.qs), label: 'Review' })}>Review</button>
                    </div>
                  )}
                  {mains.map(s => {
                    const t = weakest.find(x => x.k.startsWith(s + ':') && x.c < x.a),
                      name = t?.k.slice(s.length + 1)
                    return (
                      <div className="recrow" key={s}>
                        {!P.diag[s] ? (
                          <>
                            <div>
                              <b>{subName(s)}</b>
                              <div className="mu">10-question placement</div>
                            </div>
                            <button onClick={() => place(s, 10)}>Place</button>
                          </>
                        ) : (
                          <>
                            <div>
                              <b>
                                {subName(s)}
                                {name ? ': ' + name : ''}
                              </b>
                              <div className="mu">
                                {t ? `Weakest topic, ${t.c} of ${t.a} correct` : 'Near your rating'}
                              </div>
                            </div>
                            <button onClick={() => drill(s, name)}>Drill</button>
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              {rv && !rv.qs.length && rv.later > 0 && (
                <div className="mu recnote">
                  No reviews due. {rv.later} missed question{rv.later === 1 ? '' : 's'} coming back
                  {rv.next
                    ? ` from ${new Date(rv.next).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`
                    : ''}
                  .
                </div>
              )}
              {placed.length > 0 && (
                <div className="row recdrills">
                  <button
                    onClick={() => run('interrupt')}
                    title="10 toss-ups scored on how early you buzz correctly; a wrong early buzz costs 2"
                  >
                    Interrupt drill
                  </button>
                  {(placedMains.length ? placedMains : placed).some(s => /math|physics|chemistry/.test(s)) && (
                    <button onClick={() => run('math')} title="10 calculation toss-ups with solve times">
                      Math sprint
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function PlaySetup({
  P,
  mutate,
  start,
  custom,
}: {
  P: Profile
  mutate: (f: (P: Profile) => void) => void
  start: (len: number, series?: { you: number; bot: number; best: number }) => void
  custom: () => void
}) {
  const [len, setLen] = useState<number>(20) // -3 = best of three 10-toss-up games
  const subs = store.subjects().filter(s => P.diag[s]),
    sel = (P.p.subjs || []).filter(s => subs.includes(s)),
    mains = mainsOf(P).filter(s => subs.includes(s))
  const Opt = ({ on, set, title, text }: { on: boolean; set: () => void; title: string; text: string }) => (
    <button className={'opt' + (on ? ' on' : '')} aria-pressed={on} onClick={set}>
      <b>{title}</b>
      <span>{text}</span>
    </button>
  )
  const style = P.p.style || 'balanced'
  const weakestTwo = [...subs].sort((a, b) => (P.r[a] ?? 5) - (P.r[b] ?? 5)).slice(0, 2),
    same = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))
  const Seg = <T,>({
    label,
    value,
    options,
    set,
  }: {
    label: string
    value: T
    options: [T, string][]
    set: (v: T) => void
  }) => (
    <>
      <h3>{label}</h3>
      <div className="seg" role="group" aria-label={label}>
        {options.map(([v, t]) => (
          <button key={t} aria-pressed={value === v} onClick={() => set(v)}>
            {t}
          </button>
        ))}
      </div>
    </>
  )
  const go = () => start(len === -3 ? 10 : len, len === -3 ? { you: 0, bot: 0, best: 3 } : undefined)
  return (
    <>
      <h1>New match</h1>
      <div className="mu">A match has a length, a winner and a recap.</div>
      <div className="mgrid">
        <div className="card setup">
          <div>
            <h3>Format</h3>
            <div className="opts five">
              {(
                [
                  [10, 'Sprint', '10 toss-ups'],
                  [20, 'Standard', '20 toss-ups'],
                  [30, 'Long', '30 toss-ups'],
                  [-3, 'Best of 3', '3 × 10 toss-ups'],
                  [0, 'Open', 'Until you end it'],
                ] as const
              ).map(([n, t, x]) => (
                <Opt key={n} on={len === n} set={() => setLen(n)} title={t} text={x} />
              ))}
            </div>
            <h3>Opponent level</h3>
            <div className="opts">
              {(
                [
                  ['easy', 'Easy', '3.000'],
                  ['medium', 'Medium', '5.000'],
                  ['hard', 'Hard', '7.000'],
                  ['match', 'Your level', 'Rated like you'],
                ] as const
              ).map(([k, t, x]) => (
                <Opt
                  key={k}
                  on={P.p.bot === k}
                  set={() =>
                    mutate(c => {
                      c.p.bot = k
                    })
                  }
                  title={t}
                  text={x}
                />
              ))}
            </div>
            <h3>Opponent style</h3>
            <div className="opts">
              {(
                [
                  [
                    'balanced',
                    'Balanced',
                    'Buzzes once it has heard enough. Protects a lead, takes risks when behind.',
                  ],
                  ['aggressive', 'Sprinter', 'Buzzes early and negs more. Punish its mistakes.'],
                  ['patient', 'Steady', 'Waits for the full clue. Rarely negs.'],
                  ['specialist', 'Specialist', 'Strong in math and physics, weak elsewhere.'],
                ] as const
              ).map(([k, t, x]) => (
                <Opt
                  key={k}
                  on={style === k}
                  set={() =>
                    mutate(c => {
                      c.p.style = k
                    })
                  }
                  title={t}
                  text={x}
                />
              ))}
            </div>
            <p className="mu">
              Every bot has stronger and weaker topics that stay the same from match to match. It never repeats your
              wrong choice.
            </p>
          </div>
          <div>
            <h3>Subjects</h3>
            <div className="row chips">
              <button
                aria-pressed={!sel.length}
                className={!sel.length ? 'p' : ''}
                onClick={() =>
                  mutate(c => {
                    c.p.subjs = []
                  })
                }
              >
                All placed
              </button>
              {mains.length > 0 && (
                <button
                  aria-pressed={same(sel, mains)}
                  className={same(sel, mains) ? 'p' : ''}
                  onClick={() =>
                    mutate(c => {
                      c.p.subjs = mains
                    })
                  }
                >
                  My mains
                </button>
              )}
              {subs.length > 2 && (
                <button
                  aria-pressed={same(sel, weakestTwo)}
                  className={same(sel, weakestTwo) ? 'p' : ''}
                  onClick={() =>
                    mutate(c => {
                      c.p.subjs = weakestTwo
                    })
                  }
                >
                  My weakest two
                </button>
              )}
            </div>
            <div className="row chips" style={{ marginTop: 8 }}>
              {subs.map(s => (
                <button
                  key={s}
                  className={sel.includes(s) ? 'p' : ''}
                  aria-pressed={sel.includes(s)}
                  onClick={() =>
                    mutate(c => {
                      c.p.subjs = sel.includes(s) ? sel.filter(x => x !== s) : [...sel, s]
                    })
                  }
                >
                  {subName(s)}
                </button>
              ))}
            </div>
            <Seg
              label="Reading pace"
              value={P.p.wpm}
              options={[
                [120, 'Slow'],
                [160, 'Tournament'],
                [220, 'Fast'],
              ]}
              set={v =>
                mutate(c => {
                  c.p.wpm = v
                })
              }
            />
            <Seg
              label="Bonuses"
              value={P.p.tuOnly ? 'tu' : 'pair'}
              options={[
                ['pair', 'Toss-up and bonus'],
                ['tu', 'Toss-ups only'],
              ]}
              set={v =>
                mutate(c => {
                  c.p.tuOnly = v === 'tu'
                })
              }
            />
            <Seg
              label="Questions"
              value={P.p.src === 'bank' ? 'bank' : 'both'}
              options={[
                ['bank', 'Past packets'],
                ['both', 'Include AI-written'],
              ]}
              set={v =>
                mutate(c => {
                  c.p.src = v as 'bank' | 'both'
                })
              }
            />
          </div>
        </div>
        <div className="side2">
          <div className="card">
            <div className="lbl mu">On the line</div>
            <h2>Rated</h2>
            <div className="rrow">
              <span>Each answer</span>
              <span>moves that subject’s rating</span>
            </div>
            <div className="rrow">
              <span>Win or loss</span>
              <span>no rating change of its own</span>
            </div>
            <div className="rrow">
              <span>Ending mid-question</span>
              <span>counts as a miss</span>
            </div>
          </div>
          <button className="p buzz" disabled={!subs.length} onClick={go}>
            Start match
          </button>
          <button onClick={custom}>Practice setup</button>
        </div>
      </div>
    </>
  )
}
