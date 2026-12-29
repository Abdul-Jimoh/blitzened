import { serviceUrl, viaGateway } from '../platform/gateway'
import { type Model, ModelError, type ModelReply, type ModelRequest } from './model'

export const HAIKU_DIRECT = 'claude-haiku-5-5'

/** Dollars per token, from Anthropic's price page. A longer prompt than this costs five times as much. */
const PRICE = { input: 0.1e-6, cacheWrite: 0.125e-6, cacheRead: 0.01e-6, output: 0.5e-6 }
const LONG_PROMPT = 100_000
const LONG_TIMES = 5

export interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }

export function priceOf(usage: Usage): number {
  const written = usage.cache_creation_input_tokens ?? 0
  const read = usage.cache_read_input_tokens ?? 0
  const once = usage.input_tokens * PRICE.input + written * PRICE.cacheWrite + read * PRICE.cacheRead + usage.output_tokens * PRICE.output
  return usage.input_tokens + written + read > LONG_PROMPT ? once * LONG_TIMES : once
}

/** Room for what the API adds to a request by itself, such as its instructions for keeping to a schema. */
const ADDED_TOKENS = 2_000

/** The most this request can cost. A token is never less than one byte, and everything is priced as if it had to be put in the cache. */
export function highestPrice({ system, user, schema, maxTokens }: ModelRequest): number {
  const input = Buffer.byteLength(system) + Buffer.byteLength(user) + Buffer.byteLength(JSON.stringify(schema)) + ADDED_TOKENS
  return priceOf({ input_tokens: 0, cache_creation_input_tokens: input, output_tokens: maxTokens })
}

export function messagesBody({ system, user, shared, schema, maxTokens }: ModelRequest): object {
  const cached = shared && user.startsWith(shared) && user !== shared
  return {
    model: HAIKU_DIRECT,
    max_tokens: maxTokens,
    system,
    messages: [{
      role: 'user',
      content: cached
        ? [{ type: 'text', text: shared, cache_control: { type: 'ephemeral' } }, { type: 'text', text: user.slice(shared.length) }]
        : user,
    }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: schema.schema } },
  }
}

interface Message { content?: { type: string; text?: string }[]; usage?: Usage }

/** Anthropic's own API through the connector named "claude". The key is added outside the Sprite, so none is sent from here. */
export class AnthropicModel implements Model {
  constructor(private readonly onStatus: (status: number) => void = () => {}, private readonly timeoutMs = 120_000) {}

  /** One try only: whoever pays decides whether to ask again. */
  async ask(request: ModelRequest): Promise<ModelReply> {
    const res = await viaGateway(`${await serviceUrl('claude')}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'anthropic-version': '2026-10-21' },
      body: JSON.stringify(messagesBody(request)),
    }, { waits: [], timeoutMs: this.timeoutMs }).catch((e: Error) => {
      throw new ModelError(`model call ${request.key}: ${e.name}`)
    })
    this.onStatus(res.status)
    const text = await res.text().catch(() => '')
    if (!res.ok) throw new ModelError(`model call ${request.key}: ${res.status} ${text.slice(0, 300)}`, res.status)
    const { content, usage } = readMessage(text)
    // Without its tokens nobody knows what it cost, so it is counted at its highest price.
    if (!usage || !Number.isFinite(priceOf(usage))) throw new ModelError(`model call ${request.key}: the reply has no usage`)
    return {
      text: content?.filter((block) => block.type === 'text').map((block) => block.text ?? '').join('') ?? '',
      inputTokens: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
      cachedTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      usd: priceOf(usage),
    }
  }
}

function readMessage(text: string): Message {
  try {
    return JSON.parse(text) as Message
  } catch {
    return {}
  }
}
