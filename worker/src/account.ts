import { useSyncExternalStore } from 'react'
import { API, accessCode, getCode, loseCode, lsGet, lsSet, setAccess, setMod } from './platform'
import type { Profile } from './types'
export interface FriendWeek {
  dov: number | null
  dr: Record<string, number>
  tu: number
  ok: number
}
export interface LiveState {
  kind: 'place' | 'bot' | 'prac' | 'room'
  label: string
  code?: string
  snap?: unknown
}
/** Where the live (spectating) connection goes, and the session it signs in with. */
export const liveAuth = () =>
  API && tok ? { url: `${API.replace(/^http/, 'ws')}/live-ws?c=${encodeURIComponent(getCode() || '')}`, tok } : null
export interface Friend {
  doing?: { kind: string; label: string; code: string } | null
  name: string
  online: boolean
  seen?: number
  r: Record<string, number>
  c?: Record<string, number>
  ov?: number | null
  st?: { tu: number; ok: number; neg: number }
  wk?: FriendWeek | null
}
export interface Social {
  me: string
  self?: Friend
  friends: Friend[]
  incoming: string[]
  outgoing: string[]
  invites: { id: number; frm: string; room: string; kind?: string }[]
  teamInvites?: { squad: number; name: string; captain: string }[]
  duels?: { id: number; too: string; room: string; ok: number }[]
}
/** Sign-in state. The session token lives in this browser (or just this tab if the browser blocks storage). */
let tok = lsGet('bl-token') || '',
  user = lsGet('bl-user') || ''
const L = new Set<() => void>(),
  ping = () => L.forEach(f => f())
export const accGet = () => user
export const useUser = () =>
  useSyncExternalStore(f => {
    L.add(f)
    return () => {
      L.delete(f)
    }
  }, accGet)
/** Whether the server says this account is a moderator (only a display hint; the server re-checks every moderator action) and who has the gold badge. */
let amMod = false,
  mods = new Set<string>()
export const isModAccount = () => amMod
const setMe = (m: boolean) => {
  if (amMod !== m) {
    amMod = m
    ping()
  }
}
const setSession = (t: string, u: string) => {
  tok = t
  user = u
  if (!t) {
    amMod = false
    setMod(false)
  }
  lsSet('bl-token', t)
  lsSet('bl-user', u)
  ping()
}
export const useModAccount = () =>
  useSyncExternalStore(
    f => {
      L.add(f)
      return () => {
        L.delete(f)
      }
    },
    () => amMod
  )
export const modNames = () => mods
export const useMods = () =>
  useSyncExternalStore(
    f => {
      L.add(f)
      return () => {
        L.delete(f)
      }
    },
    () => mods
  )
/** Fetches the list of moderator usernames (public) so their names can show the gold badge. */
export async function loadMods() {
  if (!API) return
  try {
    const j = await call<{ mods: string[] }>('mods', {}, false)
    mods = new Set(j.mods || [])
    ping()
  } catch {
    /* badges are optional */
  }
}
export const available = true

const enc = new TextEncoder()
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
async function localHash(pw: string, salt: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits'])
  return hex(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' },
      k,
      256
    )
  )
}
interface LocalUser {
  salt: string
  hash: string
  profile: Profile | null
}
const getLocalUsers = (): Record<string, LocalUser> => {
  try {
    return JSON.parse(lsGet('bl-local-users') || '{}')
  } catch {
    return {}
  }
}
const saveLocalUsers = (u: Record<string, LocalUser>) => lsSet('bl-local-users', JSON.stringify(u))

