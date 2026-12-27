import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import type { House } from '../drill/problems'
import { liveModel } from '../model/live'
import { serviceUrl } from '../platform/gateway'
import { Box } from './box'
import { type Call, callsFile } from './calls'
import { drill, seed } from './commands'
import { Ledger } from './ledger'
import { paid } from './paid'

const HOME = join(homedir(), 'blitzened')
const say = (line: string) => console.log(line)
const openLedger = () => new Ledger(join(HOME, 'money.db'))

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
  const box = await openBox()
  const ledger = openLedger()
  const done = await paid(ledger, 'night', 'house', (limits) =>
    drill(box, { url: `http://drill--${settings.standin}.sprite.internal`, restore }, say, { limits, ...(record ? { record } : {}), ...(home ? { root: home } : {}) }))
  say(`it cost $${done.spent.usd.toFixed(4)}`)
  mkdirSync(join(HOME, 'runs'), { recursive: true })
  writeFileSync(join(HOME, 'runs', `${done.runId}.json`), JSON.stringify({ ...done, calls: [...boxCalls, ...(done.calls ?? [])] }))
} else if (command === 'hello') {
  // One tiny call, to see that the model answers and what it costs.
  const { text, spent } = await paid(openLedger(), 'visitor', 'builder', async (limits) => {
    const { model, spent } = liveModel({ ...limits, backupUsd: 0 }, (call) => say(`${call.provider} ${call.path} ${call.status}`))
    const reply = await model.ask({ key: 'hello', system: 'Answer in one word.', user: 'What colour is a clear sky at noon?', maxTokens: 500, schema: { name: 'colour', schema: { type: 'object', additionalProperties: false, required: ['colour'], properties: { colour: { type: 'string' } } } } })
    return { text: reply.text, spent: spent() }
  })
  say(`${text} for $${spent.usd.toFixed(6)}`)
} else if (command === 'money') {
  say(JSON.stringify(openLedger().standing()))
} else {
  console.error('usage: keeper hello | keeper money | keeper seed [folder] [--home name] | keeper drill [--record] [--home name]')
  process.exitCode = 1
}
