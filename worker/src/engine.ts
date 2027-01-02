import { count } from './qstats'
import { API, hasKeys, aiJson, lsGet, lsSet, store } from './platform'
import {
  LIST_RULE,
  CAT_SUBJECT,
  catIsMisc,
  catKey,
  fixTex,
  longTopic,
  loose,
  metaFromName,
  shortTopic,
  type Meta,
} from './read'
import { ALL_SUBJECTS, subName } from './types'
import type { Profile, Question, Sub } from './types'

/** Collapse individual NSB high-school sample set names into a single selectable source. */
export const NSB_HS_SAMPLE = 'NSB High School Sample'
export const sourceGroup = (src: string) => (/^HS Set(?:\s|$)/i.test(src.trim()) ? NSB_HS_SAMPLE : src)
export const sourceMatches = (src: string, selected: string) =>
  selected === NSB_HS_SAMPLE ? sourceGroup(src) === NSB_HS_SAMPLE : src === selected
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
/** Rating (0-10): expected score from rating vs difficulty; accuracy, speed and negs set the actual score s. */
// ---- Rating = a weighted fit over the stored history of answers (not a running nudge) ----
// Every answer is kept (newest 250 per subject) as {difficulty, result, weight}. The rating is the value that best explains the whole history,
// where an answer counts more the closer its difficulty is to the rating being tested: easy and hard outliers barely matter, the general
// trend near the rating decides. Because the weights depend on the rating, they shift automatically as the rating moves.
export const H_CAP = 250,
  H_SIGMA = 2,
  KEEP = 0.25 // KEEP: how strongly the rating resists moving away from where it already was, so one answer only nudges it
const hpc = (r: number, d: number, mc: boolean) => {
  const p = mc ? 0.25 + 0.75 * expected(r, d) : expected(r, d)
  return Math.min(0.999, Math.max(0.001, p))
}
/** The first FOUND real answers after a placement test help set the subject's starting rating. */
export const FOUND = 10
/** How much each answer counts in the fit at rating r, and how many answers give the rating its "staying power".
 *  A placement test can be gamed, so it must not fix a rating in place: as the first real answers arrive, placement answers fade to a quarter of their weight,
 *  those first real answers count extra (even when far from the current rating, which is exactly when the placement was wrong), and they barely add staying power.
 *  Until the first real answer the placement result is unchanged. */
export function answerWeights(es: NonNullable<Profile['hist']>[string]['e'], r: number) {
  let placed = false,
    found = 0
  const first = es.map(e => {
    if (e.p) {
      placed = true
      found = 0
      return false
    }
    if (placed && found < FOUND) {
      found++
      return true
    }
    return false
  }) // a retake starts the count again
  const fade = 1 - 0.75 * Math.min(1, found / 6)
  const w = es.map(
    (e, i) =>
      e.w * (e.p ? fade : first[i] ? 1.75 : 1) * Math.exp(-(((e.d - r) / (first[i] ? 3 * H_SIGMA : H_SIGMA)) ** 2))
  )
  const stay = !found ? es.length : es.reduce((n, e, i) => n + (e.p ? 0 : first[i] ? 0.6 : 1), 0)
  return { w, stay, found }
}
export function fitHist(h: NonNullable<Profile['hist']>[string]): number {
  // The weight of an answer depends on how close its difficulty is to the rating. Letting the optimiser move the weights directly would let it run off to a rating where nothing is near, so it is solved by iteration: weigh the answers around the current rating, find the rating that best explains them, repeat until it settles.
  const es = h.e.filter(x => !x.o) // answers from before a placement test or an outside change stay listed but are not fitted again
  // once real answers follow a placement test, lean on the rating held BEFORE the test (r0), so a handful of answers can't throw the rating to 0 or 10
  const prior = answerWeights(es, h.last).found ? 1.5 : 0.11 * h.ne
  const fit = (ws: number[], stay: number) => {
    const score = (r: number) => {
      let t = -0.5 * prior * (r - h.r0) ** 2 - 0.5 * KEEP * stay * (r - h.last) ** 2
      for (let i = 0; i < es.length; i++) {
        const e = es[i],
          p = hpc(r, e.d, !!e.m)
        t += ws[i] * (e.s * Math.log(p) + (1 - e.s) * Math.log(1 - p))
      }
      return t
    }
    let best = 5,
      bs = -Infinity
    for (let r = 0; r <= 10.0001; r += 0.05) {
      const v = score(r)
      if (v > bs) {
        bs = v
        best = r
      }
    }
    let b2 = best
    bs = -Infinity
    for (let r = Math.max(0, best - 0.06); r <= Math.min(10, best + 0.06) + 1e-9; r += 0.002) {
      const v = score(r)
      if (v > bs) {
        bs = v
        b2 = r
      }
    }
    return clamp(b2, 0, 10)
  }
  let r = h.last
  for (let it = 0; it < 8; it++) {
    const a = answerWeights(es, r),
      nr = fit(a.w, a.stay)
    const done = Math.abs(nr - r) < 0.003
    r = nr
    if (done) break
  }
  return +r.toFixed(3)
}
let HIDS: string[] = []
/** The history ids created since the last call (so a caller can remember which answers a question added, and take them back later). */
export const takeHids = (): string[] => {
  const x = HIDS
  HIDS = []
  return x
}
const histOf = (P: Profile, sub: string) => {
  P.hist ||= {}
  let h = P.hist[sub]
  const r = P.r[sub] ?? 5
  if (!h) h = P.hist[sub] = { r0: r, ne: clamp((P.n[sub] || 0) * 0.6, 1.5, 120), last: r, e: [] }
  else if (Math.abs(h.last - r) > 0.0015) rebase(h, r, P.n[sub] || 0) // a rating that was set from outside (placement, an older version) becomes the prior
  return h
}
/** Restarts the fit from rating r. The stored answers are kept (marked old), never thrown away. */
export function rebase(h: NonNullable<Profile['hist']>[string], r: number, n: number) {
  for (const x of h.e) x.o = 1
  h.r0 = h.last = r
  h.ne = clamp(n * 0.6, 1.5, 120)
}
/** Records one answer and refits the subject's rating. s is 1 for a right answer and 0 for a wrong one (anything >= .5 counts as right); w is how much evidence it is (bonuses and no-buzz count less). */
export function upd(
  P: Profile,
  sub: Sub,
  d: number,
  s: number,
  _k?: number,
  o: { w?: number; mc?: boolean; place?: boolean } = {}
) {
  const h = histOf(P, sub),
    id = Math.random().toString(36).slice(2, 9),
    right = s >= 0.5
  const dEff = right ? clamp(d + (s - 0.55) * 0.8, 0, 10) : d // a fast right answer counts as beating a slightly harder question
  h.e.push({
    i: id,
    d: +dEff.toFixed(2),
    s: right ? 1 : 0,
    w: o.w ?? 1,
    ...(o.mc ? { m: 1 } : {}),
    ...(o.place ? { p: 1 } : {}),
  })
  HIDS.push(id)
  if (h.e.length > H_CAP) {
    h.r0 = h.last
    h.ne = clamp(h.ne + 4, 1.5, 120)
    h.e.splice(0, h.e.length - H_CAP)
  } // the oldest answers become part of the prior
  const was = h.last,
    now = fitHist(h)
  // after a placement test the weights shift as real answers arrive; even so, a right answer never lowers the rating and a miss never raises it
  P.r[sub] = h.last = o.place || !h.e.some(e => e.p) ? now : right ? Math.max(was, now) : Math.min(was, now)
  P.n[sub] = (P.n[sub] || 0) + 1
}
/** Takes answers back out (a challenge or report changed the question's result) and refits. */
export function unrate(P: Profile, sub: string, ids: string[] | undefined) {
  const h = P.hist?.[sub]
  if (!h || !ids?.length) return false
  const before = h.e.length,
    old = h.e.filter(e => e.o && ids.includes(e.i)).length
  h.e = h.e.filter(e => !ids.includes(e.i))
  const gone = before - h.e.length
  if (!gone) return false
  h.x = [...(h.x || []), ...ids].slice(-100) // remembered, so syncing with another device can't bring these back
  if (old === gone) return false // only old answers: the caller reverses the recorded change itself
  P.r[sub] = h.last = fitHist(h)
  P.n[sub] = Math.max(0, (P.n[sub] || 0) - gone)
  return true
}
/** True once there is any evidence behind a subject's rating (a placement test or a rated answer, online games included). */
export const hasRating = (P: Profile, sub: string) => confOf(P.n[sub] || 0) > 0
/** Expected score for a player rated r on a question of difficulty d. */
export const expected = (r: number, d: number) => 1 / (1 + Math.exp(-(r - d) / 1.5))
export function topic(P: Profile, sub: Sub, t: string, ok: boolean) {
  const o = (P.t[sub + ':' + t] ||= { a: 0, c: 0 })
  o.a++
  if (ok) o.c++
}
export const tops = (P: Profile) =>
  Object.entries(P.t)
    .filter(([, v]) => v.a >= 2)
    .map(([k, v]) => ({ k, ...v, r: (v.c + 1) / (v.a + 2) }))
    .sort((x, y) => x.r - y.r)
