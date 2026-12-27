/**
 * Several drills at once on the real stand-in, straight from files, for measuring. Runs on the keeper.
 * Wakes and wipes the stand-in once. The official runs go through Box and a wipe each time; these don't.
 * Usage: node trial.mjs <folder of houses> <drills of each>
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { drillOn, waitUntilHealthy } from '../src/keeper/standin'

const [root = '', count = '1'] = process.argv.slice(2)
const { standin, checkpoint } = JSON.parse(readFileSync(join(homedir(), 'blitzened', 'settings.json'), 'utf8')) as { standin: string; checkpoint: string }
const url = `http://drill--${standin}.sprite.internal`
const door = { url, restore: async () => {} }
await waitUntilHealthy(door)
await promisify(execFile)('sprite-env', ['sprite', 'restore', standin, checkpoint], { timeout: 90_000 })
await waitUntilHealthy(door)

mkdirSync(join(root, 'out'), { recursive: true })
const jobs = readdirSync(root).filter((n) => n !== 'out').flatMap((name) => Array.from({ length: Number(count) }, (_, i) => ({ name, i: i + 1 })))
const AT_ONCE = 6
let next = 0
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < jobs.length) {
    const { name, i } = jobs[next++]!
    const dir = join(root, name)
    const papers = readdirSync(join(dir, 'papers')).sort((a, b) => a.localeCompare(b)).map((f) => ({ name: f, text: readFileSync(join(dir, 'papers', f), 'utf8') }))
    // Jobs from an earlier run, to try only some of them again.
    const again = existsSync(join(dir, 'again.json')) ? JSON.parse(readFileSync(join(dir, 'again.json'), 'utf8')) : {}
    const runId = `${name}-${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}-${i}`
    try {
      const done = await drillOn(door, { papers, ...JSON.parse(readFileSync(join(dir, 'house.json'), 'utf8')), ...again, record: true })
      writeFileSync(join(root, 'out', `${runId}.json`), JSON.stringify({ runId, reportName: '', calls: [], ...done }))
      console.log(`${runId}: coped ${done.result.daysCoped}, ${done.result.seconds}s, $${done.result.cost.usd.toFixed(4)}`)
    } catch (e) {
      console.log(`${runId}: FAILED ${(e as Error).message}`)
    }
  }
}))
