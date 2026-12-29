import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { missed, night, oncePer } from '../src/keeper/night'
import { PRETEND_PAPER, pretendAnswer, questions } from '../src/story/question'
import { afresh, aHome, NOW, papers, saved, standin } from './a-home'
import { closeAll } from './fakes'

beforeEach(afresh)
afterEach(closeAll)

describe('a night', () => {
  it('drills, tries the best questions with a made-up answer, files the report with the question, and is kept', async () => {
    const { options, state, fake, ledger, wipes } = await aHome()
    expect((await night(options)).ran).not.toBeNull()
    const [first, trial] = standin.asked
    expect(first!.papers.map((p) => p.name)).not.toContain(PRETEND_PAPER)
    expect(trial!.only).toEqual(questions(saved.result)[0]!.jobs)
    expect(trial!.papers.at(-1)!.text).toContain("Ines's phone number is 555-")
    // The machine is reset before every drill it is given.
    expect(wipes()).toBe(standin.asked.length)
    expect(fake.reports()[0]!.versions[0]).toContain("**The one question:** What is Ines's phone number? Simulated: an answer takes the home from 3 days to 7.")
    const [kept] = state.nights()
    expect(kept!.tried![0]).toMatchObject({ question: "What is Ines's phone number?", failed: [] })
    expect(kept!.papers).toHaveLength(papers.length)
    expect(ledger.standing(NOW).total).toBeGreaterThan(0.02)
    // A made-up answer never reaches the owner's own papers.
    expect(fake.items.map((i) => i.name)).not.toContain(PRETEND_PAPER)
  })
  it('asks another question when the best one turns out not to be enough', async () => {
    standin.works = (r) => !r.papers.at(-1)!.text.includes('Ines')
    const { options, state, fake } = await aHome()
    await night(options)
    expect(state.nights()[0]!.tried!.find((t) => t.question.includes('Ines'))!.worked).toEqual([])
    expect(fake.reports()[0]!.versions[0]).not.toContain('takes the home from 3 days to 7')
  })
  it('happens once, even if the schedule and the check for a missed night both ask', async () => {
    const { options } = await aHome()
    await night(options)
    expect(await night(options)).toEqual({ ran: null, why: 'done already' })
    expect((await night({ ...options, again: true })).ran).not.toBeNull()
  })
  it('is tried once more when it breaks off, and what it had spent is counted', async () => {
    standin.breaks = 1
    const { options, waits, state } = await aHome()
    expect((await night(options)).ran).not.toBeNull()
    expect(waits).toEqual([60_000])
    expect(state.nights()).toHaveLength(1)
  })
  it('counts a trial that lost the line at its own limit, and never as money given back', async () => {
    standin.cuts = (r) => r.only !== undefined
    const { options, ledger } = await aHome()
    const { ran } = await night(options)
    expect(ran!.spent.backupUsd).toBeLessThanOrEqual(ran!.spent.usd)
    const { total, backup } = ledger.standing(NOW)
    expect(total).toBeGreaterThanOrEqual(0.02 - 1e-9)
    expect(total + backup).toBeCloseTo(ran!.spent.usd, 9)
  })
  it('keeps nothing when it breaks twice, so the page goes on telling the last good one', async () => {
    standin.breaks = 2
    const { options, state, fake } = await aHome()
    expect(await night({ ...options, began: 'scheduled' })).toEqual({ ran: null, why: 'failed' })
    expect(state.nights()).toEqual([])
    expect(state.failures()).toMatchObject([{ began: 'scheduled', why: expect.stringContaining('broke') }])
    expect(fake.reports()).toEqual([])
  })
  it('waits for a visitor to finish', async () => {
    const { options, ledger } = await aHome({ judges: 0 })
    const visitor = ledger.start('visitor', 'ann', NOW)
    // The ledger looks at the real clock, so the visitor began just now.
    let waited = 0
    const end = await night({ ...options, wait: async () => { if (++waited === 3 && visitor.ok) ledger.end(visitor.id, { spent: { usd: 0, backupUsd: 0 } }) } })
    expect(end.ran).not.toBeNull()
  })
  it('leaves last night’s result and report in place when Box fails, and writes down why', async () => {
    const { options, state, fake } = await aHome()
    await night(options)
    const [before] = state.nights()
    const end = await night({ ...options, began: 'scheduled', now: () => new Date('2026-12-30T02:14:00Z'), box: async () => { throw new Error('Box GET: 503') } })
    expect(end).toEqual({ ran: null, why: 'failed' })
    expect(state.nights()).toEqual([before])
    expect(fake.reports()).toHaveLength(1)
    expect(state.failures()[0]).toMatchObject({ began: 'scheduled', why: 'Box GET: 503' })
  })
  it('happens once when two processes start it at the same moment', async () => {
    const { options, state } = await aHome()
    const wait = () => new Promise<void>((r) => setTimeout(r, 5))
    const ends = await Promise.all([night({ ...options, began: 'scheduled', wait }), night({ ...options, began: 'made up', wait })])
    expect(ends.filter((e) => e.ran)).toHaveLength(1)
    expect(ends.find((e) => !e.ran)).toEqual({ ran: null, why: 'done already' })
    expect(state.nights()).toHaveLength(1)
  })
  it('says what set it going', async () => {
    for (const [began, says] of [[undefined, 'by hand'], ['scheduled', 'scheduled'], ['made up', 'made up']] as const) {
      const { options, state } = await aHome()
      await night({ ...options, ...(began ? { began } : {}) })
      expect(state.nights()[0]!.began).toBe(says)
    }
  })
  it('does not start without money', async () => {
    const { options } = await aHome({ total: 0 })
    expect(await night(options)).toEqual({ ran: null, why: 'total' })
    expect(standin.asked).toEqual([])
  })
})

it('a missed night is noticed after 26 hours, and never on a home that has had none', async () => {
  const { options, state } = await aHome()
  expect(missed(state, NOW)).toBe(false)
  await night(options)
  expect(missed(state, new Date('2026-12-30T03:00:00Z'))).toBe(false)
  expect(missed(state, new Date('2026-12-30T05:00:00Z'))).toBe(true)
})

it('a made-up answer is only offered for a fact, never for what replaces a paper or a phone', () => {
  const kinds = questions(saved.result).map((q) => [q.kind, pretendAnswer(q) !== null])
  for (const [kind, offered] of kinds) expect(offered).toBe(kind === 'missing')
})

it('ten visits at once ask for a missed night only once, and again after a while if it is still missing', () => {
  let asked = 0
  let now = 0
  const visit = oncePer(600_000, () => { asked++ }, () => now)
  for (let i = 0; i < 10; i++) visit()
  expect(asked).toBe(1)
  now = 600_000
  visit()
  expect(asked).toBe(2)
})
