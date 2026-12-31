// Ratings as the server computes them. This is the same fit the app uses for practice ratings (src/engine.ts), copied here because
// engine.ts depends on the browser. tests/rating.test.ts fails if the two ever give different numbers.
export const H_CAP = 250,
  H_SIGMA = 2,
  KEEP = 0.25
export interface Ans {
  i: string
  d: number
  s: number
  w: number
  m?: number
}
export interface Hist {
  r0: number
  ne: number
  last: number
  e: Ans[]
}
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
export const expected = (r: number, d: number) => 1 / (1 + Math.exp(-(r - d) / 1.5))
const hpc = (r: number, d: number, mc: boolean) =>
  clamp(mc ? 0.25 + 0.75 * expected(r, d) : expected(r, d), 0.001, 0.999)
export const newHist = (): Hist => ({ r0: 5, ne: 1.5, last: 5, e: [] })
export function fitHist(h: Hist): number {
  const es = h.e,
    prior = 0.11 * h.ne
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
    const nr = fit(
      es.map(e => e.w * Math.exp(-(((e.d - r) / H_SIGMA) ** 2))),
      es.length
    )
    const done = Math.abs(nr - r) < 0.003
    r = nr
    if (done) break
  }
  return +r.toFixed(3)
}
/** Records one answer and returns the new rating. s: 0 for a miss, .5 to 1 for a right answer (faster is higher). */
export function answer(h: Hist, id: string, d: number, s: number, o: { w?: number; mc?: boolean } = {}): number {
  const right = s >= 0.5,
    dEff = right ? clamp(d + (s - 0.55) * 0.8, 0, 10) : d
  h.e.push({ i: id, d: +dEff.toFixed(2), s: right ? 1 : 0, w: o.w ?? 1, ...(o.mc ? { m: 1 } : {}) })
  if (h.e.length > H_CAP) {
    h.r0 = h.last
    h.ne = clamp(h.ne + 4, 1.5, 120)
    h.e.splice(0, h.e.length - H_CAP)
  }
  return (h.last = fitHist(h))
}
