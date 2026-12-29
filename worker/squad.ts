// The captain dashboard: a captain makes a team, teammates join it with a code, the captain assigns practice sets and sees
// how the subjects are covered. Joining is what lets the captain see a member's subject ratings and topic counts; nothing else is shown.
import { Fail, type Accounts } from './accounts'

export const SQUAD_TABLES = [
  `CREATE TABLE IF NOT EXISTS squads(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, captain TEXT UNIQUE, code TEXT UNIQUE)`,
  `CREATE TABLE IF NOT EXISTS squadm(name TEXT PRIMARY KEY, squad INTEGER)`,
  `CREATE TABLE IF NOT EXISTS squads_sets(id INTEGER PRIMARY KEY AUTOINCREMENT, squad INTEGER, data TEXT, ts INTEGER)`,
  `CREATE TABLE IF NOT EXISTS squad_done(set_id INTEGER, name TEXT, answered INTEGER, correct INTEGER, ts INTEGER, PRIMARY KEY(set_id, name))`,
]
const SUBS = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy']
export const MAX_MEMBERS = 30, MAX_SETS = 40
const uname = (v: any) => String(v ?? '').trim().toLowerCase()
const clean = (v: any, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('')

const mine = (A: Accounts, me: string) => A.one('SELECT s.* FROM squadm m JOIN squads s ON s.id = m.squad WHERE m.name = ?', me)
const dropSquad = (A: Accounts, id: number) => {
  A.run('DELETE FROM squad_done WHERE set_id IN (SELECT id FROM squads_sets WHERE squad = ?)', id); A.run('DELETE FROM squads_sets WHERE squad = ?', id)
  A.run('DELETE FROM squadm WHERE squad = ?', id); A.run('DELETE FROM squads WHERE id = ?', id)
}
const dropMember = (A: Accounts, id: number, name: string) => { A.run('DELETE FROM squad_done WHERE name = ? AND set_id IN (SELECT id FROM squads_sets WHERE squad = ?)', name, id); A.run('DELETE FROM squadm WHERE name = ? AND squad = ?', name, id) }
/** An account is being deleted. */
export function squadForget(A: Accounts, name: string) { const s = mine(A, name); if (!s) return; if (s.captain === name) dropSquad(A, s.id); else dropMember(A, s.id, name) }

function view(A: Accounts, me: string) {
  const s = mine(A, me); if (!s) return { squad: null }
  const cap = s.captain === me, names = A.rows('SELECT name FROM squadm WHERE squad = ? ORDER BY name', s.id).map((r: any) => r.name as string)
  const members = names.map(name => {
    if (!cap && name !== me) return { name, captain: name === s.captain }
    let p: any = {}; try { p = JSON.parse(A.one('SELECT profile FROM users WHERE name = ?', name)?.profile || '{}') || {} } catch { /* an unreadable profile shows as no data */ }
    const r: Record<string, number> = {}, n: Record<string, number> = {}
    for (const k of SUBS) if (Number(p.n?.[k]) > 0 && Number.isFinite(+p.r?.[k])) { r[k] = +p.r[k]; n[k] = +p.n[k] }
    const t: Record<string, { a: number; c: number }> = {}
    for (const [k, v] of Object.entries((p.t || {}) as Record<string, any>).slice(0, 600)) if (v?.a > 0 && SUBS.includes(k.slice(0, k.indexOf(':')))) t[k.slice(0, 80)] = { a: +v.a, c: +v.c || 0 }
    return { name, captain: name === s.captain, r, n, t }
  })
  const sets = A.rows('SELECT id, data, ts FROM squads_sets WHERE squad = ? ORDER BY id DESC', s.id).map((x: any) => ({ id: x.id, ts: x.ts, ...JSON.parse(x.data),
    done: A.rows('SELECT name, answered, correct FROM squad_done WHERE set_id = ?', x.id).filter((d: any) => cap || d.name === me) }))
  return { squad: { id: s.id, name: s.name, captain: s.captain, code: cap ? s.code : undefined, you: me, members, sets } }
}

export async function squad(A: Accounts, path: string, b: any, auth: string): Promise<any> {
  const me = await A.who(auth), s = mine(A, me)
  const needCaptain = () => { if (!s || s.captain !== me) throw new Fail(403, 'Only the team’s captain can do that.'); return s }
  switch (path) {
    case 'get': return view(A, me)
    case 'create': {
      if (s) throw new Fail(409, 'You’re already on a team. Leave it first.')
      const name = clean(b.name, 30); if (!name) throw new Fail(400, 'Give the team a name.')
      const code = newCode(); A.run('INSERT INTO squads(name, captain, code) VALUES(?,?,?)', name, me, code)
      A.run('INSERT INTO squadm VALUES(?,?)', me, A.one('SELECT id FROM squads WHERE captain = ?', me).id); return view(A, me)
    }
    case 'join': {
      if (s) throw new Fail(409, 'You’re already on a team. Leave it first.')
      const t = A.one('SELECT id FROM squads WHERE code = ?', clean(b.code, 12).toUpperCase()); if (!t) throw new Fail(404, 'No team has that code.')
      if (A.one('SELECT COUNT(*) AS c FROM squadm WHERE squad = ?', t.id).c >= MAX_MEMBERS) throw new Fail(429, 'That team is full.')
      A.run('INSERT INTO squadm VALUES(?,?)', me, t.id); return view(A, me)
    }
    case 'leave': { if (s) { if (s.captain === me) dropSquad(A, s.id); else dropMember(A, s.id, me) } return view(A, me) } // a captain leaving closes the team
    case 'remove': { const t = needCaptain(), n = uname(b.user); if (n === me) throw new Fail(400, 'To leave, use Close team.'); dropMember(A, t.id, n); return view(A, me) }
    case 'newcode': { const t = needCaptain(); A.run('UPDATE squads SET code = ? WHERE id = ?', newCode(), t.id); return view(A, me) }
    case 'assign': {
      const t = needCaptain()
      const subs = (Array.isArray(b.subs) ? b.subs : []).filter((x: any) => SUBS.includes(x)); if (!subs.length) throw new Fail(400, 'Pick at least one subject.')
      if (A.one('SELECT COUNT(*) AS c FROM squads_sets WHERE squad = ?', t.id).c >= MAX_SETS) throw new Fail(429, 'Too many sets. Remove an old one first.')
      const d = b.d == null || b.d === '' ? null : Math.min(10, Math.max(0, +b.d || 0)), due = /^\d{4}-\d{2}-\d{2}$/.test(String(b.due)) ? String(b.due) : ''
      const data = { title: clean(b.title, 60) || 'Practice set', subs, topic: subs.length === 1 ? clean(b.topic, 60) : '', n: Math.min(40, Math.max(4, Math.round(+b.n || 12))), d, due,
        to: (Array.isArray(b.to) ? b.to : []).map(uname).filter((x: string) => x && A.one('SELECT 1 AS x FROM squadm WHERE squad = ? AND name = ?', t.id, x)).slice(0, MAX_MEMBERS) } // empty = everyone
      A.run('INSERT INTO squads_sets(squad, data, ts) VALUES(?,?,?)', t.id, JSON.stringify(data), Date.now()); return view(A, me)
    }
    case 'unassign': { const t = needCaptain(), id = +b.id || 0; if (A.one('SELECT 1 AS x FROM squads_sets WHERE id = ? AND squad = ?', id, t.id)) { A.run('DELETE FROM squad_done WHERE set_id = ?', id); A.run('DELETE FROM squads_sets WHERE id = ?', id) } return view(A, me) }
    case 'done': { // a member's progress on a set, as their browser reports it (practice figures, not server-graded like ranked play)
      const id = +b.id || 0, row = s && A.one('SELECT data FROM squads_sets WHERE id = ? AND squad = ?', id, s.id); if (!row) return { ok: false }
      const n = JSON.parse(row.data).n, answered = Math.min(n, Math.max(0, Math.round(+b.answered || 0))), correct = Math.min(answered, Math.max(0, Math.round(+b.correct || 0)))
      const old = A.one('SELECT answered FROM squad_done WHERE set_id = ? AND name = ?', id, me)
      if (answered && (!old || answered > old.answered)) A.run('INSERT OR REPLACE INTO squad_done VALUES(?,?,?,?,?)', id, me, answered, correct, Date.now()) // the first full attempt stands
      return { ok: true }
    }
  }
  throw new Fail(404, 'Not found')
}
