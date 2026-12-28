/** Tries out the one question on the builder's computer, through Claude Code: the best few, each as if it had been answered. Usage: npm run plan-tried */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runDrill } from '../src/drill/run'
import { pretendAnswer, questions } from '../src/story/question'
import type { SavedDrill } from '../src/story/story'
import { PlanModel } from './plan-model'
import { readHouse } from './score-runs'

const { house, papers } = readHouse('sample-house')
const night = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'data', 'public', 'nights.json'), 'utf8')) as SavedDrill[])[0]!
const plan = new PlanModel()
await Promise.all(questions(night.result).slice(0, 5).map(async (q) => {
  const pretend = pretendAnswer(q)
  if (!pretend) return
  const { verdicts } = await runDrill({ house, papers: [...papers, pretend], model: plan, earlier: night.result.problems, only: q.jobs })
  console.log(`${q.ask} counted ${q.copes}\n${verdicts.map((v) => `  ${v.problemId} ${v.ok ? 'worked' : `FAILED ${JSON.stringify(v.stuck)}`}`).join('\n')}`)
}))
