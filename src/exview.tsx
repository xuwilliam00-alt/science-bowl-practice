import { useState } from 'react'
import { Tex } from './tex'

const KEY = 'bl-ex-open'
const load = (): { tu: boolean; bn: boolean } => {
  try {
    return { tu: true, bn: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { tu: true, bn: true }
  }
}

/** An AI explanation. With both a toss-up and a bonus, each folds on its own (both, one or neither). The choice is remembered. */
export function ExView({ text }: { text: string }) {
  const [open, setOpen] = useState(load)
  const m = /^Toss-up:\n([\s\S]*?)\n\nBonus:\n([\s\S]*)$/.exec(text)
  if (!m)
    return (
      <div className="ex">
        <Tex s={text} auto />
      </div>
    )
  return (
    <div className="exv">
      {(
        [
          ['tu', 'Toss-up', m[1]],
          ['bn', 'Bonus', m[2]],
        ] as const
      ).map(([k, label, body]) => (
        <section key={k} className={open[k] ? 'open' : ''}>
          <button
            type="button"
            aria-expanded={open[k]}
            onClick={() => {
              const n = { ...open, [k]: !open[k] }
              setOpen(n)
              try {
                localStorage.setItem(KEY, JSON.stringify(n))
              } catch {
                /* ignore */
              }
            }}
          >
            {label}
            <i />
          </button>
          {open[k] && (
            <div className="ex">
              <Tex s={body} auto />
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
