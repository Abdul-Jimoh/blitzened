import { createHash } from 'node:crypto'
import type { Paper, Problem } from '../core/types'
import { HAIKU } from '../model/gateway'
import { MAX_TOKENS, WHO_YOU_ARE } from './ask'
import { basics, type House, PROBLEMS_SCHEMA, problemsPrompt } from './problems'
import { RELIES_SCHEMA, reliesPrompt } from './relies'
import { STEPS_SCHEMA, stepsPrompt } from './steps'

/** The same for every house, so runs can be compared: it hashes the prompts as written for a tiny made-up one. */
export function promptVersion(): string {
  const house: House = { startDate: '2027-01-01', days: 2 }
  const papers: Paper[] = [{ name: 'a.txt', text: 'a' }]
  const listed: Problem = { id: 'a', day: 1, title: 'a', thing: 'a', proof: { paper: 'a.txt', quote: 'a' } }
  const parts = [HAIKU, MAX_TOKENS, WHO_YOU_ARE, basics(31), problemsPrompt(house, papers), PROBLEMS_SCHEMA, stepsPrompt(house, listed, papers), stepsPrompt(house, { ...listed, basic: true }, papers), STEPS_SCHEMA, reliesPrompt(listed, [], { kind: 'expired', what: 'a', paper: 'a.txt', evidence: ['a'] }, papers), RELIES_SCHEMA]
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 10)
}
