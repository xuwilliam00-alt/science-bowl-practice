// engine.judge() drops to the offline string matcher without saying so. This says which of the two ruled.
import { judge } from './engine'
import { API, aiFails, hasKeys } from './platform'

export async function judgeSaid(
  stem: string,
  accepts: string[],
  typed: string,
  rejects: string[] = []
): Promise<{ ok: boolean; offline: boolean }> {
  const before = aiFails,
    ok = await judge(stem, accepts, typed, rejects)
  return { ok, offline: (!API && !hasKeys()) || aiFails > before }
}
