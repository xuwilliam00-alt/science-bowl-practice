/** Believable wrong answers for computer players: the kind of slip a student who half-knows the topic makes, never a random word lifted from the question. */

/** Things students mix up. When the right answer is one of a group, a miss is usually another member of the same group. */
const GROUPS = [
  'mitosis|meiosis|binary fission|cytokinesis',
  'mitochondria|chloroplast|ribosome|golgi apparatus|lysosome|endoplasmic reticulum|nucleolus|vacuole|peroxisome',
  'prophase|metaphase|anaphase|telophase|interphase',
  'dna|rna|mrna|trna|rrna',
  'transcription|translation|replication|transduction',
  'osmosis|diffusion|active transport|facilitated diffusion|endocytosis|exocytosis',
  'xylem|phloem|cambium|cortex|epidermis',
  'artery|vein|capillary',
  'insulin|glucagon|cortisol|adrenaline|thyroxine',
  'liver|pancreas|kidney|spleen|gallbladder|small intestine|large intestine',
  'cerebrum|cerebellum|medulla oblongata|hypothalamus|thalamus|pons',
  'photosynthesis|cellular respiration|fermentation|glycolysis|krebs cycle|calvin cycle',
  'adenine|guanine|cytosine|thymine|uracil',
  'bacteria|archaea|eukarya|protista|fungi',
  'mammalia|reptilia|amphibia|aves',
  'mutualism|commensalism|parasitism|predation|competition',
  'genotype|phenotype|allele|locus|karyotype',
  'proton|neutron|electron|positron|neutrino|photon',
  'ionic|covalent|metallic|hydrogen bond|van der waals',
  'oxidation|reduction|neutralization|hydrolysis|combustion',
  'endothermic|exothermic',
  'isothermal|adiabatic|isobaric|isochoric',
  'alpha decay|beta decay|gamma decay|electron capture|positron emission|fission|fusion',
  'sublimation|deposition|condensation|evaporation|melting|freezing',
  'molarity|molality|mole fraction|normality',
  'isotope|isomer|isotone|allotrope|ion',
  'alkane|alkene|alkyne|arene',
  'alcohol|aldehyde|ketone|carboxylic acid|ester|ether|amine|amide',
  'alkali metals|alkaline earth metals|halogens|noble gases|transition metals|chalcogens',
  'hydrogen|helium|lithium|beryllium|boron|carbon|nitrogen|oxygen|fluorine|neon',
  'sodium|magnesium|aluminum|silicon|phosphorus|sulfur|chlorine|argon|potassium|calcium',
  'iron|copper|zinc|nickel|cobalt|manganese|chromium|titanium',
  'silver|gold|platinum|lead|tin|mercury',
  'oxygen|nitrogen|carbon dioxide|methane|ozone|argon|water vapor',
  'refraction|reflection|diffraction|interference|dispersion|polarization|scattering',
  'velocity|acceleration|momentum|impulse|force|torque|angular momentum',
  'work|power|energy|pressure',
  'series|parallel',
  'voltage|current|resistance|capacitance|inductance|impedance',
  'newton|joule|watt|pascal|coulomb|volt|ohm|tesla|farad|henry|weber|hertz',
  'conduction|convection|radiation|advection',
  'kinetic energy|potential energy|thermal energy|chemical energy|nuclear energy',
  'mercury|venus|earth|mars|jupiter|saturn|uranus|neptune|pluto',
  'io|europa|ganymede|callisto|titan|enceladus|triton',
  'asteroid|comet|meteoroid|meteor|meteorite|dwarf planet',
  'igneous|sedimentary|metamorphic',
  'granite|basalt|obsidian|pumice|gabbro|rhyolite|andesite',
  'limestone|sandstone|shale|conglomerate|marble|slate|gneiss|schist|quartzite',
  'quartz|feldspar|mica|calcite|olivine|pyroxene|amphibole|gypsum|halite',
  'crust|mantle|outer core|inner core|lithosphere|asthenosphere',
  'troposphere|stratosphere|mesosphere|thermosphere|exosphere|ionosphere',
  'convergent|divergent|transform',
  'normal fault|reverse fault|thrust fault|strike-slip fault',
  'cirrus|cumulus|stratus|nimbostratus|cumulonimbus|altocumulus',
  'cold front|warm front|stationary front|occluded front',
  'spring tide|neap tide',
  'cambrian|ordovician|silurian|devonian|carboniferous|permian|triassic|jurassic|cretaceous',
  'paleozoic|mesozoic|cenozoic|precambrian',
  'main sequence|red giant|white dwarf|neutron star|black hole|supernova|red dwarf',
  'spiral|elliptical|irregular|lenticular',
  'increases|decreases|stays the same',
  'positive|negative|zero',
  'mean|median|mode|range|standard deviation|variance',
  'sine|cosine|tangent|cotangent|secant|cosecant',
  'circle|ellipse|parabola|hyperbola',
  'scalene|isosceles|equilateral|right',
  'rhombus|rectangle|square|trapezoid|parallelogram|kite',
  'solar|wind|hydroelectric|geothermal|nuclear|biomass|coal|natural gas|petroleum',
  'anode|cathode|electrolyte|separator',
  'uranium|plutonium|thorium|deuterium|tritium',
].map(g => g.split('|'))
/** What a stem asks for ("what organelle…", "name the planet…") narrows a blind guess to that kind of thing. */
const KINDS: [RegExp, number][] = []
const kind = (re: RegExp, member: string) => {
  const i = GROUPS.findIndex(g => g.includes(member))
  if (i >= 0) KINDS.push([re, i])
}
kind(/\borganelle\b/i, 'ribosome')
kind(/\bplanet\b/i, 'mars')
kind(/\bmoon\b/i, 'europa')
kind(/\borgan\b/i, 'liver')
kind(/\bhormone\b/i, 'insulin')
kind(/\bbrain\b/i, 'pons')
kind(/\bphase of (?:mitosis|meiosis|the cell cycle)\b/i, 'anaphase')
kind(/\bgas\b/i, 'argon')
kind(/\bmineral\b/i, 'calcite')
kind(/\bcloud\b/i, 'stratus')
kind(/\batmospher|\blayer of the atmosphere\b/i, 'mesosphere')
kind(/\b(?:geologic )?period\b/i, 'permian')
kind(/\bSI unit\b|\bunit of\b/i, 'joule')
kind(/\bmetal\b/i, 'zinc')
kind(/\belement\b/i, 'silicon')
kind(/\brock\b/i, 'shale')
kind(/\bparticle\b/i, 'neutrino')
kind(/\bfunctional group\b/i, 'ketone')

