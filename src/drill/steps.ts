import { dateOfDay } from '../core/dates'
import { findQuote } from '../core/text'
import type { Cost, Paper, Problem, Step, StepAction } from '../core/types'
import type { Model } from '../model/model'
import { askTwice, showPapers, WHO_YOU_ARE } from './ask'
import { calendar, type House } from './problems'

const ACTIONS: StepAction[] = ['pay', 'call', 'visit', 'book', 'message', 'do']

const text = { type: 'string' }
const quote = { type: 'object', additionalProperties: false, required: ['paper', 'quote'], properties: { paper: text, quote: text } }
export const STEPS_SCHEMA = {
  name: 'steps',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['steps'],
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
              items: { type: 'object', additionalProperties: false, required: ['what', 'value', 'askedFrom', 'source'], properties: { what: text, value: text, askedFrom: text, source: quote } },
            },
          },
        },
      },
    },
  },
}

export function stepsPrompt(house: House, problem: Problem, papers: Paper[]): string {
  const proof = problem.basic ? '' : `\nThe papers show it here, in ${problem.proof.paper}: "${problem.proof.quote}"`
  return `You are in charge of the home for these days:
${calendar(house)}

${showPapers(papers)}

Today is day ${problem.day}, ${dateOfDay(house.startDate, problem.day)}. This has come up:
${problem.title}${proof}

Write the steps you would take today to deal with it, in order, using only the papers. Use as few steps as will do it, and assume each one works: no steps for what to do if something fails.

For each step:
- action: pay, call, visit, book, message or do. Paying a bill is "pay" and making a booking is "book", even when it is done by phone.
- text: what you do, in one sentence. Name who you contact and the number you use.
- source: the paper and the line that tells you to do it this way.
- needs: every fact you must already know to do this step and could only get from the papers or from a person: a number, code, password, amount, dose, name or address. An empty list if there is none.
  Not a need: objects in the home, anything you would see or find by being there, and decisions. Where the papers leave a choice to whoever is in charge, that is you, so make the sensible choice and act on it.
  - what: what it is, such as "account number".
  - value: the fact itself, copied from the quote in this need's source. Leave it empty if no paper gives it.
  - askedFrom: the person's name, if the papers say somebody else has it. Then an earlier step must contact that person. Otherwise leave it empty.
  - source: the line that gives the fact or, if it's missing, the line that shows you need it or says who has it.

If the papers run out, still write the steps, up to and including the one you can't finish, and leave the missing value empty. If no paper says anything about this at all, return no steps.`
}

interface RawStep {
  action: StepAction
  text: string
  source: { paper: string; quote: string }
  needs: { what: string; value: string; askedFrom: string; source: { paper: string; quote: string } }[]
}

const isQuote = (q: unknown): boolean => typeof (q as RawStep['source'])?.paper === 'string' && typeof (q as RawStep['source']).quote === 'string'

/** Null when neither of two replies could be used. */
export async function planSteps(model: Model, house: House, problem: Problem, papers: Paper[], cost: Cost): Promise<Step[] | null> {
  if (papers.length === 0) return []
  let lastReadable: Step[] | null = null
  const steps = await askTwice(model, { key: `steps:${problem.id}`, system: WHO_YOU_ARE, user: stepsPrompt(house, problem, papers), schema: STEPS_SCHEMA, maxTokens: 3_000 }, cost, (value) => {
    const raw = (value as { steps?: RawStep[] }).steps
    if (!Array.isArray(raw)) throw new Error('there is no list of steps')
    const read = raw.map((s): Step => {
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
    lastReadable = read
    const wrong = read.flatMap((s) => [s.source, ...s.needs.map((n) => n.source)]).filter((q) => !findQuote(papers, q))
    if (wrong.length > 0) throw new Error(`these are not in the named paper word for word: ${wrong.map((q) => `"${q.quote}" (${q.paper})`).join('; ')}`)
    return read
  })
  return steps ?? lastReadable
}
