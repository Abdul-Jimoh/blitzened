import { afterEach, describe, expect, it, vi } from 'vitest'
import { highestPrice } from '../src/model/anthropic'
import { BackupModel, CappedModel, OutOfMoney, Purse } from '../src/model/capped'
import { liveModel } from '../src/model/live'
import { type Model, ModelError, type ModelReply, type ModelRequest } from '../src/model/model'

const request: ModelRequest = { key: 'k', system: 's', user: 'u', schema: { name: 'n', schema: {} }, maxTokens: 10_000 }
const MOST = highestPrice(request)
const reply = (usd: number): ModelReply => ({ text: '{}', inputTokens: 1, outputTokens: 1, usd })
const later = () => new Promise((resolve) => setTimeout(resolve, 1))

function fake(...turns: (ModelReply | Error)[]): Model & { asked: number } {
  return {
    asked: 0,
    async ask() {
      const turn = turns[Math.min(this.asked, turns.length - 1)]!
      this.asked += 1
      await later()
      if (turn instanceof Error) throw turn
      return turn
    },
  }
}

describe('a run’s purse', () => {
  it('is never overspent, however many calls are made at once and however dear each turns out', async () => {
    const purse = new Purse(MOST * 7.5)
    const model = fake(reply(MOST))
    const results = await Promise.allSettled(Array.from({ length: 200 }, () => new CappedModel(model, [purse]).ask(request)))
    expect(model.asked).toBe(7)
    expect(purse.spent).toBeCloseTo(MOST * 7, 9)
    const refused = results.filter((r) => r.status === 'rejected')
    expect(refused).toHaveLength(193)
    for (const r of refused) expect(r.reason).toBeInstanceOf(OutOfMoney)
  })
  it('lets a call wait for the ones before it, which mostly cost far less than they might', async () => {
    const purse = new Purse(MOST * 1.5)
    const model = fake(reply(MOST / 100))
    await Promise.all(Array.from({ length: 30 }, () => new CappedModel(model, [purse]).ask(request)))
    expect(model.asked).toBe(30)
    expect(purse.spent).toBeCloseTo(MOST * 0.3, 9)
  })
  it('turns a call down without making it when its highest price does not fit', async () => {
    const model = fake(reply(0))
    await expect(new CappedModel(model, [new Purse(MOST * 0.99)]).ask(request)).rejects.toBeInstanceOf(OutOfMoney)
    expect(model.asked).toBe(0)
  })
  it('gives back what it held when a second purse is too small', async () => {
    const run = new Purse(MOST * 1.2)
    await expect(new CappedModel(fake(reply(0)), [run, new Purse(0)]).ask(request)).rejects.toBeInstanceOf(OutOfMoney)
    await new CappedModel(fake(reply(0)), [run]).ask(request)
    expect(run.spent).toBe(0)
  })
})

describe('a call that fails', () => {
  it('is asked again after a passing fault, and the fault costs nothing', async () => {
    const purse = new Purse(1)
    const model = fake(new ModelError('busy', 529), new ModelError('busy', 429), reply(0.001))
    await new CappedModel(model, [purse], [0, 0]).ask(request)
    expect(model.asked).toBe(3)
    expect(purse.spent).toBeCloseTo(0.001, 9)
  })
  it('counts a lost reply at its highest price, and is asked again only once', async () => {
    const purse = new Purse(1)
    const model = fake(new ModelError('lost'))
    await expect(new CappedModel(model, [purse], [0, 0, 0]).ask(request)).rejects.toThrow('lost')
    expect(model.asked).toBe(2)
    expect(purse.spent).toBeCloseTo(MOST * 2, 9)
  })
  it('is not asked again when it was refused', async () => {
    const model = fake(new ModelError('no credit', 402))
    await expect(new CappedModel(model, [new Purse(1)], [0]).ask(request)).rejects.toThrow('no credit')
    expect(model.asked).toBe(1)
  })
})

describe('the backup', () => {
  it('takes over for good when the first model fails', async () => {
    const first = fake(new ModelError('no credit', 402))
    const second = fake(reply(0))
    const model = new BackupModel(first, second)
    await model.ask(request)
    await model.ask(request)
    expect([first.asked, second.asked]).toEqual([1, 2])
    expect(model.gaveUp).toBe('no credit')
  })
  it('is not a way round the limit', async () => {
    const second = fake(reply(0))
    await expect(new BackupModel(new CappedModel(fake(reply(0)), [new Purse(0)]), second).ask(request)).rejects.toBeInstanceOf(OutOfMoney)
    expect(second.asked).toBe(0)
  })
  it('is left alone while the first model works', async () => {
    const second = fake(reply(0))
    await new BackupModel(fake(reply(0)), second).ask(request)
    expect(second.asked).toBe(0)
  })
})

describe('the live product’s model', () => {
  const connections = ['openrouter', 'claude'].map((name) => ({ provider: 'custom_api', display_name: name, gateway_base_url: `http://${name}` }))
  const answers = (claude: () => Response) => vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/list')) return Response.json({ connections, restricted: [] })
    if (url.startsWith('http://claude')) return claude()
    return Response.json({ choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.002 } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('pays Anthropic, and says so', async () => {
    answers(() => Response.json({ content: [{ type: 'text', text: '{}' }], usage: { input_tokens: 0, output_tokens: 2_000 } }))
    const calls: string[] = []
    const { model, spent } = liveModel({ usd: 0.1, backupUsd: 0.1 }, (call) => calls.push(call.provider))
    await model.ask(request)
    expect(spent()).toEqual({ usd: 0.001, backupUsd: 0 })
    expect(calls).toEqual(['claude'])
  })
  it('counts a reply that doesn’t say what it cost at its highest price', async () => {
    answers(() => Response.json({ content: [{ type: 'text', text: '{}' }], usage: { input_tokens: 10 } }))
    vi.useFakeTimers()
    const { model, spent } = liveModel({ usd: 0.1, backupUsd: 0 }, () => {})
    const asked = expect(model.ask(request)).rejects.toThrow()
    await vi.runAllTimersAsync()
    await asked
    vi.useRealTimers()
    expect(spent().usd).toBeCloseTo(MOST * 2, 9)
  })
  it('uses OpenRouter when the Claude credit runs out, inside its own share', async () => {
    answers(() => new Response('{"error":{"type":"billing_error"}}', { status: 402 }))
    const { model, spent } = liveModel({ usd: 0.1, backupUsd: 0.1 }, () => {})
    await model.ask(request)
    expect(spent()).toMatchObject({ usd: 0.002, backupUsd: 0.002 })
    expect(spent().gaveUp).toContain('402')
    const none = liveModel({ usd: 0.1, backupUsd: 0 }, () => {})
    await expect(none.model.ask(request)).rejects.toBeInstanceOf(OutOfMoney)
  })
})
