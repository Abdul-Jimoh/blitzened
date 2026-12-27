/** Marks the saved drills of a house and writes the summary. Usage: npm run score -- <house> <folder of runs> <summary file> */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { passes, readRuns, scoreRun } from './score-runs'

const [house = 'sample-house', folder = 'proof/drills', out = 'proof/make-or-break.json'] = process.argv.slice(2)
const runs = await Promise.all(readRuns(folder).map((r) => scoreRun(r, house)))
const summary = { house, passMark: 'each drill: at least 4 of 5 found, at most 1 false alarm, nothing invented', passed: runs.length >= 3 && runs.every(passes), runs }
writeFileSync(join(import.meta.dirname, '..', out), `${JSON.stringify(summary, null, 1)}\n`)
console.table(runs.map((r) => ({ run: r.runId, found: r.found.join(' '), missed: r.missed.join(' '), falseAlarms: r.falseAlarms.join(' '), invented: r.invented.join(' '), coped: r.daysCoped, seconds: r.seconds, usd: r.usd })))
console.log(summary.passed ? 'PASSED' : 'FAILED')
