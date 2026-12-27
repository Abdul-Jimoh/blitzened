import type { DrillResult } from '../core/types'
import type { Recording } from '../model/recorded'
import type { Call } from './calls'
import type { DrillLine, DrillRequest } from '../standin/server'

export interface StandinDoor {
  url: string
  /** Puts the stand-in back to its clean checkpoint. */
  restore: () => Promise<void>
  healthTimeoutMs?: number
}

export async function waitUntilHealthy({ url, healthTimeoutMs = 60_000 }: StandinDoor): Promise<void> {
  const until = Date.now() + healthTimeoutMs
  for (;;) {
    const ok = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.ok, () => false)
    if (ok) return
    if (Date.now() > until) throw new Error('the stand-in did not answer')
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

export interface DrillReply { result: DrillResult; recording?: Recording; calls?: Call[] }

function stopped(cause?: unknown): never {
  throw new Error('the stand-in stopped before the drill was finished', { cause })
}

/** Runs one drill on the stand-in. Throws unless a whole result came back. */
export async function drillOn({ url }: StandinDoor, request: DrillRequest, onLine: (line: DrillLine) => void = () => {}): Promise<DrillReply> {
  const res = await fetch(`${url}/drill`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) }).catch(stopped)
  if (!res.ok || !res.body) throw new Error(`the stand-in refused the drill: ${res.status}`)
  const replies: DrillReply[] = []
  const read = (text: string) => {
    if (!text.trim()) return
    const line = JSON.parse(text) as DrillLine
    onLine(line)
    if (line.type === 'error') throw new Error(`the drill failed on the stand-in: ${line.message}`)
    if (line.type === 'result') replies.push({ result: line.result, ...(line.recording ? { recording: line.recording } : {}), ...(line.calls ? { calls: line.calls } : {}) })
  }
  let rest = ''
  try {
    const decoder = new TextDecoder()
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop() ?? ''
      lines.forEach(read)
    }
  } catch (e) {
    if ((e as Error).message.startsWith('the drill failed')) throw e
    stopped(e)
  }
  const reply = replies[0]
  if (!reply) return stopped()
  return reply
}