const COMMON: Record<string, string> = {
  math: 'the median|the hypotenuse|a prime number|the slope|the derivative|a rhombus',
  physics: 'momentum|diffraction|torque|inertia|resonance|impulse',
  biology: 'osmosis|the ribosome|meiosis|an enzyme|the liver|xylem',
  chemistry: 'a catalyst|oxidation|an isotope|covalent|sublimation|the noble gases',
  'earth-space': 'sedimentary|the mantle|subduction|a comet|the stratosphere|erosion',
  energy: 'the turbine|fission|photovoltaic|the anode|biomass|convection',
}
const PREFIXES: [RegExp, string][] = [
  [/\bendo/i, 'exo'],
  [/\bexo/i, 'endo'],
  [/\bhyper/i, 'hypo'],
  [/\bhypo/i, 'hyper'],
  [/\binter/i, 'intra'],
  [/\bintra/i, 'inter'],
  [/\bana(?=bol)/i, 'cata'],
  [/\bcata(?=bol)/i, 'ana'],
  [/\bprokary/i, 'eukary'],
  [/\beukary/i, 'prokary'],
  [/\bconcave/i, 'convex'],
  [/\bconvex/i, 'concave'],
  [/\bmaximum/i, 'minimum'],
  [/\bminimum/i, 'maximum'],
  [/\bclockwise/i, 'counterclockwise'],
]

