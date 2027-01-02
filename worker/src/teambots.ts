// Saved-team extras: computer players that keep their own ratings, and results imported from a file.
import { answer, fitHist, newHist, type Hist } from '../worker/rating'
import type { BotStyle } from './botsim'
import { LSUBS } from './lineup'

export interface TeamBot {
  id: string
  name: string
  level: number
  main: string[]
  style?: BotStyle
  r: Record<string, number>
  n: Record<string, number>
  h: Record<string, Hist>
  /** The name in an imported file of the teammate this bot is holding results for. */
  standIn?: string
}
export type Tally = { ok: number; wrong: number; neg: number }
export interface Imported {
  ts: number
  /** A member's username, or a stand-in bot's id. */
  who: string
  csv: string
  stats: Record<string, Tally>
}
export const plainName = (s: string) =>
  s
    .replace('🤖', '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

export const STYLE_LABELS: [BotStyle, string][] = [
  ['balanced', 'Balanced'],
  ['aggressive', 'Aggressive: buzzes early, negs more'],
  ['patient', 'Patient: waits for the clue'],
  ['specialist', 'Specialist: holds back outside its mains'],
]
export const cleanStyle = (v: unknown): BotStyle => STYLE_LABELS.find(s => s[0] === v)?.[0] ?? 'balanced'
export const cleanMains = (v: unknown): string[] =>
  [...new Set((Array.isArray(v) ? v : []).filter((s): s is string => LSUBS.includes(s as string)))].slice(0, 2)
export function newBot(id: string, name: string, level: number, main: string[], style?: unknown): TeamBot {
  const lv = Math.round(Math.min(10, Math.max(1, level || 5)) * 2) / 2,
    best = cleanMains(main),
    r: Record<string, number> = {}
  for (const s of LSUBS) r[s] = Math.min(10, lv + (best.includes(s) ? 1 : 0))
  return { id, name, level: lv, main: best, style: cleanStyle(style), r, n: {}, h: {} }
}
/** One answer by a team bot: its rating in that subject moves the same way a player's does. */
export function botAnswer(
  b: TeamBot,
  a: { sub: string; d: number; ok: boolean; mc?: boolean; w?: number; speed?: number; key?: string }
) {
  if (!LSUBS.includes(a.sub) || !Number.isFinite(a.d)) return
  const start = b.r[a.sub] ?? b.level,
    h = (b.h[a.sub] ||= { ...newHist(), r0: start, last: start, ne: 4 })
  b.r[a.sub] = answer(h, a.key || `${Date.now()}-${h.e.length}`, a.d, a.ok ? 0.5 + 0.5 * (a.speed ?? 0.5) : 0, {
    w: a.w,
    mc: a.mc,
  })
  b.n[a.sub] = (b.n[a.sub] || 0) + 1
  b.level = levelOf(b)
}
const levelOf = (b: TeamBot) =>
  Math.round((LSUBS.reduce((t, s) => t + (b.r[s] ?? b.level), 0) / LSUBS.length) * 1000) / 1000
/** Takes back what a bot's rating gained or lost on these questions, so a game can be recorded again after a ruling. */
export function botForget(b: TeamBot, keys: Set<string>) {
  for (const [sub, h] of Object.entries(b.h)) {
    const kept = h.e.filter(x => !keys.has(x.i))
    if (kept.length === h.e.length) continue
    b.n[sub] = Math.max(0, (b.n[sub] || 0) - (h.e.length - kept.length))
    h.e = kept
    b.r[sub] = h.last = kept.length ? fitHist(h) : h.r0
  }
  b.level = levelOf(b)
}
/** A rating that fits imported counts, taking the questions to be of middling difficulty and adding two half-right ones. */
export const tallyRating = (t: Tally) => {
  const tries = t.ok + t.wrong + t.neg,
    p = (t.ok + 1) / (tries + 2)
  return Math.round(Math.min(10, Math.max(0, 5 + 1.5 * Math.log(p / (1 - p)))) * 100) / 100
}
/** Adds up every import for one player, by subject. */
export function totals(list: Imported[], who: string): Record<string, Tally> {
  const out: Record<string, Tally> = {}
  for (const x of list)
    if (x.who === who)
      for (const [s, t] of Object.entries(x.stats)) {
        const o = (out[s] ||= { ok: 0, wrong: 0, neg: 0 })
        o.ok += t.ok
        o.wrong += t.wrong
        o.neg += t.neg
      }
  return out
}
/** Keeps only whole, sensible counts for known subjects ("all" is a file with no subject breakdown). */
export function cleanStats(v: any): Record<string, Tally> {
  const out: Record<string, Tally> = {},
    n = (x: any) => Math.min(10000, Math.max(0, Math.round(+x || 0)))
  for (const s of [...LSUBS, 'all']) {
    const t = v?.[s]
    if (!t) continue
    const c = { ok: n(t.ok), wrong: n(t.wrong), neg: n(t.neg) }
    if (c.ok + c.wrong + c.neg) out[s] = c
  }
  return out
}
