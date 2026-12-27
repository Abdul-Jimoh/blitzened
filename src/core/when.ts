/** Works out which day of a drill a passage means, from its own words. The model only points at the words. */
import { allDates, dateOfDay, dayOfDate, MONTH, monthNumber } from './dates'
import { normalise } from './text'

export type When =
  | { day: number; several?: true }
  /** It names a day, but not one of these. */
  | { outside: true }
  /** No day can be read in it. */
  | { unclear: true }

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const WEEKDAY = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)s?'
const NTH: Record<string, number> = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 }
const DAILY = /\b(?:every|each) (?:single )?(?:day|morning|evening|night|afternoon)\b|\b(?:daily|nightly)\b|\b(?:once|twice|three times) a day\b|\b(?:morning and (?:night|evening)|in the morning and (?:one|again) (?:at|in))\b/i
const RUNS_TO = /\b(?:until|till|up to(?: and including)?|through)\s*$/i

const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()
const weekdayNumber = (name: string) => WEEKDAYS.indexOf(name.slice(0, 3).toLowerCase())

/** Dates written without a year, read as the one nearest the drill. */
function yearless(text: string, startDate: string): { iso: string; at: number }[] {
  const forms: [RegExp, (m: RegExpMatchArray) => [string, string]][] = [
    [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}\\b(?!,? \\d{4})`, 'gi'), (m) => [monthNumber(m[2]!), m[1]!]],
    [new RegExp(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?\\b(?!,? \\d{4})(?! ${MONTH})`, 'gi'), (m) => [monthNumber(m[1]!), m[2]!]],
  ]
  const year = Number(startDate.slice(0, 4))
  return forms.flatMap(([form, parts]) => [...text.matchAll(form)].flatMap((m) => {
    if (!/[A-Z]/.test(m[0])) return [] // "3 may be too many" is not a date
    const [month, day] = parts(m)
    const near = [year - 1, year, year + 1]
      .map((y) => `${y}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`)
      .filter((iso) => real(iso))
      .sort((a, b) => Math.abs(dayOfDate(startDate, a)) - Math.abs(dayOfDate(startDate, b)))[0]
    return near ? [{ iso: near, at: m.index }] : []
  }))
}

function real(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso)
}

function firstDayWhere(startDate: string, days: number, fits: (iso: string) => boolean): When {
  for (let day = 1; day <= days; day++) if (fits(dateOfDay(startDate, day))) return { day }
  return { outside: true }
}

function isNthWeekday(iso: string, weekday: number, nth: number): boolean {
  if (weekdayOf(iso) !== weekday) return false
  const date = Number(iso.slice(8))
  return nth > 0 ? Math.ceil(date / 7) === nth : dateOfDay(iso, 8).slice(5, 7) !== iso.slice(5, 7)
}

export const isDaily = (text: string): boolean => DAILY.test(normalise(text))

export function whenIs(passage: string, startDate: string, days: number): When {
  const text = normalise(passage)
  const inDrill = (iso: string) => dayOfDate(startDate, iso) >= 1 && dayOfDate(startDate, iso) <= days
  const dates = [...new Set([...allDates(text), ...yearless(text, startDate).map((d) => d.iso)])].sort()
  const daily = DAILY.test(text)

  if (dates.length > 0) {
    // "Every morning until 10 January" is a job from the first morning, not on the 10th.
    if (daily) {
      const lastOnly = dates.length === 1 && RUNS_TO.test(text.slice(0, startOfDate(text, startDate)).replace(new RegExp(`${WEEKDAY},? $`, 'i'), ''))
      const from = lastOnly ? startDate : dates[0]!
      const to = lastOnly || dates.length > 1 ? dates.at(-1)! : dateOfDay(startDate, days)
      if (to < startDate || from > dateOfDay(startDate, days)) return { outside: true }
      return { day: Math.max(1, dayOfDate(startDate, from)) }
    }
    const possible = dates.filter(inDrill)
    if (possible.length === 0) return { outside: true }
    return { day: dayOfDate(startDate, possible[0]!), ...(possible.length > 1 ? { several: true as const } : {}) }
  }
  if (daily) return { day: 1 }

  const nth = text.match(new RegExp(`\\b(first|second|third|fourth|last|1st|2nd|3rd|4th) ${WEEKDAY} (?:of|in) (?:the|each|every|a) month\\b`, 'i'))
  if (nth) return firstDayWhere(startDate, days, (iso) => isNthWeekday(iso, weekdayNumber(nth[2]!), NTH[nth[1]!.toLowerCase()]!))
  if (/\b(?:last day|end) of (?:the|each|every) month\b/i.test(text)) return firstDayWhere(startDate, days, (iso) => dateOfDay(iso, 2).endsWith('-01'))
  const monthly = text.match(/\b(\d{1,2})(?:st|nd|rd|th)\b(?! (?:floor|time|birthday|street|avenue))/i)
  if (monthly) return firstDayWhere(startDate, days, (iso) => Number(iso.slice(8)) === Number(monthly[1]))

  // "sat" and "sun" are ordinary words too, so a short name has to have its capital.
  const named = [...text.matchAll(new RegExp(`\\b${WEEKDAY}\\b`, 'gi'))].filter((m) => /^[A-Z]|day/.test(m[1]!)).map((m) => weekdayNumber(m[1]!))
  if (named.length > 0) return firstDayWhere(startDate, days, (iso) => named.includes(weekdayOf(iso)))
  if (/\bweekdays?\b/i.test(text)) return firstDayWhere(startDate, days, (iso) => weekdayOf(iso) % 6 !== 0)
  if (/\bweekends?\b/i.test(text)) return firstDayWhere(startDate, days, (iso) => weekdayOf(iso) % 6 === 0)
  return { unclear: true }
}

/** Where the first date in the text begins. */
function startOfDate(text: string, startDate: string): number {
  const at = text.search(new RegExp(`\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\/\\d{1,2}\\/\\d{4}|\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${MONTH}\\b|\\b${MONTH} \\d{1,2}`, 'i'))
  return at >= 0 ? at : (yearless(text, startDate)[0]?.at ?? 0)
}
