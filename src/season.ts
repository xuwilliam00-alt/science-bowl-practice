/** Seasons are calendar quarters, for ranked play and for team records. */
export const seasonId = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}` }
/** Whole days left in the season, counting today. */
export const seasonDaysLeft = (t: number) => { const d = new Date(t), end = Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3 + 3, 1); return Math.ceil((end - t) / 864e5) }
