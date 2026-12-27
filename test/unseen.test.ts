import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dateOfDay } from '../src/core/dates'
import { readHouse } from '../scripts/score-runs'

const names = readdirSync(join(import.meta.dirname, '..', 'data')).filter((n) => n.startsWith('unseen-'))

describe.each(names)('%s, written by another company’s model', (name) => {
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
