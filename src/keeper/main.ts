import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import type { House } from '../drill/problems'
import { serviceUrl } from '../platform/gateway'
import { Box } from './box'
import { type Call, callsFile } from './calls'
import { drill, seed } from './commands'

const HOME = join(homedir(), 'blitzened')
const say = (line: string) => console.log(line)

/** Written by scripts/deploy.sh, which knows the stand-in's newest clean checkpoint. */
interface Settings { standin: string; checkpoint: string }

const { values: { record, home }, positionals: [command, folder] } = parseArgs({ allowPositionals: true, options: { record: { type: 'boolean' }, home: { type: 'string' } } })
const boxCalls: Call[] = []
const openBox = async () => {
  const keep = callsFile(join(HOME, 'calls.jsonl'))
  return new Box(await serviceUrl('box'), (call) => {
    boxCalls.push(call)
    keep(call)
  })
}

if (command === 'seed') {
  const dir = folder ?? join(HOME, 'sample-house')
  const papers = readdirSync(join(dir, 'papers')).map((name) => ({ name, text: readFileSync(join(dir, 'papers', name), 'utf8') }))
  await seed(await openBox(), JSON.parse(readFileSync(join(dir, 'house.json'), 'utf8')) as House, papers, say, home)
} else if (command === 'drill') {
  const settings = JSON.parse(readFileSync(join(HOME, 'settings.json'), 'utf8')) as Settings
  const restore = async () => {
    await promisify(execFile)('sprite-env', ['sprite', 'restore', settings.standin, settings.checkpoint], { timeout: 90_000 })
  }
  const done = await drill(await openBox(), { url: `http://drill--${settings.standin}.sprite.internal`, restore }, say, { ...(record ? { record } : {}), ...(home ? { root: home } : {}) })
  mkdirSync(join(HOME, 'runs'), { recursive: true })
  writeFileSync(join(HOME, 'runs', `${done.runId}.json`), JSON.stringify({ ...done, calls: [...boxCalls, ...(done.calls ?? [])] }))
} else {
  console.error('usage: keeper seed [folder] [--home name] | keeper drill [--record] [--home name]')
  process.exitCode = 1
}
