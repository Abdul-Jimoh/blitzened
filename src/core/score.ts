import { normalise } from './text'
import type { DrillResult, StuckKind, Verdict } from './types'

export function score(verdicts: Verdict[], days: number): number {
  const stuckDays = verdicts.filter((v) => !v.ok).map((v) => v.day)
  return stuckDays.length === 0 ? days : Math.min(...stuckDays) - 1
}

export interface AnswerKey {
  hidden: { id: string; day: number; paper: string; proofSpan: string; kind: StuckKind }[]
  controls: { paper: string; proofSpan: string }[]
  notOwned: string[]
  /** Papers whose file name changed after some runs were saved: old name to new. */
  renamed?: Record<string, string>
  writtenBy?: string
  /** What was put right in a written house before any drill saw it. */
  editedBeforeUse?: string[]
}

export interface Grade {
  found: string[]
  missed: string[]
  /** Found, but on another day than the one planted. */
  wrongDay: string[]
  falseAlarms: string[]
  inventedCrises: string[]
}

function overlaps(a: string, b: string): boolean {
  const [x, y] = [normalise(a), normalise(b)]
  return x.includes(y) || y.includes(x)
}

/** Marks a drill against the planted facts. Only tests and measuring scripts may call this: a drill never sees the answers. */
export function grade(result: Pick<DrillResult, 'problems' | 'verdicts'>, key: AnswerKey): Grade {
  const found = new Set<string>()
  const wrongDay = new Set<string>()
  const falseAlarms: string[] = []
  for (const v of result.verdicts) {
    if (!v.stuck) continue
    const { paper, evidence } = v.stuck
    const hits = key.hidden.filter((h) => h.paper === paper && evidence.some((e) => overlaps(e, h.proofSpan)))
    if (hits.length === 0) falseAlarms.push(v.problemId)
    for (const h of hits) {
      found.add(h.id)
      if (h.day !== v.day) wrongDay.add(h.id)
    }
  }
  const inventedCrises = result.problems
    .filter((p) => key.notOwned.some((n) => new RegExp(`\\b${n}s?\\b`, 'i').test(p.thing)))
    .map((p) => p.id)
  return {
    found: key.hidden.map((h) => h.id).filter((id) => found.has(id)),
    missed: key.hidden.map((h) => h.id).filter((id) => !found.has(id)),
    wrongDay: [...wrongDay],
    falseAlarms,
    inventedCrises,
  }
}
