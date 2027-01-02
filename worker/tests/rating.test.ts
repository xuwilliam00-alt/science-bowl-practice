// The server's copy of the rating fit must give the same numbers as the practice one. Run: npx tsx tests/rating.test.ts
import { build } from 'esbuild'
import { answer, newHist } from '../worker/rating'

let fails = 0
const check = (name: string, ok: unknown) => {
  if (!ok) {
    fails++
    console.log('FAIL', name)
  }
}
async function main() {
  // the server's rating fit is the practice one
  const out = await build({
    stdin: { contents: "export { upd } from './src/engine'", resolveDir: '.', loader: 'ts' },
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'neutral',
    define: { 'import.meta.env': '{}' },
    jsx: 'automatic',
    plugins: [
      {
        name: 'no-react',
        setup(b) {
          b.onResolve({ filter: /^react/ }, a => ({ path: a.path, namespace: 'none' }))
          b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'module.exports = {}' }))
        },
      },
    ],
  })
  const g = globalThis as any
  g.addEventListener ||= () => {}
  const { upd } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
  const P: any = { r: { math: 5 }, n: { math: 0 }, t: {}, st: {} },
    h = newHist()
  let same = true,
    seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 320; i++) {
    const d = +(rnd() * 10).toFixed(1),
      ok = rnd() < 0.55,
      s = ok ? 0.55 + 0.45 * rnd() : 0,
      w = rnd() < 0.2 ? 0.4 : 1,
      mc = rnd() < 0.3
    upd(P, 'math', d, s, 0, { w, mc })
    const r = answer(h, 'x' + i, d, s, { w, mc })
    if (Math.abs(r - P.r.math) > 1e-9) {
      same = false
      console.log('differs at', i, r, P.r.math)
      break
    }
  }
  check('server rating equals practice rating', same)
  console.log(fails ? fails + ' failed' : 'rating: all passed')
  process.exit(fails ? 1 : 0)
}
main()
