import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readReply } from '../scripts/plan-model'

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

describe('the live product', () => {
  it('has no way to use the builder’s Claude plan', () => {
    const out = mkdtempSync(join(tmpdir(), 'live-'))
    for (const program of ['keeper', 'standin']) {
      const file = join(out, `${program}.mjs`)
      execFileSync(join(root, 'node_modules', '.bin', 'esbuild'), [join(root, 'src', program, 'main.ts'), '--bundle', '--platform=node', '--format=esm', `--outfile=${file}`, '--log-level=error'])
      expect(readFileSync(file, 'utf8')).not.toMatch(/claude-haiku-5-5|setting-sources|spawn\(['"]claude|scripts\/plan/)
    }
  })
})
