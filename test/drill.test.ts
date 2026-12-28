import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type AnswerKey, grade } from '../src/core/score'
import type { DrillResult, Paper } from '../src/core/types'
import type { House } from '../src/drill/problems'
import { runDrill } from '../src/drill/run'
import { GatewayModel, requestBody } from '../src/model/gateway'
import type { ModelRequest } from '../src/model/model'
import { RecordedModel, type Recording } from '../src/model/recorded'

const at = (...path: string[]) => join(import.meta.dirname, ...path)
const json = <T>(...path: string[]) => JSON.parse(readFileSync(at(...path), 'utf8')) as T
const papersDir = at('..', 'data', 'sample-house', 'papers')
const papers: Paper[] = readdirSync(papersDir).map((name) => ({ name, text: readFileSync(join(papersDir, name), 'utf8') }))
const house = json<House>('..', 'data', 'sample-house', 'house.json')
const key = json<AnswerKey>('..', 'data', 'answers', 'sample-house.json')
const recorded = (...names: string[]) => new RecordedModel(Object.assign({}, ...names.map((n) => json<Recording>('handwritten', `${n}.json`))) as Recording, { repeat: true })

const drill = (model: RecordedModel, more: object = {}) => runDrill({ house, papers, model, ...more })
const verdict = (r: DrillResult, id: string) => r.verdicts.find((v) => v.problemId === id)

describe('a drill on the sample house', () => {
  it('stops at 3 of 12, on all five gaps, with the right kind and no false alarm', async () => {
    const r = await drill(recorded('sample-house'))
    expect(r.daysCoped).toBe(3)
    expect(grade(r, key)).toEqual({ found: ['H1', 'H2', 'H3', 'H4', 'H5'], missed: [], wrongDay: [], falseAlarms: [], inventedCrises: [] })
    const kinds = r.verdicts.filter((v) => v.stuck).map((v) => [v.day, v.stuck?.kind])
    expect(kinds).toEqual(key.hidden.map((h) => [h.day, h.kind]))
  })

  it('drops crises about things the home does not have, and says why', async () => {
    const r = await drill(recorded('sample-house'))
    const why = Object.fromEntries(r.dropped.map((d) => [d.problem.thing, d.reason]))
    expect(why['car']).toBe('the papers say the car is gone')
    expect(why['dog']).toBe("the papers say the dog is a neighbour's")
    expect(r.problems.some((p) => /car|dog/.test(p.thing))).toBe(false)
  })

  it('catches a payment that skips the account number and a phone number posing as the club number', async () => {
    const r = await drill(recorded('sample-house'))
    expect(verdict(r, 'd4-payment')?.stuck?.what).toBe('the account number')
    expect(verdict(r, 'd6-court')?.stuck?.what).toBe('the club number')
  })

  it('asks once more after a malformed reply, and counts both calls', async () => {
    const model = recorded('sample-house')
    const r = await drill(model)
    expect(model.asked.filter((a) => a.key === 'steps:d4-ball')).toHaveLength(2)
    expect(verdict(r, 'd4-ball')?.ok).toBe(true)
    expect(r.cost.calls).toBe(model.asked.length)
    expect(r.cost.usd).toBeCloseTo(model.asked.length * 0.0004)
  })

  it('sends a mislabelled job back once, and never bends the check for it', async () => {
    const base = json<Recording>('handwritten', 'sample-house.json')
    const good = base['problems']![0]!
    const bad = { ...good, text: good.text.replace('"thing": "Payment"', '"thing": "Winter bill"') }
    expect(bad.text).not.toBe(good.text)
    const fixed = await drill(new RecordedModel({ ...base, problems: [bad, good] }, { repeat: true }))
    expect(fixed.daysCoped).toBe(3)
    const stubborn = await drill(new RecordedModel({ ...base, problems: [bad, bad] }, { repeat: true }))
    expect(stubborn.dropped.map((d) => d.reason)).toContain('its proof does not mention "Winter bill"')
  })

  it('is stuck with no proof after two malformed replies', async () => {
    const bad = { text: '{"steps": 4}', inputTokens: 1, outputTokens: 1, usd: 0 }
    const model = new RecordedModel({ ...json<Recording>('handwritten', 'sample-house.json'), 'steps:d2-bins': [bad, bad] }, { repeat: true })
    expect(verdict(await drill(model), 'd2-bins')?.stuck?.kind).toBe('no_proof')
  })
})

