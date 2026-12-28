import { score } from '../core/score'
import { phoneNumbers } from '../core/text'
import type { DrillResult, Problem, Stuck, StuckKind, Verdict } from '../core/types'

export interface Question {
  /** What the owner is asked. */
  ask: string
  /** What is missing, such as "a phone number for Ines". */
  what: string
  kind: StuckKind
  /** Every job that is stuck on it, in the order of their days. */
  jobs: string[]
  /** How long the home would cope if this were answered and nothing else. */
  copes: number
  /** Whether a second drill, run as if it had been answered, got those jobs done. Missing if it wasn't tried. */
  tried?: { worked: string[]; failed: string[] }
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1).replace(/[.!?]$/, '')

export function questionFor(problem: Problem, stuck: Stuck): string {
  switch (stuck.kind) {
    case 'missing': {
      const person = stuck.what.match(/^a phone number for (.+)$/)
      if (person) return `What is ${person[1]}'s phone number?`
      if (/^(?:where|who|when|how|which|what)\b/i.test(stuck.what)) return `Can you say ${stuck.what.replace(/[?.]$/, '')}?`
      return `What is ${stuck.what.replace(/^an? /, 'the ')}?`
    }
    case 'expired': return `${stuck.paper} has run out. What takes its place?`
    case 'owner_phone': return `How can somebody do this without your phone: ${lower(problem.title)}?`
    case 'no_proof': return `How does somebody do this: ${lower(problem.title)}?`
  }
}

/** Two jobs are stuck on the same thing if the same fact is missing, or the same paper has run out. */
const sameThing = (s: Stuck): string => (s.kind === 'missing' ? s.what.toLowerCase() : s.kind === 'expired' ? `expired ${s.paper}` : `${s.kind} ${s.paper} ${s.evidence.join()}`)

/**
 * Every question the drill leaves open, best first. The days are counted over the drill's own verdicts: strike out the jobs that
 * the answer would settle, and see which stuck job comes next.
 */
export function questions({ problems, verdicts, days }: Pick<DrillResult, 'problems' | 'verdicts' | 'days'>): Question[] {
  const stuck = verdicts.filter((v): v is Verdict & { stuck: Stuck } => v.stuck !== undefined).sort((a, b) => a.day - b.day)
  const groups = new Map<string, (Verdict & { stuck: Stuck })[]>()
  for (const v of stuck) {
    const problem = problems.find((p) => p.id === v.problemId)
    // A job with no paper at all is its own question: nothing says that two of them share an answer.
    const key = v.stuck.kind === 'no_proof' ? `none ${problem?.id}` : sameThing(v.stuck)
    groups.set(key, [...(groups.get(key) ?? []), v])
  }
  return [...groups.values()].map((group): Question => {
    const first = group[0]!
    const jobs = group.map((v) => v.problemId)
    return {
      ask: questionFor(problems.find((p) => p.id === first.problemId)!, first.stuck),
      what: first.stuck.what,
      kind: first.stuck.kind,
      jobs,
      copes: score(verdicts.filter((v) => !jobs.includes(v.problemId)), days),
    }
  }).sort((a, b) => b.copes - a.copes) // equal ones stay in the order of their days
}

const NUMBER_WORDS = /\b(?:half|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|zero|oh)\b/i

/** Whether what somebody said holds the kind of thing that was asked for. A wrong digit can't be seen from here, so they check it too. */
export function answers(question: Pick<Question, 'what' | 'kind'>, said: string): boolean {
  const text = said.trim()
  if (text.length < 2) return false
  if (question.kind !== 'missing') return text.split(/\s+/).length >= 3
  if (/\bphone number\b/i.test(question.what)) return phoneNumbers(text).length > 0
  if (/\b(?:number|code|pin|reference|dose|dosage|amount|how (?:much|many))\b/i.test(question.what)) return /\d/.test(text) || NUMBER_WORDS.test(text)
  return true
}
