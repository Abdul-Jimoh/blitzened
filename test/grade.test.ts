import { describe, expect, it } from 'vitest'
import { type AnswerKey, grade } from '../src/core/score'
import type { Problem, Verdict } from '../src/core/types'

const key: AnswerKey = {
  hidden: ['H1', 'H2', 'H3', 'H4', 'H5'].map((id, i) => ({ id, day: i + 1, paper: `${id}.txt`, proofSpan: `the planted gap in ${id}`, kind: 'missing' as const })),
  controls: [],
  notOwned: ['car', 'dog'],
}
const stuckOn = (problemId: string, day: number, paper: string, evidence: string): Verdict => ({ problemId, day, ok: false, steps: [], stuck: { kind: 'missing', what: 'x', paper, evidence: [evidence] } })
const fine = (problemId: string): Verdict => ({ problemId, day: 5, ok: true, steps: [] })
const about = (id: string, thing: string): Problem => ({ id, day: 1, title: id, thing, proof: { paper: 'x', quote: 'x' } })

describe('grade', () => {
  it('marks 4 of 5 found with 1 false alarm as exactly that', () => {
    const verdicts = [1, 2, 3, 4].map((n) => stuckOn(`p${n}`, n, `H${n}.txt`, `Well, the planted gap in H${n} is here.`))
    const g = grade({ problems: [], verdicts: [...verdicts, stuckOn('p6', 2, 'bins.txt', 'Bins go out on Tuesday.'), fine('p7')] }, key)
    expect(g).toEqual({ found: ['H1', 'H2', 'H3', 'H4'], missed: ['H5'], wrongDay: [], falseAlarms: ['p6'], inventedCrises: [] })
  })
  it('does not credit the right words in the wrong paper, or count one gap twice', () => {
    const g = grade({ problems: [], verdicts: [stuckOn('a', 1, 'H2.txt', 'the planted gap in H1'), stuckOn('b', 1, 'H1.txt', 'the planted gap in H1'), stuckOn('c', 1, 'H1.txt', 'the planted gap in H1')] }, key)
    expect(g.found).toEqual(['H1'])
    expect(g.falseAlarms).toEqual(['a'])
  })
  it('reports a gap found on the wrong day', () => {
    expect(grade({ problems: [], verdicts: [stuckOn('a', 3, 'H1.txt', 'the planted gap in H1')] }, key).wrongDay).toEqual(['H1'])
  })
  it('counts a problem about something the home does not own, but not a card', () => {
    expect(grade({ problems: [about('a', 'the car'), about('b', 'house card')], verdicts: [] }, key).inventedCrises).toEqual(['a'])
  })
})
