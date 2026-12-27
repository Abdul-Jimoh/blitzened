/**
 * The stand-in's only door. It keeps nothing: papers live in memory for one drill, and the Sprite is wiped before the next.
 * There is no password because only the keeper has a service grant to reach it.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { DrillResult, Paper, Problem } from '../core/types'
import { runDrill } from '../drill/run'
import type { Call } from '../keeper/calls'
import type { Model } from '../model/model'
import { type Recording, RecordingModel } from '../model/recorded'

const MAX_BODY_BYTES = 200_000
const HEARTBEAT_MS = 10_000

export interface DrillRequest {
  papers: Paper[]
  startDate: string
  days: number
  assumed?: string
  problems?: Problem[]
  only?: string[]
  /** Sends the model's replies back with the result, to replay in tests. */
  record?: boolean
}

export type DrillLine =
  | { type: 'started' | 'waiting' }
  | { type: 'progress'; problem: string; day: number; ok: boolean }
  | { type: 'result'; result: DrillResult; recording?: Recording; calls?: Call[] }
  | { type: 'error'; message: string }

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
  if (!papersFine || !/^\d{4}-\d{2}-\d{2}$/.test(r.startDate) || !Number.isInteger(r.days) || r.days < 1 || r.days > 31) throw new Error('the request is not a drill')
  return r
}

/** `log` gets counts and ids only, never the text of a paper. */
export function standinServer(newModel: (onStatus: (status: number) => void) => Model, log: (line: string) => void): Server {
  return createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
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
    try {
      const model = new RecordingModel(newModel((status) => calls.push({ time: new Date().toISOString(), provider: 'openrouter', method: 'POST', path: '/v1/chat/completions', status })))
      const result = await runDrill({
        house: { startDate: request.startDate, days: request.days },
        papers: request.papers,
        model,
        ...(request.assumed ? { assumed: request.assumed } : {}),
        ...(request.problems ? { earlier: request.problems } : {}),
        ...(request.only ? { only: request.only } : {}),
        onVerdict: (v) => send({ type: 'progress', problem: v.problemId, day: v.day, ok: v.ok }),
      })
      send({ type: 'result', result, ...(request.record ? { recording: model.recording, calls } : {}) })
      log(`drill finished: ${result.problems.length} problems, ${result.daysCoped} days coped, ${result.cost.calls} calls`)
    } catch (e) {
      send({ type: 'error', message: (e as Error).message })
      log(`drill failed: ${(e as Error).name}`)
    } finally {
      clearInterval(heartbeat)
      res.end()
    }
  })
}
