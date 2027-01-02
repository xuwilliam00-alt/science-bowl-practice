// Run with: npx tsx tests/answers.test.ts
import { cleanAnswer, loose } from '../src/read'

let bad = 0
const eq = (got: unknown, want: unknown, what: string) => {
  if (got !== want) {
    bad++
    console.error(`FAIL ${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)
  }
}

// editor notes and writer tags are removed
for (const [raw, want] of [
  ['210 [W: JW, E: EB; RR Math-A]', '210'],
  ['THERMOGENIN [W: OW, E: EB; Finals]', 'THERMOGENIN'],
  ['84 [W: OW, E: SC; Finals Math-C]84', '84'],
  ['STRATOVOLCANO[EB; RR ESS-G]', 'STRATOVOLCANO'],
  ['7 [LY, mathcounts vibes]7', '7'],
  ['Ionic bonds [NS]', 'Ionic bonds'],
  ['PERIANTH [PAIR-ee-anth]', 'PERIANTH'],
])
  eq(cleanAnswer(raw), want, `clean ${raw}`)
// brackets that belong to the answer stay
for (const s of [
  '[-1, 1]',
  'Rate = k[A][B]/[C]',
  '[Ar]$3d^{5}$',
  '[[2, -1], [-5, 3]]',
  'bicyclo[2.2.1]heptane',
  'f is continuous on [-1, 3]',
])
  eq(cleanAnswer(s), s, `keep ${s}`)

// offline grading
for (const [typed, key, ok] of [
  ['mitochondria', 'MITOCHONDRION', true],
  ['mitocondria', 'MITOCHONDRION', true],
  ['nuclei', 'NUCLEUS', true],
  ['1/2', '0.5', true],
  ['six', '6', true],
  ['twenty one', '21', true],
  ['not mitosis', 'MITOSIS', false],
  ['meiosis', 'MITOSIS', false],
  ['ethane', 'ETHENE', false],
  ['ethanol', 'ETHANAL', false],
  ['nitrate', 'NITRITE', false],
  ['asymmetric', 'SYMMETRIC', false],
  ['ionic', 'IRONIC', false],
  ['forty two', '43', false],
] as [string, string, boolean][])
  eq(loose(typed, [key]), ok, `grade ${typed} / ${key}`)

if (bad) throw new Error(`${bad} failed`)
console.log('answer cleaning and offline grading: all passed')
