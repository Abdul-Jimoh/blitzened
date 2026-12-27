import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { markPlanRun, type PlanMark, readPlanRuns } from '../scripts/plan-summary'

const summary = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'proof', 'through-claude-code.json'), 'utf8')) as { runs: PlanMark[] }
const runs = readPlanRuns()
const marks = await Promise.all(runs.map(markPlanRun))

describe('drills through Claude Code, marked again from the raw replies', () => {
  it('match the summary', () => {
    expect(marks).toEqual(summary.runs)
  })
  it('say on every run which way the model was reached', () => {
    for (const r of runs) expect(r.through).toMatch(/^Claude Code .* on the builder's own Claude plan, claude-haiku-5-5, effort medium$/)
  })
  it('score the official house as the Sprites do: 3 of 12 days, with all five gaps found', () => {
    const official = marks.filter((m) => m.house === 'sample-house')
    expect(official.length).toBeGreaterThanOrEqual(3)
    for (const m of official) expect([m.daysCoped, m.found]).toEqual([3, 5])
  })
})
