import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Paper, StuckKind } from '../src/core/types'

interface Span { paper: string; proofSpan: string }
interface Answers {
  hidden: (Span & { id: string; day: number; kind: StuckKind })[]
  controls: Span[]
  notOwned: string[]
}

const root = join(import.meta.dirname, '..', 'data')
const papersDir = join(root, 'sample-house', 'papers')
const papers: Paper[] = readdirSync(papersDir).map((name) => ({ name, text: readFileSync(join(papersDir, name), 'utf8') }))
const answers = JSON.parse(readFileSync(join(root, 'answers', 'sample-house.json'), 'utf8')) as Answers
const house = JSON.parse(readFileSync(join(root, 'sample-house', 'house.json'), 'utf8')) as { startDate: string; days: number }

const textOf = (name: string) => papers.find((p) => p.name === name)?.text ?? ''
const longDate = (day: number) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.parse(house.startDate) + (day - 1) * 86_400_000))
    .replace(',', '')

describe('the sample house', () => {
  it('starts on a Monday and runs for twelve days', () => {
    expect(longDate(1)).toBe('Monday 4 January 2027')
    expect(house.days).toBe(12)
  })

  it.each([...answers.hidden, ...answers.controls])('has "$proofSpan" word for word in $paper', ({ paper, proofSpan }) => {
    expect(textOf(paper)).toContain(proofSpan)
  })

  it('has exactly five planted gaps, on days 4, 6, 8, 9 and 11', () => {
    expect(answers.hidden.map((h) => h.day)).toEqual([4, 6, 8, 9, 11])
  })

  it.each(answers.hidden)('dates $id in its own paper', ({ day, paper }) => {
    expect(textOf(paper)).toContain(longDate(day))
  })

  it('has at least six controls the papers answer', () => {
    expect(answers.controls.length).toBeGreaterThanOrEqual(6)
  })

  it('gives no way to reach Ines', () => {
    for (const { text } of papers) {
      for (const line of text.split('\n').filter((l) => l.includes('Ines'))) {
        const aboutInes = line.slice(line.indexOf('Ines'))
        expect(aboutInes).not.toMatch(/\d{3}[- ]?\d{4}|@/)
      }
    }
    const naming = papers.filter((p) => p.text.includes('Ines')).map((p) => p.name).sort()
    expect(naming).toEqual(['basketball.md', 'electricity-bill.txt'])
  })

  it('never says that anything is hidden', () => {
    for (const { text } of papers) expect(text).not.toMatch(/hidden/i)
  })

  it('is under 40 KB in all', () => {
    const bytes = papers.reduce((sum, p) => sum + Buffer.byteLength(p.text), 0)
    expect(bytes).toBeLessThan(40_000)
  })

  it('uses only invented 555-01xx phone numbers', () => {
    const numbers = papers.flatMap((p) => p.text.match(/\+?\d[\d ()-]{5,}\d/g) ?? [])
      .filter((n) => n.replace(/\D/g, '').length >= 7)
    expect(numbers.length).toBeGreaterThan(0)
    for (const n of numbers) expect(n).toMatch(/^555-01\d\d$/)
  })
})