/** Placement questions count as this much harder than their true difficulty, so a placement result lands a little (about 0.15) below a player's true level. */
export const PLACE_SHIFT = 0.15
/** 0-1: how sure the rating is. 0 before a placement test; about 100% after 40-50 rated questions. */
export const confOf = (n: number) => Math.min(1, 1.02 * (1 - Math.exp(-Math.max(0, n) / 11)))
/** Placement test lengths: express 5, rapid 10, full 20 questions. */
export const PLACE_TIERS = [
  { n: 5, name: 'Express', blurb: 'about 3 minutes · rough estimate' },
  { n: 10, name: 'Rapid', blurb: 'about 6 minutes · decent estimate' },
  { n: 20, name: 'Full', blurb: 'about 12 minutes · best estimate' },
] as const
/** Confidence a placement test earns. About 50% for 20 questions, ~34% for 10 and ~20% for 5, then scaled by how informative the answers were: a tighter final estimate (the player's level was bracketed by right and wrong answers) earns more, a loose one (many "I don't know"s, lopsided results) earns less. Never above 70%. */
export function placeConf(n: number, sd: number) {
  const base = 0.64 * (1 - Math.exp(-n / 13)),
    ref = 1.41 * Math.pow(Math.max(n, 1) / 5, -0.55) // typical posterior spread after n questions
  return +clamp(base * clamp(Math.pow(ref / Math.max(sd, 0.2), 1.2), 0.75, 1.3), 0, 0.7).toFixed(3)
}
/** The stored question count that gives exactly this confidence (confidence is always derived from the count, so later rated questions build on it). */
export const nForConf = (c: number) => +(-11 * Math.log(1 - Math.min(c, 0.99) / 1.02)).toFixed(2)
/** The source name for every AI-written question. Generated questions live in this source and nowhere else. */
export const AI_SOURCE = 'AI Generated'
export const BOT_PRESETS: Record<string, number> = { easy: 3, medium: 5, hard: 7, top: 9.5 }
/** Bot strength as a 0-10 rating, so it is directly comparable to your own subject ratings. */
export const botElo = (P: Profile, sub: string) =>
  +(
    P.p.bot === 'match' ? (P.r[sub] ?? 5) : P.p.bot === 'custom' ? (P.p.botElo[sub] ?? 5) : (BOT_PRESETS[P.p.bot] ?? 5)
  ).toFixed(3)
