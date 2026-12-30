import type { Paper } from './types'
import { normalise } from './text'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
export const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const DATE_FORMS: [RegExp, (m: RegExpMatchArray) => [string, string, string]][] = [
  [/(\d{4})-(\d{2})-(\d{2})/, (m) => [m[1]!, m[2]!, m[3]!]],
  [/(\d{1,2})\/(\d{1,2})\/(\d{4})/, (m) => [m[3]!, m[2]!, m[1]!]],
  [new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH},? (\\d{4})`, 'i'), (m) => [m[3]!, monthNumber(m[2]!), m[1]!]],
  [new RegExp(`${MONTH} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})`, 'i'), (m) => [m[3]!, monthNumber(m[1]!), m[2]!]],
]

export function monthNumber(name: string): string {
  return String(MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1)
}

/** The first date in the text as an ISO day. 31/12/2026 is read day first. */
export function firstDate(text: string): string | null {
  let best: { at: number; iso: string } | null = null
  for (const [form, parts] of DATE_FORMS) {
    const m = text.match(form)
    if (!m || m.index === undefined || (best && best.at <= m.index)) continue
    const [y, mo, d] = parts(m)
    const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
    const real = new Date(`${iso}T00:00:00Z`)
    if (!Number.isNaN(real.getTime()) && real.toISOString().startsWith(iso)) best = { at: m.index, iso }
  }
  return best?.iso ?? null
}

export function allDates(text: string): string[] {
  const found: string[] = []
  for (const [form] of DATE_FORMS) {
    for (const m of text.matchAll(new RegExp(form.source, 'gi'))) {
      const iso = firstDate(m[0])
      if (iso && !found.includes(iso)) found.push(iso)
    }
  }
  return found
}

export function dayOfDate(startDate: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1
}

export function dateOfDay(startDate: string, day: number): string {
  return new Date(Date.parse(`${startDate}T00:00:00Z`) + (day - 1) * 86_400_000).toISOString().slice(0, 10)
}

export interface Expiry { date: string; line: string }

const PAPER_ENDS = /\b(?:expires|expiry(?: date)?|valid until|valid till|valid to|valid through|cover ends|cover ended|ends on|expired(?: on)?|ran out on|lapsed on|end date)\b/gi
const LINE_ENDS = /\b(?:up to and including|until|expires|valid to|ends on)\b/gi

function endDates(line: string, wording: RegExp): string[] {
  return [...line.matchAll(wording)].flatMap((m) => {
    const after = line.slice(m.index + m[0].length, m.index + m[0].length + 45)
    return firstDate(after) ?? []
  })
}

/** Every end date that a text gives, each with its line. */
export const endsIn = (text: string): Expiry[] => text.split('\n').map(normalise).flatMap((line) => endDates(line, PAPER_ENDS).map((date) => ({ date, line })))

export const latestOf = (ends: Expiry[]): Expiry | null => ends.reduce<Expiry | null>((latest, end) => (latest && latest.date >= end.date ? latest : end), null)

/** When the paper stops being valid. With several end dates the latest counts, so a paper is never called expired too soon. */
export const expiryOf = (paper: Paper): Expiry | null => latestOf(endsIn(paper.text))

/** True if this one line says it only holds up to a day that has already passed. */
export function linePassed(line: string, date: string): boolean {
  const ends = endDates(normalise(line), LINE_ENDS)
  return ends.length > 0 && ends.every((d) => d < date)
}
