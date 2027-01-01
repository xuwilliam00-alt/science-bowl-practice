/** The openings of every prompt the app itself sends. The proxy answers these and nothing else, so it cannot be used as a
 *  general-purpose chatbot on the site's keys. It is a brake, not a proof: someone who copies an opening can add their own
 *  text after it, which is why the proxy also needs an account and counts a daily allowance. */
const OPENINGS: (string | RegExp)[] = [
  'You are grading a Science Bowl response.',
  'You are an independent National Science Bowl difficulty rater.',
  'You are checking Science Bowl ',
  /^Write \d{1,3} National Science Bowl /,
  'Below is raw text from a Science Bowl packet.',
  'Identify this Science Bowl packet.',
  'Solve each Science Bowl question below yourself',
  'These Science Bowl CHEMISTRY questions',
  'Give each Science Bowl question a short SUBTOPIC',
  'You are rating Science Bowl toss-up questions',
  'You are a strict, fair Science Bowl moderator',
  'You repair a reported Science Bowl question.',
  'You are an analytical Science Bowl coach reviewing ',
  'You are a Science Bowl coach.',
  'Explain to a high-school Science Bowl student how to solve this ',
  'You write a post-game press conference for a Science Bowl practice app.',
  'You are reading a file of Science Bowl results to import into a team.',
]
export const appPrompt = (p: string): boolean =>
  p === 'Reply with the single word OK.' || OPENINGS.some(o => (typeof o === 'string' ? p.startsWith(o) : o.test(p)))
