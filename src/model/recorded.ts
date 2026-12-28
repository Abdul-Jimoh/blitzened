import type { Model, ModelReply, ModelRequest } from './model'

/** Replies by request key. A key asked more than once uses them in order. */
export type Recording = Record<string, ModelReply[]>

export class RecordedModel implements Model {
  readonly asked: ModelRequest[] = []
  private readonly used = new Map<string, number>()

  /**
   * `repeat` gives the last reply again when a key runs out, for hand-written replies that don't list every try. A job that a newer
   * rule puts on another day keeps the reply it got on the old one.
   */
  constructor(private readonly recording: Recording, private readonly options: { repeat?: boolean } = {}) {}

  async ask(request: ModelRequest): Promise<ModelReply> {
    this.asked.push(request)
    const n = this.used.get(request.key) ?? 0
    const replies = this.recording[request.key] ?? (this.options.repeat ? this.onAnotherDay(request.key) : undefined)
    // A newer rule may ask whether a job relies on something, which nobody asked then. No answer counts as yes, as it does in a live drill.
    const unasked = this.options.repeat && !replies && request.key.startsWith('relies:') ? { text: '', inputTokens: 0, outputTokens: 0, usd: 0 } : undefined
    const reply = replies?.[n] ?? (this.options.repeat ? replies?.at(-1) : undefined) ?? unasked
    if (!reply) throw new Error(`no recorded reply ${n + 1} for ${request.key}`)
    this.used.set(request.key, n + 1)
    return reply
  }

  private onAnotherDay(key: string): ModelReply[] | undefined {
    const job = key.match(/^(\w+:)d\d+-(.+)$/)
    const found = job && Object.keys(this.recording).filter((k) => k.startsWith(`${job[1]}d`) && k.replace(/^\w+:d\d+-/, '') === job[2])
    return found?.length === 1 ? this.recording[found[0]!] : undefined
  }
}

/** Passes calls to a real model and keeps what came back, so a live drill can be replayed in tests. */
export class RecordingModel implements Model {
  readonly recording: Recording = {}

  constructor(private readonly model: Model) {}

  async ask(request: ModelRequest): Promise<ModelReply> {
    const reply = await this.model.ask(request)
    ;(this.recording[request.key] ??= []).push(reply)
    return reply
  }
}
