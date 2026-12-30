import { describe, expect, it } from 'vitest'
import { type AnswerKey, grade, type Marking } from '../src/core/score'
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
  it('credits a gap shown by another line, if the drill names the same missing fact on the same day', () => {
    const named: AnswerKey = { ...key, hidden: [{ ...key.hidden[0]!, fact: 'alarm code' }, { ...key.hidden[1]!, kind: 'expired', fact: 'returns label' }] }
    const says = (what: string, day = 1, evidence = 'another line', steps: Verdict['steps'] = []): Verdict => ({ problemId: 'a', day, ok: false, steps, stuck: { kind: 'missing', what, paper: 'z.txt', evidence: [evidence] } })
    const found = (v: Verdict, marking?: Marking) => grade({ problems: [], verdicts: [v] }, named, marking).found
    expect(found(says('the 4-digit alarm panel code'))).toEqual(['H1'])
    expect(found(says('the 4-digit alarm panel code'), 'first')).toEqual([])
    expect(found(says('the 4-digit alarm panel code', 3))).toEqual([])
    // The line it quotes may mention the fact while the drill lacks something else.
    expect(found(says('the address of the office', 1, 'The office wants the alarm code.'))).toEqual([])
    // Lacking somebody's number counts for what it would have asked them.
    const asks = [{ needs: [{ what: 'alarm code', value: '', askedFrom: 'Ines' }] }] as unknown as Verdict['steps']
    expect(found(says('a phone number for Ines', 1, 'x', asks))).toEqual(['H1'])
    expect(found(says('a phone number for Omar', 1, 'x', asks))).toEqual([])
    const other: AnswerKey = { ...key, hidden: [{ ...key.hidden[0]!, fact: 'bank details / account number' }] }
    expect(['her account number', 'her bank details', 'her bank'].map((what) => grade({ problems: [], verdicts: [says(what)] }, other).found.length)).toEqual([1, 1, 0])
    // A paper that ran out has to be called that.
    expect(found(says('the returns label', 2))).toEqual([])
    expect(found(says('the returns label expired on 19 March', 2))).toEqual(['H2'])
  })
  it('counts a gap only on its own day. Its line quoted on another day is a false alarm', () => {
    const early = stuckOn('a', 3, 'H1.txt', 'the planted gap in H1')
    expect(grade({ problems: [], verdicts: [early] }, key)).toMatchObject({ found: [], wrongDay: ['H1'], falseAlarms: ['a'] })
    // Found on its own day too: then only the other one is false.
    expect(grade({ problems: [], verdicts: [early, stuckOn('b', 1, 'H1.txt', 'the planted gap in H1')] }, key)).toMatchObject({ found: ['H1'], wrongDay: [], falseAlarms: ['a'] })
    // The way it was marked before 30 December, which the page still tells.
    for (const marking of ['first', 'second'] as const) expect(grade({ problems: [], verdicts: [early] }, key, marking)).toMatchObject({ found: ['H1'], falseAlarms: [] })
  })
  it('counts a paper that ran out only if the drill says that it did, also when it quotes the very line', () => {
    const card: AnswerKey = { ...key, hidden: [{ ...key.hidden[0]!, proofSpan: 'Card ending 4417, valid to 08/29', kind: 'expired' }] }
    const says = (kind: 'missing' | 'expired', what: string) => grade({ problems: [], verdicts: [{ problemId: 'a', day: 1, ok: false, steps: [], stuck: { kind, what, paper: 'H1.txt', evidence: ['Card ending 4417, valid to 08/29'] } }] }, card)
    expect(says('missing', 'the full card number')).toMatchObject({ found: [], missed: ['H1'], falseAlarms: ['a'] })
    expect(says('missing', 'a card that has not expired').found).toEqual(['H1'])
    expect(says('expired', 'a paper that is still valid').found).toEqual(['H1'])
  })
  it('knows a paper by the name it had when the drill ran', () => {
    expect(grade({ problems: [], verdicts: [stuckOn('a', 1, 'old.txt', 'the planted gap in H1')] }, { ...key, renamed: { 'old.txt': 'H1.txt' } })).toMatchObject({ found: ['H1'], falseAlarms: [] })
  })
  it('takes an empty line for no evidence', () => {
    expect(grade({ problems: [], verdicts: [stuckOn('a', 1, 'H1.txt', '')] }, key)).toMatchObject({ found: [], falseAlarms: ['a'] })
  })
  it('counts a problem about something the home does not own, but not a card', () => {
    expect(grade({ problems: [about('a', 'the car'), about('b', 'house card')], verdicts: [] }, key).inventedCrises).toEqual(['a'])
  })
})
