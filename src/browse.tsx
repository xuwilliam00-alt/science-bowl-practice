import { QuestionEditor } from './qedit'
import { useEffect, useState } from 'react'
import { metaFromName, qMeta, type Meta, sourceGroup, sourceMatches } from './engine'
import { loadReport, store, isMod } from './platform'
import { stemOnly, qkey, qtypeLabel, qtypeOf } from './read'
import { Tex } from './tex'
import { isMisc, subName, type Question } from './types'

export interface Row {
  q: Question
  m: Meta
}
export interface F {
  q: string
  src: string
  year: string
  sub: string
  flag: string
  rnd: string
  lo: string
  hi: string
  sort: 'asc' | 'desc' | 'packet'
  subs?: string[]
}
export const F0: F = { q: '', src: '', year: '', sub: '', flag: '', rnd: '', lo: '', hi: '', sort: 'asc', subs: [] }
const flagOk = (q: Question, k: string) =>
  k === 'gs'
    ? !!q.gs
    : k === 'sa'
      ? !q.choices
      : k === 'mc'
        ? !!q.choices
        : k === 'acc'
          ? !!(q.ax?.length || q.nx?.length || q.bx?.length || q.bnx?.length)
          : true
const ys = (m: Meta) => [m.year, m.set].filter(Boolean).join(' ') || 'Unknown'
/** Every question including Miscellaneous ones; Miscellaneous questions can only be seen here, never played. */
export const rowsOf = (): Row[] => store.all().map(q => ({ q, m: qMeta(q) }))
const rated = (q: Question) => !isMisc(q) && (!!q.dr || !!q.ai)
export const diffText = (q: Question) =>
  isMisc(q) ? 'none (miscellaneous)' : rated(q) ? Number(q.d).toFixed(3) : 'unrated'
/** The subject filter: "misc" picks the Miscellaneous questions; a real subject excludes them. */
const subOk = (q: Question, s: string, many: string[] = []) =>
  (!s || (s === 'misc' ? isMisc(q) : !isMisc(q) && q.sub === s)) &&
  (!many.length || (!isMisc(q) && many.includes(q.sub)))

/** Filters and sorts. A difficulty range only keeps questions whose difficulty is known; unrated ones always sort last. */
export function filterRows(rows: Row[], f: F): Row[] {
  const lo = f.lo.trim() === '' ? null : +f.lo,
    hi = f.hi.trim() === '' ? null : +f.hi,
    text = f.q.toLowerCase()
  const out = rows.filter(
    ({ q, m }) =>
      (!f.src || sourceMatches(m.src, f.src)) &&
      (!f.year || m.year === f.year) &&
      (!f.rnd || m.rnd === f.rnd) &&
      subOk(q, f.sub, f.subs) &&
      (!f.flag || flagOk(q, f.flag)) &&
      (!text || (q.pk + ' ' + q.topic + ' ' + q.tu).toLowerCase().includes(text)) &&
      (lo === null || (rated(q) && q.d >= lo - 1e-9)) &&
      (hi === null || (rated(q) && q.d <= hi + 1e-9))
  )
  const pk = (a: Row, b: Row) =>
    String(a.q.pk).localeCompare(String(b.q.pk), undefined, { numeric: true }) || (a.q.ord || 0) - (b.q.ord || 0)
  if (f.sort === 'packet') return out.sort(pk)
  const dir = f.sort === 'asc' ? 1 : -1
  return out.sort(
    (a, b) => (rated(a.q) === rated(b.q) ? (rated(a.q) ? (a.q.d - b.q.d) * dir : 0) : rated(a.q) ? -1 : 1) || pk(a, b)
  )
}

