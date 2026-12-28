/**
 * Runs a home on one page, as "Run me over" does, through Claude Code on the builder's own plan. The page shows these, labelled, when
 * a new run can't be made. Usage: npm run plan-pages -- <house>/<paper>...
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runDrill } from '../src/drill/run'
import { RecordingModel } from '../src/model/recorded'
import { pageOf } from '../src/keeper/visitor'
import { EFFORT, PLAN_MODEL, PlanModel } from './plan-model'
import { readHouse } from './score-runs'

const through = `Claude Code ${execFileSync('claude', ['--version'], { encoding: 'utf8' }).split(' ')[0]} on the builder's own Claude plan, ${PLAN_MODEL}, effort ${EFFORT}`
const out = join(import.meta.dirname, '..', 'proof', 'pages')
mkdirSync(out, { recursive: true })
const plan = new PlanModel()
await Promise.all(process.argv.slice(2).map(async (which) => {
  const [house = '', name = ''] = which.split('/')
  const { house: dates, papers } = readHouse(house)
  const page = pageOf(papers.find((p) => p.name === name))
  if (typeof page === 'string') throw new Error(`${which}: ${page}`)
  const model = new RecordingModel(plan)
  const now = new Date().toISOString()
  const result = await runDrill({ house: dates, papers: [page], model })
  const runId = `${now.slice(0, 10)}-${now.slice(11, 23).replace(/\D/g, '')}`
  writeFileSync(join(out, `${name.replace(/\W+/g, '-')}.json`), JSON.stringify({ runId, through, house: which, paper: page, result, recording: model.recording }))
  console.log(`${which}: ${result.daysCoped} of ${result.days}, ${result.cost.calls} calls, ${result.seconds}s`)
}))
