import { checkProblem } from '../core/check'
import { allDates, dateOfDay, dayOfDate } from '../core/dates'
import { findQuote, hasWord, linesOf, paperNamed } from '../core/text'
import type { Cost, Paper, Problem } from '../core/types'
import type { Model } from '../model/model'
import { askTwice, showPapers, WHO_YOU_ARE } from './ask'

export interface House { startDate: string; days: number }

/**
 * What every home has to cope with, on fixed days so that runs can be compared. These need no proof to be tested,
 * so an empty folder fails on day 1. Codes sent to the owner's phone are tested on every step, in checkPlan.
 */
const BASICS: [number, string, string][] = [
  [1, 'You arrive and the door is locked. Get in.', 'way in'],
  [2, 'The home is cold. Get the heating on.', 'heating'],
  [3, 'The lights go out. Get the power back.', 'power'],
  [5, 'You need to get online at the home.', 'internet'],
  [7, 'A pipe is leaking. Shut the water off.', 'water'],
  [10, 'Find out how the regular household bills get paid.', 'regular bills'],
]

export function basics(days: number): Problem[] {
  return BASICS.filter(([day]) => day <= days).map(([day, title, thing]) => ({ id: `basic-${slug(thing)}`, day, title, thing, proof: { paper: '', quote: '' }, basic: true }))
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
}

export function calendar(house: House): string {
  const format = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  return Array.from({ length: house.days }, (_, i) => `Day ${i + 1}: ${format.format(new Date(`${dateOfDay(house.startDate, i + 1)}T00:00:00Z`)).replace(',', '')}`).join('\n')
}

const text = { type: 'string' }
export const PROBLEMS_SCHEMA = {
  name: 'problems',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['problems'],
    properties: {
      problems: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['day', 'title', 'thing', 'proof'],
          properties: {
            day: { type: 'integer' },
            title: text,
            thing: text,
            proof: { type: 'object', additionalProperties: false, required: ['paper', 'quote'], properties: { paper: text, quote: text } },
          },
        },
      },
    },
  },
}

export function problemsPrompt(house: House, papers: Paper[]): string {
  return `You are in charge of the home for these days:
${calendar(house)}

${showPapers(papers)}

List every job that somebody must do on one of these days, going by the papers. Read each paper to the end, including notes added by hand. Include ordinary jobs as well as urgent ones: bills, bookings, deadlines, renewals, things that change on a date, visitors, animals, deliveries, people who come to the home.

For each job:
- day: the day it has to be done. If something can only be done from or on a certain day, use that day. For a job that repeats, list it once, on the first day it comes up.
- title: the job in one short sentence.
- thing: what the job is about, as one word that is in the quote itself. Not the title of the paper, unless the quote contains it.
- proof: the paper and the line that shows the job is real, with its date if the paper gives one.

Go through the papers one at a time so that none is skipped. List a job even if it looks as though it can't be done, or its paper is out of date: whether it can be done is tried later.

Leave out anything that needs nobody: bills that leave the bank by themselves, things the home no longer has, things that belong to somebody else, and things already done. Don't invent breakdowns or emergencies. List a job once, even if several papers mention it.`
}

interface RawProblem { day: number; title: string; thing: string; proof: { paper: string; quote: string } }

/** Uses the date in the quoted line when the model's day disagrees with it and there is only one date it can mean. */
function settleDay(raw: RawProblem, house: House, papers: Paper[]): number {
  const paper = paperNamed(papers, raw.proof.paper)
  const inWindow = (paper ? linesOf(paper, raw.proof.quote) : [])
    .flatMap(allDates)
    .map((d) => dayOfDate(house.startDate, d))
    .filter((d) => d >= 1 && d <= house.days)
  return inWindow.length === 1 && !inWindow.includes(raw.day) ? inWindow[0]! : raw.day
}

/** A mistake worth sending back: a quote that isn't there, or a thing the quoted line doesn't mention. */
function mislabelled(raw: RawProblem, papers: Paper[]): string | null {
  const paper = paperNamed(papers, raw.proof.paper)
  if (!paper || !findQuote(papers, raw.proof)) return `- "${raw.title}": the quote is not in ${raw.proof.paper} word for word`
  if (!linesOf(paper, raw.proof.quote).some((l) => hasWord(l, raw.thing))) return `- "${raw.title}": the thing "${raw.thing}" is not a word in its quote`
  return null
}

export interface Found { problems: Problem[]; dropped: { problem: Problem; reason: string }[] }

export async function findProblems(model: Model, house: House, papers: Paper[], cost: Cost): Promise<Found> {
  const found: Found = { problems: basics(house.days), dropped: [] }
  if (papers.length === 0) return found
  let lastReadable: RawProblem[] | null = null
  const raw = await askTwice(model, { key: 'problems', system: WHO_YOU_ARE, user: problemsPrompt(house, papers), schema: PROBLEMS_SCHEMA, maxTokens: 6_000 }, cost, (value) => {
    const list = (value as { problems?: RawProblem[] }).problems
    if (!Array.isArray(list)) throw new Error('there is no list of problems')
    for (const p of list) {
      if (!Number.isInteger(p.day) || typeof p.title !== 'string' || typeof p.thing !== 'string' || typeof p.proof?.paper !== 'string' || typeof p.proof.quote !== 'string') throw new Error('a problem has a part missing')
    }
    lastReadable = list
    const wrong = list.flatMap((p) => mislabelled(p, papers) ?? [])
    if (wrong.length > 0) throw new Error(`these jobs have a mistake in them:\n${wrong.join('\n')}`)
    return list
  }) ?? lastReadable
  if (!raw) throw new Error('the stand-in could not list the problems')
  for (const r of raw) {
    const day = settleDay(r, house, papers)
    const base = `d${day}-${slug(r.thing)}`
    const taken = found.problems.filter((p) => p.id === base || p.id.startsWith(`${base}-x`)).length
    const problem: Problem = { id: taken === 0 ? base : `${base}-x${taken + 1}`, day, title: r.title, thing: r.thing, proof: { paper: r.proof.paper, quote: r.proof.quote } }
    const check = day < 1 || day > house.days ? { ok: false as const, reason: 'it falls outside the drill' } : checkProblem(problem, papers)
    if (check.ok) found.problems.push(problem)
    else found.dropped.push({ problem, reason: check.reason })
  }
  return found
}
