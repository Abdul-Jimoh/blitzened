import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkPlan } from '../src/core/check'
import { readHouse, readRuns } from '../scripts/score-runs'
import { answers, questionFor, questions } from '../src/story/question'
import { lampsOn, type SavedDrill, storyOf } from '../src/story/story'
import { takeOut } from '../src/story/take-out'

const { papers } = readHouse('sample-house')
const live = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'proof', 'live', '2026-12-28-084245437.json'), 'utf8')) as SavedDrill
const official = [...readRuns('proof/drills').map((r) => ({ ...r, house: 'sample-house' })), { ...live, house: 'sample-house' }] as SavedDrill[]

describe.each(official)('the story of $runId', (run) => {
  const story = storyOf(run, papers)
  it('has every job of the drill once, in the order of the days', () => {
    expect(story.jobs.map((j) => j.id).sort()).toEqual(run.result.verdicts.map((v) => v.problemId).sort())
    expect(story.jobs.map((j) => j.day)).toEqual([...story.jobs.map((j) => j.day)].sort((a, b) => a - b))
    expect(story.daysCoped).toBe(run.result.daysCoped)
  })
  it('gives every lamp a job, and leaves only the odd jobs to the hooks', () => {
    expect(new Set(story.jobs.map((j) => j.lamp).filter(Boolean)).size).toBe(10)
    expect(story.jobs.filter((j) => !j.lamp).length).toBeLessThanOrEqual(3)
  })
  it('quotes only what the papers say', () => {
    const text = (name: string) => papers.find((p) => p.name === name)!.text.replace(/\s+/g, ' ')
    for (const j of story.jobs) if (j.source) expect(text(j.source.paper)).toContain(j.source.quote.replace(/\s+/g, ' '))
  })
  it('asks for the one phone number that two jobs wait for, and counts what it buys', () => {
    const best = story.questions[0]!
    expect(best.ask).toBe("What is Ines's phone number?")
    expect(best.jobs).toHaveLength(2)
    expect(best.copes).toBe(7)
    for (const q of story.questions.slice(1)) expect(q.copes).toBe(3)
  })
  it('puts out only lamps that a saved verdict puts out', () => {
    expect(Object.values(lampsOn(story, 3)).filter((s) => s === 'held')).toHaveLength(4)
    const stop = lampsOn(story, 4)
    expect(stop['regular-bills']).toBe('stuck')
    expect(stop.game).toBe('stuck')
    expect([stop.internet, stop.water, stop.boiler, stop['owner-phone']]).toEqual(['off', 'off', 'off', 'off'])
    const after = lampsOn(story, 7, story.questions[0]!.jobs)
    expect(Object.entries(after).filter(([, s]) => s !== 'held').map(([l]) => l).sort()).toEqual(['boiler', 'owner-phone'])
  })
})

describe('taking a page out', () => {
  const run = official[0]!
  it('changes nothing when nothing is taken out', () => {
    for (const r of official) expect(takeOut(r.result, papers, [])).toMatchObject({ daysCoped: 3, lost: [], unknown: [] })
  })
  it('stops the home on day 1 without the page that says how to get in', () => {
    const out = takeOut(run.result, papers, ['start-here.md'])
    expect(out.daysCoped).toBe(0)
    expect(out.lost[0]).toBe('basic-way-in')
  })
  it('says that nobody knows of a job whose only paper is gone', () => {
    const out = takeOut(run.result, papers, ['library-books.txt'])
    expect(out.unknown).toEqual(out.lost)
    expect(out.lost).toHaveLength(1)
  })
  it('counts a step that gets ready for a later visit on the day of that visit, as a drill does', () => {
    const house = { startDate: '2029-10-08', days: 12 }
    const guide = { name: 'guide.md', text: 'The cleaner comes every Thursday. Add her in the lock app using the invite code.' }
    const invite = { name: 'invite.md', text: 'Lock app invite code: 8842.' }
    const cleaner = { id: 'd4-cleaner', day: 4, title: 'Get the lock app ready for the cleaner.', thing: 'cleaner', proof: { paper: 'guide.md', quote: 'The cleaner comes every Thursday.' } }
    const verdict = checkPlan(cleaner, [{ action: 'do', text: 'Add the cleaner in the lock app before her next visit on Thursday 18 October.', source: { paper: 'guide.md', quote: 'Add her in the lock app using the invite code.' }, needs: [{ what: 'lock app invite code', value: '8842', source: { paper: 'invite.md', quote: 'Lock app invite code: 8842.' } }] }], [guide, invite], '2029-10-11', { house })
    expect(verdict.ok).toBe(true)
    const out = takeOut({ ...house, problems: [cleaner], verdicts: [verdict] }, [guide, invite], ['invite.md'])
    expect(out).toMatchObject({ daysCoped: 10, lost: ['d4-cleaner'] })
    expect(out.verdicts[0]!.day).toBe(11)
    // Every page tells it on the day that the drill counted it.
    const result = { ...official[0]!.result, ...house, problems: [cleaner], verdicts: out.verdicts, daysCoped: 10 }
    const story = storyOf({ runId: '2029-10-08-020000000', house: 'x', result }, [guide])
    expect(story).toMatchObject({ daysCoped: 10, jobs: [{ day: 11, ok: false }] })
  })
  it('changes nothing for a paper that nobody needed', () => {
    for (const name of ['car-sale.txt', 'boiler-manual.txt']) expect(takeOut(run.result, papers, [name]).lost).toEqual([])
  })
})

