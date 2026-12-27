/**
 * Drills on the builder's computer through Claude Code, for testing without spending the live product's credit.
 * The prompts, checks and score are the ones the Sprites run. Box, the Sprites and the wipe are not part of it.
 * Usage: npm run plan-drills -- <drills of each> <house>...
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runDrill } from '../src/drill/run'
import { promptVersion } from '../src/drill/version'
import { RecordingModel } from '../src/model/recorded'
import { EFFORT, PLAN_MODEL, PlanModel } from './plan-model'
import { readHouse } from './score-runs'

const [count = '1', ...houses] = process.argv.slice(2)
const through = `Claude Code ${execFileSync('claude', ['--version'], { encoding: 'utf8' }).split(' ')[0]} on the builder's own Claude plan, ${PLAN_MODEL}, effort ${EFFORT}`
const out = join(import.meta.dirname, '..', 'proof', 'through-claude-code', promptVersion())
mkdirSync(out, { recursive: true })
const plan = new PlanModel()
for (let i = 1; i <= Number(count); i++) {
  for (const name of houses) {
    const { house, papers } = readHouse(name)
    const model = new RecordingModel(plan)
    const runId = `${name}-${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}-${i}`
    try {
      const result = await runDrill({ house, papers, model })
      writeFileSync(join(out, `${runId}.json`), JSON.stringify({ runId, through, result, recording: model.recording }))
      console.log(`${runId}: coped ${result.daysCoped}, ${result.verdicts.filter((v) => !v.ok).map((v) => v.problemId).join(' ')}, ${result.seconds}s, ${result.cost.calls} calls, plan at ${JSON.stringify(plan.use)}`)
    } catch (e) {
      console.log(`${runId}: FAILED ${(e as Error).message}`)
    }
  }
}
