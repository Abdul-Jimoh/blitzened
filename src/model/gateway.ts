import { serviceUrl, viaGateway } from '../platform/gateway'
import { type Model, ModelError, type ModelReply, type ModelRequest } from './model'

export const HAIKU = 'anthropic/claude-haiku-5.5'

/** The words sent are the same with or without a shared part; only the price differs. */
function userContent({ user, shared }: ModelRequest): string | object[] {
  if (!shared || !user.startsWith(shared) || user === shared) return user
  return [
    { type: 'text', text: shared, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: user.slice(shared.length) },
  ]
}

export function requestBody(request: ModelRequest, model: string): object {
  return {
    model,
    max_tokens: request.maxTokens,
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: userContent(request) },
    ],
    response_format: { type: 'json_schema', json_schema: { name: request.schema.name, strict: true, schema: request.schema.schema } },
    // Each provider keeps its own cache. Without a first choice, one drill's calls are spread over several and each pays to store the papers.
    provider: { data_collection: 'deny', require_parameters: true, order: ['anthropic'] },
    usage: { include: true },
  }
}

interface Completion {
  choices?: { message?: { content?: string | null } }[]
  usage?: { prompt_tokens: number; completion_tokens: number; cost?: number | null; prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } }
}

/** OpenRouter through the Sprite's connector: the live product's backup. The key is added outside the Sprite, so none is sent from here. */
export class GatewayModel implements Model {
  constructor(private readonly onStatus: (status: number) => void = () => {}, private readonly model: string = HAIKU, private readonly timeoutMs?: number) {}

  async ask(request: ModelRequest): Promise<ModelReply> {
    const res = await viaGateway(`${await serviceUrl('openrouter')}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(requestBody(request, this.model)),
    }, { waits: [], ...(this.timeoutMs ? { timeoutMs: this.timeoutMs } : {}) }).catch((e: Error) => {
      throw new ModelError(`model call ${request.key}: ${e.name}`)
    })
    this.onStatus(res.status)
    if (!res.ok) throw new ModelError(`model call ${request.key}: ${res.status} ${(await res.text()).slice(0, 300)}`, res.status)
    const body = (await res.json()) as Completion
    if (typeof body.usage?.cost !== 'number') throw new ModelError(`model call ${request.key}: the reply has no cost`)
    return {
      text: body.choices?.[0]?.message?.content ?? '',
      inputTokens: body.usage.prompt_tokens,
      outputTokens: body.usage.completion_tokens,
      cachedTokens: body.usage.prompt_tokens_details?.cached_tokens ?? 0,
      cacheWriteTokens: body.usage.prompt_tokens_details?.cache_write_tokens ?? 0,
      usd: body.usage.cost,
    }
  }
}
