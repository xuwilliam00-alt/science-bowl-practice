/** Why a question is plainly broken as it stands, or '' if nothing shows. Only faults that can be seen without solving
 *  it; a wrong key or a second right answer needs the AI. */
export function defect(stem: unknown, choices: Record<string, unknown> | null | undefined, ans: unknown): string {
  const t = String(stem ?? '').trim(),
    a = String(ans ?? '').trim()
  if (t.length < 15) return 'The question is missing its text.'
  if (!a) return 'There is no answer in the key.'
  if ([t, a, ...Object.values(choices || {}).map(String)].some(x => x.includes('\uFFFD'))) return 'The text is garbled.'
  const vals = Object.values(choices || {}).map(v => String(v).trim().toLowerCase())
  if (vals.length) {
    if (vals.length < 3 || vals.some(v => !v)) return 'Answer choices are missing.'
    if (new Set(vals).size < vals.length) return 'Two of the answer choices are the same.'
    if (!choices![a]) return 'The key is not one of the choices.'
  } else if (/which of (the )?following/i.test(t) && !/[:;]|\b(\d|[IVX]+|[A-Za-z])\)|\(\w\)|,[^,]*,/.test(t))
    return 'The list to choose from is missing.'
  return ''
}
