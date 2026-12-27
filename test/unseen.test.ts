import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dateOfDay } from '../src/core/dates'
import { readHouse } from '../scripts/score-runs'
import { markUnseen, type UnseenMark } from '../scripts/unseen'

const names = readdirSync(join(import.meta.dirname, '..', 'data')).filter((n) => n.startsWith('unseen-'))

describe.each(names)('%s, written by a model from a short brief', (name) => {
  const { house, papers, key } = readHouse(name)

  it('has every line of the answer key word for word', () => {
    for (const { paper, proofSpan } of [...key.hidden, ...key.controls]) {
      expect(papers.find((p) => p.name === paper)?.text ?? '', paper).toContain(proofSpan)
    }
  })
  it('gives every date in the drill its right weekday', () => {
    const real = Array.from({ length: house.days }, (_, i) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(dateOfDay(house.startDate, i + 1))).replace(',', ''))
    for (const p of papers) {
      for (const [, weekday, date] of p.text.matchAll(/\b(\w+day),? (\d{1,2} [A-Z][a-z]+ \d{4})\b/g)) {
        const right = real.find((r) => r.endsWith(` ${date}`))
        if (right) expect(`${weekday} ${date}`).toBe(right)
      }
    }
  })
  it('never says that anything is hidden or a test', () => {
    for (const p of papers) expect(p.text).not.toMatch(/\b(?:hidden|planted|answer key|fire drill)\b/i)
  })
})

describe('the drills on unseen houses, marked again', () => {
  const runs = markUnseen()
  it('match the published summary', () => {
    const { runs: published } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'proof', 'unseen.json'), 'utf8')) as { runs: UnseenMark[] }
    expect(runs).toEqual(published)
  })
  it('got the count right in at least 9 of the 10 drills on the last two houses run on the Sprites', () => {
    const last = runs.filter((r) => ['unseen-7', 'unseen-8'].includes(r.house))
    expect(last).toHaveLength(10)
    expect(new Set(last.map((r) => r.promptVersion)).size).toBe(1)
    expect(last.filter((r) => r.daysCoped === r.rightCount).length).toBeGreaterThanOrEqual(9)
  })
})
