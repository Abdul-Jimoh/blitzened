import { checkPlan, mayBeUnrelated } from '../core/check'
import { dateOfDay } from '../core/dates'
import { score } from '../core/score'
import { paperNamed } from '../core/text'
import type { DrillResult, Paper, Problem, Verdict } from '../core/types'

type Saved = Pick<DrillResult, 'startDate' | 'days' | 'problems' | 'verdicts'>

export interface TakenOut {
  daysCoped: number
  verdicts: Verdict[]
  /** The jobs that worked with every paper there and don't without these, in the order of their days. */
  lost: string[]
  /** Of those, the jobs that only the missing papers mention. The day still comes, and nobody knows. */
  unknown: string[]
}

const dayThenId = (a: Verdict, b: Verdict) => a.day - b.day || a.problemId.localeCompare(b.problemId)

/** The lines that had run out but that a job was found not to need. The drill asked a model; its answer shows in the verdict. */
function stillFineFor(problem: Problem, verdict: Verdict, papers: Paper[], date: string, house: Pick<Saved, 'startDate' | 'days'>): string[] {
  const fine: string[] = []
  for (;;) {
    const again = checkPlan(problem, verdict.steps, papers, date, { stillFine: fine, house })
    const line = again.stuck?.evidence[0]
    if (!verdict.ok || !again.stuck || !line || fine.includes(line) || !mayBeUnrelated(again.stuck, verdict.steps, papers)) return fine
    fine.push(...again.stuck.evidence)
  }
}

/**
 * Checks the plans of a saved drill again with some papers gone. No model is asked, so it is instant, free and always the same.
 * It can't know whether the stand-in would have found another way, so it says what the plan it used was resting on.
 */
export function takeOut({ startDate, days, problems, verdicts }: Saved, papers: Paper[], without: string[]): TakenOut {
  const left = papers.filter((p) => !without.includes(p.name))
  // With the days of the house, a step that gets ready for a later visit fails on the day of that visit, as it does in a drill.
  const house = { startDate, days }
  const unknown: string[] = []
  const now = verdicts.map((was): Verdict => {
    const problem = problems.find((p) => p.id === was.problemId)
    if (!problem || !was.ok) return was
    const date = dateOfDay(startDate, problem.day)
    if (!problem.basic && !paperNamed(left, problem.proof.paper)) {
      unknown.push(problem.id)
      return { problemId: was.problemId, day: was.day, ok: false, steps: [], stuck: { kind: 'no_proof', what: 'any paper that mentions this', paper: problem.proof.paper, evidence: [] } }
    }
    return checkPlan(problem, was.steps, left, date, { stillFine: stillFineFor(problem, was, papers, date, house), house })
  }).sort(dayThenId)
  const lost = now.filter((v) => !v.ok && verdicts.some((w) => w.problemId === v.problemId && w.ok)).map((v) => v.problemId)
  return { daysCoped: score(now, days), verdicts: now, lost, unknown: unknown.filter((id) => lost.includes(id)) }
}
