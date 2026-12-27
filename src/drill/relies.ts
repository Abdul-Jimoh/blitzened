import type { Cost, Paper, Problem, Step, Stuck } from '../core/types'
import type { Model } from '../model/model'
import { askTwice, MAX_TOKENS, showPapers, WHO_YOU_ARE } from './ask'

export const RELIES_SCHEMA = {
  name: 'relies',
  schema: { type: 'object', additionalProperties: false, required: ['why', 'depends'], properties: { why: { type: 'string' }, depends: { type: 'boolean' } } },
}

export function reliesPrompt(problem: Problem, steps: Step[], stuck: Stuck, papers: Paper[]): string {
  return `${showPapers(papers.filter((p) => p.name === stuck.paper))}

The job: ${problem.title}
The plan:
${steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n')}

By the day of this job, this has run out:
"${stuck.evidence.join(' ')}"

Does the job depend on the thing that has run out? It does if that thing is the cover, card, pass, code, contract or permission the job needs in order to work, even if the plan doesn't mention it. It doesn't if the paper only happens to list both.
- why: one short sentence.
- depends: true or false.`
}

/**
 * Papers often list several things, so a date that has passed may belong to another of them. Code finds the date and decides
 * that it has passed; the model is asked only whether the job needs that thing. If it can't say, the job is taken to need it.
 */
export async function reliesOn(model: Model, problem: Problem, steps: Step[], stuck: Stuck, papers: Paper[], cost: Cost): Promise<boolean> {
  const request = { key: `relies:${problem.id}`, system: WHO_YOU_ARE, user: reliesPrompt(problem, steps, stuck, papers), schema: RELIES_SCHEMA, maxTokens: MAX_TOKENS.steps }
  return await askTwice(model, request, cost, (value) => {
    const { depends } = value as { depends?: boolean }
    if (typeof depends !== 'boolean') throw new Error('"depends" is not true or false')
    return depends
  }) ?? true
}
