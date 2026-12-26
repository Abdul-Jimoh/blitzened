export interface ModelRequest {
  /** Names the request in logs and in recorded replies, such as "steps:d4-electricity". */
  key: string
  system: string
  user: string
  schema: { name: string; schema: object }
  maxTokens: number
}

export interface ModelReply {
  text: string
  inputTokens: number
  outputTokens: number
  usd: number
}

export interface Model {
  ask(request: ModelRequest): Promise<ModelReply>
}
