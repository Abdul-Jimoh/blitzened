import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlanModel, readReply } from '../scripts/plan-model'

const root = join(import.meta.dirname, '..')
const lines = (...all: object[]) => all.map((l) => JSON.stringify(l)).join('\n')
const usage = { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 5 }
const limits = (status: string) => ({ type: 'rate_limit_event', rate_limit_info: { status, unifiedWindows: { five_hour: { utilization: 0.3 }, seven_day: { utilization: 0.2 } } } })

describe('testing through Claude Code', () => {
  it('reads the structured reply, the tokens and how much of the plan is used', () => {
    const { reply, use } = readReply(lines(limits('allowed'), { type: 'result', subtype: 'success', structured_output: { steps: [] }, usage }))
    expect(reply).toEqual({ text: '{"steps":[]}', inputTokens: 112, outputTokens: 5, cachedTokens: 100, cacheWriteTokens: 10, usd: 0 })
    expect(use).toEqual({ fiveHour: 0.3, week: 0.2 })
  })
  it('stops when the plan is used up, and never passes off an error as a reply', () => {
    expect(() => readReply(lines(limits('rejected')))).toThrow('no room left')
    expect(() => readReply(lines({ type: 'result', subtype: 'error_during_execution', usage }))).toThrow('error_during_execution')
    expect(() => readReply('')).toThrow('no result')
  })
  it('gives an empty reply when the model never kept to the schema, so that it is asked again', () => {
    expect(readReply(lines({ type: 'result', subtype: 'error_max_structured_output_retries', usage })).reply.text).toBe('')
  })
})

describe('a call through Claude Code', () => {
  afterEach(() => vi.unstubAllEnvs())
  const request = { key: 'k', system: 'who you are', user: 'the papers', schema: { name: 's', schema: { type: 'object' } }, maxTokens: 9 }

  /** A stand-in for the claude command: it answers with what it was given, and says the plan is this full. */
  function fakeClaude(fiveHour: number, week = 0.1): PlanModel {
    const dir = mkdtempSync(join(tmpdir(), 'fake-'))
    const limits = { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: fiveHour }, seven_day: { utilization: week } } } }
    writeFileSync(join(dir, 'claude'), `#!${process.execPath}
let user = ''
process.stdin.on('data', (d) => { user += d }).on('end', () => {
  console.log(${JSON.stringify(JSON.stringify(limits))})
  console.log(JSON.stringify({ type: 'result', subtype: 'success', usage: ${JSON.stringify(usage)}, structured_output: { user, args: process.argv.slice(2), env: Object.keys(process.env), folder: require('fs').readdirSync('.') } }))
})`)
    chmodSync(join(dir, 'claude'), 0o755)
    vi.stubEnv('PATH', `${dir}:${process.env.PATH}`)
    return new PlanModel()
  }

  it('never passes on an API key, which would be charged, or another session’s settings', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'not-a-key')
    vi.stubEnv('CLAUDE_CODE_SESSION_ID', 'another')
    const seen = JSON.parse((await fakeClaude(0.1).ask(request)).text) as { user: string; args: string[]; env: string[]; folder: string[] }
    expect(seen.env.filter((n) => /^(ANTHROPIC|CLAUDE)/.test(n))).toEqual(['CLAUDE_CODE_MAX_OUTPUT_TOKENS'])
    expect(seen.user).toBe('the papers')
    expect(seen.args).toEqual(expect.arrayContaining(['--tools', '', '--setting-sources', '--strict-mcp-config', '--no-session-persistence', 'who you are']))
    expect(seen.folder).toEqual([])
  })
  it.each([['five hours', 0.8, 0.1], ['week', 0.1, 0.6]])('stops before the plan’s %s are used up', async (_, fiveHour, week) => {
    const model = fakeClaude(fiveHour, week)
    await model.ask(request)
    await expect(model.ask(request)).rejects.toThrow('to leave the plan for its owner')
  })
})

describe('the live product', () => {
  it('has no way to use the builder’s Claude plan', () => {
    const out = mkdtempSync(join(tmpdir(), 'live-'))
    for (const program of ['keeper', 'standin']) {
      const file = join(out, `${program}.mjs`)
      execFileSync(join(root, 'node_modules', '.bin', 'esbuild'), [join(root, 'src', program, 'main.ts'), '--bundle', '--platform=node', '--format=esm', `--outfile=${file}`, '--log-level=error'])
      expect(readFileSync(file, 'utf8')).not.toMatch(/setting-sources|rate_limit_event|stream-json|spawn\(['"]claude|scripts\/plan/)
    }
  })
})
