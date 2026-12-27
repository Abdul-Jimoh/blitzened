import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { promptVersion } from '../src/drill/version'
import { readRuns, type RunScore, scoreRun } from '../scripts/score-runs'

const summary = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'proof', 'make-or-break.json'), 'utf8')) as { passed: boolean; runs: RunScore[] }
const runs = readRuns('proof/drills')
const scores = await Promise.all(runs.map((r) => scoreRun(r, 'sample-house')))

describe('the make-or-break test, marked again from the raw replies', () => {
  it('is three drills on one version of the prompts, the one in this repo', () => {
    expect(runs).toHaveLength(3)
    expect(new Set(scores.map((s) => s.promptVersion))).toEqual(new Set([promptVersion()]))
  })

  it('matches the summary', () => {
    expect(scores).toEqual(summary.runs)
  })

  it.each(scores)('$runId finds at least 4 of 5, with at most 1 false alarm and nothing invented', (s) => {
    expect(s.found.length).toBeGreaterThanOrEqual(4)
    expect(s.falseAlarms.length).toBeLessThanOrEqual(1)
    expect(s.invented).toEqual([])
  })

  it.each(scores)('$runId says the home coped for 3 days, which is right', (s) => {
    expect(s.daysCoped).toBe(3)
  })

  it.each(scores)('$runId cost under 10 cents and took under 5 minutes', (s) => {
    expect(s.usd).toBeGreaterThan(0)
    expect(s.usd).toBeLessThan(0.1)
    expect(s.seconds).toBeLessThan(300)
  })

  it.each(runs.map((r, i) => ({ run: r, score: scores[i]! })))('$run.runId read from Box, wrote to Box and used the model', ({ run, score }) => {
    expect(score.connectors.boxReads).toBeGreaterThan(0)
    expect(score.connectors.boxUploads).toBe(1)
    expect(score.connectors.modelCalls).toBe(run.result.cost.calls)
    for (const c of run.calls) expect(Date.parse(c.time)).toBeGreaterThan(Date.parse('2026-12-26T08:00:00Z'))
  })

  it('keeps no ids or keys in the saved runs', () => {
    const all = JSON.stringify(runs)
    expect(all).not.toMatch(/sk-or-|bearer |gateway\/|\/\d{9,}/i)
  })
})
