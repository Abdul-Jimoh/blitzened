/**
 * The loop, once round: the last official drill on the Sprites, the question it asked, the answer said aloud, and a drill with the
 * answer among the papers. The second drill goes through Claude Code, to save the live product's credit.
 * Usage: npm run plan-loop -- "<what Deepgram wrote down>"
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runDrill } from '../src/drill/run'
import { RecordingModel } from '../src/model/recorded'
import { answerPaper, questions } from '../src/story/question'
import { EFFORT, PLAN_MODEL, PlanModel } from './plan-model'
import { readHouse, readRuns } from './score-runs'

const said = process.argv[2]
if (!said) throw new Error('say what Deepgram wrote down')
const first = readRuns('proof/live').sort((a, b) => a.runId.localeCompare(b.runId)).at(-1)!
const question = questions(first.result)[0]!
const { house, papers } = readHouse('sample-house')
const now = new Date()
const answer = { name: `answer-${now.toISOString().slice(0, 10)}-ines-phone-number.md`, text: answerPaper(question.ask, said, now, 'aloud') }
const model = new RecordingModel(new PlanModel())
const result = await runDrill({ house, papers: [...papers, answer], model })
writeFileSync(join(import.meta.dirname, '..', 'proof', 'loop.json'), `${JSON.stringify({
  about: 'One turn of the loop on the sample house. The first drill ran on the Sprites. A computer voice said the answer, and the keeper had Deepgram write it down through its Sprite connector. The second drill has that answer among its papers and ran through Claude Code on the builder’s own Claude plan, with the same model, prompts and checks as the Sprites. It never touched the live page.',
  first: { runId: first.runId, result: first.result, recording: first.recording },
  question: question.ask,
  transcript: said,
  answer,
  second: { through: `Claude Code on the builder's own Claude plan, ${PLAN_MODEL}, effort ${EFFORT}`, result, recording: model.recording },
}, null, 1)}\n`)
console.log(`${first.result.daysCoped} days, then ${result.daysCoped}: ${result.verdicts.filter((v) => !v.ok).map((v) => `${v.problemId} ${v.stuck!.what}`).join('; ')}, ${result.seconds}s`)