export const botAcc = (elo: number, d: number) => 0.05 + 0.9 / (1 + Math.exp(-(elo - d) / 1.5))
/** Chance a bot of this rating answers a toss-up of difficulty d correctly. Multiple choice can never go below 25% (a blind guess among W/X/Y/Z). */
export const botWinP = (elo: number, d: number, mcq: boolean) => Math.max(mcq ? 0.25 : 0, botAcc(elo, d))
export const BOT = {
  easy: { f: [0.7, 1.3], p: 0.45 },
  medium: { f: [0.5, 1.1], p: 0.65 },
  hard: { f: [0.3, 0.95], p: 0.85 },
}
/** What each rating means. The same scale is used for question difficulty, player ratings and bots. */
export const RUBRIC = `Difficulty scale: every question gets a rating from 1.0 to 10.0, stored at one-decimal resolution and displayed with three decimals (4.300). Use the rubric below.

SCIENCE BOWL DIFFICULTY RUBRIC - VERSION 18 (1.0-10.0 SCALE)

TASK
Rate a Science Bowl question from 1.0 to 10.0 (one decimal, using all tenths .0-.9 naturally; rate Toss-Up and Bonus completely independently). Rate how difficult the question is for a Science Bowl competitor under live competition conditions, using the rules below.

SUBJECT ELIGIBILITY (CORE SUBJECTS ONLY)
Rate questions in Math, Physics, Chemistry, Earth and Space (including Astronomy), Biology, and Energy. Energy questions are rated with whichever of the five core-subject scales fits the underlying concept (fossil fuels, nuclear, solar, wind, batteries and the grid are judged as Physics, Chemistry, Biology or Earth and Space knowledge would be). Questions that fit none of these (General Science, Computer Science, Engineering, Technology, Science History, or anything spanning several subjects) are Miscellaneous: flag them with the miscellaneous field described in the output format and give them no difficulty. Do NOT flag a question simply for being miscellaneous-sounding; a question that clearly belongs to a subject is never Miscellaneous.

THE ONE RULE THAT MATTERS MOST (CONCEPTUAL DIFFICULTY FIRST)
Complexity of the CONCEPT outweighs wording length. Rate the course level, theoretical depth, and specificity of the knowledge required: the more advanced, specialized, or less widely taught the concept, the higher the rating. Long, wordy, or technical-sounding phrasing alone adds little (at most +0.2 to +0.3, except where phrasing shifts a middle-school or moderate high-school concept into the next phrasing band below); a crisp one-line question on an advanced concept still belongs in that advanced concept's band. Judge the underlying concept first, not sentence length.

DRILLED SCIENCE BOWL EXCEPTION
Topics so heavily drilled in Science Bowl that competitors have them memorized rate noticeably lower (typically -0.4 to -0.8) than their formal course placement-for example, naming the Moho discontinuity, stating glycolysis net ATP/pyruvate counts, simple stoichiometric mole ratios, common SI derived units, or applying the quadratic formula.

MENTAL ARITHMETIC & TIME-PRESSURE BONUS (5s TOSS-UP / 20s BONUS - NO CALCULATOR)
Give a SUBSTANTIAL upward bonus (+0.4 to +1.0, or more when extreme) when a question requires hard, multi-step, or awkward mental arithmetic under the live Science Bowl clock-within 5 seconds for Toss-Ups or 20 seconds for Bonuses. Heavy no-calculator computation (messy fractions, multi-digit products/divisions, square/cube roots, logs/exponents, trig values, systems, or multi-step numerical substitutions) genuinely raises competitive difficulty even on standard concepts. Clean 1-step numbers get +0.0 to +0.1.

ANTI-CLUSTERING RULE
Derive the score smoothly across the full 1.0-10.0 continuum using all tenths (.0-.9) as features dictate. NEVER cluster results onto favorite modal buckets (such as 3.0, 4.5, 5.0, 6.5, or .0/.5 endings), and never artificially stretch or compress a batch.

HOW TO DERIVE EACH SCORE (TWO STEPS)
Step 1 - Pick the Base Band (1.0-10.0) from the deepest concept required AND its phrasing tier below (applying the Drilled Science Bowl Exception if applicable).
Step 2 - Derive the exact tenth digit (and cross-band mental-math bump when warranted) from these 4 features:
1. Reasoning Steps: +0.0 (pure recall) | +0.1 (1-step application) | +0.2 (2-step chain) | +0.3 to +0.4 (3+ steps or cross-topic synthesis)
2. Mental Arithmetic / 5s-20s Clock Load: +0.0 (qualitative or trivial arithmetic) | +0.1-0.2 (clean formula plug-in) | +0.4-1.0+ (hard mental arithmetic, tricky fractions/roots/exponents/logs under the 5s Toss-Up / 20s Bonus no-calculator limit)
3. Concept Rarity / Edge Cases: +0.0 (textbook flagship example) | +0.1 (secondary sub-topic or uncommon term) | +0.2-0.3 (obscure exception, counterintuitive rule, or fine distinction)
4. Clue & Distractor Subtlety: +0.0 (direct prompt / obvious choices) | +0.1 (inverted wording, "all/none/EXCEPT", or closely spaced MC distractors) | +0.2 (delayed payoff, tricky negative phrasing, or subtle competing traps)

SCORE BANDS (1.0-10.0)
1.0-1.9  Middle school concept (pre-Regents) asked incredibly simply (iconic definitions, single-fact recall).
2.0-2.9  Middle school concepts (pre-Regents) with normal phrasing (standard MS definitions, simple 1-step facts/formulas).
3.0-3.9  Middle school concepts with complex phrasing OR basic high school concepts (introductory NYS Regents) asked incredibly simply.
4.0-4.9  Moderate high school concepts (standard NYS Regents) asked simply/normally OR easy high school concepts asked with normal/complex phrasing.
5.0-5.9  Moderate high school concepts asked in a complex way OR difficult high school concepts (hard Regents, Precalculus, and easier concepts in AP/IB).
6.0-6.9  Moderate-to-high difficulty applications of AP/IB concepts, OR undergraduate 1st- or 2nd-year concepts, OR niche terminology (median or slightly below-median NSB Nationals level).
7.0-7.9  Undergraduate 3rd- or 4th-year concepts, highly difficult applications of AP/IB concepts, or specialized niche terminology.
8.0-8.9  Exceptionally difficult, very hard NSB Nationals questions.
9.0-10.0 Hardest NSB Nationals questions and/or very hard MIT Finals (or equivalent elite tournament finals) questions. Reserve 9.8-10.0 for questions almost no one can answer.

MATH LADDER (CALIBRATION PATTERN ACROSS ALL 5 SUBJECTS)
1.0-1.9  Elementary arithmetic, basic fractions/percents, simple area/perimeter recall.
2.0-2.9  Pre-algebra, basic proportions, simple 1-variable linear equations, straightforward geometry facts.
3.0-3.9  Complex-phrased pre-algebra/geometry OR basic Algebra I / Geometry / intro Regents asked simply (e.g., slope, polygon interior angle sums, Pythagorean triples).
4.0-4.9  Moderate Regents Algebra I, Geometry, and basic Algebra II (factoring, linear systems, circle equations, right-triangle trig, simple quadratics/exponents).
5.0-5.9  Hard Regents Geometry/Algebra II, AP Precalculus (logs, trig identities, conics, polar, vectors), and easier AP Calculus AB/BC concepts (basic limits, standard derivative rules).
6.0-6.9  Mod-high AP Calculus AB/BC (related rates, optimization, integration by parts/partial fractions, series convergence, Taylor polynomials), 3x3 determinants/matrix inverses, 1st/2nd-year undergrad linear algebra (eigenvalues) & intro number theory (modular arithmetic, CRT).
7.0-7.9  3rd/4th-year undergrad math or brutal AP applications: multivariable calculus, differential equations, rank/nullspace/vector spaces, vector calculus (Green/Stokes/Divergence), intro abstract algebra (Sylow theorems) & analysis.
8.0-8.9  Exceptionally difficult NSB Nationals: subtle Olympiad number theory/combinatorics, advanced group/ring theory, complex/real analysis, specialized PDE/ODE tricks.
9.0-10.0 Hardest NSB Nationals & MIT Finals: Galois theory, algebraic topology, classification of small finite groups, deep analytic/algebraic theorems.

OTHER CORE SUBJECTS (USING NYS REGENTS + AP/IB + UNDERGRAD BENCHMARKS)
Biology, Chemistry, Physics, and Earth & Space (including Astronomy) follow the exact same scale:
- 1.0-2.9: Pre-Regents middle school (1.0-1.9 ultra-simple, 2.0-2.9 normal).
- 3.0-3.9: Complex MS or basic Regents asked simply.
- 4.0-4.9: Standard Regents (or easy Regents with normal/complex phrasing).
- 5.0-5.9: Complex-phrased Regents, hard Regents, or easier AP/IB (AP Physics 1/2/Bio/Chem intro units).
- 6.0-6.9: Mod-high AP/IB (AP Physics C, hard AP Chem equilibria/thermo/electrochem, AP Bio pathways/Hardy-Weinberg) or 1st/2nd-year undergrad / niche terms (median NSB Nationals).
- 7.0-7.9: 3rd/4th-year undergrad mechanisms, brutal AP/IB multi-step problems, or specialized niche terminology.
- 8.0-8.9: Very hard NSB Nationals.
- 9.0-10.0: Hardest NSB Nationals / MIT Finals.

RECALIBRATED EXAMPLE ANCHORS (1.0-10.0)
1.0-1.9
 1.2 Bio: Which organ pumps blood through the human body? Heart.
 1.4 Math: What is 7 x 8? 56.
 1.5 Earth & Space: Which planet is closest to the Sun? Mercury.
 1.7 Physics: What is the SI unit of force? Newton.
2.0-2.9
 2.3 Math: Solve 3x + 5 = 20. x = 5.
 2.5 Chem: How many protons does a neutral carbon atom have? 6.
 2.7 Physics: What is the kinetic energy of a 2 kg object moving at 3 m/s? 9 J.
 2.8 Bio: What is the process by which a cell engulfs a large particle? Phagocytosis.
3.0-3.9
 3.3 Math: What is the sum of the interior angles of a hexagon? 720 degrees.
 3.6 Chem: What is the pH of a 0.010 M HCl solution? 2.
 3.7 Earth & Space: What is the boundary between Earth's crust and mantle called? The Moho.
 3.8 Bio: Which enzyme joins Okazaki fragments on the lagging strand? DNA ligase.
4.0-4.9
 4.2 Earth & Space: Which atmospheric circulation cell lies between the equator and 30 degrees latitude? Hadley cell.
 4.4 Math: What is the radius of the circle x^2 + y^2 - 6x + 4y - 12 = 0? 5.
 4.6 Chem: From 2.0 mol N2 and 3.0 mol H2 (N2 + 3H2 -> 2NH3), how many moles of NH3 form? 2.0.
 4.7 Math: Solve log2(x) + log2(x - 2) = 3. x = 4.
 4.8 Physics: A 1.0 kg mass moves in a circle of radius 0.50 m at 2.0 m/s. What is the net centripetal force? 8.0 N.
5.0-5.9
 5.3 Bio: Which Calvin-cycle enzyme catalyzes carbon fixation onto RuBP? RuBisCO.
 5.4 Math: Differentiate x^3 ln x. 3x^2 ln x + x^2.
 5.5 Math: Solve 2cos^2(theta) - cos(theta) - 1 = 0 on [0, 2pi). 0, 2pi/3, 4pi/3.
 5.7 Chem: What is the approximate pH of 0.100 M HA with Ka = 1.0 x 10^-5? 3.00.
 5.8 Physics: A magnetic field into the page decreases through a conducting loop. Which direction is the induced current? Clockwise.
6.0-6.9
 6.2 Physics: What is the de Broglie wavelength of an electron accelerated from rest through 150 V? About 0.100 nm.
 6.3 Math: Evaluate the integral of x sin x from 0 to pi. pi.
 6.4 Bio: In the E. coli lac operon, which molecule binds the repressor to induce transcription? Allolactose.
 6.5 Chem: If delta-G° is -11.4 kJ/mol at 298 K, what is the equilibrium constant K? About 100.
 6.7 Math: Find the eigenvalues of the matrix with rows (2, 1) and (1, 2). 3 and 1.
 6.8 Earth & Space: Pluto avoids colliding with Neptune due to what orbital mean-motion resonance? 3:2.
7.0-7.9
 7.1 Math: Solve y'' - 3y' + 2y = 0. y = C1 e^x + C2 e^(2x).
 7.3 Math: What is the rank of the matrix with rows (1, 2, 3), (2, 4, 6), (1, 0, 1)? 2.
 7.4 Bio: Which enzyme initially fixes CO2 into oxaloacetate in C4 photosynthesis? PEP carboxylase.
 7.6 Chem: What is the MO bond order of O2^-, and is it paramagnetic? 1.5; yes.
 7.7 Physics: What is the ground-state zero-point energy of a 1D quantum harmonic oscillator? (1/2) h-bar omega.
 7.8 Earth & Space: What thin shear layer lies at the base of the Sun's convection zone? Tachocline.
8.0-8.9
 8.1 Bio: Which protein stimulates LexA self-cleavage during the bacterial SOS response? RecA.
 8.2 Chem: What is the Russell-Saunders ground-state term symbol of a carbon atom? 3P0 (or 3P).
 8.4 Earth & Space: Which high-pressure olivine polymorph dominates the upper mantle transition zone? Wadsleyite.
 8.5 Math: How many solutions does x^2 = 1 have mod 360? 16.
 8.6 Physics: Which conserved vector closes bound orbits in the 1/r Kepler problem? Laplace-Runge-Lenz vector.
9.0-10.0
 9.1 Math: What is the Galois group of x^5 - x - 1 over Q? S5.
 9.2 Chem: What is the molecular point group of eclipsed ferrocene? D5h.
 9.3 Physics: What is the leading-order QED correction to the electron anomalous magnetic moment? alpha / (2pi).
 9.4 Bio: Which alternative sigma factor regulates heat-shock genes in E. coli? Sigma-32 (RpoH).
 9.5 Earth & Space: What mineral reaction marks the 660 km seismic discontinuity? Ringwoodite -> bridgmanite + ferropericlase.
 9.6 Math: How many non-isomorphic groups of order 16 exist? 14.
 9.7 Physics: What is the approximate Lamb shift frequency between 2S1/2 and 2P1/2 in hydrogen? 1057 MHz.
 9.8 Bio: Which protein binds tmRNA to rescue stalled bacterial ribosomes? SmpB.
 9.9 Earth & Space: At what excitation energy does the Hoyle state of carbon-12 lie? 7.65 MeV.


BEFORE EMITTING EACH SCORE
1. Check that the question falls under a core subject (or Energy). If it fits none, flag it Miscellaneous and do NOT rate it.
2. Step 1: Identify the deepest concept's course level and phrasing tier to pick its Base Band (1.0-10.0), applying the Drilled Science Bowl Exception if applicable.
3. Step 2: Adjust using the 4 traits, especially the larger 5s Toss-Up / 20s Bonus no-calculator mental arithmetic bonus, using all tenths .0-.9 naturally without bucket clustering.
`
/** Names for a rating, following the score bands of the difficulty rubric (RUBRIC above). */
/** A loose label for a rating. With 0% confidence (no rating yet) there is nothing to classify, so it says n/a. */
export const levelName = (r: number, conf = 1) =>
  conf <= 0
    ? 'n/a'
    : r < 2
      ? 'Beginner'
      : r < 3
        ? 'Developing regionals'
        : r < 4
          ? 'Intermediate regionals'
          : r < 5
            ? 'Advanced regionals'
            : r < 6
              ? 'Developing nationals'
              : r < 7
                ? 'Intermediate nationals'
                : r < 8
                  ? 'Advanced nationals'
                  : r < 9.5
                    ? 'Elite nationals'
                    : 'Encyclopedia'
