/** Marks every drill run through Claude Code from its raw replies and writes proof/through-claude-code.json. Usage: npm run plan-summary */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type AnswerKey, grade, type Marking } from '../src/core/score'
import type { DrillResult } from '../src/core/types'
import { promptVersion } from '../src/drill/version'
import { runDrill } from '../src/drill/run'
import { RecordedModel, type Recording } from '../src/model/recorded'
import { readHouse } from './score-runs'
import { rightCount } from './unseen'

const ROOT = join(import.meta.dirname, '..')

export interface PlanRun { runId: string; through: string; result: DrillResult; recording: Recording }
interface Counts { found: number; falseAlarms: number }
export interface PlanMark {
  run: string
  house: string
  planted: number
  /** With the rules as they are now. */
  found: number
  falseAlarms: string[]
  daysCoped: number
  /** What the drill found when it ran. `sameLine` and `looser` are the two earlier ways of marking: `first` and `second` in src/core/score.ts. */
  then: Counts & { sameLine: Counts; looser: Counts }
  /** What the drill said when it ran, if a check was changed since. */
  saidThen?: number
  rightCount: number
  seconds: number
  calls: number
}

export const readPlanRuns = (): PlanRun[] => {
  const folder = join(ROOT, 'proof', 'through-claude-code', promptVersion())
  return readdirSync(folder).sort().map((f) => JSON.parse(readFileSync(join(folder, f), 'utf8')) as PlanRun)
}

export async function markPlanRun({ runId, result, recording }: PlanRun): Promise<PlanMark> {
  const house = runId.replace(/-\d{17}-\d+$/, '')
  const { house: dates, papers, key }: { key: AnswerKey } & ReturnType<typeof readHouse> = readHouse(house)
  const again = await runDrill({ house: dates, papers, model: new RecordedModel(recording, { repeat: true }) })
  const marks = grade(again, key)
  const counts = (marking: Marking): Counts => { const g = grade(result, key, marking); return { found: g.found.length, falseAlarms: g.falseAlarms.length } }
  return { run: runId, house, planted: key.hidden.length, found: marks.found.length, falseAlarms: marks.falseAlarms, daysCoped: again.daysCoped, then: { ...counts('now'), sameLine: counts('first'), looser: counts('second') }, rightCount: rightCount(key, dates.days), ...(result.daysCoped === again.daysCoped ? {} : { saidThen: result.daysCoped }), seconds: result.seconds, calls: result.cost.calls }
}

if (process.argv[1]?.endsWith('plan-summary.mjs')) {
  const saved = readPlanRuns()
  const runs = await Promise.all(saved.map(markPlanRun))
  const houses = [...new Set(runs.map((r) => r.house))].map((house) => {
    const own = runs.filter((r) => r.house === house)
    return { house, drills: own.length, countRight: own.filter((r) => r.daysCoped === r.rightCount).length, rightAtTheTime: own.filter((r) => (r.saidThen ?? r.daysCoped) === r.rightCount).length, right: own[0]!.rightCount, coped: own.map((r) => r.daysCoped).join(' '), found: `${own.reduce((n, r) => n + r.found, 0)} of ${own.reduce((n, r) => n + r.planted, 0)}`, falseAlarms: own.reduce((n, r) => n + r.falseAlarms.length, 0), foundAtTheTime: `${own.reduce((n, r) => n + r.then.found, 0)} (same line only: ${own.reduce((n, r) => n + r.then.sameLine.found, 0)})` }
  })
  const about = 'Drills run on the builder’s computer through Claude Code, on the builder’s own Claude plan, to save the live product’s credit. The model, prompts, checks and score are the same as on the Sprites. Box, the Sprites and the wipe are not part of these runs, the reply is asked for as a tool call instead of a response format, and nothing was charged by the token. The live product never uses this route. The marks use the checks as they are now; rightAtTheTime and foundAtTheTime count what each drill said when it ran. Where a check that was added since would have asked again, the last reply is used again. unseen-9 and unseen-12 each showed a fault in the checks, which was then fixed, so they were not used for the final check. That check, ten drills on unseen-11 and unseen-13 with a bar of nine right, was not passed: six were right when they ran. All four misses had one cause, a school that was not recognised as a public place because it is called an Academy. The fix was made after seeing unseen-11, so its later marks prove nothing about new houses. A second check on two more fresh houses, unseen-14 and unseen-15, was not passed either: two of its ten drills were cut off before the end and have no result, and of the other eight four were right. All four misses had one cause, a job to renew something on the day it ran out, which no paper asked for. That was fixed too, after seeing the answers. The third check was one drill on each of ten fresh houses, unseen-16 to unseen-25, with the same bar. It was not passed: six were right when they ran. The rules behind the four misses were fixed after seeing the answers, and one of the four, unseen-25, is still wrong with the fixes. The way gaps are marked was corrected after seeing the third check. At first a gap counted only if the drill quoted the same line as the answer key. It now also counts if, on the same day, the drill says that the same fact is missing. The few words that name each fact ("fact" in the key) were added to unseen-11 to unseen-25 after their drills. On 30 December it was corrected again, more strictly, after an outside review by another company’s model: a gap now counts only on its own day, so a line quoted on another day is a false alarm, and a paper that had run out counts only if the drill says that it had. The counts from before each correction are in every run, under "then": "sameLine" and "looser". The fourth check was one drill on each of ten more fresh houses, unseen-26 to unseen-35, whose keys had "fact" from the start. It ran after the rules that the third check had shown to be wrong were put right, with the same bar, and it was passed: nine were right when they ran. The miss, unseen-34, stopped at a price that no paper gives. The key had overlooked it, and it is still counted as a miss.'
  writeFileSync(join(ROOT, 'proof', 'through-claude-code.json'), `${JSON.stringify({ about, through: [...new Set(saved.map((r) => r.through))], promptVersion: promptVersion(), houses, runs }, null, 1)}\n`)
  console.table(houses)
}
