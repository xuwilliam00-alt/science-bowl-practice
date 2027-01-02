import { Tex } from './tex'
export interface Mk {
  words: string[]
  starts: number[]
  nq: number
  buzz: number | null
  ok: boolean | null
  early: number
  bot?: number | null
  botWhy?: string
  botBuzz?: number | null
  botP?: number
  botR?: number
  botMcq?: boolean
}
/** The question with markers: gray = earliest realistic buzz point, green/red = where you buzzed (correct/incorrect). A marker sits before word number `count`. */
export function Marked({ mk }: { mk: Mk }) {
  const out: JSX.Element[] = [],
    n = mk.words.length
  const mark = (k: string, cls: string, tip: string) => <span key={k} className={'mk ' + cls} title={tip} />
  mk.words.forEach((w, i) => {
    if (i === mk.early) out.push(mark('e' + i, 'gray', 'Earliest realistic buzz point'))
    if (mk.bot != null && i === mk.bot) out.push(mark('p' + i, 'blue', 'Where a bot rated like you would have buzzed'))
    if (mk.botBuzz != null && i === mk.botBuzz) out.push(mark('o' + i, 'orange', 'The bot buzzed here'))
    if (mk.buzz !== null && i === mk.buzz)
      out.push(
        mark('b' + i, mk.ok ? 'green' : 'red', mk.ok ? 'You buzzed here (correct)' : 'You buzzed here (incorrect)')
      )
    const nl = mk.starts.includes(i)
    if (nl) out.push(<br key={'n' + i} />)
    out.push(
      <span key={i}>
        {i && !nl ? ' ' : ''}
        <Tex s={w} />
      </span>
    )
  })
  if (mk.early >= n) out.push(mark('e-end', 'gray', 'Earliest realistic buzz point'))
  if (mk.bot != null && mk.bot >= n) out.push(mark('p-end', 'blue', 'Where a bot rated like you would have buzzed'))
  if (mk.botBuzz != null && mk.botBuzz >= n) out.push(mark('o-end', 'orange', 'The bot buzzed here'))
  if (mk.buzz !== null && mk.buzz >= n) out.push(mark('b-end', mk.ok ? 'green' : 'red', 'You buzzed here'))
  return (
    <div>
      <div className="q" style={{ minHeight: 0 }}>
        {out}
      </div>
      <div className="mu" style={{ fontSize: 13, marginTop: 6 }}>
        <span className="mk gray" /> earliest realistic buzz point
        {mk.botBuzz !== undefined && (
          <>
            {' '}
            · <span className="mk orange" /> {mk.botBuzz === null ? 'the bot did not buzz in' : 'where the bot buzzed'}
          </>
        )}
        {mk.bot != null && (
          <>
            {' '}
            · <span className="mk blue" /> where a bot rated like you would typically have buzzed
            {mk.botP !== undefined && mk.botP < 0.5 ? ' (if it knew the answer)' : ''}
          </>
        )}
        {mk.buzz !== null && (
          <>
            {' '}
            · <span className={'mk ' + (mk.ok ? 'green' : 'red')} /> where you buzzed ({mk.ok ? 'correct' : 'incorrect'}
            )
          </>
        )}
      </div>
      {mk.botP !== undefined && (
        <div style={{ fontSize: 14, marginTop: 6 }}>
          🤖 A bot rated like you
          {mk.botR !== undefined ? (
            <>
              {' '}
              (<b>{mk.botR.toFixed(3)}</b>)
            </>
          ) : (
            ''
          )}{' '}
          would get this right about <b>{Math.round(mk.botP * 100)}%</b> of the time
          {mk.botMcq ? <span className="mu"> (multiple choice: never below 25%)</span> : ''}.
        </div>
      )}
    </div>
  )
}