describe('a job that looks stuck', () => {
  const base = json<Recording>('handwritten', 'sample-house.json')
  const reply = (steps: object[]) => ({ text: JSON.stringify({ steps }), inputTokens: 1, outputTokens: 1, usd: 0 })
  const clumsy = reply([])
  const good = base['steps:d2-bins']![0]!

  it('is tried again, and one plan that works is enough', async () => {
    const model = new RecordedModel({ ...base, 'steps:d2-bins': [clumsy, good] }, { repeat: true })
    expect(verdict(await drill(model), 'd2-bins')?.ok).toBe(true)
    expect(model.asked.filter((a) => a.key === 'steps:d2-bins')).toHaveLength(2)
  })
  it('counts when two tries run into the same thing, whatever a third one did', async () => {
    const model = new RecordedModel({ ...base, 'steps:d4-payment': [clumsy, ...Array(2).fill(base['steps:d4-payment']![0]!)] }, { repeat: true })
    expect(verdict(await drill(model), 'd4-payment')?.stuck?.what).toBe('the account number')
    expect(model.asked.filter((a) => a.key === 'steps:d4-payment')).toHaveLength(3)
  })
  it('is tried only once when it works the first time', async () => {
    const model = recorded('sample-house')
    await drill(model)
    expect(model.asked.filter((a) => a.key === 'steps:d2-bins')).toHaveLength(1)
    expect(model.asked.filter((a) => a.key === 'steps:d4-payment')).toHaveLength(2)
  })
})

describe('what the stand-in says about its own plan', () => {
  const base = json<Recording>('handwritten', 'sample-house.json')
  const bins = JSON.parse(base['steps:d2-bins']![0]!.text)
  const says = (outcome: string) => ({ text: JSON.stringify({ ...bins, outcome, stoppedBy: { what: 'which gate', source: { paper: 'start-here.md', quote: 'Bins go out on Tuesday night, after 7.' } } }), inputTokens: 1, outputTokens: 1, usd: 0 })
  const run = async (outcome: string) => verdict(await drill(new RecordedModel({ ...base, 'steps:d2-bins': [says(outcome)] }, { repeat: true })), 'd2-bins')

  it('counts when it stops short', async () => {
    expect((await run('stopped short'))?.stuck?.what).toBe('which gate')
  })
  it("does not count when a repeating job only has more turns to come", async () => {
    expect((await run("today's turn is done and later days have their own"))?.ok).toBe(true)
  })
})

describe('the day of a job', () => {
  const base = json<Recording>('handwritten', 'sample-house.json')
  const listing = (change: (jobs: Record<string, any>[]) => void) => {
    const first = base['problems']![0]!
    const list = JSON.parse(first.text)
    change(list.problems)
    return { ...first, text: JSON.stringify(list) }
  }
  const bins = (jobs: Record<string, any>[]) => jobs.find((j) => j.thing === 'Bins')!
  const run = (...problems: Recording[string]) => drill(new RecordedModel({ ...base, problems }, { repeat: true }))

  it('comes from the paper, and a day from the model is ignored', async () => {
    const r = await run(listing((jobs) => (bins(jobs).day = 9)))
    expect(r.problems.find((p) => p.thing === 'Bins')?.day).toBe(2)
  })
  it('sends back words with no day in them, and drops the job if the second go is no better', async () => {
    const vague = listing((jobs) => (bins(jobs).when.quote = 'Leave them at the end of the path.'))
    const r = await run(vague, vague)
    expect(r.dropped.find((d) => d.problem.thing === 'Bins')?.reason).toBe('no day can be read in the papers for it')
    expect((await run(vague, listing(() => {}))).problems.some((p) => p.thing === 'Bins')).toBe(true)
  })
  it('never counts a job that no paper dates', async () => {
    const r = await run(listing((jobs) => jobs.push({ title: 'Renew the plan', thing: 'Plan', proof: { paper: 'boiler-cover.txt', quote: 'Plan number: HS-K418' }, when: { paper: '', quote: '' } })))
    expect(r.dropped.find((d) => d.problem.thing === 'Plan')?.reason).toBe('no paper says when')
    expect(r.daysCoped).toBe(3)
  })
  it('puts a daily job on its first morning, even if only its last day is quoted', async () => {
    const r = await run(listing((jobs) => jobs.push({ title: 'Give the tablet', thing: 'tablet', proof: { paper: 'pickle-the-cat.md', quote: 'Thyroid tablet: one 2.5 mg tablet each morning' }, when: { paper: 'pickle-the-cat.md', quote: 'Sunday 10 January 2027' } }))).catch((e: Error) => e.message)
    expect(r).toContain('steps:d1-tablet')
  })
  it('leaves fetching more of a daily tablet on its own day', async () => {
    const r = await run(listing((jobs) => jobs.push({ title: 'Collect more tablets', thing: 'tablet', proof: { paper: 'pickle-the-cat.md', quote: 'Thyroid tablet: one 2.5 mg tablet each morning' }, when: { paper: 'pickle-the-cat.md', quote: 'Sunday 10 January 2027' } }))).catch((e: Error) => e.message)
    expect(r).toContain('steps:d7-tablet')
  })
})

