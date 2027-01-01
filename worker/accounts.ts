// One Durable Object holds every account (SQLite-backed, so no separate database to set up).
// Handles: sign-up / login / sessions, saving each player's profile, friend requests, and room invites.
const enc = new TextEncoder()
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const rand = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)))
const same = (a: string, b: string) => {
  let d = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return d === 0
}
const ITER = 100000 // the most PBKDF2 iterations Workers allow
async function pbkdf2(pw: string, saltHex: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits'])
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: Uint8Array.from(saltHex.match(/../g)!.map(h => parseInt(h, 16))),
        iterations: ITER,
        hash: 'SHA-256',
      },
      k,
      256
    )
  )
}
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
import { gemini } from './gemini'
import { teams, teamForget, roomRoutes, TEAM_TABLES, teamOf, invitesFor } from './teams'
import { addStats, bump, measures, STAT_TABLES } from './stats'
import { addUse, aiUsage, cfUsage, USAGE_TABLES } from './usage'
import { explain, EX_TABLES } from './explain'
const HOUR = 3600000,
  UNUSED_MS = 30 * 86400000,
  MAX_GUEST_HOURS = 24,
  MAX_GUEST_CODES = 500 // a guest code never redeemed within 30 days stops working
const DAY = 86400000,
  ONLINE = 45000,
  MAX_USERS = 5000,
  MAX_FRIENDS = 100,
  MAX_PENDING = 50,
  MAX_PROFILE = 400000
export class Fail extends Error {
  constructor(
    public status: number,
    msg: string
  ) {
    super(msg)
  }
}
const uname = (v: any) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
const validName = (u: string) => /^[a-z0-9_]{3,20}$/.test(u)

