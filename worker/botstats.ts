// Bot chat that quotes what has really happened in this match. A line is only offered when its numbers are true.
import type { Kind } from './banter'

export interface Fig {
  name: string
  tu: number
  neg: number
  pts: number
  heard: number
  /** toss-ups got and negged in the subject of the latest question */
  subOk: number
  subNeg: number
}
const s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Every true line of this kind: `me` is the speaker, `them` the person spoken to, `margin` the speaker's team's lead. */
export function statLines(kind: Kind, me: Fig, them: Fig | null, margin: number, subject: string): string[] {
  const out: (string | false)[] = [],
    n = them?.name ?? '',
    gap = Math.abs(margin)
  const ahead = them && me.pts > them.pts
  switch (kind) {
    case 'brag':
      out.push(
        me.tu > 1 && `that’s ${s(me.tu, 'toss-up')} for me this game`,
        me.subOk > 1 && `${me.subOk} ${subject} toss-ups now. keep asking`,
        !!ahead && `me: ${me.pts} points. you: ${them!.pts}. any questions, ${n}?`,
        !!them && me.tu > them.tu && `${me.tu} toss-ups to your ${them.tu}, ${n}`,
        margin > 0 && `up ${gap} now. keep up, ${n}`,
        me.pts > 0 && `${me.pts} points and climbing`,
        me.tu > 2 && me.neg === 0 && `${me.tu} toss-ups, clean sheet`,
        me.heard > 3 && me.tu * 2 >= me.heard && `${me.tu} of ${me.heard} toss-ups are mine. do the math`
      )
      break
    case 'mockNeg':
      out.push(
        !!them && them.neg > 1 && `that’s ${s(them.neg, 'neg')} for you, ${n}. collecting them?`,
        !!them && them.neg === 1 && `first neg of the game for ${n}. frame it`,
        !!them && them.subNeg > 1 && `${them.subNeg} ${subject} negs, ${n}. maybe sit those out`,
        !!them && them.neg > 0 && `${n}: ${s(them.neg, 'neg')}, ${s(them.pts, 'point')}. rough`,
        !!them && them.neg > 2 && `${them.neg} negs, ${n}. that’s a habit`,
        !!them && them.neg > 0 && me.neg === 0 && `${n} has ${s(them.neg, 'neg')}. i have none`
      )
      break
    case 'blame':
    case 'blameMiss':
      out.push(
        !!them && them.neg > 1 && `${n}, that’s ${them.neg} negs. we’re bleeding points`,
        !!them && them.heard > 2 && `${n} you’ve got ${them.tu} of ${them.heard} toss-ups. help me out`,
        margin < 0 && `we’re down ${gap}, ${n}. that one hurt`,
        !!them && them.subNeg > 1 && `${n}, ${them.subNeg} ${subject} negs. let someone else`,
        !!them && them.neg > me.neg && me.neg > 0 && `${them.neg} negs to my ${me.neg}, ${n}`
      )
      break
    case 'sorry':
      out.push(me.neg > 1 && `my bad. that’s ${me.neg} for me`, me.neg === 1 && 'my first neg, i’ll get it back')
      break
    case 'nice':
    case 'defend':
      out.push(
        !!them && them.pts > 0 && `${n} is on ${them.pts} points. keep going`,
        !!them && them.tu > 1 && `${s(them.tu, 'toss-up')} for ${n} already`,
        !!them && them.subOk > 1 && `${n} has ${them.subOk} ${subject} toss-ups. give them those`,
        !!them && them.tu > 2 && them.neg === 0 && `${them.tu} toss-ups and spotless, ${n}`
      )
      break
    case 'bonusYay':
      out.push(margin > 0 && `bonus in. we’re up ${gap}`, margin < 0 && `bonus in. only ${gap} behind now`)
      break
    case 'mockBonus':
    case 'bonusBlame':
      out.push(
        margin > 0 && `free points left on the table and you’re down ${gap}`,
        margin === 0 && 'all tied and you leave that bonus?'
      )
      break
    case 'chWin':
      out.push(margin > 0 && `ruling fixed. we’re up ${gap}`, margin < 0 && `ruling fixed. only ${gap} to go`)
      break
    case 'chLose':
      out.push(margin < 0 && `still down ${gap}. had to try`)
      break
    case 'chMock':
    case 'chGrumble':
      break
    default:
      out.push(
        !!ahead && `i’ve got ${me.pts} points, ${n}. you’ve got ${them!.pts}`,
        !!them && them.neg > 0 && `big talk with ${s(them.neg, 'neg')}, ${n}`,
        !!them && them.heard > 2 && `${them.tu} of ${them.heard} toss-ups, ${n}. that’s your stat line`,
        margin > 0 && `up ${gap}. enjoy the view, ${n}`,
        margin < 0 && `down ${gap}. i’ve seen worse`,
        margin === 0 && me.tu > 0 && `all square, and ${me.tu} of ours were mine`
      )
  }
  // in a blame or an apology "we" is the team, and the mockBonus margin is the other side's
  return out.filter((x): x is string => !!x)
}
