import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type AnswerKey, grade } from '../src/core/score'
import type { DrillResult, Paper } from '../src/core/types'
import type { House } from '../src/drill/problems'
import { runDrill } from '../src/drill/run'
import { GatewayModel } from '../src/model/gateway'
import { RecordedModel, type Recording } from '../src/model/recorded'

const at = (...path: string[]) => join(import.meta.dirname, ...path)
const json = <T>(...path: string[]) => JSON.parse(readFileSync(at(...path), 'utf8')) as T
const papersDir = at('..', 'data', 'sample-house', 'papers')
const papers: Paper[] = readdirSync(papersDir).map((name) => ({ name, text: readFileSync(join(papersDir, name), 'utf8') }))
const house = json<House>('..', 'data', 'sample-house', 'house.json')
const key = json<AnswerKey>('..', 'data', 'answers', 'sample-house.json')
const recorded = (...names: string[]) => new RecordedModel(Object.assign({}, ...names.map((n) => json<Recording>('handwritten', `${n}.json`))) as Recording)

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
    const fixed = await drill(new RecordedModel({ ...base, problems: [bad, good] }))
    expect(fixed.daysCoped).toBe(3)
    const stubborn = await drill(new RecordedModel({ ...base, problems: [bad, bad] }))
    expect(stubborn.dropped.map((d) => d.reason)).toContain('its proof does not mention "Winter bill"')
  })

  it('is stuck with no proof after two malformed replies', async () => {
    const bad = { text: '{"steps": 4}', inputTokens: 1, outputTokens: 1, usd: 0 }
    const model = new RecordedModel({ ...json<Recording>('handwritten', 'sample-house.json'), 'steps:d2-bins': [bad, bad] })
    expect(verdict(await drill(model), 'd2-bins')?.stuck?.kind).toBe('no_proof')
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
