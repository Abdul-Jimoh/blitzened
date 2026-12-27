import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnthropicModel, highestPrice, messagesBody, priceOf } from '../src/model/anthropic'
import { ModelError, type ModelRequest } from '../src/model/model'

const request: ModelRequest = { key: 'steps:d4-bill', system: 'Rules.', shared: 'The papers.\n', user: 'The papers.\nThe job.', schema: { name: 'steps', schema: { type: 'object' } }, maxTokens: 10_000 }
const message = (over: object = {}) => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"steps":[]}' }], usage: { input_tokens: 40, output_tokens: 900, cache_creation_input_tokens: 0, cache_read_input_tokens: 5_000 }, ...over })

/** The Sprite's gateway with a connector named "claude", as the custom API connector lists it. */
function gateway(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/list')) return Response.json({ connections: [{ provider: 'custom_api', display_name: 'openrouter', gateway_base_url: 'http://or' }, { provider: 'custom_api', display_name: 'claude', gateway_base_url: 'http://claude/' }], restricted: [] })
    calls.push({ url, init })
    return answer()
  }))
  return calls
}
afterEach(() => vi.unstubAllGlobals())

describe('a call to Anthropic’s own API', () => {
  it('goes through the connector named claude, with no key in it', async () => {
    const calls = gateway(() => Response.json(message()))
    const reply = await new AnthropicModel().ask(request)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('http://claude/v1/messages')
    expect(Object.keys(calls[0]!.init.headers as object).sort()).toEqual(['anthropic-version', 'content-type'])
    expect(reply).toEqual({ text: '{"steps":[]}', inputTokens: 5_040, outputTokens: 900, cachedTokens: 5_000, cacheWriteTokens: 0, usd: priceOf(message().usage) })
  })
  it('sends the same words as the other route, to the same model with the same amount of thought', () => {
    const body = messagesBody(request) as { model: string; messages: { content: { text: string; cache_control?: object }[] }[]; output_config: object }
    expect(body.model).toBe('claude-haiku-5-5')
    expect(body.messages[0]!.content.map((c) => c.text).join('')).toBe(request.user)
    expect(body.messages[0]!.content.map((c) => c.cache_control)).toEqual([{ type: 'ephemeral' }, undefined])
    expect(body.output_config).toEqual({ effort: 'medium', format: { type: 'json_schema', schema: { type: 'object' } } })
  })
  it('tries once and says whether the call may have been paid for', async () => {
    const after = async (answer: () => Response | Promise<Response>) => {
      const calls = gateway(answer)
      const error = await new AnthropicModel().ask(request).catch((e: unknown) => e) as ModelError
      expect(calls).toHaveLength(1)
      expect(error).toBeInstanceOf(ModelError)
      return { maybeBilled: error.maybeBilled, passing: error.passing }
    }
    expect(await after(() => new Response('{"error":{"type":"overloaded_error"}}', { status: 529 }))).toEqual({ maybeBilled: false, passing: true })
    expect(await after(() => new Response('{"error":{"type":"billing_error"}}', { status: 402 }))).toEqual({ maybeBilled: false, passing: false })
    expect(await after(() => new Response('Bad Gateway', { status: 502 }))).toEqual({ maybeBilled: true, passing: true })
    expect(await after(() => { throw new TypeError('fetch failed') })).toEqual({ maybeBilled: true, passing: true })
    expect(await after(() => new Response('<html>', { status: 200 }))).toEqual({ maybeBilled: true, passing: true })
  })
})

describe('the price of a call', () => {
  it('follows Anthropic’s list: 10 cents a million in, 1 from the cache, 12.5 into it, 50 out', () => {
    expect(priceOf({ input_tokens: 50_000, output_tokens: 0 })).toBeCloseTo(0.005, 9)
    expect(priceOf({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 50_000 })).toBeCloseTo(0.0005, 9)
    expect(priceOf({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 50_000 })).toBeCloseTo(0.00625, 9)
    expect(priceOf({ input_tokens: 0, output_tokens: 10_000 })).toBeCloseTo(0.005, 9)
  })
  it('is five times as much for a prompt over 100,000 tokens, counting what came from the cache', () => {
    expect(priceOf({ input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 100_000 })).toBeCloseTo(5 * (100_000 * 0.01e-6 + 0.1e-6), 9)
  })
  it('is never more than the highest price worked out before the call', () => {
    const bytes = Buffer.byteLength(request.system + request.user)
    for (const usage of [
      { input_tokens: bytes, output_tokens: request.maxTokens },
      { input_tokens: 0, cache_creation_input_tokens: bytes + 1_500, output_tokens: request.maxTokens },
    ]) expect(priceOf(usage)).toBeLessThanOrEqual(highestPrice(request))
  })
})
