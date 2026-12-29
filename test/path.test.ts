import { readFileSync, readdirSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeAll, fakeBox, listen } from './fakes'
import type { Paper } from '../src/core/types'
import type { House } from '../src/drill/problems'
import { Box } from '../src/keeper/box'
import type { Call } from '../src/keeper/calls'
import { drill, papersFrom, seed } from '../src/keeper/commands'
import { LOST_AFTER_MS } from '../src/keeper/ledger'
import { DrillFailed, drillOn, RUN_MS } from '../src/keeper/standin'
import { runOnePage } from '../src/keeper/visitor'
import type { Model } from '../src/model/model'
import { RecordedModel, type Recording } from '../src/model/recorded'
import { standinServer } from '../src/standin/server'

const data = join(import.meta.dirname, '..', 'data', 'sample-house')
const house = JSON.parse(readFileSync(join(data, 'house.json'), 'utf8')) as House
const papers: Paper[] = readdirSync(join(data, 'papers')).map((name) => ({ name, text: readFileSync(join(data, 'papers', name), 'utf8') }))
const recording = JSON.parse(readFileSync(join(import.meta.dirname, 'handwritten', 'sample-house.json'), 'utf8')) as Recording

afterEach(closeAll)

const limits = { usd: 0.1, backupUsd: 0 }

async function setUp(model: () => Model = () => new RecordedModel(recording, { repeat: true })) {
  const events: string[] = []
  const logs: string[] = []
  const calls: Call[] = []
  const fake = await fakeBox(events)
  const server = standinServer(() => ({ model: model(), spent: () => ({ usd: 0.01, backupUsd: 0 }) }), (line) => logs.push(line))
  server.on('request', (req) => events.push(`stand-in ${req.method} ${req.url}`))
  const standin = { url: await listen(server), restore: async () => void events.push('wipe') }
  const box = new Box(fake.base, (c) => calls.push(c), { waits: [0] })
  await seed(box, house, papers, () => {})
  events.length = 0
  return { events, logs, calls, fake, server, standin, box }
}

describe('from Box to the stand-in and back', () => {
  it('wipes the stand-in before any paper is read or sent', async () => {
    const { events, box, standin } = await setUp()
    await drill(box, standin, () => {}, { limits })
    expect(events.slice(0, 2)).toEqual(['stand-in GET /health', 'wipe'])
    expect(events.indexOf('stand-in POST /drill')).toBeGreaterThan(events.findIndex((e) => e.includes('/content')))
  })

  it('wakes a sleeping stand-in before the wipe, which a sleeping Sprite refuses', async () => {
    const { box, standin, server } = await setUp()
    let awake = false
    server.on('request', () => (awake = true))
    const restore = async () => {
      if (!awake) throw new Error('Sprite not running.')
    }
    await expect(drill(box, { ...standin, restore }, () => {}, { limits })).resolves.toMatchObject({ result: { daysCoped: 3 } })
  })

  it('keeps a second house apart from the first', async () => {
    const { box, standin } = await setUp()
    await seed(box, house, papers.slice(0, 2), () => {}, 'Another house')
    expect((await papersFrom(box, 'Another house')).papers).toHaveLength(2)
    expect((await papersFrom(box)).papers).toHaveLength(papers.length)
    await expect(drill(box, { ...standin, url: 'http://127.0.0.1:1', healthTimeoutMs: 0 }, () => {}, { limits, root: 'Another house' })).rejects.toThrow('did not answer')
  })

  it('files a report in Box that names day 4', async () => {
    const { fake, box, standin } = await setUp()
    const done = await drill(box, standin, () => {}, { limits, now: new Date('2026-12-27T02:03:04.005Z') })
    expect(done.reportName).toBe('2026-12-27-020304005.md')
    const [filed] = fake.reports()
    expect(filed?.name).toBe(done.reportName)
    expect(filed?.versions[0]).toContain('**Cause:** day 4. Pay the electricity bill.')
    expect(filed?.versions[0]).toContain('coped for 3 of 12 days')
  })

  it('makes a new version when the name exists', async () => {
    const { fake, box } = await setUp()
    const folder = await box.folder('Blitzened', 'house')
    expect(await box.upload(folder, 'note.md', 'one')).toBe('new')
    expect(await box.upload(folder, 'note.md', 'two')).toBe('version')
    expect(fake.items.filter((i) => i.name === 'note.md').map((i) => i.versions)).toEqual([['one', 'two']])
  })

  it('fails clearly and files nothing if the stand-in dies halfway', async () => {
    let asked = 0
    let server: Server | undefined
    const dying: Model = {
      ask: async (request) => {
        if (++asked === 3) server?.closeAllConnections()
        return new RecordedModel(recording, { repeat: true }).ask(request)
      },
    }
    const s = await setUp(() => dying)
    server = s.server
    await expect(drill(s.box, s.standin, () => {}, { limits })).rejects.toThrow('stopped before the drill was finished')
    expect(s.fake.reports()).toHaveLength(0)
  })

  it('files nothing if the drill itself fails', async () => {
    const { fake, box, standin } = await setUp(() => new RecordedModel({}))
    await expect(drill(box, standin, () => {}, { limits })).rejects.toThrow('the drill failed on the stand-in')
    expect(fake.reports()).toHaveLength(0)
  })

  it('logs no paper text on the stand-in, and no ids in the keeper’s call log', async () => {
    const { logs, calls, box, standin } = await setUp()
    await drill(box, standin, () => {}, { limits })
    const lines = papers.flatMap((p) => p.text.split('\n')).map((l) => l.trim()).filter((l) => l.length > 8)
    expect(logs.length).toBeGreaterThan(1)
    for (const l of lines) expect(logs.join('\n')).not.toContain(l)
    expect(calls.length).toBeGreaterThan(10)
    for (const c of calls) {
      expect(c.path).not.toMatch(/\/\d+(\/|$)/)
      expect(c.status).toBeLessThan(300)
    }
  })

  it('logs no paper text when a drill fails with some of it in the error', async () => {
    const secret = 'The key safe code is 4471.'
    const { logs, box, standin } = await setUp(() => ({ ask: async () => { throw new Error(`could not read: ${secret}`) } }))
    await expect(drill(box, standin, () => {}, { limits })).rejects.toThrow('the drill failed on the stand-in')
    expect(logs.at(-1)).toMatch(/^drill failed/)
    expect(logs.join('\n')).not.toContain('4471')
  })

  it('does not send a file to Box twice when Box itself fails, since the first may have been kept', async () => {
    let writes = 0
    const base = await listen(createServer((req, res) => {
      if (req.method === 'POST') writes++
      req.resume().on('end', () => res.writeHead(req.method === 'POST' ? 503 : 200, { 'content-type': 'application/json' }).end(req.method === 'POST' ? '{"error":"busy"}' : '{"entries":[],"total_count":0}'))
    }))
    await expect(new Box(base, () => {}, { waits: [0, 0] }).upload('0', 'a.txt', 'a')).rejects.toThrow('503')
    expect(writes).toBe(1)
  })

  it('refuses anything that is not a drill', async () => {
    const { standin } = await setUp()
    expect((await fetch(`${standin.url}/drill`, { method: 'POST', body: '{"papers":"all"}' })).status).toBe(400)
    // Without a limit on what it may cost, or with one that is far too high, it isn't a drill either.
    for (const limits of [undefined, { usd: 5, backupUsd: 0 }, { usd: -1, backupUsd: 0 }]) {
      expect((await fetch(`${standin.url}/drill`, { method: 'POST', body: JSON.stringify({ papers, ...house, limits }) })).status).toBe(400)
    }
    expect((await fetch(`${standin.url}/papers`)).status).toBe(404)
  })
})

