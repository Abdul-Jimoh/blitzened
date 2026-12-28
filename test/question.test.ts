import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runDrill } from '../src/drill/run'
import type { DrillResult, Problem, StuckKind } from '../src/core/types'
import type { Model } from '../src/model/model'
import { othersBuy, sampleAnswer } from '../src/page/home'
import { questionAt } from '../src/page/owner-page'
import { afterTrying, answerPaper, isSecret, pretendAnswer, questions } from '../src/story/question'
import { type SavedDrill, storyOf } from '../src/story/story'
import { readHouse } from '../scripts/score-runs'

const nights = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'data', 'public', 'nights.json'), 'utf8')) as SavedDrill[]

/** A drill that is stuck on these things and on nothing else. */
function stuckOn(...jobs: [day: number, what: string, kind?: StuckKind][]): Pick<DrillResult, 'problems' | 'verdicts' | 'days'> {
  const problems = jobs.map(([day, what], i): Problem => ({ id: `j${i}`, day, title: `Job ${i}`, thing: what, proof: { paper: 'a.md', quote: 'a' } }))
  return { days: 12, problems, verdicts: jobs.map(([day, what, kind = 'missing'], i) => ({ problemId: `j${i}`, day, ok: false, steps: [], stuck: { kind, what, paper: 'a.md', evidence: [`line ${i}`] } })) }
}

describe('the one question', () => {
  it('is for Ines’s phone number on every official night: 3 days become 7', () => {
    for (const n of nights) {
      expect(questions(n.result)[0]).toMatchObject({ ask: "What is Ines's phone number?", copes: 7 })
      expect(n.result.daysCoped).toBe(3)
    }
  })
  it('is the one that buys the most days; then the one that settles more jobs; then the earlier day', () => {
    expect(questions(stuckOn([4, 'the account number'], [6, 'the club number'])).map((q) => q.copes)).toEqual([5, 3])
    expect(questions(stuckOn([4, 'a'], [4, 'b'], [8, 'b']))[0]!.what).toBe('b')
    expect(questions(stuckOn([4, 'a'], [4, 'b']))[0]!.what).toBe('a')
  })
  it('is never for a password, a PIN or a bank login', () => {
    for (const what of ['the bank app PIN', 'the online banking password', 'the Northshire Bank online login details', 'the full card number for the card ending 4417', 'the full number of the Visa card ending 4417', 'the one-time code']) {
      expect(isSecret({ what, kind: 'missing' }), what).toBe(true)
      expect(questions(stuckOn([4, what], [6, 'the club number'])).map((q) => q.what), what).toEqual(['the club number'])
    }
    for (const what of ['a phone number for Ines', 'the new thyroid dose', 'the account number', 'the lease reference', 'the spinning class times', 'the parking card colour']) expect(isSecret({ what, kind: 'missing' }), what).toBe(false)
  })
  it('is nothing when nothing is stuck', () => {
    expect(questions(stuckOn())).toEqual([])
  })
  it('goes to another once trying it shows that the answer is not enough', () => {
    const drill = stuckOn([4, 'the account number'], [6, 'the club number'])
    const after = afterTrying(questions(drill), [{ question: 'What is the account number?', worked: [], failed: ['j0'] }], drill)
    expect(after[0]).toMatchObject({ copes: 3, jobs: ['j0'], tried: { failed: ['j0'] } })
    expect(after.map((q) => q.copes)).toEqual([3, 3])
  })
  it('is not asked again after it was answered, as long as something else is left', () => {
    const last = nights[0]!
    const answers = [{ ask: questions(last.result)[0]!.ask, said: 'x', how: 'typed' as const, file: 'a.md', at: '', runId: 'earlier' }]
    expect(questionAt({ nights: [last], answers }).question!.ask).not.toBe(answers[0]!.ask)
    expect(questionAt({ nights: [last], answers: [] }).question!.ask).toBe(answers[0]!.ask)
  })
})

it('a trial asks only about the stuck jobs, with no new search for trouble', async () => {
  const { house, papers } = readHouse('sample-house')
  const { problems } = nights[0]!.result
  const q = questions(nights[0]!.result)[0]!
  const asked: string[] = []
  const model: Model = { ask: async ({ key }) => { asked.push(key); throw new Error('enough') } }
  await runDrill({ house, papers: [...papers, pretendAnswer(q)!], model, earlier: problems, only: q.jobs }).catch(() => {})
  expect(asked.length).toBeGreaterThan(0)
  for (const key of asked) expect(q.jobs.map((id) => `steps:${id}`)).toContain(key)
})

describe('what the page says about the question', () => {
  it('counts what the other answers would buy, and says nothing it has not counted', () => {
    expect(othersBuy(storyOf(nights[0]!, []))).toBe(' No other single answer buys any.')
    const two = { ...storyOf(nights[0]!, []), questions: questions(stuckOn([4, 'a'])).concat({ ask: 'b', what: 'b', kind: 'missing', jobs: ['x'], copes: 5 }) }
    expect(othersBuy(two)).toBe(' The next best answer would get it to 5.')
  })
  it('has the sample owner’s answer for every question any night has asked', () => {
    for (const n of nights) for (const q of questions(n.result)) expect(sampleAnswer(q), q.ask).toBeTruthy()
    expect(sampleAnswer({ what: 'a phone number for Ruth', kind: 'missing' })).toBeUndefined()
  })
  it('files the answer in the owner’s own words, under the question', () => {
    expect(answerPaper('Who?', ' Ines. ', new Date('2026-12-28T00:00:00Z'))).toBe('Question: Who?\nAnswered by the owner on 28 December 2026, typed.\n\nInes.\n')
  })
})
