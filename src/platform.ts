import type { Profile, Question } from './types'
import { brokenWhy, dupKey, median } from './bankfix'
import { askText, toast } from './dialog'
import { longTopic, qkey, qMeta, sanitizeQ, shortTopic, type Meta } from './read'
import { ALL_SUBJECTS, isMisc } from './types'
const mem: Record<string, string> = {}
export const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return mem[k] ?? null
  }
}
export const lsSet = (k: string, v: string) => {
  mem[k] = v
  try {
    localStorage.setItem(k, v)
  } catch {
    /* blocked (e.g. some iframes) */
  }
}
const rd = (k: string) => {
  try {
    return JSON.parse(lsGet(k) || 'null')
  } catch {
    return null
  }
}
const wr = (k: string, v: unknown) => lsSet(k, JSON.stringify(v))
export const setCode = (c: string) => {
  mem['bl-code'] = c
  try {
    sessionStorage.setItem('bl-code', c)
  } catch {
    /* ignore */
  }
}
export const getCode = () => {
  try {
    const c = sessionStorage.getItem('bl-code')
    if (c) return c
  } catch {
    /* ignore */
  }
  return mem['bl-code'] ?? null
}
const PROXY = import.meta.env.VITE_AI_PROXY_URL as string | undefined
export const usesProxy = !!PROXY
export const API = (PROXY || '').replace(/\/$/, '')
/** The site password the Worker checks on every request. Asked for once per session if the password screen is off. */
/** Asks the Worker whether a code opens the site. A moderator-made guest code also comes back with `until`, the moment its time runs out. */
export async function checkAccessCode(code: string): Promise<{ ok: boolean; until?: number }> {
  if (!API) return { ok: false }
  const r = await fetch(`${API}/api/verify-code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-access-code': code },
    body: '{}',
  })
  if (r.status === 503) {
    const why = await r.json().then(
      (j: any) => j?.error,
      () => ''
    )
    throw new Error(why || 'The server is not available.')
  }
  if (!r.ok) return { ok: false }
  const j: any = await r.json().catch(() => ({}))
  return { ok: true, until: typeof j.until === 'number' ? j.until : undefined }
}
export const verifyAccessCode = async (code: string) => (await checkAccessCode(code)).ok
/** When a guest code's time ends (ms since 1970), kept for this tab only. Null for the main access code. */
export const setGuestUntil = (t: number | null) => {
  try {
    if (t) sessionStorage.setItem('bl-guest-until', String(t))
    else sessionStorage.removeItem('bl-guest-until')
  } catch {
    /* ignore */
  }
}
export const getGuestUntil = (): number | null => {
  try {
    return +(sessionStorage.getItem('bl-guest-until') || 0) || null
  } catch {
    return null
  }
}
/** The server refused the saved code (wrong, revoked or out of time): forget it and tell the password screen to come back. */
export const loseCode = () => {
  setCode('')
  setGuestUntil(null)
  try {
    window.dispatchEvent(new Event('bl-code-lost'))
  } catch {
    /* ignore */
  }
}
export async function accessCode(): Promise<string> {
  const code = getCode() || (await askText('Access password', 'Enter the site password.', 'password')) || ''
  if (!code) throw new Error('no password')
  setCode(code)
  return code
}
// ---- appearance: light / dark mode × theme, plus themes the user adds ----
export type Mode = 'auto' | 'light' | 'dark'
/** `mode` is light, dark, or auto (follows the device). `pal` is a built-in theme id or the id of a theme the user added. */
export interface Theme {
  v: 2
  mode: Mode
  pal: string
}
export interface Seed {
  bg: string
  tx: string
  ac: string
}
/** A theme the user made: three colors for light mode and three for dark mode; every other color is worked out from them. */
export interface CustomTheme {
  id: string
  name: string
  light: Seed
  dark: Seed
}
/** Built-in themes. Each has a light and a dark version, drawn in design.css as [data-theme][data-mode]. */
export const THEMES: [string, string, string][] = [
  ['parchment', 'Parchment', 'Warm paper by day, espresso by night'],
  ['slate-pine', 'Slate pine', 'Sage paper by day, deep pine by night'],
  ['kyoto-washi', 'Kyoto washi', 'Cool washi by day, indigo by night'],
]
export const DEFAULT_SEEDS: { light: Seed; dark: Seed } = {
  light: { bg: '#f6f2e9', tx: '#1d1b18', ac: '#1d4ed8' },
  dark: { bg: '#1c1917', tx: '#f5f5f4', ac: '#f59e0b' },
}
const CK = 'bl-themes'
let customs: CustomTheme[] = (() => {
  const a = rd(CK)
  return Array.isArray(a) ? a.filter((c: any) => c && typeof c.id === 'string' && c.light && c.dark) : []
})()
/** Older saves stored one of four palettes (or "auto"): each maps onto a theme + mode. */
const LEGACY: Record<string, [string, Mode]> = {
  parchment: ['parchment', 'light'],
  'slate-pine': ['slate-pine', 'dark'],
  'kyoto-washi': ['kyoto-washi', 'light'],
  'espresso-brass': ['parchment', 'dark'],
  auto: ['parchment', 'auto'],
}
const hasPal = (id: string) => THEMES.some(t => t[0] === id) || customs.some(c => c.id === id)
export const loadTheme = (): Theme => {
  const o = rd('bl-theme') || {}
  if (o.v === 2 && ['auto', 'light', 'dark'].includes(o.mode) && hasPal(o.pal))
    return { v: 2, mode: o.mode, pal: o.pal }
  if (o.v !== 2 && o.pal && LEGACY[o.pal]) {
    const [pal, m] = LEGACY[o.pal]
    return { v: 2, pal, mode: o.pal === 'auto' ? (o.mode === 'light' || o.mode === 'dark' ? o.mode : 'auto') : m }
  }
  return { v: 2, mode: 'auto', pal: 'parchment' }
}
const dark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
export const resolveMode = (t: Theme): 'light' | 'dark' => (t.mode === 'auto' ? (dark() ? 'dark' : 'light') : t.mode)
// small hex-color helpers, used to work out a whole theme from three colors
const rgb = (h: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim()) || /^#?([0-9a-f]{3})$/i.exec(h.trim())
  let x = m ? m[1] : '808080'
  if (x.length === 3)
    x = x
      .split('')
      .map(c => c + c)
      .join('')
  return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)) as [number, number, number]
}
const hex = (c: number[]) =>
  '#' +
  c
    .map(v =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
const mix = (a: string, b: string, t: number) => {
  const x = rgb(a),
    y = rgb(b)
  return hex(x.map((v, i) => v + (y[i] - v) * t))
}
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map(v => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** WCAG contrast ratio between two colors (4.5 or more is comfortable for body text). */
export const contrast = (a: string, b: string) => {
  const x = lum(a),
    y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
/** Every CSS color of a theme, worked out from its paper, ink and accent colors. */
export function deriveVars(s: Seed, isDark: boolean): Record<string, string> {
  const { bg, tx, ac } = s,
    onAc = contrast(ac, '#fcfbf7') >= contrast(ac, '#14110f') ? '#fcfbf7' : '#14110f'
  return {
    '--bg': bg,
    '--dot': mix(bg, tx, isDark ? 0.08 : 0.1),
    '--sf': mix(bg, isDark ? '#ffffff' : '#ffffff', isDark ? 0.06 : 0.6),
    '--sub': mix(bg, tx, 0.035),
    '--sub2': mix(bg, tx, 0.1),
    '--bd': mix(bg, tx, 0.18),
    '--strong': mix(bg, tx, 0.36),
    '--shadow': mix(bg, '#000000', isDark ? 0.5 : 0.15),
    '--tx': tx,
    '--mu': mix(tx, bg, 0.3),
    '--mu2': mix(tx, bg, 0.55),
    '--btn': ac,
    '--btn-h': mix(ac, isDark ? '#ffffff' : '#000000', 0.14),
    '--btn-tx': onAc,
    '--ac': ac,
    '--ok': isDark ? '#4ade80' : '#15803d',
    '--bad': isDark ? '#f87171' : '#b91c1c',
    '--warn': isDark ? '#fbbf24' : '#b45309',
    '--okbg': isDark ? 'rgba(74,222,128,.14)' : '#dcfce7',
    '--badbg': isDark ? 'rgba(248,113,113,.16)' : '#fee2e2',
    '--ta': isDark ? '#f87171' : '#b91c1c',
    '--tb': isDark ? '#60a5fa' : '#1d4ed8',
    '--backdrop': isDark ? 'rgba(8,8,10,.74)' : 'rgba(20,20,24,.5)',
  }
}
let applied: string[] = []
export const applyTheme = (t: Theme) => {
  const e = document.documentElement,
    m = resolveMode(t),
    c = customs.find(x => x.id === t.pal)
  applied.forEach(k => e.style.removeProperty(k))
  applied = []
  e.style.removeProperty('color-scheme')
  e.setAttribute('data-mode', m)
  if (c) {
    e.setAttribute('data-theme', 'custom')
    const v = deriveVars(c[m], m === 'dark')
    for (const [k, x] of Object.entries(v)) {
      e.style.setProperty(k, x)
      applied.push(k)
    }
    e.style.setProperty('color-scheme', m)
    applied.push('color-scheme')
  } else e.setAttribute('data-theme', t.pal)
  const meta = document.querySelector('meta[name=theme-color]')
  if (meta) meta.setAttribute('content', getComputedStyle(e).getPropertyValue('--bg').trim() || '#f6f2e9')
}
// one tiny store so the header toggle, Settings and the theme picker always agree
let cur: Theme = loadTheme()
const TL = new Set<() => void>()
let osWatch = false
export const themeGet = () => cur
export const customGet = () => customs
export const themeSub = (f: () => void) => {
  TL.add(f)
  return () => {
    TL.delete(f)
  }
}
export const saveTheme = (t: Theme) => {
  cur = { ...t, v: 2 }
  wr('bl-theme', cur)
  applyTheme(cur)
  TL.forEach(f => f())
}
export const saveCustom = (list: CustomTheme[]) => {
  customs = list
  wr(CK, list)
  if (!hasPal(cur.pal)) cur = { ...cur, pal: 'parchment' }
  wr('bl-theme', cur)
  applyTheme(cur)
  TL.forEach(f => f())
}
/** Starts following the device's light/dark setting while mode is "auto". Call once at start-up. */
export const startTheme = () => {
  applyTheme(cur)
  if (!osWatch && typeof matchMedia === 'function') {
    osWatch = true
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (cur.mode === 'auto') {
        applyTheme(cur)
        TL.forEach(f => f())
      }
    })
  }
}
// ---- subjects: everyone gets all of them; a moderator can still switch some off for a particular account ----
const OPEN = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
export const GLOBAL_OPEN = OPEN
let modOn: boolean | null = null
const modL = new Set<() => void>()
// Per-account overrides set by moderators: `on` = subjects switched on for this account, `off` = subjects restricted for it (off wins).
let acc: { on: string[]; off: string[] } = (() => {
  try {
    const a = JSON.parse(localStorage.getItem('bl-access') || '')
    return { on: a.on || [], off: a.off || [] }
  } catch {
    return { on: [], off: [] }
  }
})()
const openList = (): string[] => [...new Set([...OPEN, ...acc.on])].filter(s => !acc.off.includes(s))
export const setAccess = (a: { on?: string[]; off?: string[] } | null) => {
  acc = { on: a?.on || [], off: a?.off || [] }
  try {
    localStorage.setItem('bl-access', JSON.stringify(acc))
  } catch {
    /* ignore */
  }
  cache = fullC = null
  modL.forEach(f => f())
}
export const isMod = (): boolean => {
  if (modOn === null) {
    try {
      modOn = sessionStorage.getItem('bl-mod') === '1'
    } catch {
      modOn = mem['bl-mod'] === '1'
    }
  }
  return modOn
}
export const setMod = (on: boolean) => {
  modOn = on
  mem['bl-mod'] = on ? '1' : ''
  try {
    on ? sessionStorage.setItem('bl-mod', '1') : sessionStorage.removeItem('bl-mod')
  } catch {
    /* ignore */
  }
  cache = fullC = null
  modL.forEach(f => f())
}
export const modSub = (f: () => void) => {
  modL.add(f)
  return () => {
    modL.delete(f)
  }
}
/** Moderator-edited source / year / set / round titles per packet. Published ones come from the `meta` of a .json file; this browser's edits win field by field. */
let sharedMeta: Record<string, Partial<Meta>> = {},
  metaLoc: Record<string, Partial<Meta>> | null = null
const ML = () => (metaLoc ||= rd('bl-meta') || {})
const metaOf = (pk: string): Partial<Meta> => ({ ...(sharedMeta[pk] || {}), ...(ML()[pk] || {}) })
const withMeta = (q: Question): Question => {
  const o = metaOf(q.pk || '')
  if (!Object.keys(o).length) return q
  const m = { ...qMeta(q), ...o }
  return { ...q, src: m.src, year: m.year, set: m.set, rnd: m.rnd }
}
let shared: { subjects?: string[]; qs: Question[] } = { qs: [] }
export interface LoadReport {
  file: string
  ok: boolean
  n: number
  msg: string
}
let report: LoadReport[] = [],
  sharedNotes: Record<string, string> = {},
  sharedRemoved = new Set<string>()
export const loadReport = () => report
/** Loads every .json file in the site's public folder (listed in banks-manifest.json at build time). A file that is unreadable or isn't a question list is skipped and shown in the report. */
export async function loadShared() {
  report = []
  const qs: any[] = [],
    subs = new Set<string>()
  sharedNotes = {}
  sharedMeta = {}
  sharedRemoved = new Set()
  let files: string[] = [],
    ver: Record<string, string> = {}
  try {
    const r = await fetch('./banks-manifest.json', { cache: 'no-store' })
    if (r.ok) {
      const j = await r.json()
      files = j.files || []
      ver = j.v || {}
    }
  } catch {
    /* older deploy: fall back to bank.json */
  }
  if (!files.length) files = ['bank.json']
  await Promise.all(
    files.map(async f => {
      try {
        // a built site names each file's contents (?v=…), so an unchanged bank is read from the browser's cache instead of downloaded again
        const r = await fetch('./' + f.split('/').map(encodeURIComponent).join('/') + (ver[f] ? '?v=' + ver[f] : ''), {
          cache: ver[f] ? 'force-cache' : 'no-cache',
        })
        if (!r.ok) throw new Error('HTTP ' + r.status)
        let j: any
        try {
          j = JSON.parse(await r.text())
        } catch {
          throw new Error('not valid JSON')
        }
        const arr = Array.isArray(j)
          ? j
          : Array.isArray(j?.qs)
            ? j.qs
            : Array.isArray(j?.questions)
              ? j.questions
              : null
        if (!arr) throw new Error('no question list found (expected an array, {"qs":[…]} or {"questions":[…]})')
        const pk = f.replace(/^.*\//, '').replace(/\.json$/i, '')
        let good = 0
        for (const q of arr) {
          const s = sanitizeQ({ ...q, pk: q?.pk || pk })
          if (s) {
            qs.push(s)
            good++
          }
        }
        if (!good) throw new Error('0 usable questions out of ' + arr.length)
        if (Array.isArray(j?.subjects)) j.subjects.forEach((x: string) => subs.add(x))
        if (j?.notes && typeof j.notes === 'object') Object.assign(sharedNotes, j.notes)
        if (j?.meta && typeof j.meta === 'object') Object.assign(sharedMeta, j.meta)
        if (Array.isArray(j?.removed)) j.removed.forEach((k: unknown) => typeof k === 'string' && sharedRemoved.add(k)) // questions merged into another one (see Moderator tools > Duplicates)
        report.push({ file: f, ok: true, n: good, msg: `${good} of ${arr.length} questions usable` })
      } catch (e: any) {
        report.push({ file: f, ok: false, n: 0, msg: e.message || 'unreadable' })
      }
    })
  )
  report.sort((a, b) => a.file.localeCompare(b.file))
  shared = { subjects: subs.size ? [...subs] : undefined, qs }
  cache = fullC = null
}
/** Repeats (same subject and wording, ignoring capitals, spacing and punctuation) are one question; its difficulty is the median of the rated copies. */
const dedupe = (a: Question[]) => {
  const m = new Map<string, { q: Question; d: number[] }>()
  for (const q of a) {
    const k = dupKey(q)
    let e = m.get(k)
    if (!e) m.set(k, (e = { q, d: [] }))
    else if (q.dr && !e.q.dr) e.q = q
    if (q.dr) e.d.push(q.d)
  }
  return [...m.values()].map(e => (e.d.length > 1 ? { ...e.q, d: median(e.d) } : e.q))
}
type Rate = number | { d?: number; eb?: string; m?: boolean; t?: string; bt?: string }
let pbSrc: Question[] | null = null,
  pb: Question[] = [],
  hidden = new Set<string>(),
  hidVer = 0,
  pbV = -1,
  rbV = -1
let rates: Record<string, Rate> | null = null,
  fixes: Record<string, any> | null = null
const FX = () => (fixes ||= rd('bl-fixes') || {})
const R = () => (rates ||= rd('bl-rates') || {})
/** A merge of near-duplicate questions: the kept question's id, the ids that were merged away, and what the kept question looked like before (so it can be undone). Saved in this browser; Download everything also writes the removed ids into the published file. */
export interface MergeRec {
  id: string
  at: number
  keeper: string
  keeperLabel: string
  removed: { key: string; label: string }[]
  prevFix: any
  prevRate: any
  rating: string
}
let merges: MergeRec[] | null = null
const MG = () => (merges ||= rd('bl-merges') || [])
const gone = () => new Set<string>([...sharedRemoved, ...MG().flatMap(m => m.removed.map(r => r.key))])
let rbSrc: Question[] | null = null,
  rb: Question[] = [],
  local: Question[] | null = null,
  wt: any,
  storageFull = false,
  cache: Question[] | null = null,
  fullC: Question[] | null = null
const loc = () => (local ||= rd('bl-bank') || [])
/** Scans add thousands of questions, so writes are batched instead of re-saving the whole bank for every part. */
function flushBank() {
  clearTimeout(wt)
  if (!local) return
  const j = JSON.stringify(local)
  mem['bl-bank'] = j
  try {
    localStorage.setItem('bl-bank', j)
    storageFull = false
  } catch {
    storageFull = true
  }
}
addEventListener('pagehide', flushBank)
const buildAll = (restrict: boolean): Question[] =>
  dedupe([...(shared.qs || []), ...loc()].map(sanitizeQ).filter(Boolean) as Question[])
    .filter(q => !restrict || isMod() || openList().includes(q.sub))
    .filter(
      (
        g => (q: Question) =>
          !g.has(qkey(q))
      )(gone())
    )
    .map(q => {
      const f = FX()[qkey(q)]
      if (!f || !f.tu) return q
      const o: any = { ...q, k: qkey(q), tu: f.tu }
      for (const k of ['eb', 'ebi', 'ans', 'ba', 'ex', 'choices', 'bn', 'bc', 'ax', 'nx', 'bx', 'bnx'])
        if (f[k] !== undefined && f[k] !== null) o[k] = f[k]
      if (!o.bn) {
        delete o.bn
        delete o.bc
        delete o.ba
        delete o.bx
        delete o.bnx
      }
      return o as Question
    }) // corrections made by moderators or the AI (notation, answers, accepted answers, earliest buzz point...)
    .map(q => {
      const o = R()[qkey(q)]
      if (o === undefined) return q
      const r = typeof o === 'number' ? { d: o } : o
      return {
        ...q,
        ...(r.m || isMisc(q)
          ? { misc: true, dr: false }
          : r.d !== undefined
            ? { d: Math.round(Number(r.d) * 10) / 10, dr: true }
            : {}),
        ...(r.t ? { topic: r.t } : {}),
        ...(r.bt ? { bt: r.bt } : {}),
        ...(r.eb ? { eb: r.eb } : {}),
        ...(r.bd !== undefined && q.bn ? { bd: Math.round(Number(r.bd) * 10) / 10 } : {}),
      }
    })
    .map(withMeta)
    .map(q => (q.ai ? { ...q, src: 'AI Generated', year: '', set: '', rnd: '' } : q))
    .map(q => (longTopic(q.topic) ? ({ ...q, topic: shortTopic(q.topic), topic0: q.topic } as Question) : q)) // generated questions belong to the AI Generated source and nowhere else. AI difficulty ratings (and Miscellaneous flags) are layered on top of every question
/** Profile + local bank live in this browser. Published bank.json is merged in for everyone. */
export const store = {
  load: (): Profile | null => rd('bl-profile'),
  save: (p: Profile) => wr('bl-profile', p),
  /** Every question passes through sanitizeQ, so one malformed entry can never break the app. */
  /** Every question, including Miscellaneous ones (for the question database and for publishing). */
  all: (): Question[] => (cache ||= buildAll(true)),
  /** Every playable question in the whole bank, whatever subjects this account has switched on. Online team games use this: the captains choose the subjects. */
  roomBank: (): Question[] => {
    const a = (fullC ||= buildAll(false))
    if (rbSrc !== a || rbV !== hidVer) {
      rbSrc = a
      rbV = hidVer
      rb = a.filter(q => !isMisc(q) && !hidden.has(qkey(q)) && !brokenWhy(q))
    }
    return rb
  }, // cached: the room's rules card and every pick read this
  /** The questions that can be played, rated and counted: everything except Miscellaneous. */
  bank: (): Question[] => {
    const a = store.all()
    if (pbSrc !== a || pbV !== hidVer) {
      pbSrc = a
      pbV = hidVer
      pb = a.filter(q => !isMisc(q) && !hidden.has(qkey(q)) && !brokenWhy(q))
    }
    return pb
  },
  /** Questions a moderator reported: nobody can be served them until a moderator fixes and re-approves them. */
  setHidden: (keys: string[]) => {
    hidden = new Set(keys)
    hidVer++
  },
  isHidden: (q: Question) => hidden.has(qkey(q)),
  /** Saves difficulty ratings ({question id: 0-10}). They survive reloads and apply to published and unpublished questions alike. */
  rate: (m: Record<string, Rate>) => {
    const cur = R()
    for (const [k, v] of Object.entries(m)) {
      const o = typeof v === 'number' ? { d: v } : v,
        p = cur[k],
        po = typeof p === 'number' ? { d: p } : p || {}
      cur[k] = { ...po, ...o }
    }
    rates = cur
    wr('bl-rates', rates)
    cache = fullC = null
  },
  /** Chemistry notation fixes ({question id: new text}); an empty object marks a question the AI checked and left alone. */
  fixed: (): Record<string, any> => FX(),
  fix: (m: Record<string, any>) => {
    fixes = { ...FX(), ...m }
    wr('bl-fixes', fixes)
    cache = fullC = null
  },
  clearRates: () => {
    rates = {}
    wr('bl-rates', rates)
    cache = fullC = null
  },
  /** Only the packets scanned in this browser that are not yet published. */
  localBank: (): Question[] =>
    dedupe(loc().map(sanitizeQ).filter(Boolean) as Question[])
      .filter(
        (
          g => (q: Question) =>
            !g.has(qkey(q))
        )(gone())
      )
      .map(withMeta),
  /** Removes every unpublished packet saved in this browser. Published packets (the .json files in public/) are untouched. */
  clearLocal: () => {
    local = []
    cache = fullC = null
    flushBank()
    lsSet('bl-scan-failed', '[]')
    const keep = new Set(shared.qs.map(q => q.pk)),
      n = rd('bl-notes') || {}
    for (const k of Object.keys(n)) if (!keep.has(k)) delete n[k]
    wr('bl-notes', n)
  },
  /** Moderator notes about each packet (how to read it, which tournament it is from). */
  notes: (): Record<string, string> => ({ ...sharedNotes, ...(rd('bl-notes') || {}) }),
  setNote: (pk: string, t: string) => {
    const n = rd('bl-notes') || {}
    if (t.trim()) n[pk] = t.trim().slice(0, 1500)
    else delete n[pk]
    wr('bl-notes', n)
  },
  addBank: (qs: Question[]) => {
    local = dedupe([...loc(), ...qs])
    cache = fullC = null
    clearTimeout(wt)
    wt = setTimeout(flushBank, 1500)
  },
  /** True when the browser refused to save the scanned questions (storage full or blocked). They stay in memory until the tab closes, so download bank.json first. */
  full: () => storageFull,
  /** Subjects this person can use: All of them for everyone, minus any a moderator switched off for this account (moderators choose their own in Moderator tools). */
  subjects: (): string[] =>
    isMod()
      ? (rd('bl-subjects') || ALL_SUBJECTS.map(x => x[0])).filter((s: string) => ALL_SUBJECTS.some(x => x[0] === s))
      : openList(),
  /** Every subject this person is allowed to see (for filters and pickers). */
  allowed: (): [string, string][] => (isMod() ? ALL_SUBJECTS : ALL_SUBJECTS.filter(x => openList().includes(x[0]))),
  /** Edited titles (source / year / set / round) per packet, as shown to everyone once published. */
  meta: (): Record<string, Partial<Meta>> => {
    const o: Record<string, Partial<Meta>> = {}
    for (const k of new Set([...Object.keys(sharedMeta), ...Object.keys(ML())])) o[k] = metaOf(k)
    return o
  },
  setMeta: (pk: string, patch: Partial<Meta> | null) => {
    const m = ML()
    if (patch === null) delete m[pk]
    else
      m[pk] = {
        ...(m[pk] || {}),
        ...Object.fromEntries(
          Object.entries(patch).map(([k, v]) => [
            k,
            String(v ?? '')
              .trim()
              .slice(0, 60),
          ])
        ),
      }
    metaLoc = m
    wr('bl-meta', m)
    cache = fullC = null
  },
  /** Renames a source on every packet that has it. */
  renameSource: (from: string, to: string) => {
    const m = ML(),
      t = to.trim().slice(0, 60)
    if (!t) return 0
    let n = 0
    for (const pk of new Set(
      store
        .all()
        .filter(q => qMeta(q).src === from)
        .map(q => q.pk || '')
    )) {
      m[pk] = { ...(m[pk] || {}), src: t }
      n++
    }
    metaLoc = m
    wr('bl-meta', m)
    cache = fullC = null
    return n
  },
  setSubjects: (s: string[]) => wr('bl-subjects', s),
  /** Every question id that was merged into another question (from this browser's merges and from published files). Written into Download everything. */
  removed: (): string[] => [...gone()],
  merges: (): MergeRec[] => MG(),
  /** How many merged-away questions come from published files (they can only be undone by editing the published file). */
  publishedRemoved: (): number => sharedRemoved.size,
  /** Questions as stored, BEFORE exact copies are collapsed, so every copy keeps its own rating (needed to merge copies). Edits and ratings made in this browser are applied only to questions that exist once; copies of the same question keep what their file says. */
  dupeSource: (): Question[] => {
    const g = gone(),
      raw = ([...(shared.qs || []), ...loc()].map(sanitizeQ).filter(Boolean) as Question[]).filter(
        q => (isMod() || openList().includes(q.sub)) && !g.has(qkey(q))
      ),
      n = new Map<string, number>()
    for (const q of raw) n.set(qkey(q), (n.get(qkey(q)) || 0) + 1)
    const edited = new Map(store.all().map(q => [qkey(q), q] as const))
    return raw.map(q => {
      const k = qkey(q),
        e = edited.get(k)
      return withMeta(n.get(k) === 1 && e ? { ...e, pk: q.pk, ord: q.ord } : q)
    })
  },
  /** Ids of kept questions that already had a merge applied (copies of them are not offered again). */
  mergedKeepers: (): Set<string> => new Set(MG().map(m => m.keeper)),
  /** Merges each item's `rec.removed` into its `rec.keeper`: the kept question gets `patch` (text fields, or null for none) and `rate` (difficulty); the others disappear from the bank. The kept question's earlier state is remembered so Undo works. Saved once at the end, so thousands of merges at a time are fast. */
  merge: (
    items: {
      rec: Omit<MergeRec, 'id' | 'at' | 'prevFix' | 'prevRate'>
      patch: Record<string, any> | null
      rate: { d?: number; bd?: number }
    }[]
  ) => {
    const f = { ...FX() },
      r = { ...R() },
      add: MergeRec[] = []
    for (const { rec, patch, rate } of items) {
      const prevFix = f[rec.keeper] ?? null,
        prevRate = r[rec.keeper] ?? null
      if (patch) f[rec.keeper] = { ...(prevFix || {}), ...patch }
      if (rate.d !== undefined || rate.bd !== undefined) {
        const o = typeof prevRate === 'number' ? { d: prevRate } : prevRate || {}
        r[rec.keeper] = {
          ...o,
          ...(rate.d !== undefined ? { d: rate.d } : {}),
          ...(rate.bd !== undefined ? { bd: rate.bd } : {}),
        }
      }
      add.push({
        ...rec,
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        at: Date.now(),
        prevFix,
        prevRate,
      })
    }
    fixes = f
    wr('bl-fixes', f)
    rates = r
    wr('bl-rates', r)
    merges = [...MG(), ...add]
    wr('bl-merges', merges)
    cache = fullC = null
  },
  /** Undoes merges (newest first): the merged-away questions come back and each kept question returns to how it was. */
  unmerge: (ids: string[]) => {
    const f = { ...FX() },
      r = { ...R() },
      set = new Set(ids)
    for (const m of [...MG()].reverse())
      if (set.has(m.id)) {
        if (m.prevFix) f[m.keeper] = m.prevFix
        else delete f[m.keeper]
        if (m.prevRate !== null && m.prevRate !== undefined) r[m.keeper] = m.prevRate
        else delete r[m.keeper]
      }
    fixes = f
    wr('bl-fixes', f)
    rates = r
    wr('bl-rates', r)
    merges = MG().filter(x => !set.has(x.id))
    wr('bl-merges', merges)
    cache = fullC = null
  },
  /** Groups a moderator marked "not duplicates" (group signature = its sorted question ids). */
  dupeSkips: (): string[] => rd('bl-dupe-skip') || [],
  skipDupes: (sig: string | null) => {
    if (sig === null) return wr('bl-dupe-skip', [])
    const a = new Set<string>(rd('bl-dupe-skip') || [])
    a.add(sig)
    wr('bl-dupe-skip', [...a])
  },
}
export const MODEL = 'gemini-3.5-flash-lite' // default Gemini model id (see ai.google.dev/gemini-api/docs/models)
/** Models a Gemini key can use (each of the three Gemini slots picks its own). */
export const GEMINI_MODELS: [string, string][] = [
  ['gemini-3.5-flash-lite', '3.5 Flash-Lite'],
  ['gemini-3.1-flash-lite', '3.1 Flash-Lite'],
]
const modelLabel = (m: string) => GEMINI_MODELS.find(x => x[0] === m)?.[1] || m
// ---- AI connection status: updated by every AI call, shown in Settings ----
export interface AiStatus {
  state: 'unknown' | 'checking' | 'ok' | 'bad'
  msg: string
  at: number
  using?: string
}
let AS: AiStatus = { state: 'unknown', msg: '', at: 0 }
const AL = new Set<() => void>()
const setAs = (state: AiStatus['state'], msg: string, using?: string) => {
  const was = AS.state
  AS = { state, msg, at: Date.now(), using: using ?? AS.using }
  AL.forEach(f => f())
  if (state === 'bad' && was !== 'bad') toast(msg, false)
  else if (state === 'ok' && was === 'bad') toast('AI connection restored.') // announced once, not per request
}
export const aiGet = () => AS
export const aiSub = (f: () => void) => {
  AL.add(f)
  return () => {
    AL.delete(f)
  }
}
// ---- saved keys: up to 6 Gemini keys and 4 Groq keys, kept only in this browser ----
export const MAX_GEMINI = 6,
  MAX_GROQ = 4
export interface KeySlot {
  k: string
  m?: string
}
export interface KeyStore {
  g: KeySlot[]
  q: KeySlot[]
}
const KS = 'bl-ai-keys'
const blank = (n: number): KeySlot[] => Array.from({ length: n }, () => ({ k: '' }))
export const keysGet = (): KeyStore => {
  let st: KeyStore | null = null
  try {
    const j = JSON.parse(lsGet(KS) || 'null')
    if (j && Array.isArray(j.g) && Array.isArray(j.q))
      st = {
        g: blank(MAX_GEMINI).map((x, i) => ({ k: String(j.g[i]?.k || ''), m: j.g[i]?.m || undefined })),
        q: blank(MAX_GROQ).map((x, i) => ({ k: String(j.q[i]?.k || '') })),
      }
  } catch {
    /* corrupt: start over */
  }
  if (!st) {
    st = { g: blank(MAX_GEMINI), q: blank(MAX_GROQ) }
    const old = (lsGet('bl-gemini-key') || '').trim()
    if (old) (old.startsWith('gsk_') ? st.q : st.g)[0].k = old
  } // a key saved by an older version moves into the first slot
  return st
}
const keysPut = (st: KeyStore) => {
  lsSet(KS, JSON.stringify(st))
  lsSet('bl-gemini-key', '')
}
export type SlotId = { p: 'gemini' | 'groq'; i: number }
const sid = (s: SlotId) => s.p + s.i
const slotMsg: Record<string, { state: 'ok' | 'bad' | 'limited'; msg: string }> = {}
export const slotInfo = (s: SlotId) => slotMsg[sid(s)]
export const saveSlot = (s: SlotId, k: string, m?: string) => {
  const st = keysGet(),
    a = s.p === 'gemini' ? st.g : st.q
  a[s.i] = s.p === 'gemini' ? { k: k.trim(), m: m || a[s.i].m } : { k: k.trim() }
  keysPut(st)
  delete slotMsg[sid(s)]
  AL.forEach(f => f())
}
export const setSlotModel = (i: number, m: string) => {
  const st = keysGet()
  st.g[i].m = m
  keysPut(st)
  AL.forEach(f => f())
}
const slotList = (): (SlotId & { k: string; m: string })[] => {
  const st = keysGet()
  return [
    ...st.g.map((x, i) => ({ p: 'gemini' as const, i, k: x.k, m: x.m || MODEL })),
    ...st.q.map((x, i) => ({ p: 'groq' as const, i, k: x.k, m: 'openai/gpt-oss-120b' })),
  ].filter(x => x.k)
}
export const keyHint = () => {
  const l = slotList()
  return l.length ? l.map(x => '••••' + x.k.slice(-4)).join(', ') : ''
}
export const hasKeys = () => slotList().length > 0
let asking: Promise<boolean> | null = null,
  announce = false
/** Asks for a key once, even if many requests (like a scan) need it at the same moment. It goes into the first free slot of its kind. */
const getKey = async (): Promise<boolean> => {
  if (hasKeys()) return true
  asking ||= (async () => {
    const v = (
      (await askText(
        'AI API key',
        'Paste a Gemini key (aistudio.google.com/apikey) or a Groq key (console.groq.com/keys, starts with gsk_). It is stored only in this browser. More keys can be added under Settings.',
        'password'
      )) || ''
    ).trim()
    asking = null
    if (v) {
      saveSlot({ p: v.startsWith('gsk_') ? 'groq' : 'gemini', i: 0 }, v)
      announce = true
    }
    return !!v
  })()
  return asking
}
const cool: Record<string, number> = {}
let rr = 0
/** Calls made with keys saved in this browser, for Moderator tools > Usage & limits. Server keys are metered by the Worker instead. */
export interface LocalUse {
  day: string
  ok: number
  limited: number
  failed: number
  headers?: Record<string, string>
  recent?: number[]
}
export const localUse = (): Record<string, LocalUse> => {
  try {
    return JSON.parse(localStorage.getItem('bl-aiuse') || '{}')
  } catch {
    return {}
  }
}
function noteUse(provider: 'gemini' | 'groq', key: string, model: string, status: number, headers?: Headers) {
  try {
    const all = localUse(),
      k = `${provider}|••••${key.slice(-4)}|${model}`,
      day = new Intl.DateTimeFormat('en-CA', {
        timeZone: provider === 'gemini' ? 'America/Los_Angeles' : 'UTC',
      }).format(Date.now())
    const u = all[k]?.day === day ? all[k] : ({ day, ok: 0, limited: 0, failed: 0 } as LocalUse)
    u[status === 200 ? 'ok' : status === 429 ? 'limited' : 'failed']++
    u.recent = [...(u.recent || []).filter(t => Date.now() - t < 60000), Date.now()].slice(-200)
    const h = Object.fromEntries(
      [
        'x-ratelimit-limit-requests',
        'x-ratelimit-remaining-requests',
        'x-ratelimit-limit-tokens',
        'x-ratelimit-remaining-tokens',
      ]
        .map(n => [n, headers?.get(n)])
        .filter(x => x[1])
    ) as Record<string, string>
    if (Object.keys(h).length) u.headers = h
    all[k] = u
    localStorage.setItem('bl-aiuse', JSON.stringify(all))
  } catch {
    /* storage unavailable */
  }
}
const err = (m: string, status?: number) => Object.assign(new Error(m), { status })
async function callGemini(
  key: string,
  model: string,
  prompt: string,
  json: boolean,
  effort: string,
  temp?: number
): Promise<string> {
  let r: Response
  try {
    r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          ...(json
            ? {
                systemInstruction: {
                  parts: [{ text: 'Reply with valid JSON only: no prose and no markdown fences.' }],
                },
              }
            : {}),
          generationConfig: {
            temperature: temp ?? (json ? 0.3 : 0.6),
            maxOutputTokens: 8192,
            thinkingConfig: { thinkingLevel: effort },
            ...(json ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      }
    )
  } catch {
    throw err('Couldn’t reach Gemini. Check your connection.', 0)
  }
  noteUse('gemini', key, model, r.status, r.headers)
  if (!r.ok) {
    let why = ''
    try {
      why = String((await r.clone().json())?.error?.message || '').slice(0, 160)
    } catch {
      /* no body */
    }
    throw err(
      r.status === 400 || r.status === 401 || r.status === 403
        ? 'Gemini rejected this key' + (why ? ' (' + why + ')' : '') + '. Check that it was copied in full.'
        : r.status === 429
          ? 'Gemini is rate-limiting this key right now.'
          : 'Gemini returned error ' + r.status + (why ? ': ' + why : '.'),
      r.status
    )
  }
  const out: string = (((await r.json()).candidates?.[0]?.content?.parts || []) as any[])
    .filter(x => !x.thought && typeof x.text === 'string')
    .map(x => x.text)
    .join('')
  if (!out.trim()) throw err('The AI returned an empty reply. Try again.', 502)
  return out
}
async function callGroq(key: string, prompt: string, json: boolean, effort: string, temp?: number): Promise<string> {
  let r: Response
  try {
    r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        messages: [
          ...(json
            ? [{ role: 'system', content: 'Reply with valid JSON only: no prose and no markdown fences.' }]
            : []),
          { role: 'user', content: prompt },
        ],
        temperature: temp ?? (json ? 0.3 : 0.6),
        max_completion_tokens: 9500,
        reasoning_effort: effort,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
    })
  } catch {
    throw err('Couldn’t reach Groq. Check your connection.', 0)
  }
  noteUse('groq', key, 'openai/gpt-oss-120b', r.status, r.headers)
  if (!r.ok) {
    let why = ''
    try {
      why = String((await r.clone().json())?.error?.message || '').slice(0, 160)
    } catch {
      /* no body */
    }
    throw err(
      r.status === 401 || r.status === 403
        ? 'Groq rejected this key. Check that it was copied in full.'
        : r.status === 429
          ? 'Groq is rate-limiting this key right now.'
          : 'Groq returned error ' + r.status + (why ? ': ' + why : '.'),
      r.status
    )
  }
  const o = String((await r.json()).choices?.[0]?.message?.content || '')
  if (!o.trim()) throw err('The AI returned an empty reply. Try again.', 502)
  return o
}
/** All AI (question writing, packet filtering, coach) runs on Gemini (3.5 or 3.1 Flash-Lite) or Groq (openai/gpt-oss-120b). With the Worker proxy the keys live on the server; otherwise up to three Gemini and two Groq keys are saved in this browser: requests rotate between them, and a key that is rate-limited or rejected is skipped. */
async function gem(
  prompt: string,
  json = false,
  effort: 'low' | 'medium' = 'low',
  temp?: number,
  only?: SlotId
): Promise<string> {
  if (PROXY) {
    // keys live on the server; the access password is checked there
    const code = await accessCode()
    let r: Response
    try {
      r = await fetch(PROXY, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-access-code': code,
          ...(lsGet('bl-token') ? { authorization: 'Bearer ' + lsGet('bl-token') } : {}),
        },
        body: JSON.stringify({ prompt, json, effort, temp }),
      })
    } catch {
      const m = 'Couldn’t reach the AI server. Check your connection and the AI_PROXY_URL setting.'
      setAs('bad', m)
      throw new Error(m)
    }
    if (!r.ok) {
      if (r.status === 401) loseCode()
      let why = ''
      try {
        why = String((await r.clone().json())?.error || '').slice(0, 260)
      } catch {
        /* no body */
      }
      const m =
        (r.status === 401
          ? 'The AI server rejected the access password.'
          : (r.status === 403 || r.status === 400) && why
            ? why
            : r.status === 403
              ? 'This website isn’t on the AI server’s allowed list (ALLOWED_ORIGINS in wrangler.toml).'
              : r.status === 429
                ? 'The AI provider is rate-limiting requests right now. The keys are fine; try again in a moment.'
                : 'The AI server is running, but the AI provider refused the request. Re-run “npx wrangler secret put GEMINI_API_KEY” (or GROQ_API_KEY) with a valid key.') +
        (why && ![400, 401, 403].includes(r.status) ? '\nThe provider says: ' + why : '')
      // a 400 is about this one request, not the server or its keys
      setAs(r.status === 429 || r.status === 400 ? 'ok' : 'bad', m)
      throw Object.assign(new Error(m), { status: r.status })
    }
    const j = await r.json(),
      t = j.text,
      using = j.provider
        ? (j.provider === 'groq' ? 'Groq · gpt-oss-120b' : 'Gemini · ' + modelLabel(j.model || MODEL)) +
          (j.slot ? ' (key ' + j.slot + ')' : '')
        : undefined
    setAs('ok', 'Connected through the AI server' + (using ? '. Using ' + using + '.' : '. Its AI key works.'), using)
    if (!t?.trim()) throw new Error('The AI returned an empty reply. Try again.')
    return t
  }
  if (!only && !(await getKey())) throw new Error('no key')
  let list = slotList()
  if (only) list = list.filter(x => x.p === only.p && x.i === only.i)
  if (!list.length) throw new Error('no key')
  const n = rr++,
    now = Date.now(),
    rot = (a: typeof list) => (a.length ? a.map((_, i) => a[(i + n) % a.length]) : a)
  const gl = rot(list.filter(x => x.p === 'gemini')),
    G = GEMINI_MODELS.flatMap(([m]) => gl.map(x => ({ ...x, m }))),
    Q = rot(list.filter(x => x.p === 'groq')),
    ck = (x: { p: string; i: number; m: string }) => sid(x as SlotId) + (x.p === 'gemini' ? x.m : ''),
    all = [...G, ...Q],
    ready = all.filter(x => (cool[ck(x)] || 0) <= now),
    order = only ? all : [...ready, ...all.filter(x => !ready.includes(x))]
  let last: any = null,
    limited = 0
  for (const x of order) {
    try {
      const out =
        x.p === 'gemini'
          ? await callGemini(x.k, x.m, prompt, json, effort, temp)
          : await callGroq(x.k, prompt, json, effort, temp)
      const using =
        (x.p === 'groq' ? 'Groq · gpt-oss-120b' : 'Gemini · ' + modelLabel(x.m)) +
        ' (key ' +
        (x.i + 1) +
        ', ••••' +
        x.k.slice(-4) +
        ')'
      slotMsg[sid(x)] = {
        state: 'ok',
        msg: 'Works. Using ' + (x.p === 'groq' ? 'gpt-oss-120b' : modelLabel(x.m)) + '.',
      }
      delete cool[ck(x)]
      if (announce) {
        announce = false
        toast((x.p === 'groq' ? 'Groq' : 'Gemini') + ' key accepted and saved.')
      }
      setAs('ok', 'Connected. Using ' + using + '.', using)
      return out
    } catch (e: any) {
      last = e
      const st = e?.status
      if (st === 429) {
        limited++
        cool[ck(x)] = Date.now() + 60_000
        slotMsg[sid(x)] = { state: 'limited', msg: e.message }
      } else slotMsg[sid(x)] = { state: 'bad', msg: e.message }
      AL.forEach(f => f())
    }
  }
  announce = false
  const all429 = limited === order.length
  if (all429)
    setAs(
      'ok',
      'Keys accepted, but ' +
        (order.length > 1 ? 'every key is' : order[0].p === 'groq' ? 'Groq is' : 'Gemini is') +
        ' rate-limiting right now.'
    )
  else
    setAs(
      'bad',
      order.length > 1
        ? 'No AI key worked. ' +
            order
              .map(x => (x.p === 'groq' ? 'Groq ' : 'Gemini ') + (x.i + 1) + ': ' + (slotMsg[sid(x)]?.msg || 'failed'))
              .join(' · ')
        : last?.message || 'The AI request failed.'
    )
  throw Object.assign(new Error(last?.message || 'The AI request failed.'), { status: all429 ? 429 : last?.status })
}
export const isRateLimit = (e: any) => e?.status === 429
/** Sends a tiny test request and reports whether AI is actually working. */
export async function testAI(): Promise<{ ok: boolean; msg: string }> {
  setAs('checking', 'Checking…')
  try {
    await gem('Reply with the single word OK.')
  } catch (e: any) {
    if (AS.state === 'checking') setAs('unknown', 'Check cancelled.')
  }
  return { ok: AS.state === 'ok', msg: AS.msg }
}
/** Tests one saved key on its own and reports the result. */
export async function testSlot(s: SlotId): Promise<{ ok: boolean; msg: string }> {
  try {
    await gem('Reply with the single word OK.', false, 'low', undefined, s)
  } catch {
    /* the reason is stored for the slot */
  }
  const i = slotMsg[sid(s)]
  return { ok: i?.state === 'ok' || i?.state === 'limited', msg: i?.msg || 'No answer.' }
}
/** Saves a pasted key into a slot, verifies it with a live request, and removes it again if the provider rejects it. */
export async function registerKey(k: string, s?: SlotId, model?: string) {
  const slot: SlotId = s || { p: k.trim().startsWith('gsk_') ? 'groq' : 'gemini', i: 0 }
  if (k.trim().startsWith('gsk_') !== (slot.p === 'groq'))
    return {
      ok: false,
      msg:
        slot.p === 'groq'
          ? 'Groq keys start with gsk_.'
          : 'That looks like a Groq key (starts with gsk_). Put it in a Groq slot.',
    }
  const old = keysGet(),
    prev = (slot.p === 'gemini' ? old.g : old.q)[slot.i]
  saveSlot(slot, k, model)
  announce = false
  const r = await testSlot(slot)
  if (!r.ok) {
    saveSlot(slot, prev.k, prev.m)
    return r
  }
  setAs('ok', r.msg)
  return r
}
export async function ai(prompt: string, onText?: (t: string) => void): Promise<string> {
  const t = await gem(prompt)
  onText?.(t)
  return t
}
export const coach = ai
/** Pulls the JSON out of a reply even if the model wrapped it in prose or code fences. */
export const parseJson = (t: string) => {
  const c = t.replace(/```json|```/g, ''),
    i = c.search(/[\[{]/),
    j = Math.max(c.lastIndexOf(']'), c.lastIndexOf('}'))
  return JSON.parse(i >= 0 && j > i ? c.slice(i, j + 1) : c.trim())
}
/** How many structured AI calls have failed. A grader compares it before and after, to tell an AI ruling from the offline fallback. */
export let aiFails = 0
export async function aiJson<T>(p: string, effort: 'low' | 'medium' = 'low', temp?: number): Promise<T> {
  try {
    return parseJson(await gem(p, true, effort, temp))
  } catch (e) {
    aiFails++
    throw e
  }
}

export interface Peer {
  id: string
  name: string
}
export interface Room {
  id: string
  peers(): Peer[]
  onPeers(f: () => void): void
  on(t: string, f: (d: any, from: string) => void): void
  emit(t: string, d?: any): void
  leave(): void
}
/** Room backed by BroadcastChannel: works across tabs/windows of ONE browser. For real multi-device play, implement the same `Room` interface over WebSockets (see README). */
export function joinRoom(code: string, name: string): Room {
  const ch = new BroadcastChannel('bl-' + code),
    id = crypto.randomUUID(),
    peers = new Map<string, string>([[id, name]])
  const hs = new Map<string, ((d: any, from: string) => void)[]>()
  let pf = () => {}
  const send = (t: string, d?: any) => ch.postMessage({ t, d, from: id })
  ch.onmessage = e => {
    const { t, d, from } = e.data
    if (t === '_hi') {
      peers.set(from, d.name)
      pf()
      if (!d.re) send('_hi', { name, re: 1 })
    } else if (t === '_bye') {
      peers.delete(from)
      pf()
    } else hs.get(t)?.forEach(f => f(d, from))
  }
  send('_hi', { name })
  const bye = () => send('_bye')
  addEventListener('beforeunload', bye)
  return {
    id,
    peers: () => [...peers].map(([id, name]) => ({ id, name })),
    onPeers: f => {
      pf = f
    },
    on: (t, f) => {
      hs.set(t, [...(hs.get(t) || []), f])
    },
    emit: send,
    leave: () => {
      bye()
      removeEventListener('beforeunload', bye)
      ch.close()
    },
  }
}

export interface QueueRow {
  provider: 'gemini' | 'groq'
  slot: number
  hint: string
  model: string
  state: 'unknown' | 'ok' | 'bad' | 'limited'
  msg: string
  ms?: number
}
/** The AI keys in the order requests use them. With the Worker proxy this asks the server (keys are masked there); otherwise it reads this browser's saved keys. `live` sends a tiny test request through each key. */
export async function aiQueue(
  live: boolean
): Promise<{ where: 'server' | 'browser'; rows: QueueRow[]; note?: string }> {
  if (PROXY) {
    const code = await accessCode()
    const r = await fetch(API + '/ai-status', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-access-code': code },
      body: JSON.stringify({ live }),
    })
    if (!r.ok)
      throw new Error(
        r.status === 404
          ? 'The server does not have the AI status route yet. Redeploy the Worker (npx wrangler deploy).'
          : 'The server answered ' + r.status + '.'
      )
    const j: any = await r.json()
    return {
      where: 'server',
      note:
        j.order && j.order !== 'auto'
          ? 'AI_PROVIDER is set to ' + j.order + ', so only those keys are used.'
          : undefined,
      rows: (j.slots || []).map((x: any): QueueRow => ({
        provider: x.provider,
        slot: x.slot,
        hint: x.hint,
        model: x.model,
        state: x.state || 'unknown',
        msg: x.msg || 'Not tested yet',
        ms: x.ms,
      })),
    }
  }
  const rows: QueueRow[] = [],
    sl = slotList()
  if (live) for (const s of sl) await testSlot({ p: s.p, i: s.i })
  const add = (s: (typeof sl)[number], m: string) => {
    const i = slotInfo({ p: s.p, i: s.i })
    rows.push({
      provider: s.p,
      slot: s.i + 1,
      hint: '••••' + s.k.slice(-4),
      model: m,
      state: i?.state || 'unknown',
      msg: i?.msg || 'Not tested yet',
    })
  }
  for (const [m] of GEMINI_MODELS) for (const s of sl.filter(x => x.p === 'gemini')) add(s, m)
  for (const s of sl.filter(x => x.p === 'groq')) add(s, s.m)
  return { where: 'browser', rows }
}
