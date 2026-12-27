import { assumedPaper, checkPlan } from '../core/check'
import { dateOfDay } from '../core/dates'
import { score } from '../core/score'
import type { DrillResult, Paper, Problem, Verdict } from '../core/types'
import type { Model } from '../model/model'
import { noCost } from './ask'
import { findProblems, type House } from './problems'
import { planSteps } from './steps'
import { promptVersion } from './version'

const AT_ONCE = 4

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

export async function runDrill(options: DrillOptions): Promise<DrillResult> {
  const started = performance.now()
  const { house, model, assumed } = options
  const cost = noCost()
  const found = options.earlier ? { problems: options.earlier, dropped: [] } : await findProblems(model, house, options.papers, cost)
  const problems = found.problems.filter((p) => !options.only || options.only.includes(p.id)).sort((a, b) => a.day - b.day)
  const papers = assumed ? [...options.papers, assumedPaper(assumed)] : options.papers

  const verdicts = await inTurn(problems, async (problem): Promise<Verdict> => {
    const steps = await planSteps(model, house, problem, papers, cost)
    const verdict = checkPlan(problem, steps ?? [], papers, dateOfDay(house.startDate, problem.day), assumed)
    options.onVerdict?.(verdict)
    return verdict
  })

  return {
    promptVersion: promptVersion(),
    startDate: house.startDate,
    days: house.days,
    problems,
    verdicts,
    dropped: found.dropped,
    daysCoped: score(verdicts, house.days),
    cost,
    seconds: Math.round((performance.now() - started) / 100) / 10,
  }
}
