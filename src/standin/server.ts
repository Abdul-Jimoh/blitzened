/**
 * The stand-in's only door. It keeps nothing: papers live in memory for one drill, and the Sprite is wiped before the next.
 * There is no password because only the keeper has a service grant to reach it.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { DrillResult, Paper, Problem } from '../core/types'
import { runDrill } from '../drill/run'
import type { Call, LogCall } from '../keeper/calls'
import type { Limits, PaidModel, Spent } from '../model/live'
import type { Model } from '../model/model'
import { type Recording, RecordingModel } from '../model/recorded'
import { BUILD } from '../platform/build'

const MAX_BODY_BYTES = 200_000
const HEARTBEAT_MS = 10_000
/** No drill needs more than this, so a request that asks for it is a mistake. */
const MOST_USD = 0.3

export interface DrillRequest {
  papers: Paper[]
  startDate: string
  days: number
  /** What this drill may cost. The stand-in makes no call that could take it past this. */
  limits: Limits
  assumed?: string
  problems?: Problem[]
  only?: string[]
  /** Sends the model's replies back with the result, to replay in tests. */
  record?: boolean
}

export type DrillLine =
  | { type: 'started' | 'waiting' }
  | { type: 'progress'; problem: string; day: number; ok: boolean }
  | { type: 'result'; result: DrillResult; spent: Spent; recording?: Recording; calls?: Call[] }
  | { type: 'error'; message: string; spent: Spent }

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('the request is too big')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function readRequest(value: unknown): DrillRequest {
  const r = value as DrillRequest
  const papersFine = Array.isArray(r?.papers) && r.papers.every((p) => typeof p?.name === 'string' && typeof p.text === 'string')
  const limitsFine = [r?.limits?.usd, r?.limits?.backupUsd].every((n) => typeof n === 'number' && n >= 0 && n <= MOST_USD)
  if (!papersFine || !limitsFine || !/^\d{4}-\d{2}-\d{2}$/.test(r.startDate) || !Number.isInteger(r.days) || r.days < 1 || r.days > 31) throw new Error('the request is not a drill')
  return r
}

/** Knows which calls are under way. Once a drill has failed no other may start, and those already sent are waited for, because they are paid for all the same. */
function counted(model: Model): { model: Model; stop: () => Promise<void> } {
  const underWay = new Set<Promise<unknown>>()
  let stopped = false
  return {
    model: {
      async ask(request) {
        if (stopped) throw new Error('the drill has ended')
        const reply = model.ask(request)
        underWay.add(reply)
        return reply.finally(() => underWay.delete(reply))
      },
    },
    async stop() {
      stopped = true
      await Promise.allSettled(underWay)
    },
  }
}

/** `log` gets counts and ids only, never the text of a paper. */
export function standinServer(newModel: (limits: Limits, log: LogCall) => PaidModel, log: (line: string) => void): Server {
  return createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, build: BUILD }))
      return
    }
    if (req.method !== 'POST' || req.url !== '/drill') {
      res.writeHead(404).end()
      return
    }
    let request: DrillRequest
    try {
      request = readRequest(await readJson(req))
    } catch {
      log('refused a request that was not a drill')
      res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"not a drill"}')
      return
    }
    res.writeHead(200, { 'content-type': 'application/x-ndjson' })
    // Jobs already under way when a drill fails still report in, after the reply has ended.
    const send = (line: DrillLine) => void (res.writableEnded || res.write(`${JSON.stringify(line)}\n`))
    send({ type: 'started' })
    // Without these a long model call looks like a dead connection and gets cut off.
    const heartbeat = setInterval(() => send({ type: 'waiting' }), HEARTBEAT_MS)
    log(`drill started: ${request.papers.length} papers, ${request.days} days`)
    const calls: Call[] = []
    const { model: paid, spent } = newModel(request.limits, (call) => calls.push(call))
    const { model: open, stop } = counted(paid)
    try {
      const model = new RecordingModel(open)
      const result = await runDrill({
        house: { startDate: request.startDate, days: request.days },
        papers: request.papers,
        model,
        ...(request.assumed ? { assumed: request.assumed } : {}),
        ...(request.problems ? { earlier: request.problems } : {}),
        ...(request.only ? { only: request.only } : {}),
        onVerdict: (v) => send({ type: 'progress', problem: v.problemId, day: v.day, ok: v.ok }),
      })
      send({ type: 'result', result, spent: spent(), ...(request.record ? { recording: model.recording, calls } : {}) })
      log(`drill finished: ${result.problems.length} problems, ${result.daysCoped} days coped, ${result.cost.calls} calls`)
    } catch (e) {
      await stop()
      send({ type: 'error', message: (e as Error).message, spent: spent() })
      log(`drill failed: ${(e as Error).name}`)
    } finally {
      clearInterval(heartbeat)
      res.end()
    }
  })
}