describe('the question', () => {
  const problem = { id: 'd2-x', day: 2, title: 'Pay the gas bill.', thing: 'gas', proof: { paper: 'gas.txt', quote: 'Gas bill due' } }
  it.each([
    ['missing', 'a phone number for Ines', "What is Ines's phone number?"],
    ['missing', 'an account number', 'What is the account number?'],
    ['missing', 'where the key is kept', 'Can you say where the key is kept?'],
    ['expired', 'something still valid', 'gas.txt has run out. What takes its place?'],
    ['owner_phone', 'a code', 'How can somebody do this without your phone: pay the gas bill?'],
    ['no_proof', 'a paper', 'How does somebody do this: pay the gas bill?'],
  ] as const)('%s, %s', (kind, what, ask) => {
    expect(questionFor(problem, { kind, what, paper: 'gas.txt', evidence: [] })).toBe(ask)
  })
  it('never joins two jobs that no paper mentions', () => {
    const verdict = (id: string, day: number) => ({ problemId: id, day, ok: false, steps: [], stuck: { kind: 'no_proof' as const, what: 'any paper', paper: '', evidence: [] } })
    const list = questions({ days: 12, problems: [{ ...problem, id: 'a' }, { ...problem, id: 'b', day: 5 }], verdicts: [verdict('a', 2), verdict('b', 5)] })
    expect(list.map((q) => [q.jobs, q.copes])).toEqual([[['a'], 4], [['b'], 1]])
  })
  it('takes only an answer that holds what was asked', () => {
    const phone = { what: 'a phone number for Ines', kind: 'missing' as const }
    expect(answers(phone, "Ines is on 555-0147, she's usually in")).toBe(true)
    expect(answers(phone, 'I think she moved')).toBe(false)
    expect(answers({ what: 'the new thyroid dose', kind: 'missing' }, 'one tablet')).toBe(true)
    expect(answers({ what: 'the new thyroid dose', kind: 'missing' }, 'ask the vet')).toBe(false)
  })

  it('says that a bill is due instead of ordering the visitor to pay it, whatever words the drill used', () => {
    const titled = (title: string) => storyOf({ runId: '2027-01-04-0800', house: 'x', result: { days: 12, daysCoped: 12, startDate: '2027-01-04', dropped: [], cost: { calls: 1, usd: 0, seconds: 1 }, problems: [{ id: 'a', day: 2, title, thing: 'x', proof: { paper: 'a.txt', quote: 'x' } }], verdicts: [{ problemId: 'a', ok: true, steps: [] }] } } as unknown as Parameters<typeof storyOf>[0], []).jobs[0]!.title
    expect(titled('Pay the electricity bill of 138.20 pounds by phone with the account number.')).toBe('The electricity bill is due.')
    expect(titled('Pay the electricity bill by phone')).toBe('The electricity bill is due.')
    expect(titled('Leave the cleaner 45 pounds in cash')).toBe('Leave the cleaner £45 in cash.')
  })
})