const TEX = `Write math, chemistry and physics expressions in LaTeX inside $...$ (for example $\\frac{1}{2}mv^2$, $x^2+1$ or $\\ce{H2O}$); keep everything else plain text and never put LaTeX outside $...$. Because the reply is JSON, double every backslash (write \\\\frac, not \\frac).`
const EB_DESC = `the exact opening prefix of the toss-up ending at the earliest defensible buzz point for a strong Science Bowl competitor: include all decisive facts, calculations, constraints and clues needed to identify the answer, but omit trailing prompt filler such as "what is" or "name this" when the answer is already inferable. For "which of the following is correct/incorrect" or equivalent comparison questions, mark the point as soon as the relevant choice can reasonably be identified from the clue content, not automatically at the end of the stem; never anticipate information that has not yet been supplied. If choices are essential and cannot be judged before they are heard, mark the full stem`
const SHAPE = `{"topic":short topic,"d":toss-up difficulty 1.0-10.0 rounded to nearest tenth (e.g. 4.3; display later as 4.300),"bd":difficulty of the BONUS on the same 1.0-10.0 scale (judge it separately from the toss-up; it may be easier or harder),"tu":toss-up text 30-70 words,"eb":${EB_DESC},"choices":{"W":"","X":"","Y":"","Z":""},"ans":"W|X|Y|Z","bn":related bonus 30-60 words (make about half of them short answer); it must be fully self-contained: if it follows up on the toss-up's scenario, restate every fact, value, given quantity, condition and definition needed to answer it (the bonus is read on its own and must never rely on the toss-up text),"bc":{"W":"","X":"","Y":"","Z":""} only for a multiple-choice bonus (omit it for short answer),"ba":the letter W|X|Y|Z for multiple choice, or the answer itself in at most 6 words for short answer,"bx":[other acceptable short answers],"bnx":[answers that must be rejected, may be empty],"ex":worked solution under 120 words}`
const SHAPE_PKT = `{"sub":"..","topic":short topic,"d":toss-up difficulty 1.0-10.0 rounded to nearest tenth (e.g. 4.3; display later as 4.300),"bd":difficulty of the bonus on the same scale (only if there is a bonus; rate it separately from the toss-up),"cat":the packet's own category heading for this question, copied exactly as printed (e.g. "BIOLOGY", "EARTH AND SPACE", "GENERAL SCIENCE", "X-RISK"); leave out if the packet has no category headings,"misc":true if it is General Science or fits none of the subjects (then give the closest subject in "sub" and leave out "d"; otherwise omit it),"gs":true if the packet labelled it General Science,"tu":toss-up text,"eb":${EB_DESC},"choices":{"W":"","X":"","Y":"","Z":""} (only for a multiple-choice toss-up; omit for short answer),"ans":the letter W|X|Y|Z for multiple choice, or the official answer text for short answer,"ax":[other accepted answers],"nx":[answers the packet says NOT to accept],"bn":bonus text,"bc":{"W":"","X":"","Y":"","Z":""} (only for a multiple-choice bonus),"ba":the letter or the official answer text,"bx":[other accepted answers],"bnx":[answers the packet says NOT to accept],"ex":brief solution,"fl":[{"k":"math|format|transcription|source","n":note}] (only when something needs flagging)}`
const fixQ = (x: any) => {
  for (const k of ['tu', 'ans', 'bn', 'ba', 'ex', 'topic', 'eb']) if (typeof x[k] === 'string') x[k] = fixTex(x[k])
  if (longTopic(x.topic)) x.topic = shortTopic(x.topic) // subtopics are short names (under 5 words)
  for (const k of ['choices', 'bc'])
    if (x[k] && typeof x[k] === 'object')
      x[k] = Object.fromEntries(Object.entries(x[k]).map(([a, b]) => [a, fixTex(String(b))]))
  if (x.fl !== undefined) {
    const f = (Array.isArray(x.fl) ? x.fl : [])
      .filter(
        (t: any) =>
          t && ['math', 'format', 'transcription', 'source'].includes(t.k) && typeof t.n === 'string' && t.n.trim()
      )
      .slice(0, 8)
      .map((t: any) => ({ k: t.k, n: t.n.trim().slice(0, 300) }))
    if (f.length) x.fl = f
    else delete x.fl
  }
  for (const k of ['ax', 'nx', 'bx', 'bnx']) if (Array.isArray(x[k])) x[k] = x[k].map((t: any) => fixTex(String(t)))
  return x
}
/** Keeps a bonus only if it is a well-formed multiple-choice (bc + letter) or short-answer (answer text) bonus. */
export function cleanBonus(x: any) {
  const ba = String(x.ba ?? '').trim()
  if (!x.bn) {
    delete x.bc
    delete x.ba
    delete x.bx
    delete x.bnx
  } else if (x.bc && /^[WXYZ]$/.test(ba)) {
    x.ba = ba
    delete x.bx
    delete x.bnx
  } else if (!x.bc && ba && !/^[WXYZ]$/.test(ba)) {
    x.ba = ba
    x.bx = Array.isArray(x.bx) ? x.bx.map(String).slice(0, 6) : []
    x.bnx = Array.isArray(x.bnx) ? x.bnx.map(String).slice(0, 6) : []
  } else {
    delete x.bn
    delete x.bc
    delete x.ba
    delete x.bx
    delete x.bnx
  }
  return x
}
/** AI judge for typed answers that don't obviously match. Falls back to a forgiving text comparison if the AI is unavailable. */
export async function judge(stem: string, accepts: string[], typed: string, rejects: string[] = []): Promise<boolean> {
  if (!API && !hasKeys()) return loose(typed, accepts) // never stop a question to ask for a key
  try {
    const o = await aiJson<{ correct: boolean }>(
      `You are grading a Science Bowl response.\nQuestion: ${stem}\nOfficial answer(s): ${JSON.stringify(accepts)}. These are examples/explicit answers, NOT an exhaustive list: accept any scientifically or mathematically correct response that directly answers the question, including equivalent terminology, equivalent expressions, alternate correct methods, reasonable precision and accepted keyboard notation. Do not accept answers contradicted by question constraints or explicit reject list. ${rejects.length ? '\nDo NOT accept: ' + JSON.stringify(rejects) : ''}\nStudent response: ${JSON.stringify(typed)}\nMark it correct only if it clearly means the same thing as an official answer (an equivalent form, synonym, equal number or expression, or a harmless spelling error). Reject answers that are only partly right, vague, or merely related. ${LIST_RULE} Return ONLY JSON {"correct":true|false}.`
    )
    return o.correct === true
  } catch {
    return loose(typed, accepts)
  }
}
const ok = (x: any) => x && x.tu && x.ans // choices are optional: no choices = short answer
export const SUBTOPICS: Record<string, string[]> = {
  math: [
    'algebra and polynomials',
    'plane geometry',
    'solid geometry',
    'combinatorics and counting',
    'probability',
    'number theory',
    'trigonometry',
    'single-variable calculus',
    'multivariable calculus',
    'linear algebra',
    'sequences and series',
    'complex numbers',
    'conic sections',
    'statistics',
    'logic and set theory',
    'functions and graphs',
    'differential equations',
    'inequalities',
    'coordinate geometry',
    'discrete math',
  ],
  physics: [
    'kinematics',
    'Newton’s laws and forces',
    'work and energy',
    'momentum and collisions',
    'rotational motion',
    'gravitation and orbits',
    'oscillations and waves',
    'sound',
    'thermodynamics',
    'kinetic theory of gases',
    'electrostatics',
    'DC circuits',
    'magnetism and induction',
    'optics',
    'fluids',
    'special relativity',
    'quantum physics',
    'nuclear physics',
    'AC circuits',
    'astrophysics',
  ],
  chemistry: [
    'stoichiometry',
    'atomic structure',
    'periodic trends',
    'chemical bonding',
    'molecular geometry',
    'gas laws',
    'thermochemistry',
    'kinetics',
    'equilibrium',
    'acids and bases',
    'electrochemistry',
    'organic reactions',
    'organic nomenclature',
    'solutions and colligative properties',
    'spectroscopy',
    'nuclear chemistry',
    'biochemistry',
    'analytical techniques',
  ],
  biology: [
    'cell structure',
    'metabolism and enzymes',
    'photosynthesis and respiration',
    'genetics and inheritance',
    'molecular biology',
    'evolution',
    'ecology',
    'human physiology',
    'plant biology',
    'microbiology',
    'immunology',
    'neuroscience',
    'development',
    'taxonomy and diversity',
    'biotechnology',
    'population genetics',
  ],
  energy: [
    'fossil fuels: coal, oil and natural gas',
    'nuclear fission reactors',
    'nuclear fusion',
    'solar power and photovoltaics',
    'wind power',
    'hydroelectric and tidal power',
    'geothermal energy',
    'biofuels and biomass',
    'batteries and energy storage',
    'fuel cells and hydrogen',
    'the electrical grid and power transmission',
    'heat engines and thermodynamic efficiency',
    'energy units, conservation and conversion',
    'energy in living systems',
    'the carbon cycle and emissions',
    'energy efficiency and conservation',
    'nuclear waste and safety',
    'renewable vs non-renewable resources',
  ],
  'earth-space': [
    'plate tectonics',
    'minerals and rocks',
    'weather and climate',
    'oceanography',
    'the solar system',
    'stars and stellar evolution',
    'galaxies and cosmology',
    'geologic time and fossils',
    'earth’s interior and seismology',
    'hydrology',
    'astronomical observation',
    'orbital mechanics',
    'atmosphere and ozone',
    'natural resources',
  ],
}
const shuffle = <T>(a: T[]) => [...a].sort(() => Math.random() - 0.5)
const recent = (sub: string): string[] => {
  try {
    return JSON.parse(lsGet('bl-recent-' + sub) || '[]')
  } catch {
    return []
  }
}
const remember = (sub: string, qs: Question[]) =>
  lsSet('bl-recent-' + sub, JSON.stringify([...recent(sub), ...qs.map(q => q.tu.slice(0, 100))].slice(-150)))
