/**
 * The loop, once round, from two drills that the keeper ran on the Sprites and saved with every raw reply: the first one, the
 * question it asked, the answer in Box, and the drill that found that answer among the papers. Calls no model.
 * Usage: npm run loop -- <the second run, as `keeper drill --record --home "Blitzened owner"` saved it>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Paper } from '../src/core/types'
import { questions } from '../src/story/question'
import { readHouse, readRuns, type Run } from './score-runs'

const file = process.argv[2]
if (!file) throw new Error('say which saved run is the second one')
const second = JSON.parse(readFileSync(file, 'utf8')) as Run & { papers: Paper[] }
const first = readRuns('proof/live').sort((a, b) => a.runId.localeCompare(b.runId)).at(-1)!
const question = questions(first.result)[0]!

// The second drill has to have had the same papers and one answer to that question, or it shows nothing.
const { papers } = readHouse('sample-house')
const added = second.papers.filter((p) => !papers.some((q) => q.name === p.name && q.text === p.text))
const [answer] = added
if (!answer || added.length > 1 || second.papers.length !== papers.length + 1 || !answer.text.startsWith(`Question: ${question.ask}\n`)) throw new Error('that run did not have the sample house and one answer to the question')

const keep = ({ runId, result, recording, calls }: Run) => ({ runId, result, recording, calls })
writeFileSync(join(import.meta.dirname, '..', 'proof', 'loop.json'), `${JSON.stringify({
  about: 'One turn of the loop on the sample house. Both drills ran on the Sprites, started by hand, with the stand-in wiped before each and the papers read from Box. A computer voice said the answer between them, the keeper had Deepgram write it down through its Sprite connector, and it was filed in Box beside the same papers. The second drill read it from there.',
  first: keep(first),
  question: question.ask,
  transcript: answer.text.trim().split('\n').at(-1),
  answer,
  second: keep(second),
}, null, 1)}\n`)
console.log(`${first.result.daysCoped} days, then ${second.result.daysCoped}: ${second.result.verdicts.filter((v) => !v.ok).map((v) => `${v.problemId} ${v.stuck!.what}`).join('; ')}`)
