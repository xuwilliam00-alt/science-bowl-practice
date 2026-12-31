const NUM = /^[-+−–]?\d[\d,]*(\.\d+)?(\/\d+)?$/ // a plain number or simple fraction
/** Seconds to answer after a buzz. Used by team matches and placement tests. */
export const answerSecs = (answers: (string | undefined)[], typed: boolean, sub?: string) => {
  const a = answers.filter(Boolean).map(x => String(x).replace(/\$/g, '')),
    p = a.map(x => x.replace(/\s/g, ''))
  // a plain number in math or physics is quick to type: 2 seconds for a digit or two, a little more for longer numbers
  if (typed && (sub === 'math' || sub === 'physics') && p.length && p.every(x => NUM.test(x)))
    return Math.round(Math.max(2, 1.2 + Math.max(...p.map(x => x.replace(/[-+−–,]/g, '').length)) * 0.35) * 2) / 2
  const len = Math.max(1, a.length ? Math.round((a[0].length + Math.max(...a.map(x => x.length))) / 2) : 1),
    formula = a.some(x => /[\^=\\/]|\d\s*[a-z(]/i.test(x))
  const t = typed ? 2 + len * 0.4 + (formula ? 2 : 0) : 2 + len * 0.15
  return Math.round(Math.max(2, Math.min(typed ? 10 : 5, t)) * 2) / 2
}