const wordSet = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 3)
  )
const similar = (a: string, b: string) => {
  const x = wordSet(a),
    y = wordSet(b)
  if (!x.size || !y.size) return false
  let n = 0
  x.forEach(w => y.has(w) && n++)
  return n / Math.min(x.size, y.size) > 0.6
}
/** Independently calibrates generated questions against the shared NSB rubric. The generation target is deliberately omitted so it cannot anchor the final rating. */
async function calibrateGenerated(sub: Sub, qs: Question[]): Promise<Question[]> {
  const items = qs.map((q, i) => ({
    i,
    subject: subName(sub),
    topic: q.topic,
    question: q.tu,
    choices: q.choices,
    correctAnswer: `${q.ans}) ${q.choices?.[q.ans] ?? q.ans}`,
    ...(q.bn ? { bonus: q.bn, bonusChoices: q.bc, bonusAnswer: q.ba } : {}),
  }))
  const a = await aiJson<any[]>(
    `You are an independent National Science Bowl difficulty rater. Rate the ACTUAL difficulty of each question using this rubric: ${RUBRIC}. Ignore any difficulty the question generator may have been asked to target; that target is not provided here and must not be inferred. Do not rate by length, wording complexity, or how much text appears. Rate the scientific/mathematical concept level and the reasoning required for a strong NSB competitor to answer correctly. For multiple-choice questions, account for the plausible distractors, but do not lower the underlying conceptual difficulty just because four choices are present. Apply the subject-specific distinction in the rubric: in skill-based subjects judge the level of concepts and calculations; in knowledge-based subjects judge how obscure/specialized the required knowledge is. Use the score bands and example anchors in the rubric exactly (1.0-1.9 middle-school recall up to 9.0-10.0 hardest nationals and MIT finals). Return a rating rounded to the nearest tenth (for storage; display with three decimal places). Calibrate all items consistently. Items: ${JSON.stringify(items)}. Rate each toss-up ("d") and, when an item has a bonus, rate the BONUS separately ("bd"): a bonus is read on its own and can be easier or harder than its toss-up. Return ONLY a JSON array with one object per item: {"i":index,"d":toss-up difficulty from 1.0 to 10.0 rounded to one decimal,"bd":bonus difficulty (only if the item has a bonus)}.`,
    'medium',
    0.15
  )
  const ratings = new Map<number, number>(),
    bRatings = new Map<number, number>()
  for (const x of Array.isArray(a) ? a : []) {
    const i = Number(x?.i),
      d = Number(x?.d)
    if (Number.isInteger(i) && i >= 0 && i < qs.length && Number.isFinite(d) && d >= 0 && d <= 10)
      ratings.set(i, Math.round(d * 10) / 10)
    const bd = Number(x?.bd)
    if (Number.isInteger(i) && Number.isFinite(bd) && bd >= 0 && bd <= 10) bRatings.set(i, Math.round(bd * 10) / 10)
  }
  if (ratings.size !== qs.length)
    throw new Error('The AI did not return a valid independent difficulty rating for every generated question.')
  return qs.map((q, i) => ({
    ...q,
    d: ratings.get(i)!,
    ...(q.bn ? { bd: bRatings.get(i) ?? ratings.get(i)! } : {}),
    ai: true,
    dr: false,
  }))
}
/** Second look before a generated question is used: (a) its independently rated difficulty must be close to the level that was asked for, (b) its bonus must make sense to someone who never heard the toss-up (if not, the AI rewrites it, or the bonus is dropped). */
async function auditBonuses(sub: Sub, qs: Question[]): Promise<Question[]> {
  const items = qs
    .map((q, i) => ({ i, tossUp: q.tu, bonus: q.bn || '', bonusChoices: q.bc || null, bonusAnswer: q.ba || '' }))
    .filter(x => x.bonus)
  if (!items.length) return qs
  let res: any[] = []
  try {
    res = await aiJson<any[]>(
      `You are checking Science Bowl ${subName(sub)} bonus questions. A bonus is read aloud ALONE, right after its toss-up, and the player must not be expected to remember the toss-up. For each item decide whether someone who never heard the toss-up could answer the bonus using only the bonus text. If the bonus refers to anything from the toss-up (a number, value, object, setup, condition, definition, 'the same ...', 'this ...', 'the previous ...', 'it'), it is NOT self-contained. When it is not, rewrite it so it is fully self-contained: restate every fact and given quantity it needs, keep the same answer (and the same choice letters and choices for a multiple-choice bonus), and keep the same difficulty. Write math, chemistry and physics in LaTeX inside $...$ and double every backslash because the reply is JSON. Items: ${JSON.stringify(items)}. Return ONLY a JSON array with one object per item: {"i":index,"selfContained":true|false,"bn":rewritten bonus text (only when selfContained is false),"bc":{"W":"","X":"","Y":"","Z":""} (only if you changed the choices of a multiple-choice bonus)}.`,
      'medium',
      0.1
    )
  } catch {
    /* if the check itself fails, the bonus is dropped below rather than trusted */
  }
  const by = new Map<number, any>()
  for (const r of Array.isArray(res) ? res : []) by.set(Number(r?.i), r)
  return qs.map((q, i) => {
    if (!q.bn) return q
    const r = by.get(i)
    if (r && r.selfContained === true) return q
    if (r && typeof r.bn === 'string' && r.bn.trim()) {
      const bn = fixTex(r.bn.trim())
      const bc =
        r.bc && typeof r.bc === 'object'
          ? Object.fromEntries(Object.entries(r.bc).map(([k, v]) => [k, fixTex(String(v))]))
          : q.bc
      return cleanBonus({ ...q, bn, ...(bc ? { bc } : {}) })
    }
    const { bn, bc, ba, bx, bnx, ...rest } = q as any
    void bn
    void bc
    void ba
    void bx
    void bnx
    return rest as Question // could not be made self-contained: no bonus is better than an unanswerable one
  })
}
/** Writes questions. To stop the AI repeating itself: each question gets its own random subtopic, the model is shown recent questions to avoid, the temperature is high, and near-duplicates are thrown away. Every question is then independently rated against the rubric; ones that come out too easy or too hard for the level asked are replaced, and bonuses are checked to stand on their own. */
export async function gen(sub: Sub, diffs: number[], tp?: string): Promise<Question[]> {
  const kept: Question[] = []
  for (let attempt = 0; attempt < 3 && kept.length < diffs.length; attempt++) {
    const want = diffs.slice(kept.length)
    const avoid = [...recent(sub), ...kept.map(q => q.tu.slice(0, 100))],
      topics = tp ? want.map(() => tp) : shuffle(SUBTOPICS[sub] || []).slice(0, want.length)
    let a: any[]
    try {
      a = await aiJson<any[]>(
        `Write ${want.length} National Science Bowl ${subName(sub)} toss-up questions at these difficulties, in order: ${JSON.stringify(want)}. ${RUBRIC}. Each question must genuinely sit at its stated level: do not hand out a question and just attach a number; before writing each one, decide which rubric band it belongs to and check that the concepts and reasoning really match that band. For Math and Physics, assess conceptual sophistication separately from calculation workload: eigenvalues, eigenvectors, multivariable calculus, linear algebra, differential equations and comparable advanced concepts typically target 7-8 even if computation is short; routine Calc I/II concepts generally remain below 5 unless application/synthesis raises the difficulty. Energy must use the most suitable core-subject framework for each item. From difficulty 3 up, avoid trivia and plain definitions and require reasoning. From 5 up, require multi-step quantitative reasoning or synthesis of several concepts. At 8-10 write challenging competition-style problems with non-trivial calculations, lesser-known results or subtle conceptual traps. Exactly one choice is correct. The three distractors must be plausible, scientifically/mathematically coherent alternatives based on common misconceptions or calculation errors. CRITICAL MCQ quality rules: all four choices must be parallel in type, grammatical form, specificity, and approximate length; conduct a final answer-leak audit: choices must not reveal the correct answer through option length, uniqueness, repeated stem wording, grammatical agreement, units, specificity, explanation-like phrasing, or obvious distractor absurdity; no choice may stand out by being longer, more detailed, more precise, or differently worded; do not make the correct choice the only one with units, qualifiers, a complete sentence, or a technically valid term; avoid absurd or unrelated distractors; do not repeat a distinctive phrase from the stem only in the correct choice; do not make the answer obvious through grammar, wording, formatting, magnitude, or option structure. Make distractors genuinely competitive and independently plausible. Ensure exactly one is correct, then solve the problem and verify every distractor is incorrect for a clear reason. Make each toss-up self-contained. Make each bonus self-contained too: the bonus is read aloud by itself and the player is NOT assumed to remember the toss-up, so if it builds on the toss-up's scenario, repeat in the bonus every piece of information (numbers, units, conditions, named objects, setup, definitions) required to answer it, and never use phrases like \"in this scenario\", \"the same system\", \"this value\", \"it\" or \"the previous question\" without restating what they refer to; before returning, check that someone who never heard the toss-up could answer the bonus. ${tp ? 'Topic focus: ' + tp + ' (but vary the angle each time). ' : 'Give each question its own subtopic, in order: ' + JSON.stringify(topics) + '. '}Use a different scenario, object, system or setting in every question. Do NOT repeat or closely paraphrase any of these recent questions: ${JSON.stringify(avoid.slice(-25))}. ${TEX} Return ONLY a JSON array of ${SHAPE}. Vary the answer letters.`,
        'medium',
        0.95
      )
    } catch (e) {
      if (attempt === 2 && !kept.length) throw e
      continue
    }
    const seen: string[] = [],
      out: Question[] = [],
      targets: number[] = []
    for (const x of (Array.isArray(a) ? a : []).filter(x => ok(x) && x.choices)) {
      const rawD = Number(x.d)
      const t = clamp(want[out.length] ?? want[0] ?? 5, 0, 10)
      const q = cleanBonus(
        fixQ({ ...x, sub, ai: true, src: AI_SOURCE, d: Number.isFinite(rawD) ? clamp(rawD, 0, 10) : t })
      )
      count('ai_written')
      if ([...avoid, ...seen].some(s => similar(s, q.tu))) {
        count('ai_dup')
        continue
      }
      seen.push(q.tu)
      out.push(q)
      targets.push(t)
    }
    if (!out.length) continue
    try {
      const rated = await calibrateGenerated(sub, out)
      // double check against the rubric: a question that is far from the level that was asked for is thrown away and replaced
      const ok2 = rated.filter((q, i) => Math.abs(q.d - targets[i]) <= 1.2)
      const audited = await auditBonuses(sub, ok2)
      if (rated.length > ok2.length) count('ai_level', rated.length - ok2.length)
      const stripped = ok2.filter(q => q.bn).length - audited.filter(q => q.bn).length
      if (stripped > 0) count('ai_bonus', stripped)
      remember(sub, audited)
      kept.push(...audited)
    } catch {
      /* try again */
    }
  }
  return kept.slice(0, Math.max(diffs.length, 1))
}
const SUBS = ALL_SUBJECTS.map(x => x[0])
export function chunkText(text: string): string[] {
  const ch: string[] = []
  for (let i = 0; i < text.length && ch.length < 40;) {
    let e = Math.min(text.length, i + 4500)
    const n = text.lastIndexOf('\n', e)
    if (e < text.length && n > i + 1500) e = n
    ch.push(text.slice(i, e))
    i = e
  }
  return ch
}
/** One chunk of a packet -> questions for ANY subject, labelled. Which subjects players see is the moderator's choice. `note` = the moderator's description of this packet. */
export async function extractChunk(c: string, note = ''): Promise<Question[]> {
  const a = await aiJson<any[]>(
    `Below is raw text from a Science Bowl packet.${note.trim() ? ' Moderator note about how to read this packet: ' + note.trim().slice(0, 1200) + '.' : ''} Extract every toss-up question (with its bonus if present). Label each with "sub", one of ${JSON.stringify(SUBS)}. Questions about energy resources and technology (fossil fuels, nuclear power, solar, wind, hydro, geothermal, biofuels, batteries and storage, the electrical grid, energy efficiency), including any the packet labelled Energy, get "sub":"energy". General Science questions, and any question that genuinely fits none of the subjects (it spans several of them or tests general scientific knowledge), are Miscellaneous: give them the closest subject from that list in "sub", set "misc":true (and "gs":true if the packet called it General Science) and give no difficulty. Be conservative: a question that clearly belongs to one subject is never Miscellaneous. A packet category heading that is not one of Math, Physics, Biology, Chemistry, Earth and Space or Energy (for example General Science, X-Risk, Longtermism, Current Events or Computer Science) means the question is Miscellaneous, whatever it is about; a heading that is one of those six subjects means it is NOT Miscellaneous. Skip questions cut off at the edges. Rate each question's "d" on this scale: ${RUBRIC} Return ONLY a JSON array of ${SHAPE_PKT}. Keep the original wording, except for mathematics, which you rebuild as readable LaTeX: (1) Convert text descriptions of math into LaTeX. If part of an expression is blurry, garbled or unreadable in the scan but a readable text description is given (such as "sine of x squared plus one", or a fraction whose numerator and denominator the description identifies), reconstruct the term from the description (a fraction becomes \\frac{numerator}{denominator}); once the description's closing bracket is reached, replace the garbled part and the whole description (brackets included) with just the LaTeX, leaving no description behind. (2) Repair flattened exponents and subscripts such as x4 or x^4 written as x4, so that $x4$ meaning x to the fourth becomes $x^4$, when the context makes the meaning clear. (3) Reconstruct roots, integrals (with limits of integration), limits, fractions, summations, inequalities, trigonometric functions and matrices whenever the transcription gives enough information. (4) Never guess: if the source does not allow a confident reconstruction (for example "x4" could be x^4 or x_4 and nothing decides it, or the unreadable part has no description), keep what is readable, do not invent the missing math, and record the ambiguity in "fl". (5) Use "fl" to flag problems separately by kind, as a list of {"k":kind,"n":short note}: "math" only for an actual mathematical error in the source itself (a wrong answer, an impossible value, an inconsistent calculation); "format" for flattened or mis-formatted notation you repaired; "transcription" for text garbled in extraction (including blurry parts you rebuilt from a description or could not rebuild); "source" for other scan-quality problems such as cut-off text. Never label a formatting, transcription or scan-quality problem as "math", and do not change a question's answer to fix a suspected math error: flag it. Omit "fl" when there is nothing to flag. Keep short-answer questions as short answer (never invent choices). Copy "accept ..." notes into ax / bx and "do not accept ..." notes into nx / bnx, and leave them out of the answer itself. Omit bn/bc/ba if there is no bonus. ${TEX} Text:\n` +
      c
  )
  return (Array.isArray(a) ? a : [])
    .filter(x => ok(x) && SUBS.includes(x.sub))
    .map(x => {
      const c = typeof x.cat === 'string' ? x.cat.trim() : '',
        cs = CAT_SUBJECT[catKey(c)]
      if (c) {
        x = { ...x, origSub: c }
        if (cs) {
          x.sub = cs
          x.misc = false
          x.gs = false
        } else if (catIsMisc(c)) x.misc = true
      }
      delete x.cat
      return x
    })
    .map(x =>
      cleanBonus(
        fixQ(
          x.misc === true || x.gs === true
            ? { ...x, misc: true, ai: false, dr: false, d: 5 }
            : { ...x, ai: false, dr: true, d: clamp(Number.isFinite(+x.d) ? +x.d : 5, 0, 10) }
        )
      )
    )
}
const GUESS = 0.25 // 4 choices, so blind guessing is right a quarter of the time
export const pCorrect = (t: number, d: number) => GUESS + (1 - GUESS) / (1 + Math.exp(-(t - d) / 1))
/** Bayesian ability estimate on the 0-10 scale. Every answer shifts it; harder questions shift it more when answered correctly. */
export class Ability {
  grid = Array.from({ length: 101 }, (_, i) => i / 10)
  w: number[]
  n = 0
  constructor(mean = 4, sd = 3.5) {
    this.w = this.grid.map(t => Math.exp(-((t - mean) ** 2) / (2 * sd * sd)))
    this.norm()
  }
  private norm() {
    const s = this.w.reduce((a, b) => a + b, 0)
    this.w = this.w.map(x => x / s)
  }
  /** `idk` = the player chose "I don't know" (no guess floor); `mc` = false for short answer (guessing is no help there). */
  update(d: number, ok: boolean, idk = false, mc = true) {
    this.w = this.w.map((x, i) => {
      const t = this.grid[i],
        pn = 1 / (1 + Math.exp(-(t - d))),
        pc = mc ? pCorrect(t, d) : pn
      return x * (idk ? 1 - pn : ok ? pc : 1 - pc)
    })
    this.norm()
    this.n++
  }
  get mean() {
    return this.grid.reduce((a, t, i) => a + t * this.w[i], 0)
  }
  /** An ability prior whose mean is exactly `target` (the 0-10 limits squash a plain bell curve, so the start is found by search): the first running estimate shown is then the player's true starting rating, not a shifted one. */
  static starting(target: number, sd = 3.5): Ability {
    const t = clamp(Number.isFinite(target) ? target : 5, 0, 10)
    let lo = -15,
      hi = 25
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2
      if (new Ability(mid, sd).mean < t) lo = mid
      else hi = mid
    }
    return new Ability((lo + hi) / 2, sd)
  }
  get sd() {
    const m = this.mean
    return Math.sqrt(this.grid.reduce((a, t, i) => a + (t - m) ** 2 * this.w[i], 0))
  }
}
/** Supplies placement questions near a target difficulty: uploaded packets first, AI-generated (flagged) when none fit. */
/** Question text reduced to letters and digits, to spot the same question formatted differently. */
export const plain = (s: string) =>
  String(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
export class PlacementPool {
  used = new Set<string>()
  cache: Question[] = []
  constructor(
    public sub: Sub,
    private seen: (q: Question) => boolean = () => false
  ) {}
  fresh = (x: Question) => !this.used.has(plain(x.tu)) && !this.seen(x)
  /** Only questions whose difficulty was rated on the current scale (multiple choice or short answer). */
  bank() {
    return store.bank().filter(x => x.sub === this.sub && x.dr && this.fresh(x))
  }
  async warm() {
    if (this.bank().length >= 30) return
    const r = await Promise.allSettled([gen(this.sub, [1, 2, 3, 4]), gen(this.sub, [5, 6, 7, 9])])
    for (const x of r) if (x.status === 'fulfilled') this.cache.push(...x.value)
  }
  pick(t: number) {
    const c = [...this.bank(), ...this.cache.filter(this.fresh)]
      .filter(x => Math.abs(x.d - t) <= 0.75)
      .sort((a, b) => Math.abs(a.d - t) - Math.abs(b.d - t))
    return c[Math.floor(Math.random() * Math.min(3, c.length))]
  }
  async next(t: number): Promise<Question | undefined> {
    let q = this.pick(t)
    if (!q) {
      const d = clamp(Math.round(t), 0, 10)
      try {
        this.cache.push(...(await gen(this.sub, [d, d, d])))
      } catch {
        /* fall back to any unseen question */
      }
      q =
        this.pick(t) ||
        [...this.bank(), ...this.cache.filter(this.fresh)].sort((a, b) => Math.abs(a.d - t) - Math.abs(b.d - t))[0]
    }
    if (q) this.used.add(plain(q.tu))
    return q
  }
}

const clean = (s: any) =>
  String(s || '')
    .trim()
    .slice(0, 40)
export { metaFromName, qMeta, type Meta } from './read'
/** Asks the AI to read the packet's source / year / set / round; falls back to the file name. */
export async function aiMeta(name: string, head: string, note = ''): Promise<Meta> {
  const fb = metaFromName(name)
  try {
    const o = await aiJson<any>(
      `Identify this Science Bowl packet. File name: "${name}". Start of text: ${JSON.stringify(head.slice(0, 1500))}.${note.trim() ? ' Moderator note: ' + note.trim().slice(0, 600) + '.' : ''} Return ONLY JSON {"source":"organization or competition, e.g. NSB, MIT, Texas","year":"4-digit year or empty","set":"set or tournament name, e.g. Regionals or Nationals, or empty","round":"e.g. Round 5, or empty"}.`
    )
    return {
      src: clean(o.source) || fb.src,
      year: clean(o.year) || fb.year,
      set: clean(o.set) || fb.set,
      rnd: clean(o.round) || fb.rnd,
    }
  } catch {
    return fb
  }
}
