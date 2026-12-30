import { describe, expect, it } from 'vitest'
import { phoneNumbers } from '../src/core/text'
import { answers, hintFor, refusal, tidyAnswer } from '../src/story/question'
import { tidyPhone } from '../src/story/phone'

const INES = { what: 'a phone number for Ines', kind: 'missing' as const }

describe('a phone number in an answer', () => {
  it.each([
    ['555.0147', '555 0147'],
    ['555,0147', '555 0147'],
    ['555/0147', '555 0147'],
    ['555, 0147', '555 0147'],
    ['020.7946.0958', '020 7946 0958'],
    ['01.42.68.53.00', '01 42 68 53 00'],
    ['030/123456', '030 123456'],
    ['030/1234567', '030 1234567'],
    ['+49 30/1234567', '+49 30 1234567'],
    ['0161/496 0147', '0161 496 0147'],
    ['(030)/1234567', '(030) 1234567'],
    ['+44.20.7946.0958', '+44 20 7946 0958'],
    ['(020).7946.0958', '(020) 7946 0958'],
    ['0161 496,0147', '0161 496 0147'],
    ['Flat 4, 020.7946.0958', 'Flat 4, 020 7946 0958'],
    ['five five five, zero one four seven', '555 0147'],
    ['Ines is on Five five five oh one four seven. She works days.', 'Ines is on 5550147. She works days.'],
    ['double five five dash zero one four seven', '555-0147'],
    ['plus four four, two zero, seven nine four six, zero nine five eight', '+44 20 7946 0958'],
    ['Oh, five five five, 0147', 'Oh, 555 0147'],
    ['five five five zero one four seven, two rings', '5550147, two rings'],
  ])('is written so that the drill can read it: %s', (said, tidy) => {
    expect(phoneNumbers(said)).not.toEqual(phoneNumbers(tidy))
    expect(tidyPhone(said)).toBe(tidy)
    expect(phoneNumbers(tidy)).toHaveLength(1)
    expect(answers(INES, said)).toBe(true)
  })
  it.each(['Ines is on 555-0147. She works days.', '555-0147, 9 to 5', '555 0147, 9.30 to 17.00', '555-0147, 555-0148', '555-0147/555-0148', '555-0147/8', 'oh 555-0147', '555-0147 one evening', '+44 20 7946 0958'])('stays as it was when it can be read already: %s', (said) => {
    expect(tidyPhone(said)).toBe(said)
    expect(answers(INES, said)).toBe(true)
  })
  it.each(['12.01.2027', 'by 12/01/2027', '2027/01/12', 'between 9.30, 10.45', '£1,250,000', '555-01', 'one two three', 'I have two kids and one dog', 'zero one six one four nine six zero one forty seven', 'eight hundred five five five zero one four seven'])('is not made out of something else: %s', (said) => {
    expect(tidyPhone(said)).toBe(said)
    expect(answers(INES, said)).toBe(false)
  })
  it.each([['555.0147/555.0199', '555 0147/555 0199'], ['555.0147,555.0199', '555 0147,555 0199'], ['020.7946.0958/0161.496.0147', '020 7946 0958/0161 496 0147']])('is never two numbers run together: %s', (said, tidy) => {
    expect(tidyPhone(said)).toBe(tidy)
    expect(phoneNumbers(tidy)).toHaveLength(2)
  })
  it('is asked for with a hint, and refused with the reason', () => {
    expect(hintFor(INES, 'sample')).toBe('Any made-up number works, with at least 7 digits.')
    expect(hintFor(INES, 'own')).toBe('Any number works, with at least 7 digits.')
    expect(refusal(INES, '555 01')).toBe('A phone number needs at least 7 digits.')
    expect(refusal(INES, 'five five five')).toBe('A phone number needs at least 7 digits.')
    expect(refusal(INES, 'no idea')).toBe("That doesn't give the stand-in a phone number for Ines. A phone number needs at least 7 digits.")
    expect(refusal(INES, '5550147 5550148 5550149')).toBe('A phone number has at most 15 digits. Give just one.')
  })
  it.each(["Tomas Dunmore's mobile number", 'Ines’s contact number', 'the landline number for the farm'])('is asked for in the same way when it goes by another name: %s', (what) => {
    const question = { what, kind: 'missing' as const }
    expect(hintFor(question, 'own')).toBe(hintFor(INES, 'own'))
    expect(answers(question, '5')).toBe(false)
    expect(answers(question, tidyAnswer(question, '555.0147'))).toBe(true)
  })
  it.each([
    ['padlock 4-digit combination, held by Ruth Pemberton, with no contact number given', '4471'],
    ['electricity account number, which only Ines has and her contact number is not in the papers', 'HV-2041'],
    ['Activation code expired on 2 February 2031; no new code or Fernlight contact number in the papers', 'SNOW31'],
  ])('is not asked for when it is only mentioned: %s', (what, said) => {
    expect(hintFor({ what, kind: 'missing' }, 'own')).toBeUndefined()
    expect(answers({ what, kind: 'missing' }, said)).toBe(true)
  })
  it('changes nothing in the answer to any other question', () => {
    const dose = { what: 'the new dose', kind: 'missing' as const }
    expect(hintFor(dose, 'sample')).toBeUndefined()
    expect(tidyAnswer(dose, ' 2.5 mg, one tablet, five days, 555.0147 ')).toBe('2.5 mg, one tablet, five days, 555.0147')
    expect(refusal(dose, 'x')).toBe("That doesn't give the stand-in the new dose.")
  })
})
