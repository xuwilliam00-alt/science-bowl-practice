// One place that talks to the AI models: Google Gemini (gemini-3.5-flash-lite) and/or Groq's gpt-oss-120b. Used by the proxy and by the online rooms.
// Every call is reported to the usage meter (worker/usage.ts).
// Secrets: GEMINI_API_KEY and/or GROQ_API_KEY. AI_PROVIDER = 'auto' (default: Gemini first, Groq if Gemini fails), 'gemini' or 'groq'.
export interface GemEnv {
  GEMINI_API_KEY?: string
  GEMINI_API_KEY_2?: string
  GEMINI_API_KEY_3?: string
  GEMINI_API_KEY_4?: string
  GEMINI_API_KEY_5?: string
  GEMINI_API_KEY_6?: string
  GROQ_API_KEY_3?: string
  GROQ_API_KEY_4?: string
  GEMINI_MODEL?: string
  GEMINI_MODEL_2?: string
  GEMINI_MODEL_3?: string
  GROQ_API_KEY?: string
  GROQ_API_KEY_2?: string
  GROQ_MODEL?: string
  AI_PROVIDER?: string
  ACCOUNTS?: any
  METER?: (u: AiUse) => void
}
/** Gemini models a key may use (set per key with GEMINI_MODEL, GEMINI_MODEL_2, GEMINI_MODEL_3). */
export const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
export const GROQ_MODEL = 'openai/gpt-oss-120b'
export const GEMINI_MODEL = 'gemini-3.5-flash-lite'
import type { AiUse } from './usage'
/** What one call told us about usage and limits. */
type Seen = { status: number; tokens?: number; headers?: Record<string, string>; quota?: string; msg?: string }
const HDRS = [
  'x-ratelimit-limit-requests',
  'x-ratelimit-remaining-requests',
  'x-ratelimit-reset-requests',
  'x-ratelimit-limit-tokens',
  'x-ratelimit-remaining-tokens',
  'x-ratelimit-reset-tokens',
  'retry-after',
]
const pickHeaders = (r: Response) =>
  Object.fromEntries(HDRS.map(h => [h, r.headers?.get(h)]).filter(x => x[1])) as Record<string, string>
/** Sends a call's figures to the meter. Metering must never break or noticeably slow a request. */
async function meter(
  env: GemEnv,
  c: { provider: 'gemini' | 'groq'; slot: number; model: string; key: string },
  seen: Seen
) {
  const u: AiUse = { provider: c.provider, slot: c.slot, model: c.model, hint: '••••' + c.key.slice(-4), ...seen }
  try {
    if (env.METER) env.METER(u)
    else if (env.ACCOUNTS)
      await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main')).fetch('https://do/api/internal/ai-use', {
        method: 'POST',
        body: JSON.stringify(u),
      })
  } catch {
    /* the meter is a nicety */
  }
}
export interface GemOpts {
  json?: boolean
  temp?: number
  maxTokens?: number
  effort?: 'low' | 'medium'
  signal?: AbortSignal
  system?: string
  parts?: any[] /* extra parts after the prompt, e.g. {inline_data:{mime_type,data}} for a PDF */
}
async function viaGemini(key: string, model: string, prompt: string, o: GemOpts, seen: Seen): Promise<string> {
  const body: any = {
    contents: [{ role: 'user', parts: [{ text: prompt }, ...(o.parts || [])] }],
    generationConfig: {
      temperature: o.temp ?? (o.json ? 0.3 : 0.6),
      maxOutputTokens: o.maxTokens ?? 8192,
      thinkingConfig: { thinkingLevel: o.effort === 'medium' ? 'medium' : 'low' },
      ...(o.json ? { responseMimeType: 'application/json' } : {}),
    },
  }
  const sys = o.system ?? (o.json ? 'Reply with valid JSON only: no prose and no markdown fences.' : '')
  if (sys) body.systemInstruction = { parts: [{ text: sys }] }
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      signal: o.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
    }
  )
  seen.status = r.status
  seen.headers = pickHeaders(r)
  if (!r.ok) {
    let why = ''
    try {
      const e: any = await r.json()
      why = String(e?.error?.message || '').slice(0, 200) + (e?.error?.status ? ' [' + e.error.status + ']' : '')
      seen.quota = ((e?.error?.details || []) as any[])
        .flatMap(d => d?.violations || [])
        .map(v => `${v.quotaId || v.quotaMetric || 'quota'}${v.quotaValue ? ' = ' + v.quotaValue : ''}`)
        .join('; ')
        .slice(0, 300)
    } catch {
      /* no body */
    }
    seen.msg = why
    throw new Error('upstream ' + r.status + (why ? ': Gemini: ' + why : ': Gemini'))
  } // Google's own reason, so a bad key / disabled API / quota is visible
  const j: any = await r.json()
  seen.tokens = Number(j.usageMetadata?.totalTokenCount) || 0
  return ((j.candidates?.[0]?.content?.parts || []) as any[])
    .filter(p => !p.thought && typeof p.text === 'string')
    .map(p => p.text)
    .join('')
}

