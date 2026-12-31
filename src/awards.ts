import { subName } from './types'

export interface Award {
  title: string
  icon: string
  p: any
  why: string
}
const n = (k: number, word: string, many = word + 's') => `${k} ${k === 1 ? word : many}`

/** End-of-match awards. Star player, Commensalist and Neg monster come first. Then each player still without a title can
 *  pick up one of the others, so as many people as possible walk away with something. Each title is given once.
 *  Commensalist, after the species that gains from another without harming it: no negs and the fewest points, well under an
 *  equal share of the team's, preferring the winning team. */
export function matchAwards(seated: any[], ps: Record<string, any>, win: string | null, log: any[] = []): Award[] {
  const st = (p: any) => ps[p.id] || { pts: 0, tu: 0, neg: 0 },
    out: Award[] = []
  const star = [...seated].sort((a, b) => st(b).pts - st(a).pts || st(a).neg - st(b).neg)[0]
  if (star && st(star).pts > 0)
    out.push({
      title: 'Star player',
      icon: '⭐',
      p: star,
      why: `${st(star).pts} points from ${n(st(star).tu, 'toss-up')}: the most in the match.`,
    })
  const rider = seated
    .filter(p => {
      const mates = seated.filter(q => q.seat[0] === p.seat[0]),
        total = mates.reduce((a, q) => a + st(q).pts, 0)
      return p !== star && mates.length > 1 && total > 0 && !st(p).neg && st(p).pts < total / mates.length / 2
    })
    .sort((a, b) => +(b.seat[0] === win) - +(a.seat[0] === win) || st(a).pts - st(b).pts)[0]
  if (rider)
    out.push({
      title: 'Commensalist',
      icon: '🐚',
      p: rider,
      why: `${st(rider).pts} points and no negs: shared in the team’s result without costing it anything.`,
    })
  const monster = [...seated]
    .filter(p => st(p).neg > 0)
    .sort((a, b) => st(b).neg - st(a).neg || st(a).pts - st(b).pts)[0]
  if (monster)
    out.push({
      title: 'Neg monster',
      icon: '👹',
      p: monster,
      why: `${n(st(monster).neg, 'neg')}: the most in the match.`,
    })

  // every toss-up answer of each player (voided rulings don't count against or for anyone)
  const tu = log.flatMap((e, i) =>
    (e.ev || [])
      .filter((x: any) => x.kind === 'tu' && x.ch !== 'voided')
      .map((x: any) => ({ ...x, sub: e.sub, late: i >= log.length - 5 }))
  )
  const facts = new Map(
    seated.map(p => {
      const all = tu.filter(x => x.pid === p.id),
        ok = all.filter(x => x.ok),
        early = ok.filter(x => x.intr)
      return [
        p.id,
        {
          all,
          ok,
          early,
          subs: [...new Set(ok.map(x => x.sub))] as string[],
          rel: early.length ? early.reduce((a, x) => a + x.rel, 0) / early.length : 1,
          full: ok.filter(x => !x.intr).length,
          wrong: all.filter(x => !x.ok && !x.neg && x.k !== '' && x.k != null).length,
          clutch: ok.filter(x => x.late).length,
          cleared: all.filter(x => x.ok && x.ch === 'overturned').length,
          ints: all.filter(x => x.intr).length,
        },
      ] as const
    })
  )
  type F = NonNullable<ReturnType<typeof facts.get>>
  // [title, icon, score (0 = not eligible; highest wins), reason]
  const extras: [string, string, (f: F, p: any) => number, (f: F) => string][] = [
    [
      'Quantum tunneler',
      '⚡',
      f => (f.early.length >= 2 && f.rel < 0.25 ? 1 - f.rel : 0),
      f =>
        `Got through the barrier early: ${n(f.early.length, 'correct interrupt')}, barely past the first fair clue or before it.`,
    ],
    [
      'Surgeon',
      '🔪',
      f => (f.ok.length >= 3 && f.ok.length === f.all.length ? f.ok.length : 0),
      f => `${f.ok.length} for ${f.all.length}. No wasted cuts.`,
    ],
    [
      'Department head',
      '🏛️',
      f => (f.ok.length >= 3 && f.subs.length === 1 ? f.ok.length : 0),
      f => `All ${f.ok.length} correct toss-ups were ${subName(f.subs[0] as any)}. Office hours by appointment.`,
    ],
    [
      'Renaissance act',
      '🎨',
      f => (f.subs.length >= 4 ? f.subs.length : 0),
      f => `Scored in ${f.subs.length} subjects. Pick a major.`,
    ],
    [
      'Exonerated',
      '⚖️',
      f => f.cleared,
      f => `${n(f.cleared, 'ruling')} overturned in their favor. The defense rests.`,
    ],
    [
      'Clutch gene',
      '🧬',
      f => (f.clutch >= 2 ? f.clutch : 0),
      f => `${f.clutch} toss-ups in the last five questions. Strongly expressed under stress.`,
    ],
    [
      'Terms and conditions reader',
      '📜',
      f => (f.full >= 2 && f.full > f.early.length ? f.full : 0),
      f => `${f.full} correct after the whole question was read. Actually reads to the end.`,
    ],
    [
      'Confidently incorrect',
      '🫡',
      f => (f.wrong >= 2 ? f.wrong : 0),
      f => `${n(f.wrong, 'wrong answer')} delivered with a straight face and no neg.`,
    ],
    [
      'Trigger finger',
      '🔔',
      f => (f.ints >= 3 ? f.ints : 0),
      f => `${f.ints} interrupts. The buzzer would like a break.`,
    ],
    [
      'Noble gas',
      '🎈',
      (f, p) => (log.length >= 5 && !f.all.length && !p.bench ? 1 : 0),
      () => 'Zero reactions all match. Completely stable.',
    ],
  ]
  const taken = new Set(out.map(a => a.p.id))
  for (const [title, icon, score, why] of extras) {
    const best = seated
      .filter(p => !taken.has(p.id))
      .map(p => ({ p, s: score(facts.get(p.id)!, p) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s || st(b.p).pts - st(a.p).pts)[0]
    if (!best) continue
    taken.add(best.p.id)
    out.push({ title, icon, p: best.p, why: why(facts.get(best.p.id)!) })
  }
  return out
}
