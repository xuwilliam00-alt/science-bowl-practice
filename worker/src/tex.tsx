import katex from 'katex'
import 'katex/contrib/mhchem'
import 'katex/dist/katex.min.css'
import { mathParts, normalizeTex } from './texnorm'
/** Shorthand commands models like to use that plain KaTeX doesn't know. */
const MACROS = {
  '\\degree': '^{\\circ}',
  '\\textdegree': '^{\\circ}',
  '\\ang': '#1^{\\circ}',
  '\\SI': '#1\\,\\mathrm{#2}',
  '\\si': '\\mathrm{#1}',
  '\\unit': '#1\\,\\mathrm{#2}',
  '\\num': '#1',
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\dd': '\\mathrm{d}',
  '\\abs': '\\left|#1\\right|',
  '\\qty': '\\left(#1\\right)',
}
const esc = (s: string) =>
  s.replace(/[&<>]/g, c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }) as Record<string, string>)[c])
/** Small, safe repairs for LaTeX that is nearly right: unbalanced braces, a trailing backslash, doubled sub/superscripts. */
export function repairTex(src: string): string {
  let t = src
    .replace(/\\+\s*$/, '')
    .replace(/\\\\(?=[A-Za-z]{2,})/g, '\\')
    .trim()
  let open = 0,
    out = ''
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (c === '\\') {
      out += c + (t[i + 1] || '')
      i++
      continue
    }
    if (c === '{') open++
    if (c === '}') {
      if (open === 0) continue
      open--
    }
    out += c
  }
  return out + '}'.repeat(open)
}
/** Turns text containing $...$ (inline) and $$...$$ (display) LaTeX, including \ce{...} chemistry, into HTML. Everything outside the dollar signs is escaped plain text. */
export function texHtml(s: string): string {
  return mathParts(normalizeTex(String(s ?? '')))
    .map((p, i) => {
      if (i % 2 === 1) {
        const disp = p.startsWith('$$') && p.length > 4,
          src = disp ? p.slice(2, -2) : p.slice(1, -1)
        if (src.trim()) {
          const go = (x: string) =>
            katex.renderToString(x, { throwOnError: true, strict: 'ignore', displayMode: disp, macros: { ...MACROS } })
          for (const x of [src, repairTex(src)]) {
            try {
              return go(x)
            } catch {
              /* try the repaired form, then give up */
            }
          }
          return '<span class="texraw">' + esc(p) + '</span>' // only genuinely malformed LaTeX is ever shown as typed
        }
        return esc(p)
      }
      return esc(p.replace(/\\\$/g, '$')).replace(/\*\*(.*?)\*\*/gs, '<strong>$1</strong>')
    })
    .join('')
}
/** For AI explanations: any maths the model left as plain text (x^2, sqrt(…), H2SO4) is wrapped in LaTeX so it renders readably. */
export function autoTex(s: string): string {
  s = String(s ?? '')
  // Convert common fully spoken math constructions only when their delimiters are unambiguous.
  s = s.replace(
    /integral from ([\w.+-]+) to ([\w.+-]+) of (.+?),?\s*dx/gi,
    (_m, a, b, c) => `$\\int_{${a}}^{${b}} ${c}\\,dx$`
  )
  s = s
    .replace(/\bthe square root of ([\w]+)\b/gi, (_m, a) => `$\\sqrt{${a}}$`)
    .replace(/\b([a-z]) squared\b/gi, (_m, a) => `$${a}^{2}$`)
    .replace(/\b([a-z]) cubed\b/gi, (_m, a) => `$${a}^{3}$`)
  return mathParts(normalizeTex(String(s ?? '')))
    .map((p, i) =>
      i % 2
        ? p
        : p
            .replace(
              /\b([A-Za-z]\w*)\^(\{[^}]+\}|[-+]?\d+(?:\.\d+)?|[A-Za-z])/g,
              (_m, a, b) => `$${a}^${b.startsWith('{') ? b : '{' + b + '}'}$`
            )
            .replace(/\bsqrt\(([^()]+)\)/g, (_m, a) => `$\\sqrt{${a}}$`)
            .replace(/\b(?=[A-Za-z]*\d)((?:[A-Z][a-z]?\d*){2,})\b/g, m => `$\\ce{${m}}$`)
    )
    .join('')
}
export function Tex({ s, className, auto }: { s: string; className?: string; auto?: boolean }) {
  const v = String(s ?? '')
  return <span className={className} dangerouslySetInnerHTML={{ __html: texHtml(auto ? autoTex(v) : v) }} />
}
