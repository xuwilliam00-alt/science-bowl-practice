import { useState } from 'react'
import { PLACE_SHIFT, AI_SOURCE } from './engine'
import { readText, qkey, splitList } from './read'
import { store } from './platform'
import { Tex } from './tex'
import { toast } from './dialog'
import type { Question } from './types'

const L4 = ['W', 'X', 'Y', 'Z']
const lines = (s: string) =>
  s
    .split('\n')
    .map(x => x.trim())
    .filter(Boolean)
const box = { width: '100%', boxSizing: 'border-box' as const }

/** Moderator editor for one question (toss-up and bonus): text, choices, answers, accepted / rejected answers, difficulty, and where the earliest realistic buzz point sits. */
export function QuestionEditor({
  q,
  onClose,
  onSaved,
}: {
  q: Question
  onClose: () => void
  onSaved: (n: Question) => void
}) {
  const [tu, setTu] = useState(q.tu),
    [ch, setCh] = useState<Record<string, string>>({ ...(q.choices || {}) }),
    [ans, setAns] = useState(q.ans)
  const [ax, setAx] = useState((q.ax || []).join('\n')),
    [nx, setNx] = useState((q.nx || []).join('\n'))
  const [bn, setBn] = useState(q.bn || ''),
    [bc, setBc] = useState<Record<string, string>>({ ...(q.bc || {}) }),
    [ba, setBa] = useState(q.ba || '')
  const [bx, setBx] = useState((q.bx || []).join('\n')),
    [bnx, setBnx] = useState((q.bnx || []).join('\n'))
  const [d, setD] = useState(String(Number(q.d).toFixed(1))),
    [bdS, setBdS] = useState(typeof q.bd === 'number' ? String(q.bd.toFixed(1)) : ''),
    [ex, setEx] = useState(q.ex || '')
  const rt = readText(tu, q.choices ? ch : splitList(tu))
  const [ebi, setEbi] = useState<number>(typeof q.ebi === 'number' ? q.ebi : -1)
  const mc = !!q.choices,
    bmc = !!q.bc && Object.keys(bc).length > 0
  const dn = Math.max(0, Math.min(10, Math.round((Number(d) || 0) * 10) / 10))
  const build = (): Question => {
    const bdn = bdS.trim() === '' ? undefined : Math.max(0, Math.min(10, Math.round((Number(bdS) || 0) * 10) / 10)),
      o: any = { ...q, tu: tu.trim(), ans: mc ? ans : ans.trim(), ex, d: dn, ebi, bd: bn.trim() ? bdn : undefined }
    if (mc) {
      o.choices = Object.fromEntries(L4.filter(k => ch[k] !== undefined).map(k => [k, ch[k]]))
      delete o.ax
      delete o.nx
    } else {
      o.ax = lines(ax)
      o.nx = lines(nx)
    }
    if (bn.trim()) {
      o.bn = bn.trim()
      if (bmc) {
        o.bc = Object.fromEntries(L4.filter(k => bc[k] !== undefined).map(k => [k, bc[k]]))
        o.ba = ba
        delete o.bx
        delete o.bnx
      } else {
        delete o.bc
        o.ba = ba.trim()
        o.bx = lines(bx)
        o.bnx = lines(bnx)
      }
    } else {
      delete o.bn
      delete o.bc
      delete o.ba
      delete o.bx
      delete o.bnx
    }
    return o as Question
  }
  const save = () => {
    const o = build()
    if (!o.tu || !String(o.ans).trim()) return void toast('A question needs text and an answer.', false)
    if (q.ai) {
      // generated questions may only live in the AI Generated source
      store.addBank([
        {
          ...o,
          k: undefined,
          src: AI_SOURCE,
          pk: 'ai-generated',
          year: '',
          set: '',
          rnd: '',
          ai: true,
          dr: false,
        } as Question,
      ])
      toast(
        'Uploaded to the database in the “' + AI_SOURCE + '” source (with its true difficulty ' + dn.toFixed(3) + ').'
      )
    } else {
      const key = qkey(q),
        patch: any = { tu: o.tu, ans: o.ans, ex: o.ex ?? '', ebi: o.ebi, bn: o.bn ?? '' }
      for (const k of ['choices', 'ax', 'nx', 'bc', 'ba', 'bx', 'bnx'])
        if ((o as any)[k] !== undefined) patch[k] = (o as any)[k]
      store.fix({ [key]: { ...(store.fixed()[key] || {}), ...patch } })
      store.rate({ [key]: { d: dn, ...(o.bd !== undefined ? { bd: o.bd } : {}) } })
      toast('Updated in the database (Download everything in Moderator tools publishes it).')
    }
    onSaved(o)
    onClose()
  }
  const field = (label: string, el: JSX.Element) => (
    <label style={{ display: 'block', margin: '8px 0' }}>
      <div className="mu" style={{ fontSize: 13 }}>
        {label}
      </div>
      {el}
    </label>
  )
  const letters = (
    v: Record<string, string>,
    set: (x: Record<string, string>) => void,
    key: string,
    pick: string,
    setPick: (s: string) => void
  ) => (
    <div>
      {Object.keys(v).map(k => (
        <div key={k} className="row" style={{ margin: '4px 0', alignItems: 'center' }}>
          <input type="radio" name={key} checked={pick === k} onChange={() => setPick(k)} title="Correct answer" />
          <b>{k})</b>
          <input style={{ flex: 1 }} value={v[k]} onChange={e => set({ ...v, [k]: e.target.value })} />
        </div>
      ))}
      <div className="mu" style={{ fontSize: 12 }}>
        The round button marks the correct choice.
      </div>
    </div>
  )
  return (
    <div className="card" style={{ border: '2px solid var(--ac, #1d4ed8)' }}>
      <h3 style={{ marginTop: 0 }}>Edit question{q.ai ? ' (AI-generated)' : ''}</h3>
      <b>Toss-up</b>
      {field('Question text', <textarea rows={4} style={box} value={tu} onChange={e => setTu(e.target.value)} />)}
      {mc ? (
        <>{field('Choices', letters(ch, setCh, 'tuans', ans, setAns))}</>
      ) : (
        <>
          {field('Answer', <input style={box} value={ans} onChange={e => setAns(e.target.value)} />)}
          {field(
            'Also accept (one per line; delete a line to remove it)',
            <textarea rows={3} style={box} value={ax} onChange={e => setAx(e.target.value)} />
          )}
          {field(
            'Do NOT accept (one per line)',
            <textarea rows={2} style={box} value={nx} onChange={e => setNx(e.target.value)} />
          )}
        </>
      )}
      <div style={{ margin: '10px 0' }}>
        <div className="mu" style={{ fontSize: 13 }}>
          Earliest realistic buzz point: click the last word a player needs to hear. The point goes <i>after</i> that
          word (the gray bar shows it). Choices count as part of the question.
        </div>
        <div className="q" style={{ minHeight: 0, lineHeight: 2 }}>
          {ebi === 0 && <span className="mk gray" />}
          {rt.words.map((w, i) => (
            <span key={i}>
              {rt.starts.includes(i) && <br />}
              <span
                role="button"
                style={{
                  cursor: 'pointer',
                  padding: '0 1px',
                  borderRadius: 3,
                  background: i === ebi - 1 ? 'rgba(141,141,141,.25)' : undefined,
                }}
                onClick={() => setEbi(i + 1)}
              >
                <Tex s={w} />
              </span>
              {(i === ebi - 1 || (i === rt.words.length - 1 && ebi > rt.words.length)) && (
                <span className="mk gray" />
              )}{' '}
            </span>
          ))}
        </div>
        <div className="row">
          <button onClick={() => setEbi(rt.words.length)}>Put it after everything</button>
          <button onClick={() => setEbi(-1)}>Automatic</button>
          <span className="mu">
            {ebi < 0 ? 'Automatic (decided by the app)' : `Set by hand: after word ${ebi} of ${rt.words.length}`}
          </span>
        </div>
      </div>
      <b>Bonus</b>
      {field(
        'Bonus text (empty removes the bonus)',
        <textarea rows={3} style={box} value={bn} onChange={e => setBn(e.target.value)} />
      )}
      {bn.trim() &&
        (bmc ? (
          field('Bonus choices', letters(bc, setBc, 'bnans', ba, setBa))
        ) : (
          <>
            {field('Bonus answer', <input style={box} value={ba} onChange={e => setBa(e.target.value)} />)}
            {field(
              'Also accept (one per line)',
              <textarea rows={2} style={box} value={bx} onChange={e => setBx(e.target.value)} />
            )}
            {field(
              'Do NOT accept (one per line)',
              <textarea rows={2} style={box} value={bnx} onChange={e => setBnx(e.target.value)} />
            )}
          </>
        ))}
      <div className="row" style={{ alignItems: 'end', gap: 12 }}>
        {field(
          q.ai ? 'True toss-up difficulty (1–10)' : 'Toss-up difficulty (1–10)',
          <input
            type="number"
            step="0.1"
            min="0"
            max="10"
            style={{ width: 110 }}
            value={d}
            onChange={e => setD(e.target.value)}
          />
        )}
        {bn.trim() &&
          field(
            'Bonus difficulty (blank = same as toss-up)',
            <input
              type="number"
              step="0.1"
              min="0"
              max="10"
              style={{ width: 110 }}
              value={bdS}
              onChange={e => setBdS(e.target.value)}
            />
          )}
        {q.ai && (
          <div className="mu" style={{ paddingBottom: 10 }}>
            Placement difficulty: <b>{Math.min(10, dn + PLACE_SHIFT).toFixed(3)}</b> (true difficulty + {PLACE_SHIFT},
            so placement results land slightly below true level)
          </div>
        )}
      </div>
      {field(
        'Worked solution / explanation (optional)',
        <textarea rows={2} style={box} value={ex} onChange={e => setEx(e.target.value)} />
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <button className="p" onClick={save}>
          {q.ai ? `Upload to database (${AI_SOURCE})` : 'Update in database'}
        </button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </div>
  )
}
