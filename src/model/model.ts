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
