/**
 * The same model through Claude Code on the builder's own Claude plan. For testing on the builder's computer only:
 * it lives in scripts/, nothing in src/ may import it, and a test checks that the deployed programs don't contain it.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Model, ModelReply, ModelRequest } from '../src/model/model'

export const PLAN_MODEL = 'claude-haiku-5-5'
export const EFFORT = 'medium'
const TIMEOUT_MS = 1_200_000
/** How much of the plan's week may be used, as a share. PLAN_WEEK raises it for one run. */
const WEEK = Number(process.env.PLAN_WEEK ?? 0.5)

export interface PlanUse { fiveHour: number; week: number }

interface Line {
  type: string
  subtype?: string
  structured_output?: unknown
  result?: string
  usage?: { input_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number; output_tokens: number }
  rate_limit_info?: { status: string; unifiedWindows?: { five_hour?: { utilization: number }; seven_day?: { utilization: number } } }
}

/** What Claude Code printed, as a reply. Nothing is charged by the token here, so the price is 0. */
export function readReply(stdout: string): { reply: ModelReply; use?: PlanUse } {
  const lines = stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Line)
  const limits = lines.filter((l) => l.type === 'rate_limit_event').at(-1)?.rate_limit_info
  if (limits?.status === 'rejected') throw new Error('the Claude plan has no room left')
  const end = lines.find((l) => l.type === 'result')
  if (!end?.usage) throw new Error('Claude Code gave no result')
  if (end.subtype !== 'success' && !end.subtype?.includes('structured_output')) throw new Error(`Claude Code stopped: ${end.subtype} ${end.result ?? ''}`)
  const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = end.usage
  const windows = limits?.unifiedWindows
  return {
    reply: { text: end.structured_output === undefined ? '' : JSON.stringify(end.structured_output), inputTokens: input_tokens + cache_creation_input_tokens + cache_read_input_tokens, outputTokens: output_tokens, cachedTokens: cache_read_input_tokens, cacheWriteTokens: cache_creation_input_tokens, usd: 0 },
    ...(windows?.five_hour && windows.seven_day ? { use: { fiveHour: windows.five_hour.utilization, week: windows.seven_day.utilization } } : {}),
  }
}

export class PlanModel implements Model {
  use: PlanUse | undefined
  // An empty folder, so that no project's instructions are read in.
  private readonly folder = mkdtempSync(join(tmpdir(), 'plan-'))

  constructor(private readonly most: PlanUse = { fiveHour: 0.75, week: WEEK }, private readonly model = PLAN_MODEL) {}

  async ask(request: ModelRequest): Promise<ModelReply> {
    if (this.use && (this.use.fiveHour > this.most.fiveHour || this.use.week > this.most.week)) {
      throw new Error(`stopped to leave the plan for its owner: ${JSON.stringify(this.use)}`)
    }
    const { reply, use } = readReply(await this.run(request))
    if (use) this.use = use
    return reply
  }

  private run({ key, system, user, schema, maxTokens }: ModelRequest): Promise<string> {
    // A key or another session's settings in the environment would change who pays or how it runs.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:ANTHROPIC|CLAUDE)/.test(name)))
    const args = ['-p', '--model', this.model, '--effort', EFFORT, '--system-prompt', system, '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence', '--json-schema', JSON.stringify(schema.schema), '--output-format', 'stream-json', '--verbose']
    return new Promise((resolve, reject) => {
      const child = spawn('claude', args, { cwd: this.folder, env: { ...env, CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxTokens) }, timeout: TIMEOUT_MS })
      let out = ''
      let err = ''
      child.stdout.on('data', (d: Buffer) => { out += d })
      child.stderr.on('data', (d: Buffer) => { err += d })
      child.on('error', reject)
      child.on('close', (code) => (out.includes('"type":"result"') ? resolve(out) : reject(new Error(`Claude Code ended with ${code} on ${key}: ${err.slice(0, 300)}`))))
      child.stdin.end(user)
    })
  }
}