const clean = (k?: string) =>
  String(k || '')
    .trim()
    .replace(/^["']|["']$/g, '')
/** Groq (OpenAI-compatible) running openai/gpt-oss-120b. Text only, so it cannot read PDFs. */
async function viaGroq(key: string, model: string, prompt: string, o: GemOpts, seen: Seen): Promise<string> {
  let sys = o.system ?? (o.json ? 'Reply with valid JSON only: no prose and no markdown fences.' : '')
  if (o.json && !/json/i.test(sys + prompt)) sys += ' Reply with valid JSON only.'
  const body: any = {
    model,
    messages: [...(sys ? [{ role: 'system', content: sys }] : []), { role: 'user', content: prompt }],
    temperature: o.temp ?? (o.json ? 0.3 : 0.6),
    max_completion_tokens: Math.min(16000, (o.maxTokens ?? 8192) + 1500), // gpt-oss "thinks" first, and that counts toward the limit
    reasoning_effort: o.effort === 'medium' ? 'medium' : 'low',
    ...(o.json ? { response_format: { type: 'json_object' } } : {}),
  }
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    signal: o.signal,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify(body),
  })
  seen.status = r.status
  seen.headers = pickHeaders(r)
  if (!r.ok) {
    let why = ''
    try {
      const e: any = await r.json()
      why = String(e?.error?.message || '').slice(0, 200)
    } catch {
      /* no body */
    }
    seen.msg = why
    throw new Error('upstream ' + r.status + (why ? ': Groq: ' + why : ': Groq'))
  }
  const j: any = await r.json()
  seen.tokens = Number(j.usage?.total_tokens) || 0
  return String(j.choices?.[0]?.message?.content || '')
}

export interface AiReply {
  text: string
  provider: 'gemini' | 'groq'
  model: string
  slot: number
}
interface Cand {
  provider: 'gemini' | 'groq'
  key: string
  model: string
  slot: number
}
const ck = (c: Cand) => c.provider + c.slot + c.model
const cool = new Map<string, number>() // key slots that were rate-limited recently (per Worker instance)
let rr = 0
const rot = <T>(a: T[], n: number) => (a.length ? a.map((_, i) => a[(i + n) % a.length]) : a)
/** Up to six Gemini and four Groq secrets: GEMINI_API_KEY, _2 … _6 and GROQ_API_KEY, _2 … _4. */
const slots = (env: GemEnv, name: 'GEMINI_API_KEY' | 'GROQ_API_KEY', n: number) =>
  Array.from({ length: n }, (_, i) => ({
    key: clean((env as any)[i ? `${name}_${i + 1}` : name]),
    slot: i + 1,
  })).filter(c => c.key)
const geminiKeys = (env: GemEnv) => slots(env, 'GEMINI_API_KEY', 6)
const groqCands = (env: GemEnv): Cand[] =>
  slots(env, 'GROQ_API_KEY', 4).map(c => ({
    provider: 'groq' as const,
    key: c.key,
    model: clean(env.GROQ_MODEL) || GROQ_MODEL,
    slot: c.slot,
  }))
