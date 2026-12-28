import type { Box } from './box'
import type { Call } from './calls'
import { drill, type Drilled } from './commands'
import type { Ledger, Refusal } from './ledger'
import { paid, Refused } from './paid'
import type { StandinDoor } from './standin'
import { beganAt, type HomeState } from './state'

const HOUR = 3_600_000
/** The schedule and the check for a missed night can both ask for one. The second is told that it has been done. */
const SAME_NIGHT = 18 * HOUR
/** A schedule that is over an hour late is dropped, so a night older than this was missed. */
const MISSED_AFTER = 26 * HOUR
const BUSY_WAITS = 30
const TRIES = 2
/** How many of the best questions are tried before one is asked. */
const TRY_OUT = 3

export interface NightOptions {
  ledger: Ledger
  box: () => Promise<Box>
  standin: StandinDoor
  state: HomeState
  root: string
  say: (line: string) => void
  /** Connector calls made so far, to keep with the night. */
  calls?: Call[]
  /** The owner asked for it, so it runs even if there was one a moment ago. */
  again?: boolean
  now?: () => Date
  wait?: (ms: number) => Promise<void>
}

export type NightEnd = { ran: Drilled } | { ran: null; why: 'done already' | Refusal | 'failed' }

const age = (state: HomeState, now: Date): number => {
  const last = state.nights()[0]
  return last ? now.getTime() - beganAt(last.runId) : Infinity
}

/** Whether a night went by without a drill. A home that has never had one hasn't missed any. */
export const missed = (state: HomeState, now = new Date()): boolean => { const a = age(state, now); return a > MISSED_AFTER && a < Infinity }

/** One night: the drill, the one question, the report in Box, and the result kept for the page. A visitor's run is waited for, and a drill that breaks is tried once more. */
export async function night({ ledger, box, standin, state, root, say, calls = [], again = false, now = () => new Date(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }: NightOptions): Promise<NightEnd> {
  if (!again && age(state, now()) < SAME_NIGHT) return { ran: null, why: 'done already' }
  let broke = 0
  for (let waited = 0; ;) {
    try {
      const home = await box()
      const ran = await paid(ledger, 'night', root, (limits) => drill(home, standin, say, { limits, root, now: now(), tryOut: TRY_OUT, answered: state.answers().map((a) => a.ask) }))
      const { runId, result, papers, tried } = ran
      state.addNight({ runId, house: root, result, papers, ...(tried ? { tried } : {}), calls: [...calls, ...(ran.calls ?? [])] })
      return { ran }
    } catch (e) {
      if (e instanceof Refused) {
        if (e.why !== 'busy' || waited >= BUSY_WAITS) return { ran: null, why: e.why }
        waited++
        await wait(30_000)
        continue
      }
      say(`the drill broke off: ${(e as Error).message.slice(0, 200)}`)
      if (++broke >= TRIES) return { ran: null, why: 'failed' }
      await wait(60_000)
    }
  }
}
