import { ModAiTeams } from './aiteams'
import './teams.css'
import { isMisc } from './types'
import { ModCalibration } from './modcal'
import { ModExplanations } from './modex'
import { ModLimits } from './limits'
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ModAccess, ModAI, ModDrive, ModAccounts, ModGuestCodes, ModReports, ModReset, ModUsers } from './modx'
import { DuplicateFinder } from './dupesui'
import { QuestionEditor } from './qedit'
import { bonusTodo, chemTodo, rjGet, rjSub, startRerate, stopRerate, topicTodo } from './rerate'
import { getScanPar, jobGet, jobSub, retryFailed, setScanPar, startScan } from './jobs'
import { pdfText } from './pdf'
import { confirmBox, toast } from './dialog'
import { API, loadReport, store } from './platform'
import { brokenWhy } from './bankfix'
import { cleanAnswer, qkey, qMeta, type Meta } from './read'
import { listRepLog, listReports, type RepLog } from './account'
import { Tex } from './tex'
import { ALL_SUBJECTS, subName, type Profile, type Question } from './types'
import './modtools.css'

type Mutate = (f: (P: Profile) => void) => void
const n_ = (x: number) => x.toLocaleString()
const Card = ({ title, children, className = '' }: { title?: ReactNode; children?: ReactNode; className?: string }) => (
  <section className={'mc ' + className}>
    {title && <h3>{title}</h3>}
    {children}
  </section>
)
const Row = ({ t, d, children }: { t: ReactNode; d?: ReactNode; children?: ReactNode }) => (
  <div className="mrow">
    <div>
      <b>{t}</b>
      {d && <span className="mu">{d}</span>}
    </div>
    {children && <div className="mbtns">{children}</div>}
  </div>
)
const localReports = (): number => {
  try {
    return JSON.parse(localStorage.getItem('bl-question-reports') || '[]').length
  } catch {
    return 0
  }
}
const ago = (t: number) => {
  const s = Math.max(0, (Date.now() - t) / 1000)
  return s < 5400
    ? Math.max(1, Math.round(s / 60)) + ' min ago'
    : s < 129600
      ? Math.round(s / 3600) + ' h ago'
      : Math.round(s / 86400) + ' days ago'
}
function Countdown({ until }: { until: number }) {
  const [, t] = useState(0)
  useEffect(() => {
    const i = setInterval(() => t(x => x + 1), 500)
    return () => clearInterval(i)
  }, [])
  return <>{Math.max(0, Math.ceil((until - Date.now()) / 1000))}s</>
}

/** Problems worth fixing before the bank is shared. */
function useChecks(stamp: unknown) {
  return useMemo(() => {
    const bank = store.bank()
    const notes = bank.filter(q => !q.choices && cleanAnswer(q.ans) !== String(q.ans ?? '').trim())
    const choice = bank.filter(q => q.choices && q.choices[q.ans] == null)
    const by = new Map<string, Question[]>()
    for (const q of store.dupeSource()) {
      const k = qkey(q)
      const a = by.get(k)
      if (a) a.push(q)
      else by.set(k, [q])
    }
    let copies = 0,
      disagree = 0
    for (const a of by.values())
      if (a.length > 1) {
        copies++
        const d = a.filter(q => q.dr).map(q => q.d)
        if (d.length > 1 && Math.max(...d) - Math.min(...d) >= 2) disagree++
      }
    return { notes, choice, copies, disagree, broken: store.all().filter(q => !isMisc(q) && brokenWhy(q)) }
  }, [stamp])
}

