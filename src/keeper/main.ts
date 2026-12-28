import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { parseArgs, promisify } from 'node:util'
import type { House } from '../drill/problems'
import { liveModel } from '../model/live'
import { serviceUrl } from '../platform/gateway'
import { Box } from './box'
import { type Call, callsFile } from './calls'
import { drill, seed } from './commands'
import { Ledger, MONEY } from './ledger'
import { paid } from './paid'
import { serve } from './serve'
import type { StandinDoor } from './standin'

const HOME = join(homedir(), 'blitzened')
const say = (line: string) => console.log(line)
const openLedger = () => new Ledger(join(HOME, 'money.db'))

/** Written by scripts/deploy.sh, which knows the stand-in's newest clean checkpoint. */
interface Settings { standin: string; checkpoint: string }

const standinDoor = (): StandinDoor => {
  const settings = JSON.parse(readFileSync(join(HOME, 'settings.json'), 'utf8')) as Settings
  return {
    url: `http://drill--${settings.standin}.sprite.internal`,
    restore: async () => { await promisify(execFile)('sprite-env', ['sprite', 'restore', settings.standin, settings.checkpoint], { timeout: 90_000 }) },
  }
}

/** Written whole and then given its name, so that the page never reads half a file. */
const keep = (folder: string, name: string, value: unknown) => {
  mkdirSync(join(HOME, folder), { recursive: true })
  const file = join(HOME, folder, name)
  writeFileSync(`${file}.part`, JSON.stringify(value))
  renameSync(`${file}.part`, file)
}

/** Mixed into visitors' addresses before they are hashed. Made here once and never sent anywhere. */
const salt = (): string => {
  const file = join(HOME, 'salt')
  if (!existsSync(file)) writeFileSync(file, randomBytes(24).toString('hex'), { mode: 0o600 })
  return readFileSync(file, 'utf8')
}

const { values: { record, home, port, 'no-money': noMoney }, positionals: [command, folder] } = parseArgs({ allowPositionals: true, options: { record: { type: 'boolean' }, home: { type: 'string' }, port: { type: 'string' }, 'no-money': { type: 'boolean' } } })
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
  const box = await openBox()
  const ledger = openLedger()
  const done = await paid(ledger, 'night', 'house', (limits) =>
    drill(box, standinDoor(), say, { limits, ...(record ? { record } : {}), ...(home ? { root: home } : {}) }))
  say(`it cost $${done.spent.usd.toFixed(4)}`)
  const { recording, ...told } = done
  keep('runs', `${done.runId}.json`, { ...done, calls: [...boxCalls, ...(done.calls ?? [])] })
  // Only drills of the sample house are shown on the public page.
  if (!home) keep('nights', `${done.runId}.json`, { ...told, calls: [...boxCalls, ...(done.calls ?? [])] })
} else if (command === 'serve') {
  const calls = callsFile(join(HOME, 'calls.jsonl'))
  // With --no-money the page behaves as it will on the day all the money is gone. For trying that out.
  const ledger = noMoney ? new Ledger(':memory:', { ...MONEY, day: 0, total: 0, backup: 0 }) : openLedger()
  const at = Number(port ?? 8080)
  serve({ app: HOME, nights: join(HOME, 'nights'), ledger, standin: standinDoor(), deepgram: () => serviceUrl('deepgram'), salt: salt(), log: say, calls }).listen(at, () => say(`the page is on port ${at}`))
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
  console.error('usage: keeper hello | keeper money | keeper seed [folder] [--home name] | keeper drill [--record] [--home name] | keeper serve [--port n] [--no-money]')
  process.exitCode = 1
}
