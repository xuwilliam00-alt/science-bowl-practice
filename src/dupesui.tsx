import { useState, useSyncExternalStore } from 'react'
import { store, type MergeRec } from './platform'
import { qMeta, qkey } from './read'
import { Tex } from './tex'
import { confirmBox, toast } from './dialog'
import {
  findDupes,
  groupSig,
  likeness,
  mergedPatch,
  mergedRating,
  METHODS,
  suggestKeeper,
  words,
  type DupeGroup,
  type RateMethod,
} from './dupes'
import { subName, type Question } from './types'

// A tiny change counter so the finder and the history card (two separate cards in Moderator tools) stay in step.
let ver = 0
const subs = new Set<() => void>()
const bump = () => {
  ver++
  subs.forEach(f => f())
}
const useVer = () =>
  useSyncExternalStore(
    f => {
      subs.add(f)
      return () => {
        subs.delete(f)
      }
    },
    () => ver
  )

const f1 = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(1))
const labelOf = (q: Question) => {
  const m = qMeta(q)
  return [m.src, m.rnd || q.pk].filter(Boolean).join(' · ').slice(0, 70) || 'unknown packet'
}
const answerOf = (q: Question) => (q.choices ? `${q.ans}) ${q.choices[q.ans] ?? ''}` : q.ans)
const mark = { background: 'rgba(245,158,11,.35)', borderRadius: 3 }

/** The items that merging `members` into `members[keeper]` changes: the question ids that go away, the kept question's new text fields and its new rating. */
function build(
  members: Question[],
  keeper: number,
  include: Set<number>,
  method: RateMethod,
  custom: number | null,
  combine: boolean,
  fill: boolean
) {
  const idx = [...include].filter(i => i !== keeper)
  idx.unshift(keeper)
  const mem = idx.map(i => members[i]),
    k = mem[0],
    kk = qkey(k),
    res = mergedRating(mem, 0, method, custom)
  const rm = new Map<string, Question>()
  for (const q of mem.slice(1)) if (qkey(q) !== kk && !rm.has(qkey(q))) rm.set(qkey(q), q) // exact copies share the kept question's id: nothing to remove
  const rated = mem.filter(q => q.dr).length
  return {
    rec: {
      keeper: kk,
      keeperLabel: labelOf(k),
      removed: [...rm].map(([key, q]) => ({ key, label: labelOf(q) })),
      rating:
        res.d === null
          ? 'no rating'
          : `${METHODS.find(m => m[0] === method)?.[1].toLowerCase()} of ${rated} → ${res.d.toFixed(1)}`,
    },
    patch: mergedPatch(mem, 0, { combineAnswers: combine, fillBonus: fill }),
    rate: { ...(res.d !== null ? { d: res.d } : {}), ...(res.bd !== null ? { bd: res.bd } : {}) },
    res,
    n: mem.length,
  }
}

