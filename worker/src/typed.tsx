import { useEffect, useRef, useState } from 'react'
/** Free-text answer box. With `auto` it submits itself after that many seconds (used when the server owns the clock). */
/** `ms` (online rooms): returns the visible milliseconds left, as the server sees them; the box draws a draining bar from `tot` and submits itself just before it reaches zero. */
export function TypedBox({
  label,
  onChange,
  onSubmit,
  auto,
  ms,
  tot,
  lead = 150,
}: {
  label: string
  onChange?: (t: string) => void
  onSubmit: (t: string) => void
  auto?: number
  ms?: () => number
  tot?: number
  lead?: number
}) {
  const [t, setT] = useState(''),
    done = useRef(false),
    cur = useRef(''),
    [, tick] = useState(0)
  cur.current = t
  /** A blank answer can only be sent when the time runs out (manual = Enter / Submit / space is ignored while the box is empty). */
  const go = (manual?: boolean) => {
    if (done.current) return
    if (manual && !cur.current.trim()) return
    done.current = true
    onSubmit(cur.current)
  }
  useEffect(() => {
    if (!auto) return
    const id = setTimeout(go, auto * 1000)
    return () => clearTimeout(id)
  }, [])
  useEffect(() => {
    if (!ms) return
    const id = setInterval(() => {
      tick(x => x + 1)
      if (ms() <= lead) go()
    }, 40)
    return () => clearInterval(id)
  }, [])
  return (
    <form
      className="card"
      onSubmit={e => {
        e.preventDefault()
        go(true)
      }}
    >
      <div className="mu">
        {label}
        {ms && <b> · {Math.max(0, Math.ceil(ms() / 1000))} s</b>}
      </div>
      {ms && tot ? (
        <div className="track" style={{ margin: '6px 0' }}>
          <i style={{ width: Math.max(0, Math.min(100, (ms() / tot) * 100)) + '%' }} />
        </div>
      ) : null}
      <div className="row">
        <input
          autoFocus
          value={t}
          onChange={e => {
            setT(e.target.value)
            onChange?.(e.target.value)
          }}
          style={{ flex: 3 }}
        />
        <button
          className="p"
          type="submit"
          disabled={!t.trim()}
          title={t.trim() ? '' : 'Type an answer first (an empty answer is only sent when time runs out)'}
        >
          Submit
        </button>
      </div>
    </form>
  )
}
