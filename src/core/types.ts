export interface Paper {
  name: string
  text: string
}

/** Text copied from a paper. It only counts if code finds it there word for word. */
export interface Quote {
  paper: string
  quote: string
}

export interface Problem {
  id: string
  /** Day 1 is the first day the owner is away. */
  day: number
  title: string
  /** The thing in the home the problem is about, such as "boiler". */
  thing: string
  proof: Quote
  /** The papers' words for when it is. Code reads the day from them. */
  when?: Quote
  /** True for what every home has to cope with. These are tested whether or not a paper mentions them. */
  basic?: true
}

/** Something a step can't be done without: an account number, a phone number, a dose. */
export interface Need {
  what: string
  value?: string
  /** The person the papers say to ask for it. */
  askedFrom?: string
  source: Quote
}

export type StepAction = 'pay' | 'call' | 'visit' | 'book' | 'message' | 'do'

export interface Step {
  action: StepAction
  text: string
  source: Quote
  needs: Need[]
}

/** What the stand-in itself says keeps its plan from getting the job done. */
export interface StoppedBy {
  what: string
  source: Quote
}

export type StuckKind = 'no_proof' | 'missing' | 'expired' | 'owner_phone'

export interface Stuck {
  kind: StuckKind
  what: string
  paper: string
  /** The lines that show it, picked out of the paper by code. */
  evidence: string[]
}

export interface Verdict {
  problemId: string
  day: number
  ok: boolean
  steps: Step[]
  stuck?: Stuck
}

export interface Cost {
  calls: number
  inputTokens: number
  outputTokens: number
  /** Input read from the cache, at a tenth of the price, and input put there. Missing on runs from before the cache. */
  cachedTokens?: number
  cacheWriteTokens?: number
  usd: number
}

export interface DrillResult {
  /** Changes whenever the prompts, their schemas or the model do. */
  promptVersion: string
  /** ISO date of day 1. */
  startDate: string
  days: number
  problems: Problem[]
  verdicts: Verdict[]
  /** Problems the model raised that code refused, with the reason. */
  dropped: { problem: Problem; reason: string }[]
  /** The day of the first stuck verdict minus 1, or `days` if nothing is stuck. */
  daysCoped: number
  cost: Cost
  seconds: number
}
