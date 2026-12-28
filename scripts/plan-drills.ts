/**
 * Drills on the builder's computer through Claude Code, for testing without spending the live product's credit.
 * The prompts, checks and score are the ones the Sprites run. Box, the Sprites and the wipe are not part of it.
 * Usage: npm run plan-drills -- <drills of each> <house>...
 * A house that already has its drills is left alone, so a check that was cut off carries on where it stopped. AT_ONCE runs several houses together.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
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
const done = (name: string) => readdirSync(out).filter((f) => f.startsWith(`${name}-2`)).length
const waiting = Array.from({ length: Number(count) }, (_, i) => houses.filter((name) => done(name) <= i).map((name) => ({ i: i + 1, name }))).flat()
await Promise.all(Array.from({ length: Number(process.env.AT_ONCE ?? 1) }, async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const { i, name } = next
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
}))
