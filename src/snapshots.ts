// The full picture of a finished online game (every question and every player), so History can draw the same
// graphs as the match itself. These are large, so they live in IndexedDB instead of the small localStorage.
export interface Snapshot {
  S: any
  log: any[]
  NM: Record<string, string>
  me: string
}

const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('bl-games', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('snap')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction('snap', mode),
        r = work(t.objectStore('snap'))
      t.oncomplete = () => ok(r.result)
      t.onerror = t.onabort = () => no(t.error)
    })
  } finally {
    db.close()
  }
}
const key = (user: string, id: string) => (user || 'guest') + '|' + id
export const putSnapshot = (user: string, id: string, s: Snapshot) => run('readwrite', st => st.put(s, key(user, id)))
export const getSnapshot = (user: string, id: string) =>
  run<Snapshot | undefined>('readonly', st => st.get(key(user, id)) as IDBRequest<Snapshot | undefined>)
export const clearSnapshots = (user: string) =>
  run('readwrite', st => st.delete(IDBKeyRange.bound(key(user, ''), key(user, '\uffff'))))

/** Keeps only what the graphs and tables read. */
export function takeSnapshot(S: any, log: any[], NM: Record<string, string>, me: string): Snapshot {
  const { np, cfg, half, phase, score, st, clock, rules, timing, ps, heard, bp, psnap } = S
  const players = (S.players || []).map(({ id, name, seat, elo, bot, bench }: any) => ({
    id,
    name,
    seat,
    elo,
    bot,
    bench,
  }))
  return structuredClone({
    S: { np, cfg, half, phase, score, st, clock, rules, timing, ps, heard, bp, psnap, players },
    log: log.map(({ kb: _k, ex: _e, ...e }) => e),
    NM,
    me,
  })
}

/** What one player did in the game, counting every toss-up they were in for. */
export function mySummary(S: any, log: any[], me: string) {
  const sub: Record<string, [number, number]> = {}
  for (const e of log) {
    if (e.void || !e.in?.includes(me)) continue
    const s = (sub[e.sub] ||= [0, 0])
    s[1]++
    for (const x of e.ev) if (x.pid === me && x.kind === 'tu' && x.ch !== 'voided') s[0] += x.ok ? 4 : x.neg ? -4 : 0
  }
  return { net: S.ps?.[me]?.pts || 0, heard: S.heard?.[me] || 0, sub }
}