/** Weeks start on Monday (UTC). */
const weekId = (t: number) => Math.floor((t - 4 * 864e5) / (7 * 864e5))
export const confO = (n: number) => Math.min(1, 1.02 * (1 - Math.exp(-Math.max(0, n) / 11)))
/** Overall rating: the same confidence-weighted cube mean the app shows. */
export const overall = (p: any): number | null => {
  let a = 0,
    w = 0
  for (const k of Object.keys(p?.n || {})) {
    const c = confO(p.n?.[k] || 0)
    if (c <= 0) continue
    const c2 = c * c,
      r = Math.max(0, p.r?.[k] ?? 5)
    a += r ** 3 * c2
    w += c2
  }
  return w > 0 ? +Math.cbrt(a / w).toFixed(3) : null
}
/** Stored answers are never lost to an out-of-date copy (another tab or device): the ones it doesn't know about are put back. Answers a challenge or report removed, and subjects that were reset, stay gone. */
function keepHistory(old: any, p: any): boolean {
  let merged = false
  for (const [k, o] of Object.entries<any>(old?.hist || {})) {
    if ((old.rs?.[k] || 0) !== (p.rs?.[k] || 0) || (old.mr?.[k] || 0) !== (p.mr?.[k] || 0) || !Array.isArray(o?.e))
      continue
    const h = p.hist?.[k],
      e: any[] = Array.isArray(h?.e) ? h.e : []
    if (e.length >= 250) continue
    const skip = new Set([...e.map((x: any) => x.i), ...(o.x || []), ...(h?.x || [])]),
      lost = o.e.filter((x: any) => !skip.has(x.i))
    if (!lost.length) continue
    ;(p.hist ||= {})[k] = { ...(h || o), e: [...lost, ...e].slice(-250) }
    merged = true
  }
  return merged
}
/** Just what the friends screen needs from a profile. */
const brief = (p: any) => ({
  ov: overall(p),
  r: p?.r || {},
  d: Object.fromEntries(
    Object.keys(p?.n || {})
      .filter(k => confO(p.n[k] || 0) > 0)
      .map(k => [k, true])
  ),
  c: Object.fromEntries(
    Object.keys(p?.n || {})
      .filter(k => confO(p.n[k] || 0) > 0)
      .map(k => [k, +confO(p.n[k]).toFixed(2)])
  ),
  st: { tu: p?.st?.tu || 0, ok: p?.st?.ok || 0, neg: p?.st?.neg || 0 },
})
/** What is remembered about one live connection. `at` = when it connected (0 = dropped). */
interface Sock {
  at: number
  until?: number
  gk?: string
  me?: string
  role?: 'play' | 'watch'
  them?: string
  kind?: string
  label?: string
  code?: string
}
export class Accounts {
  sql: any
  // ---- live: who is playing and who is watching. The sockets and their attachments are the only state, so the object can hibernate between messages. ----
  socks(): { ws: any; a: Sock }[] {
    const now = Date.now()
    return (this.state.getWebSockets?.() || [])
      .map((ws: any) => ({ ws, a: (ws.deserializeAttachment() || { at: 0 }) as Sock }))
      .filter(
        ({ ws, a }: any) =>
          a.at && now - Math.max(a.at, this.state.getWebSocketAutoResponseTimestamp?.(ws)?.getTime() || 0) < 150000
      )
  }
  /** The newest game connection of a player (an older tab is ignored). */
  playing(n: string) {
    return this.socks()
      .filter(x => x.a.role === 'play' && x.a.me === n)
      .sort((x, y) => y.a.at - x.a.at)[0]
  }
  watching(n: string) {
    return this.socks().filter(x => x.a.role === 'watch' && x.a.them === n)
  }
  doing(n: string) {
    const p = this.playing(n)
    return p ? { kind: p.a.kind!, label: p.a.label!, code: p.a.code! } : null
  }
  send(ws: any, m: unknown) {
    try {
      ws.send(JSON.stringify(m))
    } catch {
      /* already closed */
    }
  }
  /** Tells the player who is watching (which also asks for a fresh copy of the game), and the watchers what the player is doing. */
  sync(n: string) {
    const p = this.playing(n),
      w = this.watching(n),
      names = [...new Set(w.map(x => x.a.me!))]
    if (p) this.send(p.ws, { t: 'w', names })
    for (const x of w) this.send(x.ws, { t: 'live', live: this.doing(n), watchers: names })
  }
  drop(ws: any, code: number) {
    const a: Sock = ws.deserializeAttachment() || { at: 0 }
    ws.serializeAttachment({ at: 0 })
    try {
      ws.close(code)
    } catch {
      /* gone */
    }
    const n = a.role === 'play' ? a.me : a.them
    if (n) this.sync(n)
  }
  async webSocketMessage(ws: any, raw: unknown) {
    if (typeof raw !== 'string' || raw.length > 24000) return this.drop(ws, 1009)
    let m: any
    try {
      m = JSON.parse(raw)
    } catch {
      return this.drop(ws, 1003)
    }
    const a: Sock = ws.deserializeAttachment() || { at: 0 }
    if (a.at && a.until && Date.now() > a.until) {
      a.until = this.guestCheck(a.gk || '') || 0
      if (!a.until) return this.drop(ws, 4001)
      ws.serializeAttachment(a)
    }
    if (!a.at) return this.drop(ws, 4001)
    const meta = () => ({
      kind: ['place', 'bot', 'prac', 'room'].includes(m.kind) ? m.kind : 'prac',
      label: String(m.label ?? '').slice(0, 80),
      code: String(m.code ?? '')
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 8),
    })
    if (m.t === 'hello' && !a.me) {
      let me: string
      try {
        me = await this.who('Bearer ' + String(m.tok || ''))
      } catch {
        return this.drop(ws, 4001)
      }
      if (m.role === 'watch') {
        const them = uname(m.user)
        if (
          !this.one(
            "SELECT 1 AS x FROM friends WHERE status = 'accepted' AND ((a = ? AND b = ?) OR (a = ? AND b = ?))",
            me,
            them,
            them,
            me
          )
        )
          return this.drop(ws, 4003)
        ws.serializeAttachment({ ...a, me, role: 'watch', them })
        this.send(ws, { t: 'ok' })
        this.sync(them)
      } else {
        ws.serializeAttachment({ ...a, me, role: 'play', ...meta() })
        this.send(ws, { t: 'ok' })
        this.sync(me)
      }
      return
    }
    if (a.role !== 'play') return
    if (m.t === 'meta') {
      ws.serializeAttachment({ ...a, ...meta() })
      this.sync(a.me!)
    } else if (m.t === 's' && this.playing(a.me!)?.a.at === a.at)
      for (const x of this.watching(a.me!)) this.send(x.ws, { t: 'snap', snap: m.snap })
  }
  webSocketClose(ws: any) {
    this.drop(ws, 1000)
  }
  webSocketError(ws: any) {
    this.drop(ws, 1011)
  }
  constructor(
    public state: any,
    public env: any
  ) {
    this.sql = state.storage.sql
    const Pair = (globalThis as any).WebSocketRequestResponsePair
    if (Pair) state.setWebSocketAutoResponse(new Pair('ping', 'pong')) // keep-alives are answered without waking the object
    for (const q of [
      `CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, salt TEXT, hash TEXT, created INTEGER, seen INTEGER DEFAULT 0, profile TEXT, fails INTEGER DEFAULT 0, lock INTEGER DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS sessions(th TEXT PRIMARY KEY, name TEXT, exp INTEGER)`,
      `CREATE TABLE IF NOT EXISTS friends(a TEXT, b TEXT, status TEXT, PRIMARY KEY(a, b))`,
      `CREATE TABLE IF NOT EXISTS access(name TEXT PRIMARY KEY, data TEXT)`,
      `CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, by TEXT, ts INTEGER, data TEXT)`,
      `CREATE TABLE IF NOT EXISTS hiddenq(qkey TEXT PRIMARY KEY, by TEXT, ts INTEGER)`,
      `CREATE TABLE IF NOT EXISTS guestcodes(id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT UNIQUE, code TEXT, hours REAL, label TEXT, by TEXT, created INTEGER, first INTEGER DEFAULT 0, exp INTEGER DEFAULT 0, off INTEGER DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS upheld(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, sub TEXT, ids TEXT, ts INTEGER)`,
      `CREATE TABLE IF NOT EXISTS reportlog(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, who TEXT, kind TEXT, rid TEXT, text TEXT)`,
      `CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)`,
      `CREATE TABLE IF NOT EXISTS snap(name TEXT, wk INTEGER, data TEXT, PRIMARY KEY(name, wk))`,
      `CREATE TABLE IF NOT EXISTS invites(id INTEGER PRIMARY KEY AUTOINCREMENT, frm TEXT, too TEXT, room TEXT, ts INTEGER)`,
      ...TEAM_TABLES,
      ...USAGE_TABLES,
      ...EX_TABLES,
      'CREATE TABLE IF NOT EXISTS ai_quota(who TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(who, day))',
      ...STAT_TABLES,
    ])
      this.sql.exec(q)
    this.env = Object.create(env, {
      METER: {
        value: (u: any) => {
          try {
            addUse(this, u)
          } catch {
            /* the meter is a nicety */
          }
        },
      },
    }) // calls made inside this object are counted directly
    try {
      this.sql.exec("ALTER TABLE invites ADD COLUMN kind TEXT DEFAULT ''")
    } catch {
      /* column already there */
    } // 'duel' = a 1v1 request
    try {
      this.sql.exec('ALTER TABLE invites ADD COLUMN ok INTEGER DEFAULT 0')
    } catch {
      /* column already there */
    } // 1 = the 1v1 was accepted
    try {
      this.sql.exec('ALTER TABLE users ADD COLUMN mod INTEGER DEFAULT 0')
    } catch {
      /* column already there */
    }
    try {
      this.sql.exec('ALTER TABLE users ADD COLUMN rec TEXT')
    } catch {
      /* column already there */
    } // hash of the one-time recovery code
    try {
      this.sql.exec('ALTER TABLE users ADD COLUMN off INTEGER DEFAULT 0')
    } catch {
      /* column already there */
    } // 1 = deactivated by a moderator
  }
  log(who: string, kind: string, rid: string, text: string) {
    try {
      this.run(
        'INSERT INTO reportlog(ts, who, kind, rid, text) VALUES(?,?,?,?,?)',
        Date.now(),
        who,
        kind.slice(0, 30),
        rid.slice(0, 40),
        text.slice(0, 600)
      )
      if (this.one('SELECT COUNT(*) AS n FROM reportlog').n > 3000)
        this.run('DELETE FROM reportlog WHERE id IN (SELECT id FROM reportlog ORDER BY id LIMIT 500)')
    } catch {
      /* the log is best-effort */
    }
  }
  rows(q: string, ...b: any[]): any[] {
    return this.sql.exec(q, ...b).toArray()
  }
  one(q: string, ...b: any[]): any {
    return this.rows(q, ...b)[0]
  }
  run(q: string, ...b: any[]) {
    this.sql.exec(q, ...b)
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('upgrade') === 'websocket') {
      const pair = new (globalThis as any).WebSocketPair(),
        server = pair[1]
      this.state.acceptWebSocket(server)
      server.serializeAttachment({
        at: Date.now(),
        until: +(req.headers.get('x-guest-until') || 0),
        gk: new URL(req.url).searchParams.get('c') || '',
      })
      return new Response(null, { status: 101, webSocket: pair[0] } as any)
    }
    const path = new URL(req.url).pathname.replace(/^\/api\//, '')
    try {
      let b: any = {}
      try {
        b = await req.json()
      } catch {
        /* no body */
      }
      return new Response(JSON.stringify(await this.route(path, b || {}, req.headers.get('authorization') || '')), {
        headers: { 'content-type': 'application/json' },
      })
    } catch (e: any) {
      if (!(e instanceof Fail)) console.error('accounts', path, e?.stack || e)
      const f =
        e instanceof Fail ? e : new Fail(500, 'Server error in ' + path + ': ' + String(e?.message || e).slice(0, 220))
      return new Response(JSON.stringify({ error: f.message }), {
        status: f.status,
        headers: { 'content-type': 'application/json' },
      })
    }
  }
  async session(name: string) {
    const t = rand(32)
    this.run('DELETE FROM sessions WHERE exp < ?', Date.now())
    this.run('INSERT INTO sessions VALUES(?,?,?)', await sha(t), name, Date.now() + 30 * DAY)
    this.run(
      'DELETE FROM sessions WHERE name = ? AND th NOT IN (SELECT th FROM sessions WHERE name = ? ORDER BY exp DESC LIMIT 10)',
      name,
      name
    )
    return t
  }
  async who(auth: string): Promise<string> {
    const t = auth.replace(/^Bearer\s+/i, '').trim()
    if (!t) throw new Fail(401, 'Not signed in')
    const s = this.one('SELECT name, exp FROM sessions WHERE th = ?', await sha(t))
    if (!s || s.exp < Date.now()) throw new Fail(401, 'Not signed in')
    const u = this.one('SELECT seen, off FROM users WHERE name = ?', s.name)
    if (!u) throw new Fail(401, 'Not signed in')
    if (u.off) throw new Fail(403, 'This account has been deactivated by a moderator.')
    if (Date.now() - u.seen > 10000) this.run('UPDATE users SET seen = ? WHERE name = ?', Date.now(), s.name)
    return s.name
  }
  /** Usernames listed in MOD_USERS (wrangler.toml / secret) are permanent moderators; others can be promoted by a moderator. */
  owners(): string[] {
    return String(this.env.MOD_USERS || '')
      .split(',')
      .map(uname)
      .filter(Boolean)
  }
  modName(n: string): boolean {
    return this.owners().includes(n) || !!this.one('SELECT 1 x FROM users WHERE name = ? AND mod = 1', n)
  }
  modList(): string[] {
    return [
      ...new Set([
        ...this.owners().filter(n => this.one('SELECT 1 x FROM users WHERE name = ?', n)),
        ...this.rows('SELECT name FROM users WHERE mod = 1').map((r: any) => r.name),
      ]),
    ].sort()
  }
  /** Moderator actions: the signed-in account must be a moderator (checked here on the server, never trusted from the browser). */
  /** Every PDF / Google Doc in a shared folder tree (up to 5 levels deep), with its path, e.g. "Nationals/2019/Round 3.pdf". Kept for 15 minutes.
   *  Cloudflare limits how many outside requests one call may make (50 on the free plan), so folders are listed 25 at a time, and a big tree is finished over several calls: `done` says whether it is complete. */
  async driveTree(
    root: string,
    key: string,
    rk = '',
    budget = 30
  ): Promise<{ files: { id: string; path: string; mime: string }[]; done: boolean; used: number }> {
    type Tree = {
      at: number
      out: { id: string; path: string; mime: string }[]
      queue: { id: string; path: string; depth: number }[]
      folders: number
      single: boolean
      busy: number
    }
    const C: Map<string, Tree> = ((globalThis as any).__driveTree2 ||= new Map()),
      hit = C.get(root)
    const T: Tree =
      hit && Date.now() - hit.at < 15 * 60000
        ? hit
        : { at: Date.now(), out: [], queue: [{ id: root, path: '', depth: 0 }], folders: 0, single: false, busy: 0 }
    C.set(root, T)
    let used = 0
    while (T.queue.length && used < budget) {
      const batch = T.queue.splice(0, T.single ? 1 : 25),
        first = batch[0].depth === 0,
        items: any[] = []
      let tok = '',
        failed: Response | null = null
      const q = `(${batch.map(d => `'${d.id}' in parents`).join(' or ')}) and trashed=false`
      T.busy++
      try {
        for (let pg = 0; pg < 10; pg++) {
          used++
          const rs = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name,mimeType,parents)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${tok ? '&pageToken=' + encodeURIComponent(tok) : ''}`,
            {
              headers: {
                'x-goog-api-key': key,
                ...(rk && first ? { 'X-Goog-Drive-Resource-Keys': `${root}/${rk}` } : {}),
              },
            }
          )
          if (!rs.ok) {
            failed = rs
            break
          }
          const j: any = await rs.json()
          items.push(...(j.files || []))
          tok = j.nextPageToken || ''
          if (!tok) break
        }
      } catch (e) {
        T.queue.unshift(...batch)
        throw e
      } finally {
        T.busy--
      }
      if (failed) {
        if (first) {
          C.delete(root)
          let why = ''
          try {
            const e: any = await failed.json()
            why =
              String(e?.error?.message || '').slice(0, 200) +
              (e?.error?.errors?.[0]?.reason ? ' [' + e.error.errors[0].reason + ']' : '')
          } catch {
            /* no body */
          }
          throw new Fail(
            400,
            `Google Drive would not list that folder (${failed.status}${why ? ': ' + why : ''}). ` +
              (failed.status === 401 || failed.status === 403
                ? 'This is about the API key: it must be a plain API key with no “Application restrictions” (or set to None), and the Drive API must be enabled in the same Google Cloud project. Re-set it with: npx wrangler secret put DRIVE_API_KEY (no quotes or spaces) and redeploy.'
                : 'Share the folder as “Anyone with the link”, and use the folder’s own link.')
          )
        }
        if (batch.length > 1) {
          T.single = true
          T.queue.unshift(...batch)
          continue
        } // Google refused the combined question: ask folder by folder
        continue
      }
      // a combined listing is only usable if every item says which of these folders it is in
      if (batch.length > 1 && (!items.length || items.some(f => !batch.some(d => f.parents?.includes(d.id))))) {
        T.single = true
        T.queue.unshift(...batch)
        continue
      }
      for (const f of items) {
        const d = batch.length === 1 ? batch[0] : batch.find(x => f.parents.includes(x.id))!,
          path = (d.path ? d.path + '/' : '') + f.name
        if (f.mimeType === 'application/vnd.google-apps.folder') {
          if (d.depth < 4 && T.folders++ < 2000) T.queue.push({ id: f.id, path, depth: d.depth + 1 })
        } else if (
          (f.mimeType === 'application/pdf' || f.mimeType === 'application/vnd.google-apps.document') &&
          T.out.length < 5000
        )
          T.out.push({ id: f.id, path, mime: f.mimeType })
      }
    }
    T.at = Date.now()
    return { files: T.out, done: !T.queue.length && !T.busy, used }
  }
  /** Ranks the files by how well their path matches the question's tournament, year and round, then lets the AI choose between close matches. */
  async pickDriveFiles(
    files: { id: string; path: string; mime: string }[],
    meta: any,
    cur: string
  ): Promise<{ id: string; path: string; mime: string }[]> {
    const year = String(meta.year || '').match(/\d{4}/)?.[0] || '',
      rnd = String(meta.rnd || ''),
      rn = rnd.match(/\d+/)?.[0] || '',
      set = String(meta.set || '').toLowerCase()
    const words = [
      ...new Set(
        String(meta.src || '')
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter(
            (w: string) =>
              w.length >= 3 && !['the', 'science', 'bowl', 'national', 'regional', 'questions', 'set'].includes(w)
          )
      ),
    ]
    const sc = (p: string) => {
      const l = p.toLowerCase()
      let x = 0
      if (year) x += l.includes(year) ? 3 : /\b(19|20)\d\d\b/.test(l) ? -3 : 0
      if (rn)
        x += new RegExp('(round|rd|r)[ _.-]*0*' + rn + '(?!\\d)').test(l) ? 2.5 : /(round|rd)[ _.-]*\d/.test(l) ? -1 : 0
      else if (rnd) x += l.includes(rnd.toLowerCase()) ? 2.5 : 0
      if (words.length) x += (1.5 * words.filter((w: string) => l.includes(w)).length) / words.length
      if (set && l.includes(set)) x += 1
      return x
    }
    const ranked = files
      .map(f => ({ f, s: sc(f.path) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 25)
    if (!ranked.length) return []
    if (ranked.length === 1 || ranked[0].s - ranked[1].s >= 1.5) return ranked.slice(0, 3).map(x => x.f)
    try {
      // several close matches: let the AI choose from the file names
      const t = await gemini(
        this.env,
        `A Science Bowl question needs its original source file. Its metadata: ${JSON.stringify({ source: meta.src, year: meta.year, set: meta.set, round: meta.rnd })}. Its text starts: ${cur.slice(0, 300)}\nCandidate files (index: path):\n${ranked.map((x, i) => i + ': ' + x.f.path).join('\n')}\nReturn ONLY JSON {"order":[indexes of the most likely files, best first, at most 3]}.`,
        { json: true, temp: 0, effort: 'low', maxTokens: 200 }
      )
      const ord: number[] = (JSON.parse(t).order || [])
        .map(Number)
        .filter((n: number) => Number.isInteger(n) && ranked[n])
      if (ord.length) return [...new Set(ord)].slice(0, 3).map(n => ranked[n].f)
    } catch {
      /* fall back to the score order */
    }
    return ranked.slice(0, 3).map(x => x.f)
  }
  async needMod(auth: string) {
    const me = await this.who(auth)
    if (!this.modName(me)) throw new Fail(403, 'Moderators only.')
    return me
  }
  /** Puts one subject back to a fresh start: default rating, no questions counted, placement needed again, confidence 0%. */
  resetSub(p: any, sub: string) {
    if (p.hist) delete p.hist[sub]
    p.r = { ...(p.r || {}), [sub]: 5 }
    p.n = { ...(p.n || {}), [sub]: 0 }
    p.diag = { ...(p.diag || {}), [sub]: false }
    p.confidence = { ...(p.confidence || {}), [sub]: 0 }
  }
  /** Guest codes: a moderator picks the code and how many hours (up to 24) it opens the app for. The clock starts the first time anyone uses the code. Returns the moment access ends, or null if the code is unknown, revoked or finished. */
  guestCheck(code: string): number | null {
    const k = String(code ?? '')
      .trim()
      .toLowerCase()
    if (!k || k.length > 64) return null
    const g = this.one('SELECT id, hours, first, exp, off, created FROM guestcodes WHERE k = ?', k),
      now = Date.now()
    if (!g || g.off) return null
    if (!g.first) {
      if (now - g.created > UNUSED_MS) return null
      const exp = now + Math.round(g.hours * HOUR)
      this.run('UPDATE guestcodes SET first = ?, exp = ? WHERE id = ?', now, exp, g.id)
      return exp
    }
    return g.exp > now ? g.exp : null
  }
  guestStatus(g: any, now: number): 'unused' | 'active' | 'expired' | 'revoked' {
    return g.off
      ? 'revoked'
      : !g.first
        ? now - g.created > UNUSED_MS
          ? 'expired'
          : 'unused'
        : g.exp > now
          ? 'active'
          : 'expired'
  }
  /** One AI request against the day's allowance (AI_DAILY_LIMIT, 400 if unset, 0 = no limit). Moderators are not counted: scanning packets takes many requests. */
  async aiAllow(auth: string, ip: string) {
    let me = ''
    try {
      if (auth) me = await this.who(auth)
    } catch {
      /* an expired session counts as no account */
    }
    if (!me && !/^(0|false|no)$/i.test(String(this.env.AI_REQUIRE_ACCOUNT ?? '').trim()))
      return { ok: false, status: 403, error: 'Sign in to use the AI features.' }
    const raw = String(this.env.AI_DAILY_LIMIT ?? '').trim(),
      max = raw === '' || !(+raw >= 0) ? 400 : +raw
    if (!max || (me && this.modName(me))) return { ok: true }
    const who = me || 'ip:' + ip,
      day = new Date().toISOString().slice(0, 10)
    const n = this.one('SELECT n FROM ai_quota WHERE who = ? AND day = ?', who, day)?.n || 0
    if (n >= max)
      return {
        ok: false,
        status: 429,
        error: `upstream 429: today's AI limit (${max} requests) is used up. It resets at 00:00 UTC.`,
      }
    this.run('DELETE FROM ai_quota WHERE day != ?', day)
    this.run('INSERT INTO ai_quota VALUES(?, ?, 1) ON CONFLICT(who, day) DO UPDATE SET n = n + 1', who, day)
    return { ok: true }
  }
  async route(path: string, b: any, auth: string): Promise<any> {
    if (path.startsWith('teams/')) return teams(this, path.slice(6), b, auth)
    if (path.startsWith('internal/team-')) return roomRoutes(this, path.slice(14), b) // from team rooms only: index.ts blocks /api/internal/ from outside
    if (path.startsWith('ex/')) return explain(this, path.slice(3), b, auth)
    switch (path) {
      case 'internal/ai-allow':
        return this.aiAllow(String(b.auth || ''), String(b.ip || ''))
      case 'internal/ai-use': {
        addUse(this, b)
        return { ok: true }
      } // reports from the proxy and team rooms; blocked from outside like the other internal route
      case 'mod/limits': {
        // AI key usage and Cloudflare free-plan usage
        await this.needMod(auth)
        if (b.set && typeof b.set === 'object') {
          const clean: Record<string, Record<string, number>> = {}
          for (const [m, v] of Object.entries(b.set as Record<string, any>).slice(0, 10)) {
            const o: Record<string, number> = {}
            for (const f of ['rpm', 'rpd', 'tpm']) if (+v?.[f] > 0) o[f] = Math.min(1e12, Math.round(+v[f]))
            if (Object.keys(o).length) clean[m.slice(0, 60)] = o
          }
          this.run("INSERT OR REPLACE INTO kv VALUES('ailimits', ?)", JSON.stringify(clean))
        }
        let limits = {}
        try {
          limits = JSON.parse(this.one("SELECT v FROM kv WHERE k = 'ailimits'")?.v || '{}')
        } catch {
          /* none saved */
        }
        return { keys: aiUsage(this), limits, cf: await cfUsage(this) }
      }
      case 'stat': {
        // counters for Moderator tools > Calibration & measures; signed-out players only add to totals
        let who = ''
        try {
          who = await this.who(auth)
        } catch {
          /* signed out */
        }
        addStats(this, who, b)
        return { ok: true }
      }
      case 'mod/stats': {
        await this.needMod(auth)
        return measures(this)
      }
      case 'internal/guest-check': {
        const until = this.guestCheck(b.code)
        return until ? { ok: true, until } : { ok: false }
      } // only the Worker's own access check calls this; index.ts blocks it from the outside
      case 'report': {
        // a player reports a question; moderators read these in Moderator tools
        let by = 'guest'
        try {
          by = await this.who(auth)
        } catch {
          /* guests can report too */
        }
        const d = JSON.stringify(b.report ?? {}).slice(0, 6000)
        if (this.one('SELECT COUNT(*) AS n FROM reports').n >= 5000)
          this.run('DELETE FROM reports WHERE id IN (SELECT id FROM reports ORDER BY id LIMIT 500)')
        this.run('INSERT INTO reports(by, ts, data) VALUES(?,?,?)', by, Date.now(), d)
        if (/^AI\b/i.test(String((b.report as any)?.source || ''))) bump(this, 'ai_report', 1)
        {
          const rp: any = b.report || {}
          this.log(
            by,
            'reported',
            's' + this.one('SELECT MAX(id) AS m FROM reports').m,
            `${String(rp.sub || '')} · ${String(rp.note || 'no note').slice(0, 200)} · ${String(rp.question || '').slice(0, 120)}`
          )
        }
        // a question reported by a moderator account is hidden from every player until a moderator has fixed and re-approved it
        const qk = String((b.report as any)?.key || '').slice(0, 80)
        if (qk && by !== 'guest' && this.modName(by))
          this.run('INSERT OR REPLACE INTO hiddenq(qkey, by, ts) VALUES(?,?,?)', qk, by, Date.now())
        return { ok: true }
      }
      case 'reports/list': {
        await this.needMod(auth)
        return {
          reports: this.rows('SELECT id, by, ts, data FROM reports ORDER BY id DESC LIMIT 500').map((r: any) => ({
            id: r.id,
            by: r.by,
            ts: r.ts,
            ...JSON.parse(r.data || '{}'),
          })),
        }
      }
      case 'hidden/list':
        return { keys: this.rows('SELECT qkey FROM hiddenq LIMIT 5000').map((r: any) => r.qkey) }
      case 'hidden/approve': {
        await this.needMod(auth)
        this.run('DELETE FROM hiddenq WHERE qkey = ?', String(b.key || ''))
        return { ok: true }
      }
      case 'reports/uphold': {
        // only an upheld report takes a rating change back
        await this.needMod(auth)
        const r = this.one('SELECT by, data FROM reports WHERE id = ?', +b.id || 0)
        if (!r) throw new Fail(404, 'That report is gone.')
        const d: any = JSON.parse(r.data || '{}'),
          ids = (Array.isArray(d.hids) ? d.hids : []).map(String).slice(0, 4)
        if (r.by !== 'guest' && ids.length)
          this.run(
            'INSERT INTO upheld(name, sub, ids, ts) VALUES(?,?,?,?)',
            r.by,
            String(d.sub || ''),
            JSON.stringify(ids),
            Date.now()
          )
        this.run('DELETE FROM reports WHERE id = ?', +b.id || 0)
        return { ok: true }
      }
      case 'upheld/mine': {
        const me = await this.who(auth)
        return {
          list: this.rows('SELECT id, sub, ids FROM upheld WHERE name = ? LIMIT 100', me).map((r: any) => ({
            id: r.id,
            sub: r.sub,
            ids: JSON.parse(r.ids || '[]'),
          })),
        }
      }
      case 'upheld/ack': {
        const me = await this.who(auth)
        this.run('DELETE FROM upheld WHERE id = ? AND name = ?', +b.id || 0, me)
        return { ok: true }
      }
      case 'reports/delete': {
        await this.needMod(auth)
        this.run('DELETE FROM reports WHERE id = ?', +b.id || 0)
        return { ok: true }
      }
      case 'access/mine': {
        // which subjects a moderator turned on / off for this account
        const me = await this.who(auth),
          r = this.one('SELECT data FROM access WHERE name = ?', me)
        return r?.data ? JSON.parse(r.data) : { on: [], off: [] }
      }
      case 'mod/access/get': {
        await this.needMod(auth)
        const r = this.one('SELECT data FROM access WHERE name = ?', uname(b.user))
        return r?.data ? JSON.parse(r.data) : { on: [], off: [] }
      }
      case 'mod/access/list': {
        await this.needMod(auth)
        return {
          list: this.rows('SELECT name, data FROM access ORDER BY name').map((r: any) => ({
            name: r.name,
            ...JSON.parse(r.data || '{}'),
          })),
        }
      }
      case 'mod/access/set': {
        await this.needMod(auth)
        const n = uname(b.user)
        if (!this.one('SELECT name FROM users WHERE name = ?', n)) throw new Fail(404, 'No player with that username.')
        const OKS = ['math', 'physics', 'biology', 'chemistry', 'earth-space', 'energy'],
          clean = (a: any) => (Array.isArray(a) ? a : []).map(String).filter((s: string) => OKS.includes(s)),
          off = clean(b.off),
          on = clean(b.on).filter((s: string) => !off.includes(s))
        if (!on.length && !off.length) this.run('DELETE FROM access WHERE name = ?', n)
        else this.run('INSERT OR REPLACE INTO access(name, data) VALUES(?,?)', n, JSON.stringify({ on, off }))
        return { ok: true }
      }
      case 'mod/log/add': {
        const me = await this.needMod(auth)
        this.log(String(b.who || me).slice(0, 40), String(b.kind || 'note'), String(b.rid || ''), String(b.text || ''))
        return { ok: true }
      }
      case 'mod/log/list': {
        await this.needMod(auth)
        return { log: this.rows('SELECT id, ts, who, kind, rid, text FROM reportlog ORDER BY id DESC LIMIT 400') }
      }
      case 'mod/drive/get': {
        await this.needMod(auth)
        return { link: this.one("SELECT v FROM kv WHERE k = 'drive'")?.v || '' }
      }
      case 'mod/drive/set': {
        const me = await this.needMod(auth),
          l = String(b.link || '')
            .trim()
            .slice(0, 500)
        if (l) {
          let u: URL
          try {
            u = new URL(l)
          } catch {
            throw new Fail(400, 'That is not a link.')
          }
          if (!['drive.google.com', 'docs.google.com'].includes(u.hostname))
            throw new Fail(400, 'Only Google Drive links are accepted.')
          this.run("INSERT OR REPLACE INTO kv(k, v) VALUES('drive', ?)", l)
        } else this.run("DELETE FROM kv WHERE k = 'drive'")
        this.log(me, 'drive', '', l ? 'Source link set: ' + l : 'Source link removed')
        return { ok: true }
      }
      case 'mod/drive/test': {
        // is the Drive API key there, accepted by Google, and able to see the saved source folder?
        await this.needMod(auth)
        const KEY = String(this.env.DRIVE_API_KEY || '')
          .trim()
          .replace(/^["']|["']$/g, '')
        if (!KEY)
          return {
            ok: false,
            msg: 'No DRIVE_API_KEY is set on the server. Run: npx wrangler secret put DRIVE_API_KEY, then npx wrangler deploy.',
          }
        const link = String(this.one("SELECT v FROM kv WHERE k = 'drive'")?.v || ''),
          folder = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(link)?.[1] || '',
          rk = /[?&]resourcekey=([A-Za-z0-9_-]+)/.exec(link)?.[1] || ''
        const get = async (path: string) => {
          const r = await fetch('https://www.googleapis.com/drive/v3/' + path, {
            headers: {
              'x-goog-api-key': KEY,
              ...(rk && folder ? { 'X-Goog-Drive-Resource-Keys': `${folder}/${rk}` } : {}),
            },
          })
          const j: any = await r.json().catch(() => ({}))
          return { s: r.status, j, why: String(j?.error?.message || '').slice(0, 220) }
        }
        const hint = ' ••••' + KEY.slice(-4)
        try {
          // without a folder, ask for a file that does not exist: "not found" means Google accepted the key
          if (!folder) {
            const r = await get('files/0000000000000000000000000000')
            return r.s === 404
              ? { ok: true, msg: 'Key' + hint + ' works. No source folder is saved, so folder access was not checked.' }
              : { ok: false, msg: `Google rejected key${hint} (${r.s}): ${r.why || 'no reason given'}` }
          }
          const r = await get(
            `files?q=${encodeURIComponent(`'${folder}' in parents and trashed=false`)}&pageSize=10&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`
          )
          if (r.s !== 200)
            return {
              ok: false,
              msg: `Google rejected the request with key${hint} (${r.s}): ${r.why || 'no reason given'}`,
            }
          const n = (r.j.files || []).length
          return n
            ? { ok: true, msg: `Key${hint} works and can see the saved folder.` }
            : {
                ok: false,
                msg: `Key${hint} was accepted, but the saved folder shows no files. Share it as “Anyone with the link”, or check that it is not empty.`,
              }
        } catch (e: any) {
          return { ok: false, msg: 'Could not reach Google Drive: ' + String(e?.message || e).slice(0, 160) }
        }
      }
      case 'mod/recover': {
        // a moderator points at a source PDF, or a whole folder of them labelled by tournament / year / round; the AI finds the question and returns what it originally said
        await this.needMod(auth)
        const link = String(b.link || this.one("SELECT v FROM kv WHERE k = 'drive'")?.v || '')
          .trim()
          .slice(0, 500)
        if (!link) throw new Fail(400, 'No source folder is set. Paste a Google Drive link above the reports first.')
        let u: URL
        try {
          u = new URL(link)
        } catch {
          throw new Fail(400, 'That is not a link.')
        }
        if (!['drive.google.com', 'docs.google.com'].includes(u.hostname))
          throw new Fail(400, 'Only Google Drive or Google Docs links are accepted.')
        const folder = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(u.pathname)?.[1] || '',
          fid = /\/d\/([A-Za-z0-9_-]{20,})/.exec(u.pathname)?.[1] || u.searchParams.get('id') || ''
        const KEY = String(this.env.DRIVE_API_KEY || '')
            .trim()
            .replace(/^["']|["']$/g, ''),
          cur = JSON.stringify(b.question || {}).slice(0, 6000),
          note = String(b.note || '').slice(0, 400),
          meta = b.meta || {}
        const targets: { name: string; get: () => Promise<ArrayBuffer> }[] = []
        if (folder) {
          if (!KEY)
            throw new Fail(
              400,
              'Reading a folder needs a Google API key. Create one (Google Cloud → APIs → enable Google Drive API → Credentials → API key) and run: npx wrangler secret put DRIVE_API_KEY. The folder must be shared as “Anyone with the link”.'
            )
          let tree: Awaited<ReturnType<typeof this.driveTree>>
          try {
            tree = await this.driveTree(folder, KEY, u.searchParams.get('resourcekey') || '')
          } catch (e: any) {
            if (e instanceof Fail) throw e
            throw new Fail(502, 'Could not list the folder: ' + String(e?.message || e).slice(0, 160))
          }
          // still listing, or the listing used up much of this call's allowance: the browser asks again, then the file is picked and read
          if (!tree.done || tree.used > 12) return { result: null, more: true }
          const pick = await this.pickDriveFiles(tree.files, meta, cur)
          if (!pick.length)
            throw new Fail(404, 'No PDF in that folder looks like this question’s tournament, year and round.')
          for (const f of pick)
            targets.push({
              name: f.path,
              get: async () => {
                const rs = await fetch(
                  f.mime === 'application/pdf'
                    ? `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`
                    : `https://www.googleapis.com/drive/v3/files/${f.id}/export?mimeType=application%2Fpdf`,
                  { headers: { 'x-goog-api-key': KEY } }
                )
                if (!rs.ok) throw new Fail(400, 'Drive refused the download of ' + f.path + ' (' + rs.status + ').')
                return rs.arrayBuffer()
              },
            })
        } else {
          if (!/^[A-Za-z0-9_-]{20,}$/.test(fid)) throw new Fail(400, 'Could not find a file or folder id in that link.')
          const url =
            u.hostname === 'docs.google.com' && /\/document\//.test(u.pathname)
              ? `https://docs.google.com/document/d/${fid}/export?format=pdf`
              : `https://drive.usercontent.google.com/download?id=${fid}&export=download&confirm=t`
          targets.push({
            name: 'the linked file',
            get: async () => {
              const rs = await fetch(url, { redirect: 'follow' })
              if (!rs.ok)
                throw new Fail(
                  400,
                  'Google Drive refused the download (' +
                    rs.status +
                    '). The file must be shared as “Anyone with the link can view”.'
                )
              return rs.arrayBuffer()
            },
          })
        }
        let last: any = null
        for (const t of targets.slice(0, 3)) {
          // the best-matching file first; a second and third guess only if the question is not in it
          let buf: ArrayBuffer
          try {
            buf = await t.get()
          } catch (e: any) {
            if (e instanceof Fail) throw e
            throw new Fail(502, 'Could not download ' + t.name + ': ' + String(e?.message || e).slice(0, 160))
          }
          if (buf.byteLength > 14e6) {
            last = { found: false, why: t.name + ' is larger than 14 MB.' }
            continue
          }
          if (!new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(8, buf.byteLength))).startsWith('%PDF')) {
            last = { found: false, why: t.name + ' did not give a PDF.' }
            continue
          }
          const u8 = new Uint8Array(buf),
            b64: string[] = []
          for (let k = 0; k < u8.length; k += 0x7ff8) b64.push(btoa(String.fromCharCode(...u8.subarray(k, k + 0x7ff8)))) // 0x7ff8 is a multiple of 3, so the pieces join into valid base64
          const prompt = `A Science Bowl question in our bank was reported as broken or incomplete${note ? '. The reporter\'s exact reason, which tells you what to look for and must be addressed in "why": "' + note + '"' : ''}. The attached PDF is a possible original source (a question set${t.name !== 'the linked file' ? ', file ' + t.name : ''}). Find this question in the PDF and give back exactly what it originally said.\nBank copy (may be cut off, garbled or missing details):\n${cur}\n\nRules: copy the original wording, numbers, units and choices faithfully; use LaTeX in $...$ for math. Do NOT guess: if you cannot find the question in the PDF, or the PDF itself does not contain the missing detail (for example a figure that cannot be read), say so.\nReturn ONLY JSON: {"found":true|false,"page":number|null,"tu":"toss-up text","choices":{"W":"","X":"","Y":"","Z":""}|null,"ans":"answer (a letter if multiple choice)","bn":"bonus text or null","bc":{...}|null,"ba":"bonus answer or null","why":"one sentence about what was missing or changed"}.`
          let text = ''
          try {
            text = await gemini(this.env, prompt, {
              json: true,
              temp: 0.1,
              effort: 'medium',
              maxTokens: 4096,
              parts: [{ inline_data: { mime_type: 'application/pdf', data: b64.join('') } }],
            })
          } catch (e: any) {
            throw new Fail(502, 'The AI could not read ' + t.name + ' (' + String(e?.message || 'error') + ').')
          }
          let j: any
          try {
            j = JSON.parse(text.replace(/^```(?:json)?|```$/g, '').trim())
          } catch {
            last = { found: false, why: 'The AI did not return a usable answer for ' + t.name + '.' }
            continue
          }
          j.file = t.name
          if (j.found) return { result: j }
          last = j
        }
        return { result: last || { found: false, why: 'Nothing to read.' } }
      }
      case 'mod/reset': {
        await this.needMod(auth)
        const n = uname(b.user),
          sub = String(b.sub || '').slice(0, 30),
          u = this.one('SELECT profile FROM users WHERE name = ?', n)
        if (!u) throw new Fail(404, 'No player with that username.')
        if (!/^[a-z-]+$/.test(sub)) throw new Fail(400, 'Pick a subject.')
        const p = u.profile ? JSON.parse(u.profile) : {}
        this.resetSub(p, sub)
        p.mr = { ...(p.mr || {}), [sub]: Date.now() }
        this.run('UPDATE users SET profile = ? WHERE name = ?', JSON.stringify(p), n)
        return { ok: true }
      }
      case 'guest/create': {
        const me = await this.needMod(auth),
          code = String(b.code ?? '').trim(),
          k = code.toLowerCase(),
          hours = Number(b.hours),
          label = String(b.label ?? '')
            .trim()
            .slice(0, 60)
        if (!/^[\x21-\x7e]{8,40}$/.test(code))
          throw new Fail(400, 'The guest code must be 8–40 characters: letters, numbers or symbols, no spaces.')
        if (!Number.isFinite(hours) || Math.round(hours * 60) < 1 || hours > MAX_GUEST_HOURS)
          throw new Fail(400, `The time must be between 1 minute and ${MAX_GUEST_HOURS} hours.`)
        const master = String(this.env.ACCESS_CODE || '')
          .trim()
          .toLowerCase()
        if (master && k === master) throw new Fail(400, 'That is the main access code. Pick a different guest code.')
        if (this.one('SELECT 1 x FROM guestcodes WHERE k = ?', k))
          throw new Fail(
            409,
            'That guest code already exists. Remove the old one from the list first, or pick another.'
          )
        if (this.one('SELECT COUNT(*) c FROM guestcodes').c >= MAX_GUEST_CODES)
          throw new Fail(429, 'Too many guest codes. Remove old ones first.')
        const at = Date.now(),
          h = Math.round(hours * 60) / 60,
          started = b.startNow === true // started now: first = created, so the clock is already running
        this.run(
          'INSERT INTO guestcodes(k, code, hours, label, by, created, first, exp) VALUES(?,?,?,?,?,?,?,?)',
          k,
          code,
          h,
          label,
          me,
          at,
          started ? at : 0,
          started ? at + Math.round(h * HOUR) : 0
        )
        return { ok: true, started }
      }
      case 'guest/list': {
        await this.needMod(auth)
        const now = Date.now()
        return {
          now,
          codes: this.rows(
            'SELECT id, code, hours, label, by, created, first, exp, off FROM guestcodes ORDER BY id DESC'
          ).map((g: any) => ({
            id: g.id,
            code: g.code,
            hours: g.hours,
            label: g.label,
            by: g.by,
            created: g.created,
            first: g.first,
            exp: g.exp,
            status: this.guestStatus(g, now),
          })),
        }
      }
      case 'guest/extend': {
        await this.needMod(auth)
        const g = this.one('SELECT id, hours, first, exp, off, created FROM guestcodes WHERE id = ?', +b.id || 0),
          add = Math.round(Number(b.minutes)) * 60000,
          now = Date.now()
        if (!g) throw new Fail(404, 'That guest code no longer exists.')
        if (g.off) throw new Fail(409, 'A revoked code can’t be extended. Make a new one.')
        if (!(add >= 60000)) throw new Fail(400, 'Add at least 1 min.')
        const left = g.first ? Math.max(0, g.exp - now) : Math.round(g.hours * HOUR),
          total = left + add
        if (total > MAX_GUEST_HOURS * HOUR + 60000)
          throw new Fail(400, `A code can have at most ${MAX_GUEST_HOURS} hrs left.`)
        if (!g.first)
          this.run('UPDATE guestcodes SET hours = ?, created = ? WHERE id = ?', total / HOUR, now, g.id) // not used yet: a longer pass, and a fresh 30 days to use it
        else {
          const exp = now + total
          this.run('UPDATE guestcodes SET exp = ?, hours = ? WHERE id = ?', exp, g.hours + add / HOUR, g.id)
        } // running or ended: the time is added to what is left
        return { ok: true }
      }
      case 'guest/revoke': {
        await this.needMod(auth)
        this.run('UPDATE guestcodes SET off = 1 WHERE id = ?', +b.id || 0)
        return { ok: true }
      } // takes effect on the very next request
      case 'guest/delete': {
        await this.needMod(auth)
        this.run('DELETE FROM guestcodes WHERE id = ?', +b.id || 0)
        return { ok: true }
      }
      case 'register': {
        const n = uname(b.username),
          pw = String(b.password ?? '')
        if (!validName(n)) throw new Fail(400, 'Username must be 3–20 letters, numbers or underscores.')
        if (pw.length < 8 || pw.length > 128) throw new Fail(400, 'Password must be 8–128 characters.')
        if (this.one('SELECT 1 x FROM users WHERE name = ?', n)) throw new Fail(409, 'That username is taken.')
        if (this.one('SELECT COUNT(*) c FROM users').c >= MAX_USERS) throw new Fail(503, 'This site is full.')
        const salt = rand(16)
        this.run(
          'INSERT INTO users(name, salt, hash, created, seen) VALUES(?,?,?,?,?)',
          n,
          salt,
          await pbkdf2(pw, salt),
          Date.now(),
          Date.now()
        )
        return { token: await this.session(n), username: n, mod: this.modName(n) }
      }
      case 'login': {
        const n = uname(b.username),
          pw = String(b.password ?? '').slice(0, 128),
          u = this.one('SELECT * FROM users WHERE name = ?', n)
        if (u && u.off) throw new Fail(403, 'This account has been deactivated by a moderator.')
        if (u && u.lock > Date.now())
          throw new Fail(
            429,
            `Too many wrong passwords. Try again in ${Math.ceil((u.lock - Date.now()) / 1000)} seconds.`
          )
        const salt = u?.salt || '00'.repeat(16),
          h = await pbkdf2(pw, salt) // always hash, so timing doesn't reveal which usernames exist
        if (!u || !same(h, u.hash)) {
          if (u) {
            const f = u.fails + 1
            this.run(
              'UPDATE users SET fails = ?, lock = ? WHERE name = ?',
              f,
              f >= 5 ? Date.now() + Math.min(900000, 30000 * 2 ** (f - 5)) : 0,
              n
            )
          }
          throw new Fail(401, 'Wrong username or password.')
        }
        this.run('UPDATE users SET fails = 0, lock = 0, seen = ? WHERE name = ?', Date.now(), n)
        return { token: await this.session(n), username: n, mod: this.modName(n) }
      }
      case 'recovery/new': {
        // a one-time code that resets a forgotten password; only its hash is kept, so it is shown once
        const me = await this.who(auth),
          u = this.one('SELECT salt, hash, fails, lock FROM users WHERE name = ?', me)
        if (u.lock > Date.now())
          throw new Fail(
            429,
            `Too many wrong passwords. Try again in ${Math.ceil((u.lock - Date.now()) / 1000)} seconds.`
          )
        if (!same(await pbkdf2(String(b.password ?? '').slice(0, 128), u.salt), u.hash)) {
          const f = u.fails + 1
          this.run(
            'UPDATE users SET fails = ?, lock = ? WHERE name = ?',
            f,
            f >= 5 ? Date.now() + Math.min(900000, 30000 * 2 ** (f - 5)) : 0,
            me
          )
          throw new Fail(403, 'That is not your current password.')
        }
        const A = 'abcdefghjkmnpqrstuvwxyz23456789',
          code = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => A[x % A.length]).join('')
        this.run('UPDATE users SET rec = ?, fails = 0, lock = 0 WHERE name = ?', await sha(code), me)
        return { code: code.match(/.{4}/g)!.join('-') }
      }
      case 'recover': {
        // signed out: username + recovery code + a new password
        const n = uname(b.username),
          next = String(b.next ?? ''),
          code = String(b.code ?? '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 32)
        if (next.length < 8 || next.length > 128) throw new Fail(400, 'The new password must be 8–128 characters.')
        const u = this.one('SELECT rec, off, fails, lock FROM users WHERE name = ?', n)
        if (u?.off) throw new Fail(403, 'This account has been deactivated by a moderator.')
        if (u && u.lock > Date.now())
          throw new Fail(429, `Too many wrong tries. Try again in ${Math.ceil((u.lock - Date.now()) / 1000)} seconds.`)
        const h = await sha(code)
        if (!u?.rec || !same(h, u.rec)) {
          if (u) {
            const f = u.fails + 1
            this.run(
              'UPDATE users SET fails = ?, lock = ? WHERE name = ?',
              f,
              f >= 5 ? Date.now() + Math.min(900000, 30000 * 2 ** (f - 5)) : 0,
              n
            )
          }
          throw new Fail(401, 'Wrong username or recovery code.')
        }
        const salt = rand(16)
        this.run(
          'UPDATE users SET salt = ?, hash = ?, rec = NULL, fails = 0, lock = 0 WHERE name = ?',
          salt,
          await pbkdf2(next, salt),
          n
        ) // the code works once
        this.run('DELETE FROM sessions WHERE name = ?', n)
        for (const x of this.socks()) if (x.a.me === n) this.drop(x.ws, 4001)
        return { token: await this.session(n), username: n, mod: this.modName(n) }
      }
      case 'password': {
        // change your own password; every other session is signed out
        const me = await this.who(auth),
          next = String(b.next ?? ''),
          u = this.one('SELECT salt, hash, fails, lock FROM users WHERE name = ?', me)
        if (next.length < 8 || next.length > 128) throw new Fail(400, 'The new password must be 8–128 characters.')
        if (u.lock > Date.now())
          throw new Fail(
            429,
            `Too many wrong passwords. Try again in ${Math.ceil((u.lock - Date.now()) / 1000)} seconds.`
          )
        if (!same(await pbkdf2(String(b.old ?? '').slice(0, 128), u.salt), u.hash)) {
          const f = u.fails + 1
          this.run(
            'UPDATE users SET fails = ?, lock = ? WHERE name = ?',
            f,
            f >= 5 ? Date.now() + Math.min(900000, 30000 * 2 ** (f - 5)) : 0,
            me
          )
          throw new Fail(403, 'That is not your current password.')
        }
        const salt = rand(16)
        this.run(
          'UPDATE users SET salt = ?, hash = ?, fails = 0, lock = 0 WHERE name = ?',
          salt,
          await pbkdf2(next, salt),
          me
        )
        this.run('DELETE FROM sessions WHERE name = ?', me)
        return { token: await this.session(me) }
      }
      case 'mod/account/password': {
        // the way back in for someone who forgot: a one-off password the moderator passes on
        const me = await this.needMod(auth),
          n = uname(b.user),
          o = this.owners()
        if (!this.one('SELECT 1 x FROM users WHERE name = ?', n)) throw new Fail(404, 'No player with that username.')
        if (n === me) throw new Fail(400, 'Change your own password in Settings.')
        if (this.modName(n) && !o.includes(me))
          throw new Fail(403, 'Only a moderator named in the server settings can reset another moderator’s password.')
        const A = 'abcdefghjkmnpqrstuvwxyz23456789',
          pw = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => A[x % A.length]).join('')
        const salt = rand(16)
        this.run(
          'UPDATE users SET salt = ?, hash = ?, rec = NULL, fails = 0, lock = 0 WHERE name = ?',
          salt,
          await pbkdf2(pw, salt),
          n
        )
        this.run('DELETE FROM sessions WHERE name = ?', n)
        for (const x of this.socks()) if (x.a.me === n) this.drop(x.ws, 4001)
        return { password: pw }
      }
      case 'logout': {
        const t = auth.replace(/^Bearer\s+/i, '').trim()
        if (t) this.run('DELETE FROM sessions WHERE th = ?', await sha(t))
        return { ok: true }
      }
      case 'me': {
        const me = await this.who(auth)
        return { username: me, mod: this.modName(me) }
      }
      case 'mods':
        return { mods: this.modList() } // public: who gets the golden badge
      case 'mod/list': {
        await this.needMod(auth)
        const o = this.owners()
        return { mods: this.modList().map(name => ({ name, owner: o.includes(name) })) }
      }
      case 'mod/accounts': {
        // every account on the server (moderators only): who is active, who is deactivated
        await this.needMod(auth)
        const now = Date.now(),
          o = this.owners()
        return {
          accounts: this.rows(
            'SELECT name, created, seen, mod, off, profile FROM users ORDER BY seen DESC LIMIT 5000'
          ).map((r: any) => {
            let rated = 0,
              avg: number | null = null
            try {
              const p = r.profile ? JSON.parse(r.profile) : null
              if (p?.r) {
                const ks = Object.keys(p.n || {}).filter(k => p.n[k] > 0)
                rated = ks.length
                if (ks.length)
                  avg = +(
                    ks.reduce((a: number, k: number | string) => a + (+p.r[k as any] || 5), 0) / ks.length
                  ).toFixed(2)
              }
            } catch {
              /* unreadable profile */
            }
            return {
              name: r.name,
              created: r.created,
              seen: r.seen,
              online: now - r.seen < 120000,
              mod: this.modName(r.name),
              owner: o.includes(r.name),
              off: !!r.off,
              rated,
              avg,
              sessions: this.one('SELECT COUNT(*) c FROM sessions WHERE name = ? AND exp > ?', r.name, now).c,
            }
          }),
          now,
        }
      }
      case 'mod/account/off': {
        // deactivate (or reactivate) an account: it is signed out everywhere and can't sign in until reactivated
        const me = await this.needMod(auth),
          n = uname(b.user),
          on = !!b.off
        if (!this.one('SELECT 1 x FROM users WHERE name = ?', n)) throw new Fail(404, 'No player with that username.')
        if (on && n === me) throw new Fail(400, 'You can’t deactivate your own account.')
        if (on && this.owners().includes(n))
          throw new Fail(403, 'That moderator is set in the server settings and can’t be deactivated.')
        this.run('UPDATE users SET off = ? WHERE name = ?', on ? 1 : 0, n)
        if (on) {
          this.run('DELETE FROM sessions WHERE name = ?', n)
          for (const x of this.socks()) if (x.a.me === n) this.drop(x.ws, 4001)
        }
        return { ok: true }
      }
      case 'mod/account/delete': {
        // permanently removes an account and everything attached to it
        const me = await this.needMod(auth),
          n = uname(b.user)
        if (!this.one('SELECT 1 x FROM users WHERE name = ?', n)) throw new Fail(404, 'No player with that username.')
        if (n === me) throw new Fail(400, 'You can’t delete your own account here.')
        if (this.owners().includes(n))
          throw new Fail(403, 'That moderator is set in the server settings and can’t be deleted.')
        for (const q of [
          'DELETE FROM sessions WHERE name = ?',
          'DELETE FROM friends WHERE a = ? OR b = ?',
          'DELETE FROM access WHERE name = ?',
          'DELETE FROM invites WHERE frm = ? OR too = ?',
          'DELETE FROM users WHERE name = ?',
        ])
          this.run(q, ...(q.includes(' OR ') ? [n, n] : [n]))
        teamForget(this, n)
        for (const x of this.socks()) if (x.a.me === n) this.drop(x.ws, 4001)
        return { ok: true }
      }
      case 'mod/grant': {
        const me = await this.needMod(auth),
          n = uname(b.user),
          on = !!b.on
        if (!this.one('SELECT 1 x FROM users WHERE name = ?', n)) throw new Fail(404, 'No player with that username.')
        if (!on && this.owners().includes(n))
          throw new Fail(403, 'That moderator is set in the server settings and can’t be removed here.')
        if (!on && n === me && this.modList().length <= 1) throw new Fail(400, 'You are the only moderator.')
        this.run('UPDATE users SET mod = ? WHERE name = ?', on ? 1 : 0, n)
        return { ok: true }
      }
      case 'profile/get': {
        const me = await this.who(auth),
          p = this.one('SELECT profile FROM users WHERE name = ?', me).profile
        return { profile: p ? JSON.parse(p) : null }
      }
      case 'profile/put': {
        const me = await this.who(auth),
          s = JSON.stringify(b.profile ?? null)
        if (!b.profile || typeof b.profile !== 'object' || Array.isArray(b.profile)) throw new Fail(400, 'Bad profile.')
        if (s.length > MAX_PROFILE) throw new Fail(413, 'Profile too large.')
        // a moderator reset made while this player was away (or online with an old copy) must not be overwritten by their stale profile
        const old = this.one('SELECT profile FROM users WHERE name = ?', me).profile,
          op = old ? JSON.parse(old) : null
        let prof = b.profile,
          changed = false
        if (op?.mr)
          for (const [sub, ts] of Object.entries(op.mr as Record<string, number>))
            if (!((prof.mr || {})[sub] >= ts)) {
              this.resetSub(prof, sub)
              prof.mr = { ...(prof.mr || {}), [sub]: ts }
              changed = true
            }
        try {
          const wk = weekId(Date.now())
          if (!this.one('SELECT 1 AS x FROM snap WHERE name = ? AND wk = ?', me, wk)) {
            this.run('DELETE FROM snap WHERE name = ? AND wk < ?', me, wk - 2)
            this.run(
              'INSERT OR IGNORE INTO snap(name, wk, data) VALUES(?,?,?)',
              me,
              wk,
              JSON.stringify(brief(op || prof))
            )
          }
        } catch {
          /* the weekly baseline is a nicety */
        }
        const merged = keepHistory(op, prof)
        this.run('UPDATE users SET profile = ? WHERE name = ?', changed || merged ? JSON.stringify(prof) : s, me)
        return changed ? { ok: true, profile: prof } : { ok: true }
      }
      case 'friends':
        return this.social(await this.who(auth))
      case 'friends/request': {
        const me = await this.who(auth),
          to = uname(b.to)
        if (to === me) throw new Fail(400, 'That’s you!')
        if (!this.one('SELECT 1 x FROM users WHERE name = ?', to)) throw new Fail(404, 'No player with that username.')
        const ex = this.one('SELECT * FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', me, to, to, me)
        if (ex?.status === 'accepted') throw new Fail(409, 'You’re already friends.')
        if (ex && ex.a === me) throw new Fail(409, 'Request already sent.')
        if (ex) {
          this.run('UPDATE friends SET status = ? WHERE a = ? AND b = ?', 'accepted', to, me)
          return { ok: true, accepted: true }
        } // they had already asked you
        if (this.one('SELECT COUNT(*) c FROM friends WHERE a = ? AND status = ?', me, 'pending').c >= MAX_PENDING)
          throw new Fail(429, 'Too many pending requests.')
        this.run('INSERT INTO friends VALUES(?,?,?)', me, to, 'pending')
        return { ok: true }
      }
      case 'friends/accept': {
        const me = await this.who(auth),
          from = uname(b.from)
        if (
          this.one('SELECT COUNT(*) c FROM friends WHERE status = ? AND (a = ? OR b = ?)', 'accepted', me, me).c >=
          MAX_FRIENDS
        )
          throw new Fail(429, 'Friend list is full.')
        this.run('UPDATE friends SET status = ? WHERE a = ? AND b = ? AND status = ?', 'accepted', from, me, 'pending')
        return { ok: true }
      }
      case 'friends/decline': {
        const me = await this.who(auth),
          from = uname(b.from)
        this.run('DELETE FROM friends WHERE a = ? AND b = ? AND status = ?', from, me, 'pending')
        return { ok: true }
      }
      case 'friends/remove': {
        const me = await this.who(auth),
          o = uname(b.user)
        this.run('DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', me, o, o, me)
        for (const x of this.socks())
          if (x.a.role === 'watch' && ((x.a.me === me && x.a.them === o) || (x.a.me === o && x.a.them === me)))
            this.drop(x.ws, 4003)
        return { ok: true }
      }
      case 'invite': {
        const me = await this.who(auth),
          to = uname(b.to),
          room = String(b.room ?? '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 8)
        if (!room) throw new Fail(400, 'Bad room code.')
        if (
          !this.one(
            'SELECT 1 x FROM friends WHERE status = ? AND ((a = ? AND b = ?) OR (a = ? AND b = ?))',
            'accepted',
            me,
            to,
            to,
            me
          )
        )
          throw new Fail(403, 'You can only invite friends.')
        this.run('DELETE FROM invites WHERE frm = ? AND too = ?', me, to)
        this.run(
          'INSERT INTO invites(frm, too, room, ts, kind) VALUES(?,?,?,?,?)',
          me,
          to,
          room,
          Date.now(),
          b.kind === 'duel' ? 'duel' : ''
        )
        return { ok: true }
      }
      case 'invite/accept': {
        const me = await this.who(auth),
          v = this.one(
            "SELECT room FROM invites WHERE id = ? AND too = ? AND kind = 'duel' AND ts > ?",
            +b.id || 0,
            me,
            Date.now() - 600000
          )
        if (!v) throw new Fail(404, 'That 1v1 request has expired or was cancelled.')
        this.run('UPDATE invites SET ok = 1 WHERE id = ?', +b.id)
        return { room: v.room }
      }
      case 'invite/dismiss': {
        const me = await this.who(auth)
        this.run('DELETE FROM invites WHERE id = ? AND (too = ? OR frm = ?)', +b.id || 0, me, me)
        return { ok: true }
      }
    }
    throw new Fail(404, 'Not found')
  }
  social(me: string) {
    const now = Date.now()
    this.run('DELETE FROM invites WHERE ts < ?', now - 600000)
    const wk = weekId(now)
    const info = (n: string) => {
      const u = this.one('SELECT seen, profile FROM users WHERE name = ?', n)
      let p: any = {}
      try {
        p = JSON.parse(u?.profile || '{}') || {}
      } catch {
        /* none */
      }
      const b = brief(p)
      let base: any = null
      try {
        const x = this.one('SELECT data FROM snap WHERE name = ? AND wk = ?', n, wk)
        base = x ? JSON.parse(x.data) : null
      } catch {
        /* none */
      }
      const dr: Record<string, number> = {}
      if (base)
        for (const k of Object.keys(b.r))
          if (b.d[k] && base.r?.[k] != null && base.d?.[k]) dr[k] = +(b.r[k] - base.r[k]).toFixed(3)
      return {
        name: n,
        online: !!u && (now - u.seen < ONLINE || !!this.playing(n)),
        seen: u?.seen || 0,
        r: Object.fromEntries(
          Object.keys(b.r)
            .filter(k => b.d[k])
            .map(k => [k, b.r[k]])
        ),
        c: b.c,
        ov: b.ov,
        st: b.st,
        doing: n === me ? null : this.doing(n),
        wk: base
          ? {
              dov: b.ov != null && base.ov != null ? +(b.ov - base.ov).toFixed(3) : null,
              dr,
              tu: Math.max(0, b.st.tu - base.st.tu),
              ok: Math.max(0, b.st.ok - base.st.ok),
            }
          : null,
      }
    }
    const all = this.rows('SELECT * FROM friends WHERE a = ? OR b = ?', me, me)
    return {
      me,
      self: info(me),
      friends: all
        .filter(x => x.status === 'accepted')
        .map(x => info(x.a === me ? x.b : x.a))
        .sort((p, q) => +q.online - +p.online || p.name.localeCompare(q.name)),
      incoming: all.filter(x => x.status === 'pending' && x.b === me).map(x => x.a),
      outgoing: all.filter(x => x.status === 'pending' && x.a === me).map(x => x.b),
      invites: this.rows('SELECT id, frm, room, kind FROM invites WHERE too = ? AND ok = 0 ORDER BY ts DESC', me),
      teamInvites: teamOf(this, me) ? [] : invitesFor(this, me),
      duels: this.rows("SELECT id, too, room, ok FROM invites WHERE frm = ? AND kind = 'duel'", me),
    }
  }
}