export const hasAiKey = (env: GemEnv) => geminiKeys(env).length + groqCands(env).length > 0
/** Every configured key, in the order to try: Gemini keys (rotating, so the load is shared; a rate-limited key rests for a minute), then Groq keys. */
function candidates(env: GemEnv, pdf: boolean): Cand[] {
  const pref = String(env.AI_PROVIDER || 'auto').toLowerCase()
  // every Gemini key can use every model in GEMINI_MODELS; the order is model-major (all keys on 3.5, then all keys on 3.1)
  const keys = geminiKeys(env)
  const gm = (m: string) => keys.map(k => ({ provider: 'gemini' as const, key: k.key, model: m, slot: k.slot }))
  const q = groqCands(env).filter(() => !pdf)
  const n = rr++,
    now = Date.now(),
    rest = (a: Cand[]) => {
      const r = rot(a, n),
        ok = r.filter(c => (cool.get(ck(c)) || 0) <= now)
      return ok.length ? [...ok, ...r.filter(c => !ok.includes(c))] : r
    }
  const g = GEMINI_MODELS.flatMap(m => gm(m)),
    G = GEMINI_MODELS.flatMap(m => rest(gm(m))),
    Q = rest(q)
  return pref === 'groq' ? Q : pref === 'gemini' ? G : g.length ? [...G, ...Q] : [...Q, ...G]
}
/** Returns the reply and which provider / model / key slot produced it. Throws Error('upstream <status>: <reason>') when every key fails. */
export async function geminiX(env: GemEnv, prompt: string, o: GemOpts = {}): Promise<AiReply> {
  const pdf = !!o.parts?.length,
    list = candidates(env, pdf)
  if (!list.length)
    throw new Error(
      'upstream 401: ' +
        (pdf && !geminiKeys(env).length
          ? 'reading PDFs needs a Gemini key (GEMINI_API_KEY)'
          : 'no AI key is set. Set GEMINI_API_KEY (also _2, _3) and/or GROQ_API_KEY (also _2)')
    )
  const errs: string[] = []
  let last = 502
  for (const c of list) {
    const name = (c.provider === 'gemini' ? 'Gemini' : 'Groq') + ' key ' + c.slot + ' (' + c.model + ')'
    const seen: Seen = { status: 0 }
    try {
      const t =
        c.provider === 'gemini'
          ? await viaGemini(c.key, c.model, prompt, o, seen)
          : await viaGroq(c.key, c.model, prompt, o, seen)
      if (t.trim()) return { text: t, provider: c.provider, model: c.model, slot: c.slot }
      errs.push(name + ': empty reply')
    } catch (e: any) {
      if (o.signal?.aborted) throw e
      const m = String(e?.message || e),
        s = /upstream (\d+)/.exec(m)
      if (s) last = +s[1]
      if (s && s[1] === '429') cool.set(ck(c), Date.now() + 60_000)
      errs.push(name + ': ' + m.replace(/^upstream \d+:? ?/, ''))
    } finally {
      if (seen.status) await meter(env, c, seen)
    }
  }
  throw new Error('upstream ' + last + ': ' + errs.join(' | '))
}
/** Same as geminiX but returns only the text. */
export async function gemini(env: GemEnv, prompt: string, o: GemOpts = {}): Promise<string> {
  return (await geminiX(env, prompt, o)).text
}

export interface SlotStatus {
  provider: 'gemini' | 'groq'
  slot: number
  hint: string
  model: string
  coolMs: number
  state?: 'ok' | 'bad' | 'limited'
  msg?: string
  ms?: number
}
/** The keys this Worker has, in the order they are tried (Gemini first unless AI_PROVIDER says otherwise). Keys are masked. With live=true each one gets a tiny test request. */
export async function aiStatus(env: GemEnv, live: boolean): Promise<{ order: string; slots: SlotStatus[] }> {
  const pref = String(env.AI_PROVIDER || 'auto').toLowerCase()
  const keys = geminiKeys(env)
  const gs: Cand[] = GEMINI_MODELS.flatMap(m =>
    keys.map(k => ({ provider: 'gemini' as const, key: k.key, model: m, slot: k.slot }))
  )
  const qs = groqCands(env)
  const list = pref === 'groq' ? qs : pref === 'gemini' ? gs : [...gs, ...qs]
  const now = Date.now()
  const slots: SlotStatus[] = await Promise.all(
    list.map(async c => {
      const o: SlotStatus = {
        provider: c.provider,
        slot: c.slot,
        hint: '••••' + c.key.slice(-4),
        model: c.model,
        coolMs: Math.max(0, (cool.get(ck(c)) || 0) - now),
      }
      if (o.coolMs) {
        o.state = 'limited'
        o.msg = 'Rate-limited; resting'
      }
      if (!live) return o
      const t0 = Date.now()
      const seen: Seen = { status: 0 }
      try {
        const t =
          c.provider === 'gemini'
            ? await viaGemini(c.key, c.model, 'Reply with the single word: ok', { maxTokens: 40 }, seen)
            : await viaGroq(c.key, c.model, 'Reply with the single word: ok', { maxTokens: 40 }, seen)
        o.ms = Date.now() - t0
        if (t.trim()) {
          o.state = 'ok'
          o.msg = 'Working'
          cool.delete(ck(c))
          o.coolMs = 0
        } else {
          o.state = 'bad'
          o.msg = 'Empty reply'
        }
      } catch (e: any) {
        const m = String(e?.message || e),
          st = /upstream (\d+)/.exec(m)
        o.ms = Date.now() - t0
        o.state = st && st[1] === '429' ? 'limited' : 'bad'
        o.msg = m.replace(/^upstream \d+:? ?/, '').slice(0, 220)
        if (st && st[1] === '429') cool.set(ck(c), Date.now() + 60_000)
      } finally {
        await meter(env, c, seen)
      }
      return o
    })
  )
  return { order: pref, slots }
}
