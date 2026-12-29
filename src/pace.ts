/** Scoring pace for the online scoreboard. Points are a player's NET toss-up points (+4 a correct toss-up, -4 a neg). */
/** Below this many toss-ups a pace is mostly luck, so the scoreboard shows a dash instead (until the game is over). */
export const PACE_MIN = 3
/** Average net points per 6 toss-ups the player was in for; null while there is too little to go on. */
export const p6 = (pts: number, heard: number, over = false): number | null => heard >= (over ? 1 : PACE_MIN) ? pts / heard * 6 : null
/** Net points the player is on course to finish the game with. `left` = toss-ups still expected; at the end it is 0, so this is the actual total. */
export const proj = (pts: number, heard: number, left: number, over = false): number | null => over ? pts : heard >= PACE_MIN ? pts + pts / heard * left : null
/** "−4", "12", "7.5": one decimal only when it says something. */
export const signed = (v: number | null): string => v == null ? '—' : (Math.round(v * 10) / 10 || 0).toString().replace('-', '−')
