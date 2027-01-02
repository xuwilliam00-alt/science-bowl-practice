// Usage meter on the real Accounts code. Run: npx tsx tests/usage.test.ts
import { DatabaseSync } from 'node:sqlite'
import { Accounts } from '../worker/accounts'
import { geminiX } from '../worker/gemini'

let fails = 0
const check = (name: string, ok: unknown, got?: unknown) => {
  if (!ok) {
    fails++
    console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got))
  }
}
const db = new DatabaseSync(':memory:')
const sql = {
  databaseSize: 4096,
  exec(q: string, ...b: any[]) {
    const st = db.prepare(q)
    const rows = /^\s*select/i.test(q) ? st.all(...b) : (st.run(...b), [])
    return { toArray: () => rows }
  },
}
const env: any = { MOD_USERS: 'boss', GEMINI_API_KEY: 'abcd1234', GROQ_API_KEY: 'gsk_wxyz9876' }
const A = new Accounts({ storage: { sql }, getWebSockets: () => [] }, env)
// the proxy and rooms reach the meter through the Durable Object binding
env.ACCOUNTS = { idFromName: () => 1, get: () => ({ fetch: (u: string, o: any) => A.fetch(new Request(u, o)) }) }
let mode = 'ok'
;(globalThis as any).fetch = async (url: string) => {
  if (url.includes('generativelanguage'))
    return mode === 'ok'
      ? new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'hi' }] } }],
            usageMetadata: { totalTokenCount: 50 },
          })
        )
      : new Response(
          JSON.stringify({
            error: {
              message: 'quota',
              status: 'RESOURCE_EXHAUSTED',
              details: [
                { violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '500' }] },
              ],
            },
          }),
          { status: 429 }
        )
  if (url.includes('groq'))
    return new Response(JSON.stringify({ choices: [{ message: { content: 'yo' } }], usage: { total_tokens: 70 } }), {
      headers: { 'x-ratelimit-limit-requests': '1000', 'x-ratelimit-remaining-requests': '990' },
    })
  throw new Error('unexpected ' + url)
}
const call = (path: string, b: any = {}, tok = '') => A.route(path, b, tok ? 'Bearer ' + tok : '')
async function main() {
  const boss = (await call('register', { username: 'boss', password: 'password123' })).token,
    kid = (await call('register', { username: 'kid', password: 'password123' })).token
  check('reply', (await geminiX(env, 'x')).text === 'hi')
  mode = 'limit'
  check('falls back to Groq', (await geminiX(env, 'x')).provider === 'groq')
  let refused = false
  try {
    await call('mod/limits', {}, kid)
  } catch {
    refused = true
  }
  check('players cannot read usage', refused)
  const r = await call('mod/limits', { set: { 'gemini-3.5-flash-lite': { rpm: 15, rpd: '500', tpm: -1 } } }, boss)
  const g = r.keys.filter((k: any) => k.provider === 'gemini'),
    q = r.keys.find((k: any) => k.provider === 'groq')
  check(
    'gemini counted',
    g.reduce((a: number, k: any) => a + k.today.ok, 0) === 1 && g.every((k: any) => k.hint === '••••1234'),
    g
  )
  check(
    '429 quota kept',
    g.some((k: any) => /= 500/.test(k.quota || '')),
    g
  )
  check(
    'groq headers and tokens',
    q.headers['x-ratelimit-remaining-requests'] === '990' && q.today.tokens === 70 && q.minute.n === 1,
    q
  )
  check('no full key stored', !JSON.stringify(r).includes('abcd1234') && !JSON.stringify(r).includes('gsk_wxyz9876'))
  check(
    'limits saved and cleaned',
    r.limits['gemini-3.5-flash-lite'].rpd === 500 && !r.limits['gemini-3.5-flash-lite'].tpm,
    r.limits
  )
  check(
    'cloudflare unlinked',
    !r.cf.linked &&
      r.cf.rows.find((x: any) => x.id === 'storageBytes').used === 4096 &&
      r.cf.rows.find((x: any) => x.id === 'doRequests').used === null
  )
  console.log(fails ? fails + ' failed' : 'usage: all passed')
  process.exit(fails ? 1 : 0)
}
main()
