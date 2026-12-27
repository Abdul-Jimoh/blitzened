import { readFileSync, readdirSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Paper } from '../src/core/types'
import type { House } from '../src/drill/problems'
import { Box } from '../src/keeper/box'
import type { Call } from '../src/keeper/calls'
import { drill, papersFrom, seed } from '../src/keeper/commands'
import type { Model } from '../src/model/model'
import { RecordedModel, type Recording } from '../src/model/recorded'
import { standinServer } from '../src/standin/server'

const data = join(import.meta.dirname, '..', 'data', 'sample-house')
const house = JSON.parse(readFileSync(join(data, 'house.json'), 'utf8')) as House
const papers: Paper[] = readdirSync(join(data, 'papers')).map((name) => ({ name, text: readFileSync(join(data, 'papers', name), 'utf8') }))
const recording = JSON.parse(readFileSync(join(import.meta.dirname, 'handwritten', 'sample-house.json'), 'utf8')) as Recording

const open: Server[] = []
afterEach(() => {
  for (const s of open.splice(0)) {
    s.closeAllConnections()
    s.close()
  }
})
async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  open.push(server)
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

interface Stored { id: string; name: string; type: 'file' | 'folder'; parent: string; versions: string[] }

/** Behaves as the Box connector did when probed, including its one failed answer after a long sleep. */
async function fakeBox(events: string[]) {
  const items: Stored[] = []
  let asleep = true
  const add = (type: Stored['type'], name: string, parent: string, text?: string) => {
    const item = { id: String(items.length + 1), name, type, parent, versions: text === undefined ? [] : [text] }
    items.push(item)
    return item
  }
  const base = await listen(createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (asleep) {
      asleep = false
      return json(500, { error: 'gateway error: :oauth_unreachable' })
    }
    const path = new URL(req.url!, 'http://box').pathname
    events.push(`${req.method} ${path}`)
    const list = path.match(/^\/2\.0\/folders\/(\d+)\/items$/)
    if (list) {
      const entries = items.filter((i) => i.parent === list[1])
      return json(200, { entries, total_count: entries.length })
    }
    if (path === '/2.0/folders') {
      const { name, parent } = JSON.parse(Buffer.concat(chunks).toString())
      return json(201, add('folder', name, parent.id))
    }
    const content = path.match(/^\/2\.0\/files\/(\d+)\/content$/)
    if (content) return res.writeHead(200).end(items.find((i) => i.id === content[1])!.versions.at(-1))
    const form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': req.headers['content-type']! } }).formData()
    const text = await (form.get('file') as File).text()
    const version = path.match(/^\/upload\/files\/(\d+)\/content$/)
    if (version) {
      items.find((i) => i.id === version[1])!.versions.push(text)
      return json(201, {})
    }
    const { name, parent } = JSON.parse(form.get('attributes') as string)
    if (items.some((i) => i.parent === parent.id && i.name === name)) return json(409, { code: 'item_name_in_use' })
    return json(201, { entries: [add('file', name, parent.id, text)] })
  }))
  return { base, items, reports: () => items.filter((i) => i.type === 'file' && /^\d{4}-/.test(i.name)) }
}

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
