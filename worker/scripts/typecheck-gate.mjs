// The deploy stops on type errors that are certain bugs: a name that does not exist, a missing export, a duplicate
// member, a call to something that is not a function. The full `npm run typecheck` still runs and reports the rest.
import { spawnSync } from 'node:child_process'
const BLOCK = ['TS2300', 'TS2304', 'TS2305', 'TS2349', 'TS2451', 'TS2552', 'TS2554', 'TS1005', 'TS1128']
const r = spawnSync('npx', ['tsc', '--noEmit', '-p', 'tsconfig.json'], {
  encoding: 'utf8',
  shell: process.platform === 'win32',
})
if (r.error) throw r.error
const bad = r.stdout.split('\n').filter(l => BLOCK.some(c => l.includes('error ' + c + ':')))
console.log(bad.join('\n') || 'No blocking type errors.')
process.exit(bad.length ? 1 : 0)
