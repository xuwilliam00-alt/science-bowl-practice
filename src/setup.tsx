// First-run card and the screen shown before a match against the bot.
import { useState } from 'react'
import { lsGet, lsSet } from './platform'
import type { Profile } from './types'

export function Welcome({ P, mutate, playOne, place, team }: { P: Profile; mutate: (f: (P: Profile) => void) => void; playOne: () => void; place: () => void; team: () => void }) {
  const [hide, setHide] = useState(!!lsGet('bl-welcomed')), [level, setLevel] = useState(5)
  if (hide || Object.values(P.n).some(n => n)) return null
  const go = (f: () => void) => { lsSet('bl-welcomed', '1'); setHide(true); f() }
  const start = (f: () => void) => go(() => { mutate(Q => { for (const k of Object.keys(Q.r) as (keyof Profile['r'])[]) if (!Q.n[k]) Q.r[k] = level }); f() })
  return <section className="card welcome" aria-label="Getting started"><h2>How do you want to start?</h2>
    <div className="row" role="group" aria-label="Your level">{([[3, 'New to Science Bowl'], [5, 'Regionals'], [7, 'Nationals']] as const).map(([v, n]) => <button key={v} aria-pressed={level === v} className={level === v ? 'on' : ''} onClick={() => setLevel(v)}>{n}</button>)}</div>
    <div className="row"><button className="p" onClick={() => start(playOne)}>Play a question now</button><button onClick={() => start(place)}>Take a placement test</button><button onClick={() => start(team)}>Join my team</button></div>
    <button onClick={() => go(() => {})}>Not now</button></section>
}
const Pick = ({ label, value, set, opts }: { label: string; value: string; set: (v: string) => void; opts: [string, string, string?][] }) =>
  <fieldset className="pick"><legend>{label}</legend>{opts.map(([v, n, d]) => <button key={v} aria-pressed={value === v} className={value === v ? 'on' : ''} onClick={() => set(v)}><b>{n}</b>{d && <span>{d}</span>}</button>)}</fieldset>
export function MatchSetup({ can, start, exit }: { can: boolean; start: () => void; exit: () => void }) {
  const [len, setLen] = useState(lsGet('bl-match-len') || '0'), [style, setStyle] = useState(lsGet('bl-bot-style') || '')
  return <div style={{ maxWidth: 640, margin: '0 auto' }}><h1>New match</h1><div className="card">
    <Pick label="Length" value={len} set={v => { setLen(v); lsSet('bl-match-len', v) }} opts={[['0', 'Endless'], ['10', 'Sprint', '10 toss-ups'], ['23', 'Half', '23 toss-ups'], ['46', 'Full', '46 toss-ups']]} />
    <Pick label="Opponent" value={style} set={v => { setStyle(v); lsSet('bl-bot-style', v) }} opts={[['', 'Balanced'], ['patient', 'Patient', 'Waits for more clues'], ['aggressive', 'Aggressive', 'Buzzes early, may neg']]} />
    <div className="row"><button className="p" disabled={!can} onClick={start}>Start match</button><button onClick={exit}>Back</button></div></div></div>
}
