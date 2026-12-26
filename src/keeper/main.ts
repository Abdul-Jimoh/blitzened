import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { House } from '../drill/problems'
import { serviceUrl } from '../platform/gateway'
import { Box } from './box'
import { callsFile } from './calls'
import { drill, seed } from './commands'

const HOME = join(homedir(), 'blitzened')
const say = (line: string) => console.log(line)

/** Written by scripts/deploy.sh, which knows the stand-in's newest clean checkpoint. */
interface Settings { standin: string; checkpoint: string }

const [command, ...args] = process.argv.slice(2)
const openBox = async () => new Box(await serviceUrl('box'), callsFile(join(HOME, 'calls.jsonl')))

if (command === 'seed') {
  const dir = args[0] ?? join(HOME, 'sample-house')
  const papers = readdirSync(join(dir, 'papers')).map((name) => ({ name, text: readFileSync(join(dir, 'papers', name), 'utf8') }))
  await seed(await openBox(), JSON.parse(readFileSync(join(dir, 'house.json'), 'utf8')) as House, papers, say)
} else if (command === 'drill') {
  const settings = JSON.parse(readFileSync(join(HOME, 'settings.json'), 'utf8')) as Settings
  const restore = async () => {
    await promisify(execFile)('sprite-env', ['sprite', 'restore', settings.standin, settings.checkpoint], { timeout: 90_000 })
  }
  const done = await drill(await openBox(), { url: `http://drill--${settings.standin}.sprite.internal`, restore }, say, { record: args.includes('--record') })
  mkdirSync(join(HOME, 'runs'), { recursive: true })
  writeFileSync(join(HOME, 'runs', `${done.runId}.json`), JSON.stringify(done))
} else {
  console.error('usage: keeper seed [folder] | keeper drill [--record]')
  process.exitCode = 1
}
