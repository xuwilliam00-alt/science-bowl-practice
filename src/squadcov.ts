/** How a team's subjects and topics are covered, from the members' own ratings and topic counts. */
export interface Member {
  name: string
  captain?: boolean
  r?: Record<string, number>
  n?: Record<string, number>
  t?: Record<string, { a: number; c: number }>
}
/** Answers in a subject before a member's rating in it counts toward coverage. */
export const MIN_SUB = 5,
  SOLID = 5
export interface Cover {
  sub: string
  status: 'gap' | 'thin' | 'covered'
  best: { name: string; r: number; n: number } | null
  next: { name: string; r: number; n: number } | null
  note: string
}
export function coverage(members: Member[], subs: string[]): Cover[] {
  return subs.map(sub => {
    const have = members
        .filter(m => (m.n?.[sub] || 0) >= MIN_SUB)
        .map(m => ({ name: m.name, r: m.r![sub], n: m.n![sub] }))
        .sort((a, b) => b.r - a.r),
      solid = have.filter(x => x.r >= SOLID)
    const status = !solid.length ? 'gap' : solid.length === 1 ? 'thin' : 'covered'
    const note = !have.length
      ? `Nobody has ${MIN_SUB} answers yet.`
      : !solid.length
        ? `Best so far is ${have[0].r.toFixed(2)}, under ${SOLID}.`
        : solid.length === 1
          ? `Only ${solid[0].name} is at ${SOLID} or above.`
          : `${solid.length} players are at ${SOLID} or above.`
    return { sub, status, best: have[0] || null, next: have[1] || null, note }
  })
}
/** The team's weakest topics with enough attempts to mean something. */
export function weakTopics(
  members: Member[],
  min = 5,
  max = 6
): { sub: string; topic: string; a: number; c: number }[] {
  const m = new Map<string, { a: number; c: number }>()
  for (const x of members)
    for (const [k, v] of Object.entries(x.t || {})) {
      const o = m.get(k) || { a: 0, c: 0 }
      o.a += v.a
      o.c += v.c
      m.set(k, o)
    }
  return [...m]
    .filter(([, v]) => v.a >= min && v.c / v.a < 0.6)
    .sort((a, b) => a[1].c / a[1].a - b[1].c / b[1].a || b[1].a - a[1].a)
    .slice(0, max)
    .map(([k, v]) => ({ sub: k.slice(0, k.indexOf(':')), topic: k.slice(k.indexOf(':') + 1), ...v }))
}

export interface Role {
  sub: string
  owner: string | null
  r: number | null
  backup: string | null
}
/** Suggests who should own each subject: the split with the highest total rating in which the work is shared
 *  evenly (nobody owns more than their share while someone else could). A rating counts after MIN_SUB answers. */
export function roles(members: Member[], subs: string[]): Role[] {
  const rank = (sub: string) =>
    members
      .filter(m => (m.n?.[sub] || 0) >= MIN_SUB)
      .map(m => ({ name: m.name, r: m.r![sub] }))
      .sort((a, b) => b.r - a.r || a.name.localeCompare(b.name))
  const can = subs.map(rank),
    people = new Set(can.flat().map(x => x.name)).size
  if (!people) return subs.map(sub => ({ sub, owner: null, r: null, backup: null }))
  const share = Math.ceil(can.filter(c => c.length).length / people),
    load: Record<string, number> = {}
  let best: (number | null)[] = [],
    bestScore: [number, number] = [-1, -1]
  const now: (number | null)[] = []
  // depth-first over every split: first fill as many subjects as possible, then raise the total rating
  const go = (i: number, filled: number, total: number) => {
    if (i === subs.length) {
      if (filled > bestScore[0] || (filled === bestScore[0] && total > bestScore[1])) {
        bestScore = [filled, total]
        best = [...now]
      }
      return
    }
    const c = can[i].slice(0, 8)
    for (let k = 0; k < c.length; k++) {
      const n = c[k].name
      if ((load[n] || 0) >= share) continue
      load[n] = (load[n] || 0) + 1
      now[i] = k
      go(i + 1, filled + 1, total + c[k].r)
      load[n]--
    }
    now[i] = null
    go(i + 1, filled, total)
  }
  go(0, 0, 0)
  return subs.map((sub, i) => {
    const k = best[i],
      owner = k == null ? null : can[i][k]
    return {
      sub,
      owner: owner?.name ?? null,
      r: owner?.r ?? null,
      backup: can[i].find(x => x.name !== owner?.name)?.name ?? null,
    }
  })
}