const pick = <X>(a: X[]) => a[Math.floor(Math.random() * a.length)]
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/^(?:the|an?)\s+/, '')
    .replace(/[^a-z0-9 -]+/g, '')
    .trim()
const same = (a: string, b: string) => a === b || a + 's' === b || b + 's' === a

/** A numeric answer got slightly wrong the way people get it wrong: a factor of 2, a slipped decimal, a lost sign, off by one, a flipped fraction. */
export function slipNumber(a: string): string | null {
  const frac = /^(\s*-?)(\d+)\s*\/\s*(\d+)(.*)$/.exec(a)
  if (frac) {
    const [, s, n, d, rest] = frac
    const opts = [`${s}${d}/${n}`, `${s}${+n + 1}/${d}`, `${s}${n}/${+d + 1}`].filter(x => {
      const [p, q] = x.replace('-', '').split('/').map(Number)
      return x !== `${s}${n}/${d}` && p !== q
    })
    return pick(opts) + rest
  }
  const all = a.match(/-?\d+(?:\.\d+)?/g)
  if (!all) return null
  const src = all[all.length > 1 ? Math.floor(Math.random() * all.length) : 0],
    v = parseFloat(src),
    int = Number.isInteger(v)
  const opts = [
    v * 2,
    v / 2,
    -v,
    int ? v + 1 : v * 10,
    int ? v - 1 : v / 10,
    Math.abs(v) >= 100 ? v / 10 : v * 10,
    int && v > 3 && v < 200 ? v + 2 : v * 4,
  ].filter(x => Number.isFinite(x) && x !== v && (!int || Number.isInteger(x)) && (v < 0 || x >= 0 || x === -v))
  if (!opts.length) return null
  const x = pick(opts)
  return a.replace(src, Number.isInteger(x) ? String(x) : String(+x.toPrecision(3)))
}
/** "1 and 3" style answers (identify all): a different subset of the same items. */
function otherSubset(a: string): string | null {
  if (!/^\s*(?:all|none|[1-6](?:(?:\s*(?:,|and|&)\s*)+[1-6])+|[1-6]\s+only)\s*$/i.test(a)) return null
  const n = Math.max(3, ...(a.match(/[1-6]/g) || []).map(Number)),
    mine = (a.match(/[1-6]/g) || []).join('')
  const sets: string[] = []
  for (let m = 1; m < 1 << n; m++)
    sets.push(
      Array.from({ length: n }, (_, i) => i + 1)
        .filter((_, i) => (m >> i) & 1)
        .join('')
    )
  const w = pick(sets.filter(s => s !== mine && !(s.length === n && /all/i.test(a))))
  if (!w) return null
  return w.length === n ? 'all' : w.length === 1 ? `${w} only` : w.split('').join(' and ')
}
const words = (s: string) => String(s).trim().split(/\s+/).length
/** Two answers look like the same kind of thing: both numbers or both not, and about as long. */
const alike = (a: string, b: string) =>
  /\d/.test(a) === /\d/.test(b) && Math.abs(words(a) - words(b)) <= 1 && a.length <= 60
