import { hasWord, normalise } from './text'
import type { DrillResult, StuckKind, Verdict } from './types'

export function score(verdicts: Verdict[], days: number): number {
  const stuckDays = verdicts.filter((v) => !v.ok).map((v) => v.day)
  return stuckDays.length === 0 ? days : Math.min(...stuckDays) - 1
}

export interface AnswerKey {
  hidden: {
    id: string
    day: number
    paper: string
    proofSpan: string
    kind: StuckKind
    /** What is missing, in the fewest words: "alarm code". Other names for it come after " / ". Added to unseen-11 to unseen-25 after their drills; later homes had it before. */
    fact?: string
  }[]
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
  /** Not found, although the drill quoted its line on some other day. */
  wrongDay: string[]
  falseAlarms: string[]
  inventedCrises: string[]
}

function overlaps(a: string, b: string): boolean {
  const [x, y] = [normalise(a), normalise(b)]
  return x !== '' && y !== '' && (x.includes(y) || y.includes(x))
}

const RAN_OUT = /\b(?:expire[sd]?|expiry|r[ua]n out|valid (?:only )?(?:until|to|till)|out of date|no longer valid)\b/i

/** What the drill says is missing. If it lacks somebody's number, that includes what it wanted to ask them for. The line it quotes doesn't count. */
function namedBy({ stuck, steps }: Verdict): string {
  const what = stuck?.what ?? ''
  const asked = /\bphone number\b/i.test(what) ? steps.flatMap((s) => s.needs).filter((n) => !n.value && n.askedFrom && hasWord(what, n.askedFrom)).map((n) => n.what) : []
  return [what, ...asked].join('\n')
}

type Gap = AnswerKey['hidden'][number]
/** The ways this marking has been done. `first`: the drill had to quote the key's own line. `second`, from 28 December: or name the same missing fact on the same day. `now`, from 30 December: either way on the day of the gap itself, and a paper that ran out has to be called that. */
export type Marking = 'first' | 'second' | 'now'

const quotesIt = ({ stuck }: Verdict, gap: Gap): boolean => gap.paper === stuck?.paper && stuck.evidence.some((e) => overlaps(e, gap.proofSpan))

/** A drill that wants something else from a paper that ran out, such as a longer number, hasn't noticed that it ran out. */
const saysItRanOut = (v: Verdict, gap: Gap): boolean => gap.kind !== 'expired' || v.stuck?.kind === 'expired' || RAN_OUT.test(namedBy(v))

/** The drill may show a gap by another line than the key does. It is the same gap if, on the same day, it names the same missing fact. */
function namesTheSame(v: Verdict, gap: Gap): boolean {
  if (!gap.fact || v.day !== gap.day) return false
  const named = namedBy(v)
  return gap.fact.split(' / ').some((name) => name.split(' ').every((w) => hasWord(named, w))) && saysItRanOut(v, gap)
}

/** Marks a drill against the planted facts. Only tests and measuring scripts may call this: a drill never sees the answers. */
export function grade(result: Pick<DrillResult, 'problems' | 'verdicts'>, key: AnswerKey, marking: Marking = 'now'): Grade {
  const found = new Set<string>()
  const wrongDay = new Set<string>()
  const falseAlarms: string[] = []
  const nameNow = (paper: string) => (Object.hasOwn(key.renamed ?? {}, paper) ? key.renamed![paper]! : paper)
  for (const saved of result.verdicts) {
    if (!saved.stuck) continue
    const v = { ...saved, stuck: { ...saved.stuck, paper: nameNow(saved.stuck.paper) } }
    const shown = key.hidden.filter((h) => quotesIt(v, h) || (marking !== 'first' && namesTheSame(v, h)))
    // Stopping on some other day by the line of a gap is not finding it: that day had nothing wrong, and the gap itself was walked past.
    const hits = marking === 'now' ? shown.filter((h) => h.day === v.day && saysItRanOut(v, h)) : shown
    if (hits.length === 0) falseAlarms.push(v.problemId)
    for (const h of hits) found.add(h.id)
    for (const h of shown) if (h.day !== v.day) wrongDay.add(h.id)
  }
  const inventedCrises = result.problems
    .filter((p) => key.notOwned.some((n) => new RegExp(`\\b${n}s?\\b`, 'i').test(p.thing)))
    .map((p) => p.id)
  return {
    found: key.hidden.map((h) => h.id).filter((id) => found.has(id)),
    missed: key.hidden.map((h) => h.id).filter((id) => !found.has(id)),
    wrongDay: [...wrongDay].filter((id) => !found.has(id)),
    falseAlarms,
    inventedCrises,
  }
}
