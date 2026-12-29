import type { DrillResult } from '../core/types'
import type { Spent } from '../model/live'
import type { Recording } from '../model/recorded'
import type { Call } from './calls'
import type { DrillLine, DrillRequest } from '../standin/server'

export interface StandinDoor {
  url: string
  /** Puts the stand-in back to its clean checkpoint. */
  restore: () => Promise<void>
  healthTimeoutMs?: number
  /** Ends the run that uses this door. From then on nothing is reset or handed over through it. */
  signal?: AbortSignal
}

/**
 * How long a run may use the stand-in. The ledger lets the next one in after ten minutes, and a run that hung must be off the
 * machine by then, or it would reset it under the next. A visitor's page is still taken off afterwards, which can take four minutes more.
 */
export const RUN_MS = { visitor: 4 * 60_000, night: 8 * 60_000 }

export async function waitUntilHealthy({ url, healthTimeoutMs = 60_000, signal }: StandinDoor): Promise<void> {
  const until = Date.now() + healthTimeoutMs
  for (;;) {
    signal?.throwIfAborted()
    const ok = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.ok, () => false)
    if (ok) return
    if (Date.now() > until) throw new Error('the stand-in did not answer')
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/** Puts the machine back to its clean state before anything is handed to it. */
export async function wipe(standin: StandinDoor): Promise<void> {
  // A sleeping Sprite can't be restored, and at night it is always asleep. The first request wakes it.
  await waitUntilHealthy(standin)
  await standin.restore()
  await waitUntilHealthy(standin)
}

export interface DrillReply { result: DrillResult; spent: Spent; recording?: Recording; calls?: Call[] }

/** The drill failed, but the stand-in could still say what it had spent. */
export class DrillFailed extends Error {
  constructor(message: string, readonly spent: Spent) {
    super(`the drill failed on the stand-in: ${message}`)
  }
}

function stopped(cause?: unknown): never {
  throw new Error('the stand-in stopped before the drill was finished', { cause })
}

/** Runs one drill on the stand-in. Throws unless a whole result came back. */
export async function drillOn({ url, signal }: StandinDoor, request: DrillRequest, onLine: (line: DrillLine) => void = () => {}): Promise<DrillReply> {
  const res = await fetch(`${url}/drill`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request), ...(signal ? { signal } : {}) }).catch(stopped)
  if (!res.ok || !res.body) throw new Error(`the stand-in refused the drill: ${res.status}`)
  const replies: DrillReply[] = []
  const read = (text: string) => {
    if (!text.trim()) return
    const line = JSON.parse(text) as DrillLine
    onLine(line)
    if (line.type === 'error') throw new DrillFailed(line.message, line.spent)
    if (line.type === 'result') replies.push({ result: line.result, spent: line.spent, ...(line.recording ? { recording: line.recording } : {}), ...(line.calls ? { calls: line.calls } : {}) })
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
    if (e instanceof DrillFailed) throw e
    stopped(e)
  }
  const reply = replies[0]
  if (!reply) return stopped()
  return reply
}