/** Source / year / round pickers (rounds narrow down to the chosen source and year) + subject, flags, difficulty range and search. */
function FilterBar({
  rows,
  f,
  set,
  sort = true,
  misc = false,
  multi = false,
}: {
  rows: Row[]
  f: F
  set: (p: Partial<F>) => void
  sort?: boolean
  misc?: boolean
  multi?: boolean
}) {
  const scope = rows.filter(
    r => (!f.src || sourceMatches(r.m.src, f.src)) && (!f.year || r.m.year === f.year) && subOk(r.q, f.sub, f.subs)
  )
  const uniq = (a: string[]) =>
    [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))
  const sel = (label: string, v: string, opts: [string, string][], on: (v: string) => void) => (
    <label className="mu">
      {label}
      <select style={{ width: '100%' }} value={v} onChange={e => on(e.target.value)}>
        <option value="">All</option>
        {opts.map(([k, n]) => (
          <option key={k} value={k}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <div className="card">
      <div className="row">
        {sel(
          'Source',
          f.src,
          uniq(rows.map(r => sourceGroup(r.m.src))).map(x => [x, x]),
          v => set({ src: v, rnd: '' })
        )}
        {sel(
          'Year',
          f.year,
          uniq(rows.map(r => r.m.year)).map(x => [x, x]),
          v => set({ year: v, rnd: '' })
        )}
        {sel(
          'Round',
          f.rnd,
          uniq(scope.map(r => r.m.rnd)).map(x => [x, x]),
          v => set({ rnd: v })
        )}
        {multi ? (
          <div className="mu" style={{ flex: 1 }}>
            Subjects
            <details className="dd" style={{ display: 'block', marginTop: 2 }}>
              <summary style={{ color: 'var(--tx)' }}>
                {(f.subs || []).length
                  ? store
                      .allowed()
                      .filter(([k]) => (f.subs || []).includes(k))
                      .map(x => x[1])
                      .join(', ')
                  : 'All'}{' '}
                ▾
              </summary>
              <div className="pop">
                <label>
                  <input type="checkbox" checked={!(f.subs || []).length} onChange={() => set({ subs: [], rnd: '' })} />{' '}
                  All subjects
                </label>
                {store.allowed().map(([k, n]) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={(f.subs || []).includes(k)}
                      onChange={() =>
                        set({
                          subs: (f.subs || []).includes(k)
                            ? (f.subs || []).filter(x => x !== k)
                            : [...(f.subs || []), k],
                          rnd: '',
                        })
                      }
                    />{' '}
                    {n}
                  </label>
                ))}
              </div>
            </details>
          </div>
        ) : (
          sel('Subject', f.sub, misc ? [...store.allowed(), ['misc', 'Miscellaneous']] : store.allowed(), v =>
            set({ sub: v, rnd: '' })
          )
        )}
        {sel(
          'Type',
          f.flag,
          [
            ['mc', 'Multiple choice'],
            ['sa', 'Short answer'],
            ['gs', 'General science'],
            ['acc', 'Has accepted / do-not-accept answers'],
          ],
          v => set({ flag: v })
        )}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <label className="mu">
          Difficulty from
          <input
            type="number"
            min={0}
            max={10}
            step={0.5}
            placeholder="0"
            style={{ width: '100%', boxSizing: 'border-box' }}
            value={f.lo}
            onChange={e => set({ lo: e.target.value })}
          />
        </label>
        <label className="mu">
          to
          <input
            type="number"
            min={0}
            max={10}
            step={0.5}
            placeholder="10"
            style={{ width: '100%', boxSizing: 'border-box' }}
            value={f.hi}
            onChange={e => set({ hi: e.target.value })}
          />
        </label>
        {sort && (
          <label className="mu">
            Sort by
            <select style={{ width: '100%' }} value={f.sort} onChange={e => set({ sort: e.target.value as F['sort'] })}>
              <option value="asc">Difficulty: easiest first</option>
              <option value="desc">Difficulty: hardest first</option>
              <option value="packet">Packet order</option>
            </select>
          </label>
        )}
      </div>
      <input
        style={{ width: '100%', boxSizing: 'border-box', marginTop: 8 }}
        placeholder="Search packet name, topic or question text"
        value={f.q}
        onChange={e => set({ q: e.target.value })}
      />
      <div className="mu" style={{ marginTop: 6, fontSize: 13 }}>
        A difficulty range only shows rated questions (miscellaneous questions have no rating). For questions “around
        3”, use 2.5 to 3.5.
      </div>
    </div>
  )
}

/** One question with its labels. The answer and bonus stay folded away until you open them, so you can look at a question without spoiling it. */
function QCard({ r, play }: { r: Row; play: (o: any) => void }) {
  const [edit, setEdit] = useState(false),
    [, setTick] = useState(0),
    moderator = isMod()
  const { q, m } = r,
    bch = q.bc || (/^[WXYZ]$/i.test(String(q.ba || '')) ? q.choices : null)
  return (
    <div className="card">
      <div style={{ marginBottom: 6 }}>
        <span
          className={'fmt ' + (qtypeOf(q) === 'pair' ? 'pair' : 'tuonly')}
          title={qtypeOf(q) === 'pair' ? 'A toss-up with its bonus' : 'A toss-up with no bonus; it is still rated'}
        >
          {qtypeLabel(q)}
        </span>
        <span className="pill">{isMisc(q) ? 'Miscellaneous' : subName(q.sub)}</span>
        {isMisc(q) && (
          <span className="pill" title="The category the packet gave this question">
            category:{' '}
            {(q as any).origSub
              ? String((q as any).origSub)
                  .toLowerCase()
                  .replace(/^./, c => c.toUpperCase())
              : subName(q.sub)}
          </span>
        )}
        <span className="pill">
          {q.bn ? 'toss-up difficulty' : 'difficulty'} {diffText(q)}
        </span>
        {q.bn &&
          !isMisc(q) &&
          (typeof q.bd === 'number' ? (
            <span className="pill" title="Bonus difficulty">
              bonus difficulty {q.bd.toFixed(3)}
            </span>
          ) : (
            <span
              className="pill"
              title="This bonus has no rating of its own yet (Moderator tools > Scan & rate > Rate bonuses)"
            >
              bonus not rated
            </span>
          ))}
        <span className="pill">
          {q.choices ? 'Multiple choice' : q.items ? 'Short answer · listed items' : 'Short answer'}
        </span>
        <span className="pill">{sourceGroup(m.src)}</span>
        {(m.year || m.set) && <span className="pill">{ys(m)}</span>}
        {m.rnd && <span className="pill">{m.rnd}</span>}
        {q.gs && <span className="pill">GS</span>}
        {q.ai && <span className="pill">🤖 AI</span>}
        <span className="pill" title="Topic">
          {q.topic}
        </span>
      </div>
      <div className="q" style={{ minHeight: 0 }}>
        <Tex s={stemOnly(q.tu, q.choices)} />
      </div>
      {moderator && q.fl?.length ? (
        <div className="mu" style={{ marginTop: 6 }}>
          {q.fl.map((f, i) => (
            <div key={i}>
              {f.k === 'math'
                ? '⚠ Possible math error'
                : f.k === 'format'
                  ? 'Formatting fixed'
                  : f.k === 'transcription'
                    ? 'Transcription'
                    : 'Scan quality'}
              : {f.n}
            </div>
          ))}
        </div>
      ) : null}
      {q.choices && (
        <div style={{ marginTop: 4 }}>
          {Object.entries(q.choices).map(([k, v]) => (
            <div key={k}>
              {k}) <Tex s={v} />
            </div>
          ))}
        </div>
      )}
      <details style={{ marginTop: 8 }}>
        <summary style={{ cursor: 'pointer' }} className="mu">
          Show answer{q.bn ? ' and bonus' : ''}
        </summary>
        <div style={{ marginTop: 6 }}>
          Answer:{' '}
          <b>
            <Tex s={q.choices ? `${q.ans}) ${q.choices[q.ans]}` : q.ans} />
          </b>
          {q.ax?.length ? (
            <div className="mu">
              Also accept: <Tex s={q.ax.join('; ')} />
            </div>
          ) : null}
          {q.nx?.length ? (
            <div className="mu">
              Do not accept: <Tex s={q.nx.join('; ')} />
            </div>
          ) : null}
        </div>
        {q.bn && (
          <div style={{ marginTop: 8 }}>
            <div className="mu">Bonus</div>
            <Tex s={stemOnly(q.bn, bch)} />
            {bch && (
              <div>
                {Object.entries(bch).map(([k, v]) => (
                  <div key={k}>
                    {k}) <Tex s={v} />
                  </div>
                ))}
              </div>
            )}
            <div>
              Answer:{' '}
              <b>
                <Tex s={bch ? `${q.ba}) ${bch[q.ba!]}` : String(q.ba)} />
              </b>
            </div>
          </div>
        )}
      </details>
      {moderator && !isMisc(q) && (
        <div style={{ marginTop: 8 }}>
          {edit ? (
            <QuestionEditor
              q={q}
              onClose={() => setEdit(false)}
              onSaved={n => {
                Object.assign(q, n)
                setTick(t => t + 1)
              }}
            />
          ) : (
            <button onClick={() => setEdit(true)}>🛡 Edit question</button>
          )}
        </div>
      )}
      {!isMisc(q) && (
        <div className="row" style={{ marginTop: 8 }}>
          <button onClick={() => play({ kind: 'prac', pool: [q] })}>Play just this question</button>
        </div>
      )}
    </div>
  )
}

