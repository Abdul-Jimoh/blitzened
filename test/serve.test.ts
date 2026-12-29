import { recordingOf } from '../src/page/recording'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Ledger, MONEY } from '../src/keeper/ledger'
import { serve } from '../src/keeper/serve'
import type { SavedPage } from '../src/page/data'

const ROOT = join(import.meta.dirname, '..')
const APP = mkdtempSync(join(tmpdir(), 'blitzened-page-'))
const NIGHTS = join(APP, 'nights')
const saved = (JSON.parse(readFileSync(join(ROOT, 'data', 'public', 'pages.json'), 'utf8')) as SavedPage[])[0]!
const SECRET = 'The spare key is under the blue pot by the back door.'
const open: Server[] = []
const at = async (server: Server) => { open.push(server); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); return `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
afterAll(() => { for (const s of open) { s.closeAllConnections(); s.close() } })

let onDrill: (req: IncomingMessage, res: ServerResponse) => void
let onListen: RequestListener
let onHealth: () => void
let onReset: () => void
let restored = 0
let logged: string[] = []
const finish = (res: ServerResponse) => res.end(`${JSON.stringify({ type: 'result', result: saved.result, spent: { usd: 0.0123, backupUsd: 0 } })}\n`)

beforeEach(() => {
  restored = 0
  logged = []
  onDrill = (_, res) => finish(res)
  onHealth = () => {}
  onReset = () => {}
  onListen = (_, res) => res.end(JSON.stringify({ metadata: { duration: 6 }, results: { channels: [{ alternatives: [{ transcript: 'Ines is on 555 0147.' }] }] } }))
})

async function page(money: Partial<typeof MONEY> = {}, now = new Date()) {
  if (!existsSync(join(APP, 'public'))) { cpSync(join(ROOT, 'data', 'public'), join(APP, 'public'), { recursive: true }); mkdirSync(NIGHTS) }
  const standin = await at(createServer((req, res) => {
    if (req.url !== '/health') return onDrill(req, res)
    onHealth()
    res.end('{}')
  }))
  const deepgram = await at(createServer((req, res) => onListen(req, res)))
  const ledger = new Ledger(':memory:', { ...MONEY, judges: 0, ...money })
  const url = await at(serve({ app: APP, nights: NIGHTS, ledger, standin: { url: standin, restore: async () => { onReset(); restored++ } }, deepgram: async () => deepgram, salt: 'salt', log: (l) => logged.push(l), now: () => now }))
  const over = async (who = '1.2.3.4') => {
    const r = await fetch(`${url}/api/run-me-over`, { method: 'POST', headers: { 'x-forwarded-for': who }, body: JSON.stringify({ name: 'Vera.md', text: SECRET }) })
    const lines = (await r.text()).trim().split('\n').map((l) => JSON.parse(l) as { type: string; why?: string; outcome?: { saved?: string; log: { what: string }[] } })
    return { status: r.status, last: lines.at(-1)! }
  }
  const say = async (who = '1.2.3.4') => (await fetch(`${url}/api/voice`, { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-forwarded-for': who }, body: recordingOf(new Float32Array(4000)) })).json() as Promise<{ ok: boolean; text?: string; why?: string }>
  return { url, ledger, over, say }
}

it('sends no recording on that calls itself anything but plain sound', async () => {
  let asked = 0
  onListen = (_, res) => { asked++; res.end('{}') }
  const { url, ledger } = await page()
  for (const type of ['audio/mpeg', 'audio/ogg', 'audio/wav; codecs=mp3']) {
    const r = await fetch(`${url}/api/voice`, { method: 'POST', headers: { 'content-type': type }, body: recordingOf(new Float32Array(4000)) })
    expect(await r.json()).toEqual({ ok: false, why: 'failed' })
  }
  expect(asked).toBe(0)
  expect(ledger.standing().today).toBe(0)
})

describe('a real run', () => {
  it('resets the machine before and after, says so, and is counted at what it cost', async () => {
    const { over, ledger } = await page()
    const { last } = await over()
    expect(last.type).toBe('outcome')
    expect(last.outcome!.saved).toBeUndefined()
    expect(last.outcome!.log.map((l) => l.what)).toEqual(['Page handed over', 'Machine reset, page gone'])
    expect(restored).toBe(2)
    expect(ledger.standing().today).toBeCloseTo(0.0123, 9)
  })
  it('wakes a machine that fell asleep after the drill, which refuses the reset until then', async () => {
    let awake = false
    onHealth = () => { awake = true }
    onReset = () => { if (!awake) throw new Error('Sprite not running.') }
    onDrill = (_, res) => { awake = false; finish(res) }
    const { over } = await page()
    expect((await over()).last.outcome!.log.map((l) => l.what)).toEqual(['Page handed over', 'Machine reset, page gone'])
    expect(restored).toBe(2)
  })
  it('that breaks off says so when the page could not be taken off the machine again', async () => {
    let handedOver = false
    onReset = () => { if (handedOver) throw new Error('no answer') }
    onDrill = (req) => { handedOver = true; req.socket.destroy() }
    const { over } = await page()
    expect((await over()).last).toMatchObject({ type: 'instead', why: 'This run could not be finished. The reset could not be confirmed, so the machine is reset again before anybody else uses it.' })
    expect(logged).toContain("the reset after a visitor's run could not be confirmed")
  })
  it('is had twice a day, and the third time a saved run plays', async () => {
    const { over } = await page()
    await over(); await over()
    const { last } = await over()
    expect(last).toMatchObject({ type: 'instead', why: 'You have had your two runs for today.' })
    expect(last.outcome!.saved).toMatch(/^Saved run/)
    expect((await over('5.6.7.8')).last.type).toBe('outcome')
  })
})

describe('when a run can not be made', () => {
  it.each([
    ['there is no money at all', { total: 0, day: 0, backup: 0 }],
    ["today's money is gone", { day: 0.1 }],
  ])('%s: every page still opens, and a labelled saved run plays', async (_, money) => {
    const { url, over } = await page(money)
    for (const path of ['/', '/report', '/take-a-page-out?without=start-here.md', '/run-me-over', '/papers/start-here.md', '/can-you-trust-it', '/how-it-works', '/api/without?without=start-here.md']) expect((await fetch(url + path)).status, path).toBe(200)
    const { status, last } = await over()
    expect(status).toBe(200)
    expect(last.type).toBe('instead')
    expect(last.outcome!.saved).toMatch(/^Saved run/)
    expect(restored).toBe(0)
  })
  it('because the credit ran out half way: a saved run plays, the machine is still reset, and what was spent is counted', async () => {
    onDrill = (_, res) => res.end(`${JSON.stringify({ type: 'error', message: `credit balance is too low, near "${SECRET}"`, spent: { usd: 0.004, backupUsd: 0 } })}\n`)
    const { over, ledger } = await page()
    expect((await over()).last).toMatchObject({ type: 'instead', why: 'This run could not be finished.' })
    expect(restored).toBe(2)
    expect(ledger.standing().today).toBeCloseTo(0.004, 9)
    // Nothing of the page may be left behind, not even in an error message.
    expect(logged.join()).not.toContain('blue pot')
    expect(JSON.stringify((ledger as unknown as { db: DatabaseSync }).db.prepare('SELECT * FROM runs').all())).not.toContain('blue pot')
  })
  it('because the machine went away: the same', async () => {
    onDrill = (req) => req.socket.destroy()
    const { over } = await page()
    expect((await over()).last).toMatchObject({ type: 'instead', why: 'This run could not be finished.' })
  })
})

describe('an answer said aloud', () => {
  it('is written down and counted', async () => {
    const { say, ledger } = await page()
    expect(await say()).toEqual({ ok: true, text: 'Ines is on 555 0147.' })
    expect(ledger.standing().today).toBeCloseTo(0.001, 9)
  })
  it('is refused in plain terms when the day is used up, or by the ninth try', async () => {
    expect(await (await page({ day: 0 })).say()).toEqual({ ok: false, why: 'day' })
    const { say } = await page()
    for (let i = 0; i < MONEY.voiceTries; i++) await say()
    expect(await say()).toEqual({ ok: false, why: 'tries' })
  })
  it('is not an error when Deepgram is', async () => {
    onListen = (_, res) => void res.writeHead(402).end('no credit')
    expect(await (await page()).say()).toEqual({ ok: false, why: 'failed' })
  })
})

it('a night that the keeper adds becomes the one the page tells', async () => {
  const { url } = await page()
  const night = JSON.parse(readFileSync(join(ROOT, 'data', 'public', 'nights.json'), 'utf8'))[0] as { runId: string }
  writeFileSync(join(NIGHTS, 'x.json'), JSON.stringify({ ...night, runId: '2026-12-30-020000000' }))
  expect(await (await fetch(`${url}/report`)).text()).toContain('Wednesday 30 December')
})