/** Short answers to other questions on the same topic (then the same subject), for a computer player to guess wrongly with. */
export function otherAnswers(
  bank: { sub: string; topic?: string; ans: string; tu: string; choices?: unknown }[],
  q: { sub: string; topic?: string; ans: string; tu: string; choices?: unknown },
  n = 12
): string[] {
  if (q.choices) return []
  const near: string[] = [],
    far: string[] = [],
    seen = new Set([String(q.ans).toLowerCase()]),
    topic = String(q.topic || '').toLowerCase()
  const start = Math.floor(Math.random() * Math.max(1, bank.length))
  for (let i = 0; i < bank.length && near.length < n; i++) {
    const x = bank[(start + i) % bank.length]
    if (x.sub !== q.sub || x.choices || x.tu === q.tu) continue
    const a = String(x.ans || '')
      .replace(/\s*[([].*$/, '')
      .trim()
    if (!a || a.includes('$') || !alike(a, String(q.ans)) || seen.has(a.toLowerCase())) continue
    seen.add(a.toLowerCase())
    if (topic && String(x.topic || '').toLowerCase() === topic) near.push(a)
    else if (far.length < n) far.push(a)
  }
  return [...near, ...far].slice(0, n)
}
/** A believable miss for a short-answer question. */
export function shortMiss(stem: string, ans: string, ax: string[] = [], sub = '', alts: string[] = []): string {
  const right = [ans, ...ax].map(x => norm(String(x))).filter(Boolean),
    ok = (g: string) => !right.some(r => same(r, norm(g)) || r.includes(norm(g)) || norm(g).includes(r))
  const list = otherSubset(ans)
  if (list) return list
  const plain = norm(ans),
    grp = GROUPS.filter(g => g.some(x => right.some(r => same(r, x))))
  if (grp.length) {
    const pool = pick(grp).filter(ok)
    if (pool.length) return pick(pool)
  }
  if (/\d/.test(ans))
    for (let i = 0; i < 12; i++) {
      const n = slipNumber(ans)
      if (n && !right.includes(norm(n))) return n
    } // a number is only ever missed with another number
  for (const [re, to] of PREFIXES)
    if (re.test(ans)) {
      const g = ans.replace(re, to)
      if (g !== ans && !right.includes(norm(g))) return g
    }
  // the answer is a longer phrase that contains a confusable term ("sedimentary rock"): swap just that term
  for (const g of GROUPS)
    for (const x of g)
      if (x.length > 3 && new RegExp(`\\b${x}\\b`).test(plain)) {
        const y = pick(g.filter(z => z !== x))
        if (y) return plain.replace(x, y)
      }
  for (const [re, i] of KINDS)
    if (re.test(stem)) {
      const pool = GROUPS[i].filter(ok)
      if (pool.length) return pick(pool)
    }
  // answers to other questions in the same topic, of the same shape: wrong here, but the right kind of thing
  const near = alts.filter(a => alike(a, ans) && ok(a))
  if (near.length) return pick(near)
  const pool = (COMMON[sub] || 'I’m not sure').split('|').filter(ok)
  return pick(pool) || 'I’m not sure'
}
/** Which wrong choice to take: people fall for the one that looks most like the right one far more often than for the others. */
export function tempting(choices: Record<string, string>, ans: string, keys: string[]): string {
  if (!keys.length) return 'W'
  const words = (s: string) =>
      new Set(
        norm(s)
          .split(/[\s-]+/)
          .filter(w => w.length > 2)
      ),
    right = String(choices[ans] ?? ''),
    rw = words(right),
    rn = parseFloat(right.replace(/[^\d.-]/g, ''))
  const w = keys.map(k => {
    const t = String(choices[k] ?? ''),
      n = parseFloat(t.replace(/[^\d.-]/g, ''))
    let s = 1
    s += 1.5 * [...words(t)].filter(x => rw.has(x)).length
    if (Number.isFinite(n) && Number.isFinite(rn))
      s += 2 / (1 + Math.abs(Math.log10((Math.abs(n) + 1e-9) / (Math.abs(rn) + 1e-9))) * 3)
    if (GROUPS.some(g => g.includes(norm(t)) && g.includes(norm(right)))) s += 1
    return s
  })
  let r = Math.random() * w.reduce((a, b) => a + b, 0)
  for (let i = 0; i < keys.length; i++) if ((r -= w[i]) <= 0) return keys[i]
  return keys[keys.length - 1]
}