const PAGE = 25
function Pager({ page, pages, go: goTo }: { page: number; pages: number; go: (p: number) => void }) {
  const go = (p: number) => {
    goTo(p)
    document.querySelector('.qbmain')?.scrollTo(0, 0)
  }
  return (
    <div className="row" style={{ margin: '8px 0', alignItems: 'center' }}>
      <button disabled={page <= 0} onClick={() => go(page - 1)}>
        ← Previous
      </button>
      <div className="mu" style={{ textAlign: 'center' }}>
        Page {page + 1} of {pages}
      </div>
      <button disabled={page >= pages - 1} onClick={() => go(page + 1)}>
        Next →
      </button>
    </div>
  )
}

const ORDERS: [string, ('src' | 'ys' | 'rnd')[]][] = [
  ['Source → Year/Set → Round', ['src', 'ys', 'rnd']],
  ['Source → Round → Year/Set', ['src', 'rnd', 'ys']],
  ['Year/Set → Source → Round', ['ys', 'src', 'rnd']],
  ['Year/Set → Round → Source', ['ys', 'rnd', 'src']],
  ['Round → Source → Year/Set', ['rnd', 'src', 'ys']],
  ['Round → Year/Set → Source', ['rnd', 'ys', 'src']],
]

export function Database({ play, exit }: { play: (o: any) => void; exit: () => void }) {
  const [view, setView] = useState<'packets' | 'questions'>('questions'),
    [ord, setOrd] = useState(0),
    [f, setF] = useState<F>(F0),
    [page, setPage] = useState(0),
    [inOrder, setInOrder] = useState(false)
  const rows = rowsOf(),
    shown = filterRows(rows, f),
    playable = shown.filter(r => !isMisc(r.q)),
    set = (p: Partial<F>) => {
      setF({ ...f, ...p })
      setPage(0)
    }
  const pages = Math.max(1, Math.ceil(shown.length / PAGE)),
    pg = Math.min(page, pages - 1)
  const val = (m: Meta, k: string) => (k === 'src' ? sourceGroup(m.src) : k === 'ys' ? ys(m) : m.rnd) || 'Unknown',
    levels = ORDERS[ord][1]
  const render = (items: Row[], lv: number): JSX.Element => {
    if (lv === 3)
      return (
        <>
          {[...new Set(items.map(x => x.q.pk))].map(pk => {
            const qs = items.filter(x => x.q.pk === pk).map(x => x.q),
              n = qs.length,
              note = store.notes()[pk || '']
            return (
              <div className="row" key={pk} style={{ margin: '6px 0' }}>
                <span>
                  {pk} <span className="mu">({n} Q)</span>{' '}
                  {qs.some(isMisc) && <span className="pill">Misc {qs.filter(isMisc).length}</span>}
                  {qs.some(x => x.gs) && <span className="pill">GS {qs.filter(x => x.gs).length}</span>}
                  {qs.some(x => !x.choices) && <span className="pill">SA {qs.filter(x => !x.choices).length}</span>}
                  {note && (
                    <div className="mu" style={{ fontSize: 13 }}>
                      📝 {note}
                    </div>
                  )}
                </span>
                <button className="p" onClick={() => play({ kind: 'prac', packet: pk })}>
                  Play in order
                </button>
                <button onClick={() => play({ kind: 'bot', packet: pk })}>Vs bot</button>
              </div>
            )
          })}
        </>
      )
    const groups = new Map<string, Row[]>()
    items.forEach(x => {
      const k = val(x.m, levels[lv])
      groups.set(k, [...(groups.get(k) || []), x])
    })
    return (
      <>
        {[...groups]
          .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
          .map(([k, g]) => (
            <details key={k} open={lv === 0}>
              <summary style={{ cursor: 'pointer', margin: '6px 0' }}>
                <b>{k}</b> <span className="mu">({g.length} questions)</span>
              </summary>
              <div style={{ paddingLeft: 14 }}>{render(g, lv + 1)}</div>
            </details>
          ))}
      </>
    )
  }
  return (
    <>
      <div className="row">
        <button className="homeback" onClick={exit}>
          ← Home
        </button>
      </div>
      <h1>Question database</h1>
      <div className="mu">
        {rows.length.toLocaleString()} questions. Source, year, set and round are read from each packet when it is
        scanned (older uploads use the file name, e.g. <code>NSB_2024_Regionals_Round1.pdf</code>); a moderator can edit
        these titles.
      </div>
      {loadReport().some(r => !r.ok) && (
        <div className="card no">
          <b>Some files in the public folder were skipped</b>
          {loadReport()
            .filter(r => !r.ok)
            .map(r => (
              <div key={r.file} style={{ fontSize: 14 }}>
                ❌ {r.file}: {r.msg}
              </div>
            ))}
        </div>
      )}
      <div className="row" style={{ margin: '10px 0' }}>
        <button className={view === 'questions' ? 'p' : ''} onClick={() => setView('questions')}>
          Browse questions
        </button>
        <button className={view === 'packets' ? 'p' : ''} onClick={() => setView('packets')}>
          By packet
        </button>
      </div>
      <div className="qb">
        <div className="qbside">
          <FilterBar rows={rows} f={f} set={set} sort={view === 'questions'} misc />
          <div className="card">
            <div className="row">
              <label className="mu" style={{ flex: 2 }}>
                <input type="checkbox" checked={inOrder} onChange={e => setInOrder(e.target.checked)} /> Play in the
                order shown
              </label>
              <button
                className="p"
                disabled={!playable.length}
                onClick={() => play({ kind: 'prac', pool: playable.map(r => r.q), ordered: inOrder })}
              >
                Practice these {playable.length.toLocaleString()} questions
              </button>
              <button
                disabled={!playable.length}
                onClick={() => play({ kind: 'bot', pool: playable.map(r => r.q), ordered: inOrder })}
              >
                Vs bot
              </button>
            </div>
            {playable.length < shown.length && (
              <div className="mu" style={{ marginTop: 6, fontSize: 13 }}>
                {(shown.length - playable.length).toLocaleString()} miscellaneous question(s) are shown here but can’t
                be played.
              </div>
            )}
          </div>
        </div>
        <div className="qbmain" tabIndex={-1}>
          {!shown.length ? (
            <div className="card mu">No questions match. A moderator can scan packets under Moderator tools.</div>
          ) : view === 'packets' ? (
            <>
              <div className="row" style={{ margin: '8px 0' }}>
                <label className="mu">
                  Group by
                  <select style={{ width: '100%' }} value={ord} onChange={e => setOrd(+e.target.value)}>
                    {ORDERS.map(([l], i) => (
                      <option key={l} value={i}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {render(shown, 0)}
            </>
          ) : (
            <>
              <div className="mu">
                {shown.length.toLocaleString()} questions · showing {pg * PAGE + 1}–
                {Math.min(shown.length, pg * PAGE + PAGE)}
              </div>
              <Pager page={pg} pages={pages} go={setPage} />
              {shown.slice(pg * PAGE, pg * PAGE + PAGE).map((r, i) => (
                <QCard key={pg + ':' + i + r.q.tu.slice(0, 30)} r={r} play={play} />
              ))}
              <Pager page={pg} pages={pages} go={setPage} />
            </>
          )}
        </div>
      </div>
    </>
  )
}

/** Practice setup: pick subject, source, round and a difficulty range, then practice (or play the bot) on exactly those questions. */
export function PracticeSetup({ play, exit }: { play: (o: any) => void; exit: () => void }) {
  const [f, setF] = useState<F>({ ...F0, sort: 'packet' }),
    [random, setRandom] = useState(true),
    [ratedOnly, setRatedOnly] = useState(false)
  const rows = rowsOf().filter(r => !isMisc(r.q)),
    shown0 = filterRows(rows, f),
    shown = ratedOnly ? shown0.filter(r => rated(r.q)) : shown0,
    set = (p: Partial<F>) => setF({ ...f, ...p }),
    nr = shown.filter(r => rated(r.q)).length
  const go = (kind: 'prac' | 'bot') => play({ kind, pool: shown.map(r => r.q), ordered: !random })
  return (
    <>
      <div className="row">
        <button className="homeback" onClick={exit}>
          ← Home
        </button>
      </div>
      <h1>Practice setup</h1>
      <div className="mu">
        Choose which questions to practice: one or more subjects, a source, a specific round, a difficulty range, or any
        mix. Leave a box on “All” to include everything.
      </div>
      <FilterBar rows={rows} f={f} set={set} sort={false} multi />
      <div className="card">
        <b>{shown.length.toLocaleString()} questions match</b>{' '}
        <span className="mu">({nr.toLocaleString()} with a known difficulty)</span>
        <div className="row" style={{ marginTop: 8 }}>
          <label className="mu">
            <input type="checkbox" checked={ratedOnly} onChange={e => setRatedOnly(e.target.checked)} /> Rated questions
            only
          </label>
          <label className="mu">
            <input type="checkbox" checked={random} onChange={e => setRandom(e.target.checked)} /> Random order (untick
            to keep packet order)
          </label>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="p" disabled={!shown.length} onClick={() => go('prac')}>
            Start practice
          </button>
          <button disabled={!shown.length} onClick={() => go('bot')}>
            Play vs bot
          </button>
        </div>
        {!shown.length && (
          <div className="mu" style={{ marginTop: 6 }}>
            Nothing matches these choices yet. Widen the difficulty range or pick “All”.
          </div>
        )}
      </div>
    </>
  )
}

/** Moderators: rename how packets appear in the database for everyone (source, year, set, round). Download everything afterwards to publish the changes. */
void metaFromName
