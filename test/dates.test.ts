import { describe, expect, it } from 'vitest'
import { whenIs } from '../src/core/when'

// Day 1 is Wednesday 3 February 2027 and day 12 is Sunday 14 February.
const day = (text: string) => {
  const w = whenIs(text, '2027-02-03', 12)
  return 'day' in w ? w.day : 'outside' in w ? 'outside' : 'unclear'
}

describe('the day a paper means', () => {
  it.each([
    ['The last day to pay is Friday 5 February 2027.', 3],
    ['due 05/02/2027', 3],
    ['2027-02-14', 12],
    ['Friday 5 February', 3],
    ['Feb 9th, between 9 and noon', 7],
    ['by the 5th of February', 3],
    ['on 1 February 2027', 'outside'],
    ['Valid until 31 January', 'outside'],
    ['15 February', 'outside'],
  ])('reads the date in "%s"', (text, want) => expect(day(text)).toBe(want))

  it.each([
    ['Recycling goes out on Monday mornings', 6],
    ['Thursdays at 5pm', 2],
    ['Mondays and Thursdays', 2],
    ['Weds, 7pm', 1],
    ['every Sunday', 5],
    ['the second Tuesday of the month', 7],
    ['last Friday of the month', 'outside'],
    ['on the 10th of each month', 8],
    ['rent leaves on the 1st', 'outside'],
    ['weekends', 4],
    ['every weekday', 1],
  ])('reads the repeating day in "%s"', (text, want) => expect(day(text)).toBe(want))

  it.each([
    ['one tablet each morning, up to and including Sunday 7 February 2027', 1],
    ['every evening until 1 February 2027', 'outside'],
    ['every day from 8 February 2027', 6],
    ['daily from 6 February to 9 February', 4],
    ['Food: one pouch in the morning and one at night.', 1],
    ['twice a day', 1],
  ])('starts a daily job on the right day: "%s"', (text, want) => expect(day(text)).toBe(want))

  it.each(['Family membership 7734.', 'when she gets here', 'the month after next', 'He may call round', 'flat 3, second floor', 'She sat down', 'The sun comes in', '3 may be too many'])('will not guess a day from "%s"', (text) => {
    expect(day(text)).toBe('unclear')
  })

  it('says when a passage names more than one day of the drill, and takes the first', () => {
    expect(whenIs('14 February: not booked. Booking opens 9 February.', '2027-02-03', 12)).toEqual({ day: 7, several: true })
  })
  it('reads a date without a year across New Year', () => {
    expect(whenIs('2 January', '2026-12-28', 12)).toEqual({ day: 6 })
    expect(whenIs('29 December', '2026-12-28', 12)).toEqual({ day: 2 })
  })
})
