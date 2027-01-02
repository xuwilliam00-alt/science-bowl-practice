import { useMods } from './account'
/** A small emerald star after a moderator's name. Renders nothing for everyone else. */
export function ModBadge({ name }: { name: string }) {
  const mods = useMods()
  return mods.has(String(name || '').toLowerCase()) ? (
    <span className="gold" title="Moderator" aria-label="Moderator">
      ★
    </span>
  ) : null
}

/** A big, unmissable strip at the start of a question: toss-up or bonus, and whether it is multiple choice or short answer (with how to answer it). */
export function KindBanner({ bonus, mc }: { bonus: boolean; mc: boolean }) {
  return (
    <div className={'kindbar ' + (mc ? 'mc' : 'sa')} role="note">
      <b>{bonus ? 'BONUS' : 'TOSS-UP'}</b>
      <span className="kd">{mc ? 'MULTIPLE CHOICE' : 'SHORT ANSWER'}</span>
      <span className="kh">{mc ? 'Answer with W, X, Y or Z' : 'Type your answer'}</span>
    </div>
  )
}