async function call<T = any>(path: string, body: unknown = {}, auth = true): Promise<T> {
  if (!API) throw new Error('Accounts need the Cloudflare server (see README).')
  const code = await accessCode()
  const r = await fetch(`${API}/api/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-access-code': code,
      ...(auth && tok ? { authorization: 'Bearer ' + tok } : {}),
    },
    body: JSON.stringify(body),
  })
  const j: any = await r.json().catch(() => ({}))
  if (r.status === 401 && j.error === 'bad access code') {
    loseCode()
    throw new Error('Wrong site password.')
  }
  if (r.status === 401 && auth && tok) {
    setSession('', '')
    throw new Error('Your session expired. Please sign in again.')
  }
  if (!r.ok) throw new Error(j.error || 'Server error ' + r.status)
  return j
}
export async function signIn(mode: 'login' | 'register', username: string, password: string) {
  if (API) {
    const j = await call(mode, { username, password }, false)
    setSession(j.token, j.username)
    setMe(!!j.mod)
    void loadMods()
    return j.username as string
  }
  const u = username.trim().toLowerCase()
  if (!/^[a-z0-9_]{3,20}$/.test(u)) throw new Error('Username must be 3–20 letters, numbers, or underscores.')
  if (password.length < 4) throw new Error('Password must be at least 4 characters.')
  const users = getLocalUsers()
  if (mode === 'register') {
    if (users[u]) throw new Error('That username is already taken.')
    const salt = crypto.randomUUID()
    const hash = await localHash(password, salt)
    users[u] = { salt, hash, profile: null }
    saveLocalUsers(users)
    setSession('local-' + crypto.randomUUID(), u)
    return u
  } else {
    const rec = users[u]
    if (!rec) throw new Error('Invalid username or password.')
    const hash = await localHash(password, rec.salt)
    if (hash !== rec.hash) throw new Error('Invalid username or password.')
    setSession('local-' + crypto.randomUUID(), u)
    return u
  }
}
/** A one-time code (shown once) that resets a forgotten password without a moderator. */
export const newRecoveryCode = async (password: string) =>
  (await call<{ code: string }>('recovery/new', { password })).code
export async function recover(username: string, code: string, next: string) {
  const j = await call('recover', { username, code, next }, false)
  setSession(j.token, j.username)
  setMe(!!j.mod)
  void loadMods()
}
export async function signOut() {
  if (API) {
    try {
      if (tok) await call('logout')
    } catch {
      /* already gone */
    }
  }
  setSession('', '')
  setAccess(null)
  setMod(false)
}
/** On page load: drop the saved session if the server no longer accepts it. */
export async function verify() {
  if (!tok) return false
  if (!API) return !!user && !!getLocalUsers()[user]
  try {
    const j = await call('me')
    setMe(!!j.mod)
    void loadMods()
    return true
  } catch (e: any) {
    return /expired/.test(e.message) ? false : !!tok
  }
}
export const getProfile = async (): Promise<Profile | null> => {
  if (!API) return getLocalUsers()[user]?.profile || null
  return (await call('profile/get')).profile
}
export const putProfile = async (p: Profile) => {
  if (!API) {
    if (!user) return
    const users = getLocalUsers()
    if (users[user]) {
      users[user].profile = p
      saveLocalUsers(users)
    }
    return
  }
  return call('profile/put', { profile: p })
}
/** The server sometimes sends a corrected profile back (a moderator reset a subject). The app adopts it. */
let onServerProfile: ((p: Profile) => void) | null = null
export const setServerProfileHandler = (f: ((p: Profile) => void) | null) => {
  onServerProfile = f
}
// ---- reports and moderator actions (server side, so moderators see every player's reports) ----
/** Explanations shared by everyone. Reading needs no account; saving and flagging do. */
export const exApi = {
  get: async (stem: string, ans: string): Promise<string> => {
    if (!API) return ''
    try {
      return (await call<{ text: string }>('ex/get', { stem, ans })).text || ''
    } catch {
      return ''
    }
  },
  put: (stem: string, ans: string, text: string) => {
    if (API && tok && text?.trim()) void call('ex/put', { stem, ans, text }).catch(() => {})
  },
  flag: (stem: string, ans: string) => call<{ hidden: boolean }>('ex/flag', { stem, ans }),
  mod: (op = 'list', k = '') =>
    call<{
      flagged: { k: string; stem: string; ans: string; text: string; by: string; flags: string[]; hidden: boolean }[]
      total: number
    }>('ex/mod', { op, k }),
  signedIn: () => !!(API && tok),
}
export const statApi = <T = any>(body: unknown) => call<T>('stat', body)
export const modStatsApi = <T = any>() => call<T>('mod/stats')
export const limitsApi = <T = any>(body: unknown = {}) => call<T>('mod/limits', body)
export const teamApi = <T = any>(path: string, body: unknown = {}) => call<T>('teams/' + path, body)
/** The signed-in session, sent to a team room so it knows which account is in which seat. */
export const sessionToken = () => tok
/** An AI match waiting to be set up in a room the captain is about to open. */
export interface ScrimAsk {
  id: number
  four: string[]
  test?: boolean
}
const scrims = new Map<string, ScrimAsk>()
export const askScrim = (room: string, s: ScrimAsk) => {
  scrims.set(room, s)
}
export const takeScrim = (room: string) => {
  const s = scrims.get(room)
  scrims.delete(room)
  return s
}
export const sendReport = async (report: Record<string, unknown>) => {
  if (!API) throw new Error('no server')
  await call('report', { report })
}
export const listReports = async (): Promise<any[]> => (await call('reports/list', {})).reports || []
export const deleteReport = (id: number) => call('reports/delete', { id })
export const upholdReport = (id: number) => call('reports/uphold', { id })
export const myUpheld = async (): Promise<{ id: number; sub: string; ids: string[] }[]> =>
  (await call('upheld/mine', {})).list || []
export const ackUpheld = (id: number) => call('upheld/ack', { id })
/** Asks the server which subjects moderators turned on/off for the signed-in account and applies them. */
export async function refreshAccess() {
  if (!API || !tok) return
  try {
    setAccess(await call('access/mine'))
  } catch {
    /* keep what we had */
  }
}
export const getAccessFor = (user: string): Promise<{ on: string[]; off: string[] }> => call('mod/access/get', { user })
export const setAccessFor = (user: string, on: string[], off: string[]) => call('mod/access/set', { user, on, off })
export const listAccess = async (): Promise<{ name: string; on: string[]; off: string[] }[]> =>
  (await call('mod/access/list', {})).list || []
export const resetPlayer = (user: string, sub: string) => call('mod/reset', { user, sub })
// ---- saving the profile in the background ----
let timer: any,
  latest: Profile | null = null
let sending = false
const flush = () => {
  clearTimeout(timer)
  if (sending || !latest || !user) return // one save at a time, so an older copy can't arrive after a newer one
  const p = latest
  latest = null
  sending = true
  Promise.resolve(putProfile(p))
    .then((j: any) => {
      sending = false
      if (j?.profile && onServerProfile) onServerProfile(j.profile as Profile)
      flush()
    })
    .catch(() => {
      sending = false
      latest ||= p
      clearTimeout(timer)
      timer = setTimeout(flush, 8000)
    }) // failed: try again, don't wait for the next rating change
}
/** Sends any unsaved rating change straight away (online games call this after each question, so friends see it). */
export const saveNow = () => flush()
/** Called after every profile change; waits a few seconds so one game doesn't send dozens of saves. */
export const scheduleSave = (p: Profile) => {
  if (!user) return
  if (!API) {
    putProfile(p)
    return
  }
  latest = p
  clearTimeout(timer)
  timer = setTimeout(flush, 4000)
}
addEventListener('pagehide', () => {
  if (latest && user && API) {
    try {
      fetch(`${API}/api/profile/put`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'content-type': 'application/json',
          'x-access-code': getCode() || '',
          authorization: 'Bearer ' + tok,
        },
        body: JSON.stringify({ profile: latest }),
      })
    } catch {
      /* best effort */
    }
  }
})
// ---- friends ----
export const social = async (): Promise<Social> => {
  if (!API) return { me: user, friends: [], incoming: [], outgoing: [], invites: [] }
  return call<Social>('friends')
}
export const friendAction = (a: 'request' | 'accept' | 'decline' | 'remove', who: string) =>
  call('friends/' + a, a === 'request' ? { to: who } : a === 'remove' ? { user: who } : { from: who })
export const invite = (to: string, room: string, kind?: 'duel') => call('invite', { to, room, kind })
export const acceptDuel = async (id: number): Promise<string> => (await call('invite/accept', { id })).room
export const dismissInvite = (id: number) => call('invite/dismiss', { id })
export const listMods = async (): Promise<{ name: string; owner: boolean }[]> => (await call('mod/list')).mods || []
export const grantMod = async (user: string, on: boolean) => {
  await call('mod/grant', { user, on })
  await loadMods()
}

export interface AcctRow {
  name: string
  created: number
  seen: number
  online: boolean
  mod: boolean
  owner: boolean
  off: boolean
  rated: number
  avg: number | null
  sessions: number
}
/** Moderators: every account on the server. */
export const listAccounts = async (): Promise<AcctRow[]> => (await call('mod/accounts')).accounts || []
export const setAccountOff = (user: string, off: boolean) => call('mod/account/off', { user, off })
export const resetPassword = async (user: string): Promise<string> =>
  (await call('mod/account/password', { user })).password
export async function changePassword(old: string, next: string) {
  const j = await call<{ token: string }>('password', { old, next })
  setSession(j.token, user)
}
export const deleteAccount = (user: string) => call('mod/account/delete', { user })

// ---- guest codes (moderators): a code a person can type at the access screen for a limited number of hours ----
export interface GuestCode {
  id: number
  code: string
  hours: number
  label: string
  by: string
  created: number
  first: number
  exp: number
  status: 'unused' | 'active' | 'expired' | 'revoked'
}
export const listGuestCodes = async (): Promise<{ codes: GuestCode[]; now: number }> => {
  const j = await call('guest/list')
  return { codes: j.codes || [], now: j.now || Date.now() }
}
export const createGuestCode = (
  code: string,
  hours: number,
  label: string,
  startNow = false
): Promise<{ ok: boolean; started?: boolean }> => call('guest/create', { code, hours, label, startNow })
export const extendGuestCode = (id: number, minutes: number) => call('guest/extend', { id, minutes })
export const revokeGuestCode = (id: number) => call('guest/revoke', { id })
export const deleteGuestCode = (id: number) => call('guest/delete', { id })

export const listHidden = async (): Promise<string[]> => (await call('hidden/list', {})).keys || []
export const approveQuestion = (key: string) => call('hidden/approve', { key })
/** Moderators: the AI reads a Google Drive PDF (shared as "anyone with the link") and returns what the question originally said. */
export const recoverFromDrive = async (link: string, question: unknown, note: string, meta?: unknown): Promise<any> => {
  // an empty link means the saved source folder
  for (let i = 0; i < 60; i++) {
    const r = await call('mod/recover', { link, question, note, meta })
    if (!r.more) return r.result
  } // a big folder is listed over several requests
  throw new Error('That folder is too large to search. Link a smaller folder, such as one tournament or year.')
}
export const testDrive = async (): Promise<{ ok: boolean; msg: string }> => call('mod/drive/test', {})
export const getDriveLink = async (): Promise<string> => (await call('mod/drive/get', {})).link || ''
export const setDriveLink = async (link: string): Promise<void> => {
  await call('mod/drive/set', { link })
}
export interface RepLog {
  id: number
  ts: number
  who: string
  kind: string
  rid: string
  text: string
}
export const listRepLog = async (): Promise<RepLog[]> => (await call('mod/log/list', {})).log || []
/** Adds a line to the shared report log (best effort). */
export const addRepLog = (kind: string, rid: string, text: string) => {
  call('mod/log/add', { kind, rid, text }).catch(() => {})
}
