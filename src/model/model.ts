export interface ModelRequest {
  /** Names the request in logs and in recorded replies, such as "steps:d4-electricity". */
  key: string
  system: string
  user: string
  /** The start of `user` that many requests have in common. It is charged at a tenth when it comes round again. */
  shared?: string
  schema: { name: string; schema: object }
  maxTokens: number
}

export interface ModelReply {
  text: string
  inputTokens: number
  outputTokens: number
  /** The part of the input that was read from the cache, and the part that was put there. */
  cachedTokens?: number
  cacheWriteTokens?: number
  usd: number
}

export interface Model {
  ask(request: ModelRequest): Promise<ModelReply>
}

/** A call that gave no usable reply. */
export class ModelError extends Error {
  override name = 'ModelError'

  /** Without a status the reply was lost on the way, so nobody knows whether it was paid for. */
  constructor(message: string, readonly status?: number) {
    super(message)
  }

  get maybeBilled(): boolean {
    return this.status === undefined || this.status === 502 || this.status === 504
  }

  /** Worth asking again: a fault or a full house, not a refusal. */
  get passing(): boolean {
    return this.status === undefined || this.status === 429 || this.status >= 500
  }
}
