import { serviceUrl, viaGateway } from '../platform/gateway'
import type { Model, ModelReply, ModelRequest } from './model'

export const HAIKU = 'anthropic/claude-haiku-5.5'

export function requestBody(request: ModelRequest, model: string): object {
  return {
    model,
    max_tokens: request.maxTokens,
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: request.user },
    ],
    response_format: { type: 'json_schema', json_schema: { name: request.schema.name, strict: true, schema: request.schema.schema } },
    provider: { data_collection: 'deny', require_parameters: true },
    usage: { include: true },
  }
}

interface Completion {
  choices?: { message?: { content?: string | null } }[]
  usage?: { prompt_tokens: number; completion_tokens: number; cost?: number }
}

/** OpenRouter through the Sprite's connector. The key is added outside the Sprite, so none is sent from here. */
export class GatewayModel implements Model {
  constructor(private readonly onStatus: (status: number) => void = () => {}, private readonly model: string = HAIKU, private readonly timeoutMs?: number) {}

  async ask(request: ModelRequest): Promise<ModelReply> {
    const res = await viaGateway(`${await serviceUrl('openrouter')}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(requestBody(request, this.model)),
    }, { safeToRepeat: true, ...(this.timeoutMs ? { timeoutMs: this.timeoutMs } : {}) })
    this.onStatus(res.status)
    if (!res.ok) throw new Error(`model call ${request.key}: ${res.status} ${(await res.text()).slice(0, 300)}`)
    const body = (await res.json()) as Completion
    if (body.usage?.cost === undefined) throw new Error(`model call ${request.key}: the reply has no cost`)
    return {
      text: body.choices?.[0]?.message?.content ?? '',
      inputTokens: body.usage.prompt_tokens,
      outputTokens: body.usage.completion_tokens,
      usd: body.usage.cost,
    }
  }
}
