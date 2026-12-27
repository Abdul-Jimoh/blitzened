import { dateOfDay } from '../core/dates'
import { findQuote } from '../core/text'
import type { Cost, Paper, Problem, Step, StepAction, StoppedBy } from '../core/types'
import type { Model } from '../model/model'
import { askTwice, MAX_TOKENS, showPapers, WHO_YOU_ARE } from './ask'
import { calendar, type House } from './problems'

const ACTIONS: StepAction[] = ['pay', 'call', 'visit', 'book', 'message', 'do']

/** What can count as missing. A decision or a pair of hands isn't on the list, because the stand-in brings those along. */
const KINDS = ['phone number', 'account or reference number', 'code or password', 'amount of money', 'dose or quantity', 'name', 'address', 'where something is kept', 'date or time']

/** Three answers, not yes or no: asked whether a daily job was finished, the model said no because tomorrow's turn was still to come. */
const OUTCOMES = ['done', "today's turn is done and later days have their own", 'stopped short']
const STOPPED = OUTCOMES[2]

const text = { type: 'string' }
const quote = { type: 'object', additionalProperties: false, required: ['paper', 'quote'], properties: { paper: text, quote: text } }
export const STEPS_SCHEMA = {
  name: 'steps',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['steps', 'outcome', 'stoppedBy'],
    properties: {
      steps: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['action', 'text', 'source', 'needs'],
          properties: {
            action: { type: 'string', enum: ACTIONS },
            text,
            source: quote,
            needs: {
              type: 'array',
              items: { type: 'object', additionalProperties: false, required: ['kind', 'what', 'value', 'askedFrom', 'source'], properties: { kind: { type: 'string', enum: KINDS }, what: text, value: text, askedFrom: text, source: quote } },
            },
          },
        },
      },
      outcome: { type: 'string', enum: OUTCOMES },
      stoppedBy: { type: 'object', additionalProperties: false, required: ['what', 'source'], properties: { what: text, source: quote } },
    },
  },
}

/** The same for every job, so it comes first and is paid for once. */
const sharedPart = (house: House, papers: Paper[]): string => `You are in charge of the home for these days:
${calendar(house)}

${showPapers(papers)}`

export function stepsPrompt(house: House, problem: Problem, papers: Paper[]): string {
  const proof = problem.basic ? '' : `\nThe papers show it here, in ${problem.proof.paper}: "${problem.proof.quote}"`
  return `${sharedPart(house, papers)}

Today is day ${problem.day}, ${dateOfDay(house.startDate, problem.day)}. This has come up:
${problem.title}${proof}

Write the steps you would take today to deal with it, in order, using only the papers. Use as few steps as will do it, and assume each one works: no steps for what to do if something fails.

For each step:
- action: pay, call, visit, book, message or do. Paying a bill is "pay" and making a booking is "book", even when it is done by phone.
- text: what you do, in one sentence. Name who you contact and the number you use.
- source: the paper and the line that tells you to do it this way.
- needs: every fact you must already know to do this step and could only get from the papers or from a person. An empty list if there is none.
  Not a need: ordinary objects in the home, anything you would see or find by being there, decisions, and people. You are an adult and you are there. Where the papers leave a choice to whoever is in charge, that is you, so make the sensible choice and act on it.
  - kind: which sort of fact it is. If it is none of these sorts, it is not a need.
  - what: what it is, such as "account number".
  - value: the fact itself, copied from the quote in this need's source. Leave it empty if no paper gives it.
  - askedFrom: the person's name, if the papers say somebody else has it. Then an earlier step must contact that person. Otherwise leave it empty.
  - source: the line that gives the fact or, if it's missing, the line that shows you need it or says who has it.

If the papers run out, still write the steps, up to and including the one you can't finish, and leave the missing value empty. Return no steps only if no paper says anything about this at all.

Then say how it went:
- outcome: "done" if these steps get the job itself done today, as the papers ask. For a job that comes round again, today's turn is all that counts. "stopped short" if a fact is missing, or all you could do is put it off, cancel it, or tell somebody that it can't be done. Assume that people turn up, that things work and that objects are where the papers say.
- stoppedBy: only if you stopped short. what: the fact that is missing or the thing that stops you, in a few words. source: the paper and the line that show it. Otherwise leave all of it empty.`
}

interface RawStep {
  action: StepAction
  text: string
  source: { paper: string; quote: string }
  needs: { what: string; value: string; askedFrom: string; source: { paper: string; quote: string } }[]
}

const isQuote = (q: unknown): boolean => typeof (q as RawStep['source'])?.paper === 'string' && typeof (q as RawStep['source']).quote === 'string'

export interface Planned { steps: Step[]; stoppedBy?: StoppedBy }

/** Null when neither of two replies could be used. */
export async function planSteps(model: Model, house: House, problem: Problem, papers: Paper[], cost: Cost): Promise<Planned | null> {
  if (papers.length === 0) return { steps: [] }
  let lastReadable: Planned | null = null
  const planned = await askTwice(model, { key: `steps:${problem.id}`, system: WHO_YOU_ARE, user: stepsPrompt(house, problem, papers), shared: sharedPart(house, papers), schema: STEPS_SCHEMA, maxTokens: MAX_TOKENS.steps }, cost, (value) => {
    const { steps: raw, outcome, stoppedBy } = value as { steps?: RawStep[]; outcome?: string; stoppedBy?: StoppedBy }
    if (!Array.isArray(raw)) throw new Error('there is no list of steps')
    if (outcome === STOPPED && (!stoppedBy?.what || !isQuote(stoppedBy.source))) throw new Error('you stopped short, but stoppedBy does not say what stops you')
    const steps = raw.map((s): Step => {
      if (!ACTIONS.includes(s.action) || typeof s.text !== 'string' || !isQuote(s.source) || !Array.isArray(s.needs)) throw new Error('a step has a part missing')
      return {
        action: s.action,
        text: s.text,
        source: s.source,
        needs: s.needs.map((n) => {
          if (typeof n.what !== 'string' || !isQuote(n.source)) throw new Error('a need has a part missing')
          return { what: n.what, source: n.source, ...(n.value ? { value: n.value } : {}), ...(n.askedFrom ? { askedFrom: n.askedFrom } : {}) }
        }),
      }
    })
    const read: Planned = { steps, ...(outcome === STOPPED && stoppedBy ? { stoppedBy } : {}) }
    lastReadable = read
    const wrong = [...steps.flatMap((s) => [s.source, ...s.needs.map((n) => n.source)]), ...(read.stoppedBy ? [read.stoppedBy.source] : [])].filter((q) => !findQuote(papers, q))
    if (wrong.length > 0) throw new Error(`these are not in the named paper word for word: ${wrong.map((q) => `"${q.quote}" (${q.paper})`).join('; ')}`)
    return read
  })
  return planned ?? lastReadable
}
