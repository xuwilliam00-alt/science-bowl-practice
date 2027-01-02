// Small pieces the home screen needs from online play, kept apart so the game itself can load when first opened.
import { confOf } from './engine'
import { ALL_SUBJECTS, type Profile } from './types'

export const weightedElo = (P: Profile): number | null => {
  let a = 0,
    w = 0
  for (const [s] of ALL_SUBJECTS) {
    const c = confOf(P.n[s] || 0)
    if (c <= 0) continue
    const c2 = c * c,
      r = Math.max(0, P.r[s] ?? 5)
    a += r * r * r * c2
    w += c2
  }
  return w > 0 ? +Math.cbrt(a / w).toFixed(3) : null
}

export const ACTIVE = 'bl-active-room'
/** The room this browser is in, remembered so a page refresh puts you straight back in it (cleared when you leave the room). */
export const activeRoom = (): string | null => {
  try {
    const j = JSON.parse(localStorage.getItem(ACTIVE) || 'null')
    return j?.code && Date.now() - j.at < 12 * 3600e3 ? String(j.code) : null
  } catch {
    return null
  }
}
