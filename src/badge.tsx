import { useMods } from './account'
/** A small gold star after a moderator's name. Renders nothing for everyone else. */
export function ModBadge({ name }: { name: string }) {
  const mods = useMods()
  return mods.has(String(name || '').toLowerCase()) ? <span className="gold" title="Moderator" aria-label="Moderator">★</span> : null
}
