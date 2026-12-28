import type { Box } from './box'
import type { Call } from './calls'
import { drill, type Drilled } from './commands'
import type { Ledger, Refusal } from './ledger'
import { paid, Refused } from './paid'
import type { Began } from '../story/story'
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
  /** What set it going: by hand unless something else says so. */
  began?: Began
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
export async function night({ ledger, box, standin, state, root, say, calls = [], began = 'by hand', again = false, now = () => new Date(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }: NightOptions): Promise<NightEnd> {
  const gaveUp = (why: Refusal | 'failed', reason: string = why): NightEnd => {
    state.addFailure({ at: now().toISOString(), began, why: reason })
    return { ran: null, why }
  }
  let broke = 0
  for (let waited = 0; ;) {
    // Looked at again after every wait, because what it waited for may have been this very night.
    if (!again && age(state, now()) < SAME_NIGHT) return { ran: null, why: 'done already' }
    try {
      const home = await box()
      const ran = await paid(ledger, 'night', root, (limits) => drill(home, standin, say, { limits, root, now: now(), tryOut: TRY_OUT, answered: state.answers().map((a) => a.ask) }))
      const { runId, result, papers, tried } = ran
      state.addNight({ runId, house: root, began, result, papers, ...(tried ? { tried } : {}), calls: [...calls, ...(ran.calls ?? [])] })
      return { ran }
    } catch (e) {
      if (e instanceof Refused) {
        if (e.why !== 'busy' || waited >= BUSY_WAITS) return gaveUp(e.why)
        waited++
        await wait(30_000)
        continue
      }
      say(`the drill broke off: ${(e as Error).message.slice(0, 200)}`)
      if (++broke >= TRIES) return gaveUp('failed', (e as Error).message.slice(0, 200))
      await wait(60_000)
    }
  }
}

/** Does something at most once in a while, however often it is asked. A sleeping Sprite's timers stop, so the asking is done by visits. */
export function oncePer(ms: number, work: () => void, clock: () => number = Date.now): () => void {
  let last = -Infinity
  return () => {
    if (clock() - last < ms) return
    last = clock()
    work()
  }
}
