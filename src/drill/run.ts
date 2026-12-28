import { assumedPaper, checkPlan, mayBeUnrelated } from '../core/check'
import { dateOfDay } from '../core/dates'
import { score } from '../core/score'
import type { DrillResult, Paper, Problem, Verdict } from '../core/types'
import type { Model } from '../model/model'
import { noCost } from './ask'
import { findProblems, type House } from './problems'
import { reliesOn } from './relies'
import { planSteps } from './steps'
import { promptVersion } from './version'

const AT_ONCE = 4
/** A home is stuck on a job when two tries run into the same thing, or when three all fail. */
const TRIES = 3
const ENOUGH = 2

export interface DrillOptions {
  house: House
  papers: Paper[]
  model: Model
  /** Runs the drill as if the owner had already answered this question. */
  assumed?: string
  /** Problems from an earlier drill, to skip looking for them again. */
  earlier?: Problem[]
  /** Tries only these problems. */
  only?: string[]
  /** Called as each problem is settled, in whatever order they finish. */
  onVerdict?: (verdict: Verdict) => void
}

async function inTurn<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await work(items[i]!)
    }
  }))
  return results
}

const votesFor = (failed: Verdict[]): number[] => {
  const same = (a: Verdict, b: Verdict) => a.stuck?.kind === b.stuck?.kind && a.stuck?.paper === b.stuck?.paper && a.stuck?.evidence.join() === b.stuck?.evidence.join()
  return failed.map((v) => failed.filter((other) => same(v, other)).length)
}
const agreement = (failed: Verdict[]): number => Math.max(...votesFor(failed))

/** The failed try whose finding came up most often; the earliest of them if that is a draw. */
function mostAgreed(failed: Verdict[]): Verdict {
  return failed[votesFor(failed).indexOf(agreement(failed))]!
}

export async function runDrill(options: DrillOptions): Promise<DrillResult> {
  const started = performance.now()
  const { house, model, assumed } = options
  const cost = noCost()
  const found = options.earlier ? { problems: options.earlier, dropped: [] } : await findProblems(model, house, options.papers, cost)
  const problems = found.problems.filter((p) => !options.only || options.only.includes(p.id)).sort((a, b) => a.day - b.day)
  const papers = assumed ? [...options.papers, assumedPaper(assumed)] : options.papers

  const tryJob = async (problem: Problem): Promise<Verdict> => {
    const failed: Verdict[] = []
    let verdict: Verdict
    // One plan that passes the checks shows the papers are enough. One that fails may only be a clumsy plan.
    do {
      const planned = await planSteps(model, house, problem, papers, cost)
      const stillFine: string[] = []
      const check = () => checkPlan(problem, planned?.steps ?? [], papers, dateOfDay(house.startDate, problem.day), { assumed, stillFine, stoppedBy: planned?.stoppedBy, house })
      verdict = check()
      while (verdict.stuck && mayBeUnrelated(verdict.stuck, verdict.steps, papers) && !(await reliesOn(model, problem, verdict.steps, verdict.stuck, papers, cost))) {
        stillFine.push(...verdict.stuck.evidence)
        verdict = check()
      }
      if (!verdict.ok) failed.push(verdict)
    } while (!verdict.ok && failed.length < TRIES && agreement(failed) < ENOUGH)
    const settled = verdict.ok ? verdict : mostAgreed(failed)
    options.onVerdict?.(settled)
    return settled
  }
  // The papers are cached by the first job's reply, so the others wait for it instead of each paying full price.
  const [first, ...others] = problems
  const verdicts = first ? [await tryJob(first), ...await inTurn(others, tryJob)] : []

  // A job that only stops somebody on a later day belongs to that day.
  const dayOf = new Map(verdicts.map((v) => [v.problemId, v.day]))

  return {
    promptVersion: promptVersion(),
    startDate: house.startDate,
    days: house.days,
    problems: problems.map((p) => ({ ...p, day: dayOf.get(p.id) ?? p.day })).sort((a, b) => a.day - b.day),
    verdicts,
    dropped: found.dropped,
    daysCoped: score(verdicts, house.days),
    cost,
    seconds: Math.round((performance.now() - started) / 100) / 10,
  }
}
