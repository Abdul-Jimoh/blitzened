import { describe, expect, it } from 'vitest'
import { dateOfDay } from '../src/core/dates'
import { readHouse } from '../scripts/score-runs'

const { house, papers, key } = readHouse('second-house')
const textOf = (name: string) => papers.find((p) => p.name === name)?.text ?? ''
const longDate = (day: number) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${dateOfDay(house.startDate, day)}T00:00:00Z`))
    .replace(',', '')

describe('the second house, which no prompt was tuned on', () => {
  it('has five planted gaps, on days 3, 5, 7, 10 and 11', () => {
    expect(key.hidden.map((h) => h.day)).toEqual([3, 5, 7, 10, 11])
  })

  it.each([...key.hidden, ...key.controls])('has "$proofSpan" word for word in $paper', ({ paper, proofSpan }) => {
    expect(textOf(paper)).toContain(proofSpan)
  })

  it.each(key.hidden.filter((h) => h.id !== 'H2'))('dates $id in its own paper', ({ day, paper }) => {
    expect(textOf(paper)).toContain(longDate(day))
  })

  it('writes every date with the right weekday', () => {
    const dates = papers.flatMap((p) => p.text.match(/\b\w+day \d{1,2} \w+ 2027\b/g) ?? [])
    expect(dates.length).toBeGreaterThan(5)
    const real = Array.from({ length: house.days }, (_, i) => longDate(i + 1))
    for (const d of dates) expect(real).toContain(d)
  })

  it('gives no way to reach Grandad Piet or Marek', () => {
    for (const who of ['Piet', 'Marek']) {
      const naming = papers.flatMap((p) => p.text.split('\n').filter((l) => l.includes(who)))
      expect(naming).toHaveLength(1)
      expect(naming[0]).not.toMatch(/\d{3}[- ]?\d{4}|@/)
    }
  })

  it('shares no planted line with the first house', () => {
    const first = readHouse('sample-house').papers.map((p) => p.text).join('\n')
    for (const h of key.hidden) expect(first).not.toContain(h.proofSpan)
  })
})
