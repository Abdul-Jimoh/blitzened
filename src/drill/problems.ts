import { checkProblem } from '../core/check'
import { dateOfDay } from '../core/dates'
import { findQuote, hasWord, linesOf, normalise, paperNamed } from '../core/text'
import type { Cost, Paper, Problem, Quote } from '../core/types'
import { isDaily, whenIs } from '../core/when'
import type { Model } from '../model/model'
import { askTwice, MAX_TOKENS, showPapers, WHO_YOU_ARE } from './ask'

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
const quote = { type: 'object', additionalProperties: false, required: ['paper', 'quote'], properties: { paper: text, quote: text } }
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
          required: ['title', 'thing', 'proof', 'when'],
          properties: {
            title: text,
            thing: text,
            proof: quote,
            when: quote,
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
- title: the job in one short sentence.
- thing: what the job is about, as one word that is in the quote itself. Not the title of the paper, unless the quote contains it.
- proof: the paper and the line that shows the job is real.
- when: the paper and the exact words that say which day the job is for: a date, a weekday, "every morning", "on the 5th of each month". Copy only the words about this job, and only the one date that matters. For a deadline that is the last day it can be done. For something that must be done the day it opens, starts or arrives, it is that day. The words may be in another line or paper than the proof. If no paper says when, leave both parts empty.

Go through the papers one at a time so that none is skipped. List a job even if it looks as though it can't be done, or its paper is out of date: whether it can be done is tried later.

Leave out anything that needs nobody: bills that leave the bank by themselves, things the home no longer has, things that belong to somebody else, things already done, and jobs that only come up if something else happens first, unless the papers say it will. Don't invent breakdowns or emergencies, or extra jobs to get ready for another job. List a job once, even if several papers mention it or it comes round again.`
}

const DULL = new Set(['from', 'with', 'that', 'this', 'when', 'before', 'after', 'into', 'your', 'their', 'have', 'take', 'give', 'make', 'put', 'house', 'home'])

/** The word a job is about. If the model's label isn't in the lines it quotes, the first word its title shares with them is used. */
function thingOf(raw: RawProblem, papers: Paper[]): string {
  const paper = paperNamed(papers, raw.proof.paper)
  const lines = paper ? linesOf(paper, raw.proof.quote) : []
  if (raw.thing.trim() && lines.some((l) => hasWord(l, raw.thing))) return raw.thing
  const words = raw.title.split(/[^\p{L}\d'-]+/u).filter((w) => w.length > 3 && !DULL.has(w.toLowerCase()) && !/day$/i.test(w))
  return words.find((w) => lines.some((l) => hasWord(l, w))) ?? raw.thing
}

interface RawProblem { title: string; thing: string; proof: Quote; when: Quote }

/** Fetching or arranging something is done once. "Two a day" on its line is how it is used, not how often it is fetched. */
const ONCE = /^\W*(?:collect|pick up|fetch|get|buy|order|re-?order|renew|refill|request|return|send|post|book)\b/i

type Day = { day: number } | { reason: string; ask?: string }

/**
 * The day a job is for, read by code from the words the model pointed at. The model is never asked for a day itself,
 * because one job on the wrong day changes the whole score.
 */
function dayOf(raw: RawProblem, house: House, papers: Paper[]): Day {
  const read = (words: string) => whenIs(words, house.startDate, house.days)
  if (!raw.when.quote.trim()) {
    const own = read(raw.proof.quote)
    return 'day' in own ? { day: own.day } : { reason: 'no paper says when' }
  }
  const paper = paperNamed(papers, raw.when.paper)
  if (!paper || !normalise(paper.text).includes(normalise(raw.when.quote))) {
    return { reason: 'the words for its day are not in the papers', ask: `the words for when are not in ${raw.when.paper} word for word` }
  }
  const when = read(raw.when.quote)
  if ('unclear' in when) return { reason: 'no day can be read in the papers for it', ask: `no date or weekday can be read in "${raw.when.quote}". Quote the words that give one, or leave "when" empty if no paper does` }
  if ('outside' in when) return { reason: 'it falls outside the drill' }
  // A daily job quoted by its last day only: the rest of the line says it is daily.
  const line = (ONCE.test(raw.title) ? [] : linesOf(paper, raw.when.quote)).filter(isDaily).map(read).find((w) => 'day' in w && w.day < when.day)
  return { day: line && 'day' in line ? line.day : when.day, ...(when.several ? { ask: `"${raw.when.quote}" has more than one date in it. Quote only the one that matters` } : {}) }
}

/** A mistake worth sending back: a quote that isn't there, a thing the quoted line doesn't mention, a day that can't be read. */
function mistakesIn(raw: RawProblem, house: House, papers: Paper[]): string[] {
  const paper = paperNamed(papers, raw.proof.paper)
  const day = dayOf(raw, house, papers)
  return [
    ...(!paper || !findQuote(papers, raw.proof) ? [`the quote is not in ${raw.proof.paper} word for word`]
      : linesOf(paper, raw.proof.quote).some((l) => hasWord(l, raw.thing)) ? [] : [`the thing "${raw.thing}" is not a word in its quote`]),
    ...('ask' in day && day.ask ? [day.ask] : []),
  ].map((m) => `- "${raw.title}": ${m}`)
}

export interface Found { problems: Problem[]; dropped: { problem: Problem; reason: string }[] }

const isQuote = (q: unknown): boolean => typeof (q as Quote)?.paper === 'string' && typeof (q as Quote).quote === 'string'

export async function findProblems(model: Model, house: House, papers: Paper[], cost: Cost): Promise<Found> {
  const found: Found = { problems: basics(house.days), dropped: [] }
  if (papers.length === 0) return found
  let lastReadable: RawProblem[] | null = null
  const raw = await askTwice(model, { key: 'problems', system: WHO_YOU_ARE, user: problemsPrompt(house, papers), schema: PROBLEMS_SCHEMA, maxTokens: MAX_TOKENS.problems }, cost, (value) => {
    const list = (value as { problems?: RawProblem[] }).problems
    if (!Array.isArray(list)) throw new Error('there is no list of problems')
    for (const p of list) {
      if (typeof p.title !== 'string' || typeof p.thing !== 'string' || !isQuote(p.proof) || !isQuote(p.when)) throw new Error('a problem has a part missing')
    }
    for (const p of list) p.thing = thingOf(p, papers)
    lastReadable = list
    const wrong = list.flatMap((p) => mistakesIn(p, house, papers))
    if (wrong.length > 0) throw new Error(`these jobs have a mistake in them:\n${wrong.join('\n')}`)
    return list
  }) ?? lastReadable
  if (!raw) throw new Error('the stand-in could not list the problems')
  for (const r of raw) {
    const when = dayOf(r, house, papers)
    const day = 'day' in when ? when.day : 0
    const base = `d${day}-${slug(r.thing)}`
    const taken = found.problems.filter((p) => p.id === base || p.id.startsWith(`${base}-x`)).length
    const problem: Problem = { id: taken === 0 ? base : `${base}-x${taken + 1}`, day, title: r.title, thing: r.thing, proof: { paper: r.proof.paper, quote: r.proof.quote }, when: { paper: r.when.paper, quote: r.when.quote } }
    const check = 'reason' in when ? { ok: false as const, reason: when.reason } : checkProblem(problem, papers)
    if (check.ok) found.problems.push(problem)
    else found.dropped.push({ problem, reason: check.reason })
  }
  return found
}
