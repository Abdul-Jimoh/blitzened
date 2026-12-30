import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runDrill } from '../src/drill/run'
import type { DrillResult, Problem, StuckKind } from '../src/core/types'
import type { Model } from '../src/model/model'
import { sampleAnswer } from '../src/page/home'
import { questionAt } from '../src/page/owner-page'
import { afterTrying, answerPaper, answers, isSecret, pretendAnswer, questions } from '../src/story/question'
import type { SavedDrill } from '../src/story/story'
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
    for (const what of ['the bank app PIN', 'the online banking password', 'the Northshire Bank online login details', 'the full card number for the card ending 4417', 'the full number of the Visa card ending 4417', 'the one-time code', 'the telephone banking code', 'the memorable word for the bank', 'the bank card code', 'the 6-digit bank approval code', 'the security question', 'the bank’s code', 'the Visa card’s number', 'the banking passkey', 'the Mastercard CVC', 'the 3-digit code on the back of the Visa card', 'the bank OTP', 'the bank transfer code', 'the recovery codes', 'the code the bank texts', 'the code from the bank', 'the one time code', 'the log-on details for the bank', 'the pass code', 'the code from the card reader', 'six-digit code sent to mobile phone', 'the code that Hallam Bank sends', 'the code for the bank app']) {
      expect(isSecret({ what, kind: 'missing' }), what).toBe(true)
      expect(questions(stuckOn([4, what], [6, 'the club number'])).map((q) => q.what), what).toEqual(['the club number'])
    }
    for (const what of ['a phone number for Ines', 'the new thyroid dose', 'the account number', 'the lease reference', 'the spinning class times', 'the parking card colour', 'the key safe code', 'the yard gate code', 'the alarm code', 'the code on the lodger’s door', 'the number on the back door', 'the parcel collection code', 'the postcode for the order', 'where the card reader is kept', 'the passenger pass number', 'the boiler engineer’s code for the oil tank', 'the log on the fire', 'the account number and sort code for the bank transfer', 'the microchip number from the vet card', 'the collection code from the collection card']) expect(isSecret({ what, kind: 'missing' }), what).toBe(false)
  })
  it('is tried out with an answer of the kind that was asked for', () => {
    const pretend = (what: string) => pretendAnswer({ ask: 'x', what, kind: 'missing' })!.text.split('\n\n')[1]!.trim()
    for (const what of ['a phone number for Ines', "Ines's phone number", 'Ines’s phone number', 'a phone number', 'a way to book', "Ines's mobile number", 'Ines’s contact number', 'a contact number for the vet']) expect(answers({ what: 'a phone number', kind: 'missing' }, pretend(what)), what).toBe(true)
    for (const what of ["Ines's phone number", 'Ines’s phone number', "Ines's mobile number", 'Ines’s contact number']) expect(pretend(what), what).toContain("Ines's phone number is")
    for (const what of ['the amount to pay', 'the price of the coal']) expect(pretend(what), what).toMatch(/£\d/)
    expect(pretend('the new thyroid dose')).toContain('2.5 mg')
    expect(pretend('the amount of food')).toContain('2.5 mg')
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
  it('has the sample owner’s answer for every question any night has asked', () => {
    for (const n of nights) for (const q of questions(n.result)) expect(sampleAnswer(q), q.ask).toBeTruthy()
    expect(sampleAnswer({ what: 'a phone number for Ruth', kind: 'missing' })).toBeUndefined()
  })
  it('files the answer in the owner’s own words, under the question', () => {
    expect(answerPaper('Who?', ' Ines. ', new Date('2026-12-28T00:00:00Z'))).toBe('Question: Who?\nAnswered by the owner on 28 December 2026, typed.\n\nInes.\n')
  })
})
