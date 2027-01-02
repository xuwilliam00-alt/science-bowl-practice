import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cleanBank } from './src/bankfix'

/** Lists every .json file in public/ (any subfolder) in banks-manifest.json, so the site can load them all as question banks.
 *  A browser cannot list a folder by itself, so this runs when the site is built (and in `npm run dev`). */
function jsonManifest(): Plugin {
  const list = () => {
    const dir = path.resolve('public'); if (!fs.existsSync(dir)) return []
    const out: string[] = []
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.json$/i.test(e.name) && e.name !== 'banks-manifest.json') out.push(path.relative(dir, p).split(path.sep).join('/')) } }
    walk(dir); return out.sort()
  }
  return {
    name: 'json-manifest',
    buildStart() { this.emitFile({ type: 'asset', fileName: 'banks-manifest.json', source: JSON.stringify({ files: list() }) }) },
    configureServer(server) { server.middlewares.use('/banks-manifest.json', (_req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ files: list() })) }) },
  }
}
/** After a build: removes exact repeats from the published question files (your files in public/ are not touched), writes them compactly,
 *  and records a version for each so browsers can keep them until they change. */
function optimizeBanks(): Plugin {
  let out = 'dist'
  return {
    name: 'optimize-banks', apply: 'build',
    configResolved(c) { out = path.resolve(c.root, c.build.outDir) },
    closeBundle() {
      const man = path.join(out, 'banks-manifest.json'); if (!fs.existsSync(man)) return
      const files: string[] = JSON.parse(fs.readFileSync(man, 'utf8')).files || [], v: Record<string, string> = {}
      for (const f of files) {
        const p = path.join(out, f); let text = fs.readFileSync(p, 'utf8')
        try {
          const j = JSON.parse(text), list: any[] | undefined = Array.isArray(j) ? j : j.qs || j.questions
          if (list) {
            const r = cleanBank(list)
            if (Array.isArray(j)) text = JSON.stringify(r.qs); else { j[j.qs ? 'qs' : 'questions'] = r.qs; text = JSON.stringify(j) }
            fs.writeFileSync(p, text)
            console.log(`${f}: ${list.length} records, ${r.repeats} repeats and ${r.unreadable} unreadable removed, ${r.qs.length} published`)
          }
        } catch (e: any) { this.warn(`${f} left as it is: ${e.message}`) }
        v[f] = crypto.createHash('sha256').update(text).digest('hex').slice(0, 12)
      }
      fs.writeFileSync(man, JSON.stringify({ files, v }))
    },
  }
}
// base './' lets the build work under any GitHub Pages repo path.
export default defineConfig({ base: './', plugins: [react(), jsonManifest(), optimizeBanks()] })