describe('a run that hangs', () => {
  const hanging: Model = { ask: () => new Promise(() => {}) }
  /** Every limit on a whole run is up after a moment. The short ones, for a single request, stay as they are. */
  const soon = (ms: number) => {
    const real = AbortSignal.timeout.bind(AbortSignal)
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((asked) => real(asked >= RUN_MS.visitor ? ms : asked))
  }
  afterEach(() => void vi.restoreAllMocks())

  it('is over, page taken off and all, before the ledger lets the next one in', () => {
    const [reset, wake] = [90_000, 60_000]
    expect(RUN_MS.visitor + reset + wake + reset).toBeLessThan(LOST_AFTER_MS)
    expect(RUN_MS.night + reset).toBeLessThan(LOST_AFTER_MS)
  })
  it('of a visitor is broken off, and their page taken off the machine', async () => {
    soon(100)
    const { events, standin } = await setUp(() => hanging)
    await expect(runOnePage(standin, papers[0]!, '2026-12-30', limits)).rejects.toThrow('stopped before the drill was finished')
    expect(events.filter((e) => e === 'wipe')).toHaveLength(2)
  })
  it('of a night is broken off too', async () => {
    soon(300)
    const { fake, box, standin } = await setUp(() => hanging)
    await expect(drill(box, standin, () => {}, { limits })).rejects.toThrow('stopped before the drill was finished')
    expect(fake.reports()).toHaveLength(0)
  })
  it('keeps the night’s result if only a trial of a question hangs, and touches the machine no more', async () => {
    soon(1_000)
    let drills = 0
    const { events, box, standin } = await setUp(() => (drills++ === 0 ? new RecordedModel(recording, { repeat: true }) : hanging))
    const done = await drill(box, standin, () => {}, { limits, tryOut: 3 })
    expect(done).toMatchObject({ result: { daysCoped: 3 }, tried: [] })
    expect(events.filter((e) => e === 'wipe')).toHaveLength(2)
    // The one that hung may have cost all it was allowed. The others never began.
    expect(done.spent.usd).toBeCloseTo(0.01 + 0.03, 9)
  })
})

it('a drill that fails waits for the calls already sent, counts them, and sends no more', async () => {
  let billed = 0
  let failed = false
  let late = 0
  const model: Model = {
    async ask({ key }) {
      if (failed) late++
      const reply = (value: object) => { billed += 0.001; return { text: JSON.stringify(value), inputTokens: 1, outputTokens: 1, usd: 0.001 } }
      if (key === 'problems') return reply({ problems: [] })
      if (key === 'steps:basic-heating') { failed = true; throw new Error('no more') }
      if (key !== 'steps:basic-way-in') await new Promise((r) => setTimeout(r, 30))
      return reply({ steps: [], outcome: 'stopped short', stoppedBy: { what: 'a key', source: { paper: '', quote: '' } } })
    },
  }
  const url = await listen(standinServer(() => ({ model, spent: () => ({ usd: billed, backupUsd: 0 }) }), () => {}))
  const e = await drillOn({ url, restore: async () => {} }, { papers, ...house, limits }).then(() => null, (e: DrillFailed) => e)
  expect(e).toBeInstanceOf(DrillFailed)
  const said = e!.spent.usd
  await new Promise((r) => setTimeout(r, 80))
  expect(billed).toBeCloseTo(said, 9)
  // The three jobs beside the one that failed were sent before it, or in the same breath.
  expect(late).toBeLessThanOrEqual(3)
  expect(said).toBeGreaterThan(0.003)
})