describe('a drill that assumes an answer', () => {
  it("gets to day 7 if Ines's number were known", async () => {
    const r = await drill(recorded('sample-house', 'assume-ines-number'), { assumed: "What's Ines's phone number?" })
    expect(r.daysCoped).toBe(7)
  })
  it('gets only to day 5 if the account number were known, and does not stretch it to the club number', async () => {
    const r = await drill(recorded('sample-house', 'assume-account-number'), { assumed: "What's the electricity account number?" })
    expect(r.daysCoped).toBe(5)
    expect(verdict(r, 'd6-court')?.stuck?.what).toBe('the club number')
  })
  it('tries only the problems it is given', async () => {
    const first = await drill(recorded('sample-house'))
    const model = recorded('sample-house', 'assume-ines-number')
    const r = await drill(model, { earlier: first.problems, only: ['d4-payment'], assumed: "What's Ines's phone number?" })
    expect(model.asked.map((a) => a.key)).toEqual(['steps:d4-payment'])
    expect(r.verdicts).toMatchObject([{ problemId: 'd4-payment', ok: true }])
  })
})

describe('what the stand-in is told', () => {
  it('scores 0 of 12 for an empty folder, without a model call', async () => {
    const model = new RecordedModel({})
    const r = await runDrill({ house, papers: [], model })
    expect(r.daysCoped).toBe(0)
    expect(model.asked).toHaveLength(0)
  })
  it('never hears that facts are planted, or sees the answers', async () => {
    const model = recorded('sample-house')
    await drill(model)
    for (const { system, user } of model.asked) expect(`${system}${user}`).not.toMatch(/hidden|planted|proofSpan|\bH[1-5]\b/i)
  })
  it('is sent the same words whether or not the papers are cached', async () => {
    const model = recorded('sample-house')
    await drill(model)
    const steps = model.asked.filter((a) => a.key.startsWith('steps:'))
    expect(new Set(steps.map((a) => a.shared)).size).toBe(1)
    for (const request of steps) {
      const { messages } = requestBody(request, 'm') as { messages: { content: string | { text: string; cache_control?: object }[] }[] }
      const parts = messages[1]!.content as { text: string; cache_control?: object }[]
      expect(parts.map((p) => p.text).join('')).toBe(request.user)
      expect(parts.map((p) => 'cache_control' in p)).toEqual([true, false])
    }
  })
  it('finishes the first job before it starts the others, so the papers are in the cache by then', async () => {
    const model = recorded('sample-house')
    let running = 0
    const together: number[] = []
    await drill(Object.assign(Object.create(model) as RecordedModel, {
      ask: async (request: ModelRequest) => {
        if (request.key.startsWith('steps:')) together.push(++running)
        await new Promise((resolve) => setTimeout(resolve, 1))
        if (request.key.startsWith('steps:')) running--
        return model.ask(request)
      },
    }))
    expect(together.slice(0, 2)).toEqual([1, 1])
    expect(Math.max(...together)).toBe(4)
  })
  it('refuses a house too big for the price to hold', async () => {
    await expect(runDrill({ house, papers: [{ name: 'big.txt', text: 'x'.repeat(60_001) }], model: new RecordedModel({}) })).rejects.toThrow('at most')
  })
})

describe('the request that leaves the Sprite', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('carries no key, no Authorization header and no temperature, and caps the reply', async () => {
    const sent: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      sent.push({ url, ...(init ? { init } : {}) })
      return url.endsWith('/list')
        ? Response.json({ connections: [{ provider: 'custom_api', display_name: 'openrouter', gateway_base_url: 'http://sprite.internal/v1/gateway/custom_api/x' }], restricted: [] })
        : Response.json({ choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 } })
    })
    const reply = await new GatewayModel().ask({ key: 'k', system: 's', user: 'u', schema: { name: 'n', schema: {} }, maxTokens: 50 })
    expect(reply.usd).toBe(0.00001)
    const call = sent[1]!
    expect(call.url).toBe('http://sprite.internal/v1/gateway/custom_api/x/v1/chat/completions')
    expect(Object.keys(call.init?.headers ?? {}).map((h) => h.toLowerCase())).toEqual(['content-type'])
    const body = JSON.parse(String(call.init?.body))
    expect(body).toMatchObject({ model: 'anthropic/claude-haiku-5.5', max_tokens: 50, provider: { data_collection: 'deny' } })
    expect(Object.keys(body)).not.toContain('temperature')
    expect(JSON.stringify(call)).not.toMatch(/sk-or|bearer|api[_-]?key/i)
  })
})
