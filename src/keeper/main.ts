import { execFile, spawn } from 'node:child_process'
import { existsSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { parseArgs, promisify } from 'node:util'
import type { House } from '../drill/problems'
import { liveModel } from '../model/live'
import { serviceUrl } from '../platform/gateway'
import { Box } from './box'
import { type Call, callsFile } from './calls'
import { writeDown } from './deepgram'
import { drill, fileAnswer, ROOT, seed } from './commands'
import { Ledger, MONEY } from './ledger'
import { missed, night, oncePer } from './night'
import { ownerServer } from './owner'
import { paid, Refused } from './paid'
import { serve } from './serve'
import type { StandinDoor } from './standin'
import { HomeState, writeWhole } from './state'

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

/** Made here once. Only the front key ever leaves: it is given to the server in front, which proves with it that it may speak for a visitor. */
const secret = (name: string): string => {
  const file = join(HOME, name)
  if (!existsSync(file)) writeFileSync(file, randomBytes(24).toString('hex'), { mode: 0o600 })
  return readFileSync(file, 'utf8')
}

const stateOf = (root: string) => new HomeState(join(HOME, 'homes', root.toLowerCase().replace(/[^a-z0-9]+/g, '-')))
const site = (name: string) => join(HOME, 'site', name)

/** The Sprite sleeps half a minute after its last visitor leaves. A drill has to be allowed to finish. */
const keepAwake = async <T>(work: () => Promise<T>): Promise<T> => {
  const tell = (...args: string[]) => promisify(execFile)('sprite-env', ['keep-awake', ...args], { timeout: 10_000 }).catch(() => say('could not ask the Sprite to stay awake'))
  await tell('--for', '20m')
  return work().finally(() => tell('--release'))
}

const { values: { record, home, port, again, began, 'no-money': noMoney }, positionals: [command, folder] } = parseArgs({ allowPositionals: true, options: { record: { type: 'boolean' }, home: { type: 'string' }, port: { type: 'string' }, again: { type: 'boolean' }, began: { type: 'string' }, 'no-money': { type: 'boolean' } } })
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
  writeWhole(join(HOME, 'runs', `${done.runId}.json`), { ...done, calls: [...boxCalls, ...(done.calls ?? [])] })
} else if (command === 'night') {
  const root = home ?? ROOT
  const end = await keepAwake(() => night({ ledger: openLedger(), box: openBox, standin: standinDoor(), state: stateOf(root), root, say, calls: boxCalls, began: began === 'scheduled' || began === 'made up' ? began : 'by hand', ...(again ? { again } : {}) }))
  if (end.ran) say(`it cost $${end.ran.spent.usd.toFixed(4)}`)
  else {
    say(`no drill: ${end.why}`)
    process.exitCode = end.why === 'done already' ? 0 : 1
  }
} else if (command === 'serve') {
  const calls = callsFile(join(HOME, 'calls.jsonl'))
  // With --no-money the page behaves as it will on the day all the money is gone. For trying that out.
  const ledger = noMoney ? new Ledger(':memory:', { ...MONEY, day: 0, total: 0, backup: 0 }) : openLedger()
  const at = Number(port ?? 8080)
  const state = stateOf(ROOT)
  let onVisit = () => {}
  if (!noMoney) {
    // If the schedule missed a night, the first visitor to wake the Sprite sets it going. In its own process, so the page stays quick.
    const catchUp = oncePer(10 * 60_000, () => {
      if (!missed(state)) return
      say('a night was missed, so the drill runs now')
      const to = openSync(join(HOME, 'night.log'), 'a')
      spawn(process.execPath, [process.argv[1]!, 'night', '--began', 'made up'], { detached: true, stdio: ['ignore', to, to] }).unref()
    })
    setTimeout(catchUp, 5_000)
    onVisit = catchUp
  }
  serve({ app: HOME, nights: state.nightsFolder, ledger, standin: standinDoor(), deepgram: () => serviceUrl('deepgram'), salt: secret('salt'), frontKey: secret('front-key'), log: say, calls, onVisit: () => onVisit() }).listen({ port: at, backlog: 4096 }, () => say(`the page is on port ${at}`))
} else if (command === 'owner') {
  const root = home ?? ROOT
  const state = stateOf(root)
  const ledger = openLedger()
  const calls = callsFile(join(HOME, 'calls.jsonl'))
  const at = Number(port ?? 8081)
  ownerServer({
    state, key: secret('owner-key'), log: say,
    folders: { assets: site('assets'), fonts: site('fonts'), pictures: site('pictures'), house: site('house'), sound: site('sound') },
    file: async (ask, said, how) => fileAnswer(await openBox(), { ask }, said, { root, how }),
    run: (tell) => keepAwake(() => night({ ledger, box: openBox, standin: standinDoor(), state, root, say: tell, again: true })),
    mayRun: () => ledger.refusal('night', root) === null,
    listen: (audio, type) => paid(ledger, 'voice', `owner ${root}`, async () => writeDown(await serviceUrl('deepgram'), audio, type, calls))
      .then(({ text }) => (text ? { ok: true as const, text } : { ok: false as const, why: 'failed' as const }), (e) => ({ ok: false as const, why: e instanceof Refused ? e.why : 'failed' as const })),
  }).listen(at, () => say(`the owner's page is on port ${at}`))
} else if (command === 'owner-link') {
  say(`/?key=${secret('owner-key')}`)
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
  console.error('usage: keeper hello | keeper money | keeper seed [folder] [--home name] | keeper drill [--record] [--home name] | keeper night [--again] [--home name] | keeper serve [--port n] [--no-money] | keeper owner [--home name] | keeper owner-link')
  process.exitCode = 1
}
