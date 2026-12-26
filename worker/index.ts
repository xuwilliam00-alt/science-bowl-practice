// Cloudflare Worker: holds the Gemini key so it never reaches the browser.
// Browser -> POST {prompt, json} + x-access-code header -> this Worker -> Gemini.
export interface Env { GEMINI_API_KEY?: string; GEMINI_API_KEY_2?: string; GEMINI_API_KEY_3?: string; GEMINI_MODEL?: string; GEMINI_MODEL_2?: string; GEMINI_MODEL_3?: string; GROQ_API_KEY?: string; GROQ_API_KEY_2?: string; GROQ_MODEL?: string; AI_PROVIDER?: string; ACCESS_CODE: string; ALLOWED_ORIGINS: string; ROOM: any; ACCOUNTS: any }
export { Room } from './room'
export { Accounts } from './accounts'
import { geminiX, aiStatus } from './gemini'
const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0 }

/** Is this the main access code, or a moderator-made guest code that is still open? `until` is when a guest code stops working. */
/** Best-effort cap on AI requests per network address per minute (generous, because a whole school can share one). Counted in this Worker instance only. */
const hits = new Map<string, { n: number; until: number }>()
function tooMany(ip: string, max = 150) {
  const now = Date.now(), h = hits.get(ip)
  if (!h || now > h.until) { if (hits.size > 2000) hits.clear(); hits.set(ip, { n: 1, until: now + 60000 }); return false }
  return ++h.n > max
}
async function checkAccess(env: Env, code: string): Promise<{ ok: boolean; until?: number }> {
  if (env.ACCESS_CODE && same(code, env.ACCESS_CODE)) return { ok: true }
  if (!code || code.length > 64) return { ok: false }
  try {
    const r = await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main')).fetch(new Request('https://accounts.internal/api/internal/guest-check', { method: 'POST', body: JSON.stringify({ code }) }))
    const j: any = await r.json()
    return j?.ok && typeof j.until === 'number' ? { ok: true, until: j.until } : { ok: false }
  } catch { return { ok: false } }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname.startsWith('/room/')) { // live team rooms (WebSocket -> Durable Object)
      const o = req.headers.get('origin') || '', okO = (env.ALLOWED_ORIGINS || '').split(',').map((s: string) => s.trim()).includes(o)
      if (!okO) return new Response('origin not allowed', { status: 403 })
      const acc = await checkAccess(env, url.searchParams.get('c') || '')
      if (!acc.ok) return new Response('bad access code', { status: 401 })
      const code = url.pathname.slice(6).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'MAIN'
      const h = new Headers(req.headers); h.delete('x-guest-until'); if (acc.until) h.set('x-guest-until', String(acc.until)) // lets the room hang up on a guest when their time runs out
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(new Request(req, { headers: h }))
    }
    if (url.pathname === '/live-ws') { // spectating and presence (WebSocket -> accounts Durable Object)
      const o = req.headers.get('origin') || ''
      if (!(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).includes(o)) return new Response('origin not allowed', { status: 403 })
      const acc = await checkAccess(env, url.searchParams.get('c') || '')
      if (!acc.ok) return new Response('bad access code', { status: 401 })
      const h = new Headers(req.headers); h.delete('x-guest-until'); if (acc.until) h.set('x-guest-until', String(acc.until))
      return env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main')).fetch(new Request(req, { headers: h }))
    }
    const origin = req.headers.get('origin') || '', allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
    const ok = allowed.includes(origin)
    const cors: Record<string, string> = { 'access-control-allow-origin': ok ? origin : allowed[0] || '', 'access-control-allow-headers': 'content-type,x-access-code,authorization', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-max-age': '86400', vary: 'origin' }
    const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'content-type': 'application/json' } })
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (!ok) return out({ error: 'origin not allowed' }, 403)
    if (req.method !== 'POST') return out({ error: 'POST only' }, 405)
    const acc = await checkAccess(env, req.headers.get('x-access-code') || '')
    if (!acc.ok) return out({ error: 'bad access code' }, 401)
    if (url.pathname === '/api/verify-code') return out(acc.until ? { ok: true, until: acc.until } : { ok: true })
    if (url.pathname.startsWith('/api/internal/')) return out({ error: 'Not found' }, 404)
    if (url.pathname.startsWith('/api/')) { // accounts, friends, profile sync (Durable Object)
      const r = await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main')).fetch(req)
      return new Response(r.body, { status: r.status, headers: { ...cors, 'content-type': 'application/json' } })
    }
    if (url.pathname === '/ai-status') { let b: any = {}; try { b = await req.json() } catch { /* no body */ } return out(await aiStatus(env, !!b?.live)) }
    let body: any; try { body = await req.json() } catch { return out({ error: 'bad json' }, 400) }
    const prompt = String(body?.prompt || '')
    if (!prompt || prompt.length > 40000) return out({ error: 'prompt missing or too long' }, 400)
    if (tooMany(req.headers.get('cf-connecting-ip') || 'local')) return out({ error: 'Too many AI requests. Wait a minute and try again.' }, 429)
    try {
      const r = await geminiX(env, prompt, { json: !!body.json, temp: typeof body.temp === 'number' ? Math.min(1.2, Math.max(0, body.temp)) : undefined, effort: body.effort === 'medium' ? 'medium' : 'low' })
      return out({ text: r.text, provider: r.provider, model: r.model, slot: r.slot })
    } catch (e: any) { const m = /upstream (\d+)/.exec(String(e?.message)); return out({ error: String(e?.message || 'upstream error') }, m && m[1] === '429' ? 429 : 502) }
  },
}
