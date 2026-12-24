import { topicGivesAway } from './rules'
// Challenges in single-player (practice and bot) matches: the AI reviews them exactly as it does in online rooms.
import { aiJson } from './platform'
import { takeHids, topic, unrate, upd } from './engine'
import type { Match } from './match'
import type { Profile, QRec, Question } from './types'
import { bonusChoices } from './read'

export type CMode = 'ruling' | 'format'
const stemOf = (q: Question) => `Question: ${q.tu}\nChoices: ${JSON.stringify(q.choices || {})}\nAnswer key: ${q.ans}${!q.choices && q.ax?.length ? ' (also accepted: ' + q.ax.join(', ') + ')' : ''}`
/** Asks the AI. `overturn` means: the ruling was wrong (mode ruling) / the question is flawed and should not count (mode format). */
export async function reviewChallenge(q: Question, mode: CMode, given: string | null, reason: string): Promise<{ overturn: boolean; reason: string } | null> {
  const why = reason ? ' and says: ' + reason.slice(0, 300) : ''
  const p = mode === 'ruling'
    ? `You are a strict, fair Science Bowl moderator ruling on a challenge.\n${stemOf(q)}\nAnswer given: ${given ? (q.choices && q.choices[given] ? given + ' (' + q.choices[given] + ')' : given) : '(no answer)'}, ruled INCORRECT.\nThe player challenges this ruling${why}.\nThe player's reason is the main thing to judge: address it directly and check exactly what it claims before deciding.\nOverturn ONLY if the evidence shows the ruling was wrong: the given answer is also correct, an equivalent form of the key, or the key is wrong. Do not overturn because the player says they were close.\nReturn ONLY JSON {"overturn":true|false,"reason":"one sentence"}.`
    : `You are a strict, fair Science Bowl moderator. A player claims this question is poorly formatted or flawed and should not count.\n${stemOf(q)}${q.bn ? `\nBonus: ${q.bn}\nBonus choices: ${JSON.stringify(bonusChoices(q) || {})}\nBonus answer: ${q.ba}` : ''}\nTopic label shown to players while it is read: ${JSON.stringify(String(q.topic || ''))}\nThe player says${reason ? ': ' + reason.slice(0, 300) : ' nothing more'}.\nThe player's reason is the main thing to judge: check exactly what it claims against the question, and answer it directly in your one-sentence reason.\nOverturn (mark the question flawed) ONLY for a real defect: wrong answer key, ambiguity so several answers could be correct, a missing or garbled part, choices that do not fit, unreadable formatting, or a topic label that gives away the answer (it names the answer or a synonym of it, or narrows it so far that the question barely needs to be known; a general area such as Genetics or Algebra does not count). Not because it is hard.\nReturn ONLY JSON {"overturn":true|false,"reason":"one sentence"}.`
  if (mode === 'format' && (topicGivesAway(q.topic, q.ans, q.choices, q.ax) || (q.bn && topicGivesAway(q.topic, q.ba, bonusChoices(q), q.bx)))) return { overturn: true, reason: 'The topic label gives away the answer.' }
  try { const r = await aiJson<any>(p, 'medium', .2); return { overturn: r?.overturn === true, reason: String(r?.reason || '').slice(0, 300) } } catch { return null }
}
/** Takes back what this question did to the player's rating and stats. */
const undo = (P: Profile, rec: QRec) => {
  if (!unrate(P, rec.sub, [...(rec.hid || []), ...(rec.bonus?.hid || [])])) { const d = +(rec.e1 - rec.e0).toFixed(3); P.r[rec.sub] = +Math.min(10, Math.max(0, (P.r[rec.sub] ?? rec.e1) - d)).toFixed(3); P.n[rec.sub] = Math.max(0, (P.n[rec.sub] || 0) - 1) } // older records have no history ids: reverse the recorded change instead
  P.st.tu = Math.max(0, P.st.tu - 1); P.st.tm = Math.max(0, P.st.tm - (rec.speed || 0)); if (rec.ok) P.st.ok = Math.max(0, P.st.ok - 1); if (rec.neg) P.st.neg = Math.max(0, P.st.neg - 1)
  const tk = rec.sub + ':' + rec.topic, tp = P.t[tk]; if (tp) { tp.a = Math.max(0, tp.a - 1); if (rec.ok) tp.c = Math.max(0, tp.c - 1); if (!tp.a) delete P.t[tk] }
}
/** The ruling is overturned: the answer counts as correct (rating, stats and score all follow). Returns the new net rating change. */
export function applyRulingOverturn(M: Match, mutate: (f: (P: Profile) => void) => void, rec: QRec): number {
  let net = 0; takeHids()
  mutate(P => {
    const e0 = rec.e0; undo(P, rec)
    if (rec.rated) upd(P, rec.sub, rec.d ?? 5, .6, 0, { mc: !!rec.mc })
    topic(P, rec.sub, rec.topic, true); P.st.tu++; P.st.ok++; net = +((P.r[rec.sub] ?? 5) - e0).toFixed(3); rec.e1 = +(e0 + net).toFixed(3)
  }); rec.hid = takeHids(); (rec as any).bonus = undefined
  if (rec.neg && M.o.kind !== 'bot') M.award('me', 'pen', 4) // the neg's -4 no longer stands
  M.award('me', 'tu', 4); rec.ok = true; rec.neg = false; rec.pts = 4; M.persist(); return net
}
/** The question is flawed: it has no effect on the rating. */
export function applyFormatOverturn(M: Match, mutate: (f: (P: Profile) => void) => void, rec: QRec): number {
  const d = +(rec.e1 - rec.e0).toFixed(3); if (rec.rated) mutate(P => undo(P, rec)); rec.rated = false; rec.reported = true; M.persist(); return d
}