function Overview({ go, reports }: { go: (k: string) => void; reports: number }) {
  const bank = store.bank(),
    unpub = store.localBank().length,
    rated = bank.filter(q => q.dr).length,
    job = jobGet()
  const misc = store.all().length - bank.length,
    chem = bank.filter(chemTodo).length,
    c = useChecks(bank.length + ':' + rated)
  const mean = rated ? bank.filter(q => q.dr).reduce((a, q) => a + q.d, 0) / rated : null
  const [log, setLog] = useState<RepLog[]>([])
  useEffect(() => {
    if (API)
      listRepLog()
        .then(setLog)
        .catch(() => {})
  }, [])
  const act = [
    ...log.map(l => ({ at: l.ts, t: `@${l.who}: ${l.kind.replace(/-/g, ' ')}`, d: l.text })),
    ...store
      .merges()
      .map(m => ({
        at: m.at,
        t: m.removed.length ? `Merged ${m.removed.length + 1} copies` : 'Combined identical copies',
        d: m.keeperLabel,
      })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 6)
  const todo = (
    [
      [
        reports,
        `${n_(reports)} report${reports === 1 ? '' : 's'} waiting`,
        'Ratings stay unchanged until you decide.',
        'reports',
        'Review reports',
      ],
      [
        c.notes.length,
        `${n_(c.notes.length)} answers contain editor notes`,
        'They can cause correct answers to be marked wrong.',
        'publish',
        'Clean up',
      ],
      [
        c.broken.length,
        `${n_(c.broken.length)} questions can’t be played`,
        'A missing picture or scan leftovers. They are held back until edited.',
        'publish',
        'Review',
      ],
      [
        c.choice.length,
        `${n_(c.choice.length)} multiple-choice answers match no choice`,
        'No player can get these right.',
        'publish',
        'Fix',
      ],
      [
        c.disagree,
        `${n_(c.disagree)} question groups disagree on difficulty`,
        'Copies differ by 2 points or more.',
        'dupes',
        'Open duplicates',
      ],
      [
        bank.length - rated,
        `${n_(bank.length - rated)} questions are not rated`,
        'They never move anyone’s rating.',
        'scan',
        'Rate',
      ],
      [unpub, `${n_(unpub)} questions are not published`, 'Only this browser can see them.', 'publish', 'Publish'],
      [chem, `${n_(chem)} need chemistry notation fixed`, 'Subscripts and charges.', 'scan', 'Fix'],
      [job.failed, `${n_(job.failed)} scanned file(s) failed`, 'Pick them again to retry.', 'scan', 'Open'],
    ] as [number, string, string, string, string][]
  ).filter(x => x[0] > 0)
  const stat = (k: string, v: string, note: string) => (
    <div className="mc mstat">
      <span className="mlbl">{k}</span>
      <div className="mbig">{v}</div>
      <div className="mu">{note}</div>
    </div>
  )
  return (
    <div className="mpage">
      <div className="mstats">
        {stat(
          'Questions',
          n_(bank.length),
          `${store.subjects().length} of ${ALL_SUBJECTS.length} subjects on · ${n_(misc)} misc.`
        )}
        {stat('Rated', (bank.length ? Math.floor((rated / bank.length) * 100) : 0) + '%', `${n_(rated)} questions`)}
        {stat('Unpublished', n_(unpub), 'saved only in this browser')}
        {stat('Mean difficulty', mean === null ? '–' : mean.toFixed(2), 'across rated questions')}
      </div>
      <div className="mcols overview">
        <Card title="Needs attention">
          {todo.length ? (
            todo.map(([, t, d, k, a], i) => (
              <Row key={t} t={t} d={d}>
                <button className={i === 0 ? 'p' : ''} onClick={() => go(k)}>
                  {a}
                </button>
              </Row>
            ))
          ) : (
            <div className="mu">Nothing needs attention.</div>
          )}
        </Card>
        <Card title="Recent activity">
          {act.length ? (
            act.map((a, i) => <Row key={i} t={a.t} d={`${a.d ? a.d.slice(0, 60) + ' · ' : ''}${ago(a.at)}`} />)
          ) : (
            <div className="mu">Report decisions and merges appear here.</div>
          )}
        </Card>
      </div>
    </div>
  )
}

function Scan() {
  const job = useSyncExternalStore(jobSub, jobGet),
    rr = useSyncExternalStore(rjSub, rjGet)
  const [paste, setPaste] = useState(''),
    [note, setNote] = useState(''),
    [par, setPar] = useState(getScanPar()),
    [msg, setMsg] = useState(''),
    [over, setOver] = useState(false),
    [, tick] = useState(0)
  const bank = store.bank(),
    rated = bank.filter(q => q.dr).length
  const buckets = Array.from({ length: 11 }, (_, k) => bank.filter(q => q.dr && Math.round(q.d) === k).length),
    top = Math.max(1, ...buckets),
    levels = buckets[0] ? buckets.map((n, k) => [k, n]) : buckets.slice(1).map((n, k) => [k + 1, n])
  const add = (list: File[]) => {
    const fs = list.filter(f => /\.(pdf|txt|md|csv|tsv|json)$/i.test(f.name) && !/^\./.test(f.name))
    if (!fs.length) return setMsg('No supported files found (PDF, TXT, MD, CSV, JSON).')
    startScan(
      fs.map(f => ({
        name: f.name.replace(/\.[^.]+$/, ''),
        read: () => (/\.pdf$/i.test(f.name) ? pdfText(f) : f.text()),
        note: note.trim() || undefined,
      }))
    )
    setMsg(`${fs.length} file(s) added. Files that were already scanned are skipped.`)
  }
  const pick = (label: string, extra: any) => (
    <label className="mfile">
      {label}
      <input
        type="file"
        multiple
        {...extra}
        onChange={e => {
          add(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
    </label>
  )
  const go = () => {
    if (
      startScan([
        {
          name: 'pasted-' + new Date().toISOString().slice(0, 10),
          read: async () => paste,
          note: note.trim() || undefined,
        },
      ])
    ) {
      setPaste('')
      setMsg('Pasted text added to the scan.')
    }
  }
  const RANK: Record<string, number> = {
    scanning: 0,
    reading: 1,
    queued: 2,
    failed: 3,
    partial: 3,
    stopped: 4,
    done: 5,
    skipped: 6,
  }
  const LAB: Record<string, string> = {
    queued: 'waiting',
    reading: 'opening',
    scanning: 'scanning',
    done: 'scanned',
    partial: 'some parts failed',
    failed: 'failed',
    skipped: 'already scanned',
    stopped: 'stopped',
  }
  const count = (...s: string[]) => job.rows.filter(r => s.includes(r.state)).length
  const fixes: [string, number, () => void][] = [
    ['Rate bonuses', bank.filter(bonusTodo).length, () => startRerate('bonus')],
    ['Mark buzz points', bank.filter(q => !q.eb).length, () => startRerate('eb')],
    ['Fix chemistry notation', bank.filter(chemTodo).length, () => startRerate('chem')],
    ['Fix long subtopics', bank.filter(topicTodo).length, () => startRerate('topic')],
  ]
  return (
    <div className="mpage">
      <div className="mcols half">
        <Card title="Scan packets">
          <div className="mu">PDF, TXT, MD, CSV or JSON. Scanning runs in the background.</div>
          <div
            className={'mdrop' + (over ? ' over' : '')}
            onDragOver={e => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={e => {
              e.preventDefault()
              setOver(false)
              add(Array.from(e.dataTransfer.files))
            }}
          >
            <b>Drop files here</b>
            <div className="mbtns">
              {pick('Choose files', { accept: '.pdf,.txt,.md,.csv,.tsv,.json' })}
              {pick('Choose folder', { webkitdirectory: '' })}
            </div>
          </div>
          <textarea
            rows={2}
            placeholder="Note for the scanner (optional, saved with every packet)"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
          <textarea
            rows={3}
            placeholder="…or paste packet text here"
            value={paste}
            onChange={e => setPaste(e.target.value)}
          />
          <div className="msplit">
            <label className="mu">
              AI requests at once{' '}
              <select
                value={par}
                onChange={e => {
                  setPar(+e.target.value)
                  setScanPar(+e.target.value)
                }}
              >
                {[4, 6, 10, 16, 24].map(n => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <button className="p" disabled={!paste.trim()} onClick={go}>
              Scan pasted text
            </button>
          </div>
          {msg && <div className="mu msmall">{msg}</div>}
          {job.rows.length > 0 && (
            <>
              <div className="msplit mtop">
                <b>
                  Queue · {job.rows.length} file{job.rows.length === 1 ? '' : 's'}
                </b>
                <span className="mu">
                  {count('done', 'skipped')} finished · {count('reading', 'scanning')} reading · {job.added} questions
                </span>
              </div>
              <div className="mbar1">
                <i style={{ width: (job.total ? Math.round((job.done / job.total) * 100) : 0) + '%' }} />
              </div>
              <div className="scroll" style={{ maxHeight: 260 }}>
                {[...job.rows]
                  .sort((a, b) => RANK[a.state] - RANK[b.state])
                  .map(r => (
                    <Row
                      key={r.name}
                      t={r.name}
                      d={`${LAB[r.state]}${r.parts ? ` · part ${r.partsDone}/${r.parts}` : ''}${r.added ? ` · ${r.added} questions` : ''}${r.badParts ? ` · ${r.badParts} failed part(s)` : ''}${r.note ? ` · ${r.note}` : ''}`}
                    />
                  ))}
              </div>
              {job.bad.length > 0 && (
                <Row
                  t={`${job.bad.length} part(s) failed 3 times`}
                  d={job.bad
                    .slice(0, 3)
                    .map(b => `${b.file}, part ${b.part}`)
                    .join(' · ')}
                >
                  <button onClick={() => retryFailed()}>Retry</button>
                </Row>
              )}
            </>
          )}
        </Card>
        <div className="mside">
          <Card title="Rate question difficulty">
            <div className="mu">
              The AI rates each question and marks the earliest buzz point. 20 at a time, saved as it goes.
            </div>
            <div
              className="mhist"
              role="img"
              aria-label={'Questions per difficulty level: ' + levels.map(([k, n]) => `${k}: ${n}`).join(', ')}
            >
              {levels.map(([k, n]) => (
                <div key={k}>
                  <span>{n ? n_(n) : ''}</span>
                  <i style={{ height: Math.max(n ? 3 : 1, (n / top) * 92) }} />
                  <b>{k}</b>
                </div>
              ))}
            </div>
            <div className="mu msmall">Questions per difficulty level</div>
            {rr.running && (
              <>
                <div className="mbar1">
                  <i style={{ width: Math.round((rr.done / Math.max(1, rr.total)) * 100) + '%' }} />
                </div>
                <div className="mu">
                  {n_(rr.done)} of {n_(rr.total)} checked · {n_(rr.rated)} rated
                  {rr.failed ? ` · ${n_(rr.failed)} failed` : ''}
                  {rr.pauseUntil > Date.now() && (
                    <>
                      {' '}
                      · rate limit, resuming in <Countdown until={rr.pauseUntil} />
                    </>
                  )}
                </div>
              </>
            )}
            {rr.msg && !rr.running && <div className="mu">{rr.msg}</div>}
            <div className="mbtns">
              <button
                className="p"
                disabled={rr.running || rated >= bank.length}
                onClick={() => startRerate('unrated')}
              >
                Rate {n_(bank.length - rated)} unrated
              </button>
              <button disabled={!rr.running} onClick={stopRerate}>
                Stop
              </button>
            </div>
          </Card>
          <Card title="Bulk fixes">
            {fixes.map(([t, n, f]) => (
              <Row key={t} t={t} d={`${n_(n)} question${n === 1 ? '' : 's'}`}>
                <button disabled={!n || rr.running} onClick={f}>
                  Run
                </button>
              </Row>
            ))}
          </Card>
          <div className="msplit">
            <span className="mu msmall">Ratings stay in this browser until published.</span>
            <button
              className="mdanger"
              onClick={async () => {
                if (
                  await confirmBox(
                    'Delete all saved ratings?',
                    'This permanently clears every AI difficulty rating and buzz-point marking saved in this browser. Your question bank and player ratings are not deleted.',
                    'Delete all ratings'
                  )
                ) {
                  store.clearRates()
                  tick(x => x + 1)
                  toast('All browser-saved question ratings deleted.')
                }
              }}
            >
              Delete all saved ratings
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Data() {
  const [, tick] = useState(0),
    [q, setQ] = useState(''),
    [src, setSrc] = useState(''),
    [sel, setSel] = useState(''),
    [edit, setEdit] = useState(''),
    [ren, setRen] = useState(false),
    [to, setTo] = useState(''),
    [from, setFrom] = useState(''),
    [show, setShow] = useState(30),
    [note, setNote] = useState('')
  const bank = store.all(),
    over = store.meta(),
    notes = store.notes()
  const pk = new Map<string, { n: number; m: Meta }>()
  for (const x of bank) {
    const k = x.pk || 'Unknown',
      c = pk.get(k)
    if (c) c.n++
    else pk.set(k, { n: 1, m: qMeta(x) })
  }
  const srcs = [...new Set([...pk.values()].map(v => v.m.src))].sort()
  const list = [...pk]
    .filter(([k, v]) => (!q || k.toLowerCase().includes(q.toLowerCase())) && (!src || v.m.src === src))
    .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
  const cur = pk.has(sel) ? sel : list[0]?.[0] || ''
  useEffect(() => setNote(notes[cur] || ''), [cur])
  const field = (k: string, name: keyof Meta, value: string) => (
    <input
      key={k + name + value}
      aria-label={name}
      defaultValue={value}
      onClick={e => e.stopPropagation()}
      onBlur={e => {
        const v = e.target.value.trim()
        if (v !== value) {
          store.setMeta(k, { [name]: v })
          tick(x => x + 1)
        }
      }}
    />
  )
  return (
    <div className="mpage">
      <div className="mcols data">
        <div className="mside">
          <Card title="Packet titles">
            <div className="mbar flat">
              <input placeholder="Search packets" value={q} onChange={e => setQ(e.target.value)} />
              <select value={src} onChange={e => setSrc(e.target.value)}>
                <option value="">All sources</option>
                {srcs.map(s => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <button
                aria-expanded={ren}
                onClick={() => {
                  setRen(!ren)
                  setFrom(src || srcs[0] || '')
                }}
              >
                Rename a source everywhere
              </button>
            </div>
            {ren && (
              <div className="mbar flat mbox">
                <select value={from} onChange={e => setFrom(e.target.value)}>
                  {srcs.map(s => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <input placeholder="New name" value={to} onChange={e => setTo(e.target.value)} />
                <button
                  className="p"
                  disabled={!from || !to.trim()}
                  onClick={() => {
                    const n = store.renameSource(from, to)
                    toast(`Renamed the source on ${n} packet(s).`)
                    setSrc('')
                    setTo('')
                    setRen(false)
                    tick(x => x + 1)
                  }}
                >
                  Rename
                </button>
              </div>
            )}
            <div className="mtablewrap">
              <table className="mtable">
                <thead>
                  <tr>
                    <th>Packet</th>
                    <th>Source</th>
                    <th>Year</th>
                    <th>Set</th>
                    <th>Round</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, show).map(([k, v]) => (
                    <tr key={k} className={k === cur ? 'on' : ''} onClick={() => setSel(k)}>
                      <td>
                        <button className="mlink" title={`${v.n} questions`} onClick={() => setSel(k)}>
                          {k}
                        </button>
                      </td>
                      {(['src', 'year', 'set', 'rnd'] as const).map(f => (
                        <td key={f} className={'c-' + f}>
                          {edit === k ? field(k, f, v.m[f]) : v.m[f]}
                        </td>
                      ))}
                      <td>
                        <button
                          className="mlink"
                          onClick={e => {
                            e.stopPropagation()
                            setEdit(edit === k ? '' : k)
                          }}
                        >
                          {edit === k ? 'Done' : 'Edit'}
                        </button>
                        {edit === k && over[k] && Object.keys(over[k]).length > 0 && (
                          <button
                            className="mlink"
                            onClick={() => {
                              store.setMeta(k, null)
                              setEdit('')
                              tick(x => x + 1)
                            }}
                          >
                            Undo
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!list.length && <div className="mu">No packets found.</div>}
            {list.length > show && (
              <div>
                <button onClick={() => setShow(show + 100)}>Show more ({n_(list.length - show)} left)</button>
              </div>
            )}
            <div className="mu msmall">Edits apply in this browser at once. Publish to show them to everyone.</div>
          </Card>
          <Card title="Files in the public folder">
            {loadReport().length ? (
              loadReport().map(x => <Row key={x.file} t={`${x.ok ? '✅' : '❌'} ${x.file}`} d={x.msg} />)
            ) : (
              <div className="mu">None loaded.</div>
            )}
          </Card>
        </div>
        <Card title={cur ? `Packet note · ${cur}` : 'Packet note'}>
          {cur ? (
            <>
              <div className="mu">Shown in the question bank and given to the AI whenever this packet is scanned.</div>
              <textarea
                rows={6}
                placeholder="e.g. Questions are labelled TOSS-UP and BONUS. Answers follow ANSWER:."
                value={note}
                onChange={e => setNote(e.target.value)}
              />
              <div>
                <button
                  className="p"
                  disabled={note.trim() === (notes[cur] || '').trim()}
                  onClick={() => {
                    store.setNote(cur, note)
                    tick(x => x + 1)
                    toast('Note saved.')
                  }}
                >
                  Save note
                </button>
              </div>
            </>
          ) : (
            <div className="mu">Pick a packet.</div>
          )}
        </Card>
      </div>
    </div>
  )
}

function Publish({ go }: { go: (k: string) => void }) {
  const [, tick] = useState(0),
    [help, setHelp] = useState(false),
    [changes, setChanges] = useState(false),
    [open, setOpen] = useState(''),
    [editing, setEditing] = useState('')
  const bank = store.bank(),
    local = store.localBank(),
    unpub = local.length,
    unrated = bank.filter(q => !q.dr).length,
    merges = store.merges().length,
    edits = Object.keys(store.meta()).length
  const c = useChecks(bank.length + ':' + unpub + ':' + editing)
  const exp = (onlyNew: boolean) => {
    const qs = (onlyNew ? store.localBank() : store.all()).map(q =>
        q.dr ? q : (({ d, dr, ...r }) => r as typeof q)(q)
      ),
      used = new Set(qs.map(q => q.pk)),
      all = store.notes()
    const out = {
      subjects: store.subjects(),
      removed: store.removed(),
      notes: Object.fromEntries(Object.entries(all).filter(([k]) => used.has(k))),
      meta: Object.fromEntries(Object.entries(store.meta()).filter(([k]) => used.has(k))),
      qs,
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }))
    a.download = onlyNew ? `packets-${new Date().toISOString().slice(0, 10)}.json` : 'bank.json'
    a.click()
  }
  const clear = async () => {
    if (
      await confirmBox(
        'Clear all unpublished packets?',
        `This permanently deletes ${n_(unpub)} scanned questions that are saved only in this browser. Published files are not touched.`,
        'Delete them'
      )
    ) {
      store.clearLocal()
      tick(x => x + 1)
      toast('Unpublished packets cleared.')
    }
  }
  const newPk = new Map<string, number>()
  for (const q of local) newPk.set(q.pk || 'Unknown', (newPk.get(q.pk || 'Unknown') || 0) + 1)
  const check = (key: string, t: string, bad: number, d: string, list?: Question[], warn = true) => (
    <div key={key}>
      <Row t={t} d={bad ? `${n_(bad)} ${d}` : 'Passed'}>
        {bad > 0 && list && (
          <button onClick={() => setOpen(open === key ? '' : key)}>{open === key ? 'Hide' : 'Show'}</button>
        )}
        {bad > 0 && !list && <button onClick={() => go(key === 'rated' ? 'scan' : 'dupes')}>Open</button>}
        <span className={'mchip ' + (bad ? (warn ? 'warn' : '') : 'ok')}>
          {bad ? (warn ? 'FIX FIRST' : 'OPTIONAL') : 'OK'}
        </span>
      </Row>
      {open === key && list && (
        <div className="scroll mbox" style={{ maxHeight: 360 }}>
          {list.slice(0, 25).map(q => (
            <div key={qkey(q)} className="mline">
              <Tex s={q.tu} />
              <div className="msplit">
                <span className="mu">
                  Answer: <Tex s={String(q.ans)} />
                </span>
                <button onClick={() => setEditing(editing === qkey(q) ? '' : qkey(q))}>Edit</button>
              </div>
              {editing === qkey(q) && (
                <QuestionEditor
                  q={q}
                  onClose={() => setEditing('')}
                  onSaved={() => {
                    setEditing('')
                    tick(x => x + 1)
                  }}
                />
              )}
            </div>
          ))}
          {list.length > 25 && <div className="mu">Showing 25 of {n_(list.length)}.</div>}
        </div>
      )}
    </div>
  )
  return (
    <div className="mpage">
      {store.full() && (
        <div className="mc mbox warn">
          Browser storage is full: download your packets now, or they disappear when you close the tab.
        </div>
      )}
      <div className="mcols publish">
        <Card title="Share your changes with everyone">
          <Row
            t="1. Review what changed"
            d={`${n_(unpub)} new questions · ${n_(merges)} merges · ${n_(edits)} edited titles`}
          >
            <button aria-expanded={changes} onClick={() => setChanges(!changes)}>
              {changes ? 'Hide' : 'See changes'}
            </button>
          </Row>
          {changes && (
            <div className="mbox">
              {newPk.size ? (
                [...newPk].map(([k, n]) => (
                  <div key={k}>
                    {k}: {n_(n)} new
                  </div>
                ))
              ) : (
                <div className="mu">No new packets in this browser.</div>
              )}
            </div>
          )}
          <Row t="2. Download the file" d="New packets only, or the whole bank">
            <button className="p" disabled={!unpub} onClick={() => exp(true)}>
              New packets ({n_(unpub)})
            </button>
            <button onClick={() => exp(false)}>Everything ({n_(store.all().length)})</button>
          </Row>
          <Row t="3. Upload on GitHub" d="Your repository → public folder → Add file → Upload files → Commit changes">
            <button aria-expanded={help} onClick={() => setHelp(!help)}>
              {help ? 'Hide instructions' : 'Open instructions'}
            </button>
          </Row>
          {help && (
            <div className="mbox">
              <ol>
                <li>
                  On github.com open your repository, then the <b>public</b> folder. If there isn’t one:{' '}
                  <b>Add file → Create new file</b>, type <code>public/readme.txt</code> and commit.
                </li>
                <li>
                  Click <b>Add file → Upload files</b>, drag in the <code>.json</code> file(s) and click{' '}
                  <b>Commit changes</b>. Every readable .json question file in <code>public</code> is loaded
                  automatically.
                </li>
                <li>
                  If you merged duplicates or changed ratings, delete the older .json files (or replace them with the
                  new download). An old file can bring back old ratings.
                </li>
              </ol>
            </div>
          )}
          <Row t="4. Check it is live" d="Wait about a minute for the green check under Actions, then reload">
            <button onClick={() => location.reload()}>Reload now</button>
          </Row>
        </Card>
        <div className="mside">
          <Card title="Pre-publish checks">
            {check('notes', 'Answers without editor notes', c.notes.length, 'to clean', c.notes)}
            {check('choice', 'Every multiple-choice answer matches a choice', c.choice.length, 'to fix', c.choice)}
            {check(
              'broken',
              'Every question can be played (no missing picture or scan leftovers)',
              c.broken.length,
              'held back from play until edited',
              c.broken
            )}
            {check('dupes', 'No duplicate questions', c.copies, 'groups of identical copies', undefined, false)}
            {check('rated', 'All questions rated', unrated, 'not rated', undefined, false)}
          </Card>
          <Card title="Clear unpublished packets">
            <div className="mu">
              Removes the {n_(unpub)} questions scanned in this browser that are not published. Published files are
              never touched.
            </div>
            <div>
              <button className="mdanger" disabled={!unpub} onClick={clear}>
                Clear unpublished packets…
              </button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

function Players({ mutate }: { mutate: Mutate }) {
  const [subs, setSubs] = useState(store.subjects()),
    bank = store.bank()
  const toggle = (s: string) => {
    const n = subs.includes(s) ? subs.filter(x => x !== s) : [...subs, s]
    if (!n.length) return
    setSubs(n)
    store.setSubjects(n)
  }
  return (
    <div className="mpage">
      <div className="mcols three_">
        <Card title="Subjects you can use">
          {ALL_SUBJECTS.map(([k, n]) => (
            <Row key={k} t={n} d={`${n_(bank.filter(q => q.sub === k).length)} questions`}>
              <button
                className={'mchip mtoggle' + (subs.includes(k) ? ' ok' : '')}
                aria-pressed={subs.includes(k)}
                onClick={() => toggle(k)}
              >
                {subs.includes(k) ? 'ON' : 'OFF'}
              </button>
            </Row>
          ))}
          <div className="mu msmall">Other players get the subjects switched on for their account.</div>
        </Card>
        <Card title="Subject access for one account">
          <ModAccess />
        </Card>
        <Card title="Reset a player’s rating">
          <div className="mu">
            One subject goes back to 5.000 with 0% confidence, and needs placement again. This cannot be undone.
          </div>
          <ModReset mutate={mutate} />
        </Card>
      </div>
    </div>
  )
}

const TABS: [string, string, string?][] = [
  ['overview', 'Overview', 'Start'],
  ['scan', 'Scan & rate', 'Questions'],
  ['dupes', 'Duplicates'],
  ['data', 'Database'],
  ['reports', 'Reports'],
  ['publish', 'Publish'],
  ['players', 'Players', 'People'],
  ['accounts', 'Accounts'],
  ['aiteams', 'AI teams'],
  ['guests', 'Guest codes'],
  ['ai', 'AI', 'System'],
  ['usage', 'Usage & limits'],
  ['calib', 'Calibration & measures'],
  ['explain', 'Explanations'],
]

export function ModTools({
  exit,
  mutate,
  openRoom,
}: {
  exit: () => void
  mutate: Mutate
  openRoom: (code: string) => void
}) {
  const [tab, setTabS] = useState(() => {
    try {
      const t = sessionStorage.getItem('bl-mod-tab')
      return TABS.some(x => x[0] === t) ? t! : 'overview'
    } catch {
      return 'overview'
    }
  })
  const job = useSyncExternalStore(jobSub, jobGet),
    rr = useSyncExternalStore(rjSub, rjGet)
  const [reports, setReports] = useState(localReports())
  useEffect(() => {
    if (API)
      listReports()
        .then(r => setReports(r.length + localReports()))
        .catch(() => {})
  }, [])
  const go = (k: string) => {
    setTabS(k)
    try {
      sessionStorage.setItem('bl-mod-tab', k)
    } catch {
      /* private mode */
    }
    window.scrollTo?.({ top: 0 })
  }
  return (
    <div className="mtools">
      <header className="mhd">
        <h1>Moderator tools</h1>
        <span className="mu">Settings → Moderator tools · visible to moderators only</span>
        <button onClick={exit}>← Back</button>
      </header>
      <nav className="mnav" role="tablist" aria-label="Moderator tools sections">
        {TABS.map(([k, n, g]) => (
          <span key={k} className={g ? 'first' : ''}>
            <i aria-hidden="true">{g || '\u00a0'}</i>
            <button role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go(k)}>
              {n}
              {k === 'reports' && reports > 0 && <em>{reports}</em>}
              {k === 'scan' && (job.running || rr.running) && <em title="Running">●</em>}
            </button>
          </span>
        ))}
      </nav>
      {tab === 'overview' ? (
        <Overview go={go} reports={reports} />
      ) : tab === 'scan' ? (
        <Scan />
      ) : tab === 'dupes' ? (
        <DuplicateFinder />
      ) : tab === 'data' ? (
        <Data />
      ) : tab === 'reports' ? (
        <ModReports mutate={mutate} onCount={setReports} />
      ) : tab === 'publish' ? (
        <Publish go={go} />
      ) : tab === 'players' ? (
        <Players mutate={mutate} />
      ) : tab === 'accounts' ? (
        <div className="mpage">
          <div className="mcols wideleft">
            <Card title="All accounts">
              <ModUsers />
            </Card>
            <Card title="Moderator accounts">
              <ModAccounts />
            </Card>
          </div>
        </div>
      ) : tab === 'aiteams' ? (
        <ModAiTeams openRoom={openRoom} />
      ) : tab === 'guests' ? (
        <div className="mpage">
          <ModGuestCodes />
        </div>
      ) : tab === 'usage' ? (
        <div className="mpage">
          <ModLimits />
        </div>
      ) : tab === 'calib' ? (
        <div className="mpage">
          <ModCalibration />
        </div>
      ) : tab === 'explain' ? (
        <div className="mpage">
          <ModExplanations />
        </div>
      ) : (
        <div className="mpage">
          <div className="mcols wideleft">
            <Card title="AI keys, in the order they are used">
              <ModAI />
            </Card>
            <Card title="Drive key">
              <ModDrive />
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