function GroupView({
  g,
  pos,
  total,
  onDone,
  onDismiss,
  onSkip,
  onPrev,
}: {
  g: DupeGroup
  pos: number
  total: number
  onDone: () => void
  onDismiss: () => void
  onSkip: () => void
  onPrev: () => void
}) {
  const M = g.members
  // Identical copies (same text) are shown as ONE card listing all their ratings, so a group of eight copies takes one card, not eight.
  const versions = (() => {
    const by = new Map<string, number[]>()
    M.forEach((q, i) => {
      const k = qkey(q)
      by.set(k, [...(by.get(k) || []), i])
    })
    return [...by.values()]
  })()
  const [keepV, setKeepV] = useState<number>(() => {
    const k = suggestKeeper(M)
    return Math.max(
      0,
      versions.findIndex(v => v.includes(k))
    )
  })
  const [incV, setIncV] = useState<Set<number>>(() => new Set<number>(versions.map((_, i) => i)))
  const [method, setMethod] = useState<RateMethod>('mean'),
    [custom, setCustom] = useState<string>(''),
    [combine, setCombine] = useState<boolean>(true),
    [fill, setFill] = useState<boolean>(true)
  const incl = new Set<number>(incV)
  incl.add(keepV)
  const memberIdx = new Set<number>([...incl].flatMap(v => versions[v])),
    kIdx = suggestKeeper(versions[keepV].map(i => M[i])) // the best copy of the kept wording
  const keeper = versions[keepV][kIdx]
  const b = build(M, keeper, memberIdx, method, custom.trim() === '' ? null : Number(custom), combine, fill),
    kq = M[keeper],
    kw = new Set(words(kq.tu))
  const ratedList = [...memberIdx]
    .map(i => M[i])
    .filter(q => q.dr)
    .map(q => q.d)
  const toggle = (v: number) =>
    setIncV((s: Set<number>) => {
      const n = new Set<number>(s)
      if (n.has(v)) n.delete(v)
      else n.add(v)
      return n
    })
  const merge = () => {
    store.merge([{ rec: b.rec, patch: b.patch, rate: b.rate }])
    bump()
    toast(`Merged ${b.n} questions into one${b.res.d !== null ? ` (rating ${b.res.d.toFixed(1)})` : ''}.`)
    onDone()
  }
  const identical = versions.length === 1
  return (
    <div>
      <div
        className="row"
        style={{ alignItems: 'center', justifyContent: 'space-between', margin: '0 0 8px', flexWrap: 'wrap', gap: 8 }}
      >
        <div>
          <b>
            Group {pos + 1} of {total.toLocaleString()}
          </b>{' '}
          <span className="mu">
            · {M.length} questions · {Math.round(g.min * 100)}% alike · {subName(kq.sub)}
          </span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button onClick={onPrev} disabled={pos === 0} style={{ padding: '6px 12px' }}>
            ← Previous
          </button>
          <button onClick={onSkip} style={{ padding: '6px 12px' }}>
            Next →
          </button>
        </div>
      </div>
      <div className="mu" style={{ fontSize: 13, marginBottom: 8 }}>
        {identical ? (
          'These are identical copies of one question. They will be combined into one, with the rating worked out from the copies’ ratings.'
        ) : (
          <>
            Pick the wording to <b>keep</b>; untick a wording to leave it out.{' '}
            <span style={mark}>Highlighted words</span> are not in the kept question.
          </>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))', gap: 10 }}>
        {versions.map((idx, v) => {
          const q = M[idx[0]],
            isK = v === keepV,
            on = incl.has(v),
            ws = q.tu.split(/\s+/),
            copies = idx.map(i => M[i]),
            rl = copies.filter(c => c.dr).map(c => f1(c.d)),
            labels = [...new Set(copies.map(labelOf))]
          return (
            <div
              key={v}
              className="card"
              style={{
                margin: 0,
                padding: 12,
                opacity: on ? 1 : 0.55,
                outline: isK ? '2px solid var(--ok, #2e9e5b)' : undefined,
              }}
            >
              {!identical && (
                <div className="row" style={{ alignItems: 'center', gap: 12, marginBottom: 6, flexWrap: 'wrap' }}>
                  <label style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                    <input type="radio" name={'keep-' + g.id} checked={isK} onChange={() => setKeepV(v)} /> Keep this
                    wording
                  </label>
                  {!isK && (
                    <label className="mu" style={{ whiteSpace: 'nowrap' }}>
                      <input type="checkbox" checked={on} onChange={() => toggle(v)} /> merge it in
                    </label>
                  )}
                  <span className="mu" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                    {isK ? 'kept' : `${Math.round(likeness(q, kq) * 100)}% like kept`}
                  </span>
                </div>
              )}
              <div className="mu" style={{ fontSize: 12.5, marginBottom: 6 }}>
                {copies.length > 1 ? (
                  <>
                    <b>{copies.length} identical copies</b> · ratings: {rl.length ? <b>{rl.join(', ')}</b> : 'none'}
                    {rl.length < copies.length ? ` · ${copies.length - rl.length} unrated` : ''}
                  </>
                ) : (
                  <>{q.dr ? <b>rated {f1(q.d)}</b> : q.ai ? 'AI-written, unrated' : 'unrated'}</>
                )}
                {q.bn ? ' · has bonus' : ''}
                {q.misc ? ' · miscellaneous' : ''}
                <br />
                {labels.slice(0, 4).join(' · ')}
                {labels.length > 4 ? ` · +${labels.length - 4} more` : ''}
              </div>
              <div style={{ lineHeight: 1.6, fontSize: 14.5 }}>
                {ws.map((w, j) => {
                  const t = words(w)
                  return (
                    <span key={j} style={!isK && t.length && !t.every(x => kw.has(x)) ? mark : undefined}>
                      <Tex s={w} />{' '}
                    </span>
                  )
                })}
              </div>
              <div style={{ marginTop: 6, fontSize: 13.5 }}>
                <b>Answer:</b> <Tex s={answerOf(q)} />
                {(q.ax || []).length > 0 && <span className="mu"> · also accepts {(q.ax || []).join(', ')}</span>}
              </div>
              {q.bn && (
                <div className="mu" style={{ marginTop: 4, fontSize: 12.5 }}>
                  Bonus: <Tex s={q.bn.length > 160 ? q.bn.slice(0, 160) + '…' : q.bn} /> →{' '}
                  <Tex s={q.bc ? `${q.ba}) ${q.bc[q.ba || ''] ?? ''}` : q.ba || ''} />
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="mbox mmerge">
        <b className="mbig">{b.res.d === null ? '–' : b.res.d.toFixed(1)}</b>
        <b>Merged rating</b>{' '}
        <span className="mu">
          · ratings in this merge: {ratedList.length ? ratedList.map(f1).join(', ') : 'none (all unrated)'}
        </span>
        <div className="row" style={{ alignItems: 'center', gap: 12, marginTop: 8, flexWrap: 'wrap' }}>
          <label className="mu">
            How to combine{' '}
            <select value={method} onChange={e => setMethod(e.target.value as RateMethod)}>
              {METHODS.map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {method === 'custom' && (
            <label className="mu">
              Rating (1–10){' '}
              <input
                type="number"
                min={0}
                max={10}
                step={0.1}
                style={{ width: 90 }}
                value={custom}
                onChange={e => setCustom(e.target.value)}
              />
            </label>
          )}
          <div style={{ fontSize: 16 }}>
            → <b>{b.res.d === null ? 'stays unrated' : b.res.d.toFixed(1)}</b>
            {b.res.bd !== null && <span className="mu"> · bonus {b.res.bd.toFixed(1)}</span>}
            <span className="mu" style={{ fontSize: 13 }}>
              {' '}
              (kept question now: {kq.dr ? f1(kq.d) : 'unrated'})
            </span>
          </div>
        </div>
        <div className="row" style={{ gap: 16, marginTop: 8, flexWrap: 'wrap' }}>
          {!kq.choices && !identical && (
            <label className="mu">
              <input type="checkbox" checked={combine} onChange={e => setCombine(e.target.checked)} /> Combine “also
              accept” / “do not accept” answers
            </label>
          )}
          {!kq.bn && M.some(q => q.bn) && (
            <label className="mu">
              <input type="checkbox" checked={fill} onChange={e => setFill(e.target.checked)} /> Take the bonus from
              another copy (the kept one has none)
            </label>
          )}
        </div>
      </div>
      <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
        <button className="p" disabled={memberIdx.size < 2} onClick={merge}>
          {b.rec.removed.length === 0
            ? `Combine ${memberIdx.size} identical copies`
            : `Merge ${memberIdx.size} questions into the kept one`}
        </button>
        <button onClick={onDismiss} title="Remember that these are different questions and stop showing this group">
          Not duplicates
        </button>
        <button onClick={onSkip}>Skip for now</button>
      </div>
      {b.rec.removed.length > 0 && (
        <div className="mu" style={{ marginTop: 6, fontSize: 12.5 }}>
          {b.rec.removed.length} other wording{b.rec.removed.length === 1 ? '' : 's'} will be removed from the database.
          You can undo this under Merge history.
        </div>
      )}
    </div>
  )
}

/** Moderator tools > Duplicates: finds nearly identical questions, lets the moderator merge them one group at a time or all the clear-cut ones at once. */
export function DuplicateFinder() {
  useVer()
  const [thr, setThr] = useState<number>(85),
    [sameAns, setSameAns] = useState<boolean>(true),
    [busy, setBusy] = useState<boolean>(false),
    [prog, setProg] = useState<number>(0)
  const [groups, setGroups] = useState<DupeGroup[] | null>(null),
    [pos, setPos] = useState<number>(0)
  const [bulkMin, setBulkMin] = useState<number>(100),
    [bulkMethod, setBulkMethod] = useState<RateMethod>('mean'),
    [bulkCombine, setBulkCombine] = useState<boolean>(true)
  const scan = async () => {
    setBusy(true)
    setProg(0)
    try {
      const all = await findDupes(store.dupeSource(), { threshold: thr / 100, sameAnswer: sameAns }, (d, t) =>
        setProg(Math.round((d / Math.max(1, t)) * 100))
      )
      const skip = new Set(store.dupeSkips()),
        done = store.mergedKeepers()
      setGroups(all.filter(g => !skip.has(g.id) && !(new Set(g.keys).size === 1 && done.has(g.keys[0]))))
      setPos(0)
    } catch (e: any) {
      toast('The scan failed: ' + (e?.message || e), false)
    }
    setBusy(false)
  }
  const nSkipped = store.dupeSkips().length,
    merges = store.merges()
  const drop = (id: string) => setGroups(gs => (gs || []).filter(g => g.id !== id)) // `pos` is clamped when rendering
  const bulk = groups ? groups.filter(g => g.min * 100 + 1e-9 >= bulkMin) : []
  const bulkRemoved = bulk.reduce((a, g) => a + new Set(g.keys).size - 1, 0),
    bulkCopies = bulk.reduce((a, g) => a + g.members.length, 0)
  const runBulk = async () => {
    if (!bulk.length) return
    if (
      !(await confirmBox(
        `Merge ${bulk.length.toLocaleString()} groups?`,
        `${bulkCopies.toLocaleString()} questions in ${bulk.length.toLocaleString()} groups (each at least ${bulkMin}% alike) will each become one question. ${bulkRemoved.toLocaleString()} questions are removed from the database; the rest were exact copies that only needed their ratings combined. Each group keeps the best-looking question and gets the “${METHODS.find(m => m[0] === bulkMethod)?.[1].toLowerCase()}” rating. Every merge can be undone under Merge history.`,
        'Merge them all'
      ))
    )
      return
    const items = bulk.map(g => {
      const all = new Set<number>(g.members.map((_, i) => i)),
        k = suggestKeeper(g.members),
        b = build(g.members, k, all, bulkMethod, null, bulkCombine, true)
      return { rec: b.rec, patch: b.patch, rate: b.rate }
    })
    store.merge(items)
    bump()
    const ids = new Set(bulk.map(g => g.id))
    setGroups(gs => (gs || []).filter(g => !ids.has(g.id)))
    setPos(0)
    toast(`Merged ${items.length.toLocaleString()} groups (${bulkRemoved.toLocaleString()} questions removed).`)
  }
  return (
    <div className="mpage">
      <section className="mc mbar">
        <label className="mu">
          Count as duplicates when at least <b>{thr}%</b> alike
          <input
            type="range"
            min={60}
            max={100}
            step={1}
            value={thr}
            onChange={e => setThr(+e.target.value)}
            style={{ width: '100%' }}
          />
        </label>
        <label className="mu">
          <input type="checkbox" checked={sameAns} onChange={e => setSameAns(e.target.checked)} /> Answers must match
        </label>
        {nSkipped > 0 && (
          <span className="mu">
            {nSkipped} hidden as “not duplicates” ·{' '}
            <button
              className="mlink"
              onClick={() => {
                store.skipDupes(null)
                bump()
                toast('Hidden groups will show again on the next scan.')
              }}
            >
              show
            </button>
          </span>
        )}
        <button className="p" disabled={busy} onClick={scan}>
          {busy ? `Scanning… ${prog}%` : groups ? 'Scan again' : 'Find duplicates'}
        </button>
      </section>
      {merges.length > 0 && (
        <div className="mu msmall">
          ⚠ {merges.length.toLocaleString()} merge{merges.length === 1 ? '' : 's'} saved in this browser only. Publish
          to share them with everyone.
        </div>
      )}
      <div className="mcols dupes">
        <div>
          {!groups ? (
            <section className="mc">
              <h3>Find duplicates</h3>
              <div className="mu">
                Finds questions with almost the same wording. A pair only counts when the numbers match exactly, the
                answers agree, and both are the same kind in the same subject.
              </div>
            </section>
          ) : !groups.length ? (
            <section className="mc">No duplicate groups at {thr}%. Nothing to merge.</section>
          ) : (
            <section className="mc">
              <div key={groups[Math.min(pos, groups.length - 1)].id}>
                <GroupView
                  g={groups[Math.min(pos, groups.length - 1)]}
                  pos={Math.min(pos, groups.length - 1)}
                  total={groups.length}
                  onDone={() => drop(groups[Math.min(pos, groups.length - 1)].id)}
                  onDismiss={() => {
                    const g = groups[Math.min(pos, groups.length - 1)]
                    store.skipDupes(g.id)
                    bump()
                    drop(g.id)
                  }}
                  onSkip={() => setPos((p: number) => (p + 1) % groups.length)}
                  onPrev={() => setPos((p: number) => Math.max(0, p - 1))}
                />
              </div>
            </section>
          )}
        </div>
        <div className="mside">
          <section className="mc">
            <h3>Merge clear cases together</h3>
            <div className="mu">Keeps the most complete human-written copy of each group.</div>
            {groups && groups.length > 0 ? (
              <>
                <div className="row">
                  <label className="mu">
                    At least{' '}
                    <select value={bulkMin} onChange={e => setBulkMin(+e.target.value)}>
                      {[100, 98, 95, 90, 85, thr]
                        .filter((v, i, a) => v >= thr && a.indexOf(v) === i)
                        .sort((a, b) => b - a)
                        .map(v => (
                          <option key={v} value={v}>
                            {v}% alike
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="mu">
                    Rating{' '}
                    <select value={bulkMethod} onChange={e => setBulkMethod(e.target.value as RateMethod)}>
                      {METHODS.filter(m => m[0] !== 'custom').map(([k, n]) => (
                        <option key={k} value={k}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="mu">
                  <input type="checkbox" checked={bulkCombine} onChange={e => setBulkCombine(e.target.checked)} />{' '}
                  Combine accepted answers
                </label>
                <div>
                  <button disabled={!bulk.length} onClick={runBulk}>
                    Preview {bulk.length.toLocaleString()} group{bulk.length === 1 ? '' : 's'}…
                  </button>
                </div>
              </>
            ) : (
              <div className="mu msmall">Run a scan first.</div>
            )}
          </section>
          <section className="mc">
            <h3>Merge history</h3>
            <MergeHistory />
          </section>
        </div>
      </div>
    </div>
  )
}

/** Every merge made in this browser, newest first, each with Undo. */
export function MergeHistory() {
  useVer()
  const [all, setAll] = useState<boolean>(false),
    ms = [...store.merges()].reverse(),
    shown = all ? ms : ms.slice(0, 25),
    pub = store.publishedRemoved()
  const undo = (m: MergeRec[]) => {
    store.unmerge(m.map(x => x.id))
    bump()
    toast(m.length === 1 ? 'Merge undone.' : `${m.length.toLocaleString()} merges undone.`)
  }
  if (!ms.length)
    return (
      <div className="mu">
        No merges made in this browser yet.
        {pub > 0 && (
          <>
            {' '}
            {pub.toLocaleString()} question{pub === 1 ? ' was' : 's were'} already merged away in the published files.
          </>
        )}
      </div>
    )
  return (
    <>
      <div className="scroll" style={{ maxHeight: 380 }}>
        {shown.map(m => (
          <div key={m.id} className="mrow">
            <div title={m.removed.map(r => r.label).join('; ')}>
              <b>{m.removed.length ? `${m.removed.length + 1} copies → 1` : 'Identical copies combined'}</b>
              <span className="mu">
                {m.keeperLabel} · {new Date(m.at).toLocaleDateString()} · {m.rating}
              </span>
            </div>
            <button onClick={() => undo([m])}>Undo</button>
          </div>
        ))}
        {!all && ms.length > shown.length && (
          <button style={{ marginTop: 6 }} onClick={() => setAll(true)}>
            Show all {ms.length.toLocaleString()}
          </button>
        )}
      </div>
      <div className="mu msmall">
        Publish to share merges with everyone.
        {pub > 0 ? ` ${pub.toLocaleString()} more are in the published files.` : ''}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button
          className="no"
          onClick={async () => {
            if (
              await confirmBox(
                'Undo every merge?',
                `All ${ms.length.toLocaleString()} merges made in this browser will be undone.`,
                'Undo all'
              )
            )
              undo(ms)
          }}
        >
          Undo all merges…
        </button>
      </div>
    </>
  )
}
