/** Cleans up the LaTeX that AI models actually write, so it all reaches KaTeX in the form it understands.
 *  - \( ... \) and \[ ... \] and \begin{equation} ... become $...$ / $$...$$
 *  - doubled backslashes (\\frac, from JSON-minded models) become single ones
 *  - LaTeX commands left outside any dollar signs (\frac{1}{2}, \sqrt{x}, \Delta T = ...) are wrapped in $...$
 *  - a stray or currency "$" no longer pairs up with the wrong "$" and swallows the text between them */

const ESC = '\uE000' // stands for an escaped dollar sign (\$)
const NAMES =
  'frac|dfrac|tfrac|sqrt|times|cdot|div|pm|mp|Delta|delta|Rightarrow|rightarrow|Leftarrow|leftarrow|leftrightarrow|to|approx|neq|ne|leq|le|geq|ge|infty|sum|int|prod|lim|partial|nabla|alpha|beta|gamma|Gamma|theta|Theta|lambda|mu|pi|rho|sigma|Sigma|tau|phi|Phi|omega|Omega|epsilon|varepsilon|eta|nu|psi|text|mathrm|mathbf|vec|hat|bar|overline|ce|sin|cos|tan|sec|csc|cot|arcsin|arccos|arctan|ln|log|exp|circ|degree|cdots|ldots|dots|propto|equiv|sim|angle|perp|parallel|binom|hbar|ell|vec|Rightarrow|implies|therefore|because'
const CMD = new RegExp('\\\\(?:' + NAMES + '|[A-Za-z]{2,})(?![A-Za-z])', 'y') // any LaTeX word-command: unknown ones are left for KaTeX to judge, so valid LaTeX is never shown raw
const OPS = '=+-*/<>'

