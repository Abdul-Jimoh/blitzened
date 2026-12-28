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
  it('keep the first final check as it was: six of ten right when run, against a bar of nine', () => {
    const check = marks.filter((m) => ['unseen-11', 'unseen-13'].includes(m.house))
    expect(check).toHaveLength(10)
    expect(check.filter((m) => (m.saidThen ?? m.daysCoped) === m.rightCount)).toHaveLength(6)
    expect(check.filter((m) => m.daysCoped === m.rightCount)).toHaveLength(10)
  })
  it('keep the second final check as it was: four right of the eight drills that finished', () => {
    const check = marks.filter((m) => ['unseen-14', 'unseen-15'].includes(m.house))
    expect(check).toHaveLength(8)
    expect(check.filter((m) => (m.saidThen ?? m.daysCoped) === m.rightCount)).toHaveLength(4)
    expect(check.filter((m) => m.daysCoped === m.rightCount)).toHaveLength(8)
  })
  it('keep the third check as it was: six of ten right when run, and one still wrong after the fixes', () => {
    const check = marks.filter((m) => /^unseen-(?:1[6-9]|2[0-5])$/.test(m.house))
    expect(new Set(check.map((m) => m.house)).size).toBe(10)
    expect(check).toHaveLength(10)
    expect(check.filter((m) => (m.saidThen ?? m.daysCoped) !== m.rightCount).map((m) => m.house)).toEqual(['unseen-20', 'unseen-22', 'unseen-24', 'unseen-25'])
    expect(check.filter((m) => m.daysCoped !== m.rightCount).map((m) => m.house)).toEqual(['unseen-25'])
  })
  it('keep the fourth check as it was: nine of ten right when run', () => {
    const check = marks.filter((m) => /^unseen-(?:2[6-9]|3[0-5])$/.test(m.house))
    expect(new Set(check.map((m) => m.house)).size).toBe(10)
    expect(check).toHaveLength(10)
    expect(check.filter((m) => (m.saidThen ?? m.daysCoped) !== m.rightCount).map((m) => m.house)).toEqual(['unseen-34'])
    expect(check.reduce((n, m) => n + m.then.found, 0)).toBe(36)
  })
  it('keep the answered house as it was: two of three right when run, and all three once a plan may ask the person it rings', () => {
    const answered = marks.filter((m) => m.house === 'answered-house')
    expect(answered.map((m) => m.saidThen ?? m.daysCoped).sort((a, b) => a - b)).toEqual([3, 12, 12])
    expect(answered.map((m) => m.daysCoped)).toEqual([12, 12, 12])
  })
})