/** Splits into [text, math, text, math, ...]; math parts keep their dollar signs. */
export function splitMath(s: string): string[] {
  const t = s.replace(/\\\$/g, ESC)
  const n = (t.match(/\$/g) || []).length
  // an odd number of dollar signs means one is a stray ("costs $5"): use the strict rule so it cannot pair with the wrong one
  const re =
    n % 2 === 0
      ? /(\$\$[\s\S]+?\$\$|\$[^$]*\$)/g
      : /(\$\$[\s\S]+?\$\$|\$(?=\S)[^$\n]*?\S\$(?!\d)|\$(?=[A-Za-z\\{(])[^$\n]*?\$(?!\d))/g
  return t.split(re)
}
const restore = (p: string) => p.split(ESC).join('\\$')
/** Same as splitMath, with escaped dollar signs written as \$ again. */
export const mathParts = (s: string): string[] => splitMath(s).map(restore)

function skipGroup(s: string, i: number): number {
  // s[i] === '{' -> index just after the matching '}', or -1
  let d = 0
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') d++
    else if (s[j] === '}') {
      d--
      if (d === 0) return j + 1
    }
  }
  return -1
}
function atom(s: string, i: number): number {
  // one math atom starting at i -> end index, or -1
  let j = i
  if (s[j] === '\\' && /[{}|,;:!]/.test(s[j + 1] || '')) j += 2
  else if (s[j] === '\\') {
    CMD.lastIndex = j
    const m = CMD.exec(s)
    if (m) j += m[0].length
    else {
      const m2 = /^\\[A-Za-z]+/.exec(s.slice(j))
      if (!m2) return -1
      j += m2[0].length
    }
    if (/^\\(left|right|big|Big|bigg|Bigg)$/.test(s.slice(i, j))) {
      if (s[j] === '\\') {
        const mm = /^\\(?:[{}|]|[A-Za-z]+)/.exec(s.slice(j))
        if (mm) j += mm[0].length
      } else if (/[()\[\]|.<>\/]/.test(s[j] || '')) j++
    } else if (s[j] === '[') {
      const k = s.indexOf(']', j)
      if (k > 0 && k - j < 20) j = k + 1
    }
    while (s[j] === '{') {
      const e = skipGroup(s, j)
      if (e < 0) break
      j = e
    }
  } else if (s[j] === '{') {
    const e = skipGroup(s, j)
    if (e < 0) return -1
    j = e
  } else if (/[A-Za-z0-9]/.test(s[j] || '')) {
    while (/[A-Za-z0-9.]/.test(s[j] || '') && !(s[j] === '.' && !/[0-9]/.test(s[j + 1] || ''))) j++
  } else return -1
  for (;;) {
    // scripts and primes
    if (s[j] === '^' || s[j] === '_') {
      const k = j + 1
      if (s[k] === '{') {
        const e = skipGroup(s, k)
        if (e < 0) break
        j = e
      } else if (s[k] === '\\') {
        const e = atom(s, k)
        if (e < 0) break
        j = e
      } else if (/[A-Za-z0-9+-]/.test(s[k] || '')) j = k + 1
      else break
    } else if (s[j] === "'") j++
    else break
  }
  return j
}
/** Wraps bare LaTeX in a text-only chunk. */
function wrapBare(seg: string): string {
  if (!seg.includes('\\')) return seg
  let out = '',
    last = 0,
    i = 0
  while (i < seg.length) {
    CMD.lastIndex = i
    if (seg[i] !== '\\' || !CMD.exec(seg)) {
      i++
      continue
    }
    // start of a run; pull in a simple "x =" / "ΔT =" that leads into it
    let start = i
    const lead = /((?:[A-Za-z0-9_^(][A-Za-z0-9_^()]{0,5}\s*[=+\-*/<>]\s*)+)$/.exec(seg.slice(last, i))
    if (lead) start = i - lead[1].length
    let j = i
    let prevStart = j
    for (;;) {
      prevStart = j
      if ((seg[j] === '-' || seg[j] === '+' || seg[j] === '−') && j > i) j++ // a sign after an operator: = -92
      const e = atom(seg, j)
      if (e < 0) {
        j = prevStart
        break
      }
      j = e
      // continue directly (no space): another atom, parenthesis, or operator
      if (/[A-Za-z0-9\\{(]/.test(seg[j] || '')) continue
      if (seg[j] && OPS.includes(seg[j])) {
        j++
        continue
      }
      if (seg[j] === ')') {
        j++
        continue
      }
      // or across spaces, when what follows is an operator or another command
      const lastCmd = seg[prevStart] === '\\'
      const m = /^\s+/.exec(seg.slice(j))
      if (m) {
        const k = j + m[0].length
        if (seg[k] && OPS.includes(seg[k])) {
          j = k + 1
          const m2 = /^\s*/.exec(seg.slice(j))
          j += m2![0].length
          continue
        }
        CMD.lastIndex = k
        if (seg[k] === '\\' && CMD.exec(seg)) {
          j = k
          continue
        }
        // \Delta T: one short symbol straight after a command belongs to it
        if (lastCmd) {
          const t = /^([A-Za-z0-9])(?![A-Za-z0-9])/.exec(seg.slice(k))
          if (t && !'aAI'.includes(t[1])) {
            j = k
            continue
          }
        }
      }
      break
    }
    let run = seg.slice(start, j).replace(/[\s.,;:!?]+$/, '')
    const open = (run.match(/\(/g) || []).length,
      close = (run.match(/\)/g) || []).length
    if (close > open) run = run.replace(/\)+$/, m => m.slice(0, m.length - (close - open)))
    if (run.length < 2) {
      i = j > i ? j : i + 1
      continue
    }
    out += seg.slice(last, start) + '$' + run + '$'
    last = start + run.length
    i = Math.max(last, i + 1)
  }
  return out + seg.slice(last)
}

export function normalizeTex(input: string): string {
  let s = String(input ?? '')
  s = s.replace(/\\\\(?=[A-Za-z]{2,}|[()\[\]])/g, '\\') // \\frac -> \frac
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_m, a) => `$$${a}$$`).replace(/\\\(([\s\S]+?)\\\)/g, (_m, a) => `$${a}$`)
  s = s.replace(/\\begin\{(equation|displaymath|math)\*?\}([\s\S]+?)\\end\{\1\*?\}/g, (_m, _e, a) => `$$${a}$$`)
  s = s.replace(
    /\\begin\{(align|eqnarray|gather|multline)\*?\}([\s\S]+?)\\end\{\1\*?\}/g,
    (_m, e, a) =>
      `$$\\begin{${e === 'gather' ? 'gathered' : 'aligned'}}${a}\\end{${e === 'gather' ? 'gathered' : 'aligned'}}$$`
  )
  s = splitMath(s)
    .map((p, i) => restore(i % 2 ? p : wrapEnv(p)))
    .join('')
  return splitMath(s)
    .map((p, i) => restore(i % 2 ? p : wrapBare(p)))
    .join('')
}
/** A \\begin{pmatrix}...\\end{pmatrix} (or cases, array...) written with no dollar signs becomes display math. */
function wrapEnv(seg: string): string {
  return seg.includes('\\begin{')
    ? seg.replace(
        /\\begin\{(pmatrix|bmatrix|vmatrix|Vmatrix|matrix|cases|array|aligned|gathered|smallmatrix)\}[\s\S]*?\\end\{\1\}/g,
        m => '$$' + m + '$$'
      )
    : seg
}
