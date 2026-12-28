import type { Limits, Spent } from '../model/live'
import type { Kind, Ledger, Refusal } from './ledger'
import { DrillFailed } from './standin'

/** The ledger said no. The page shows a saved run instead. */
export class Refused extends Error {
  constructor(readonly why: Refusal) {
    super(`not started: ${{ day: 'today’s money is used up', total: 'the money for this is used up', tries: 'this visitor has had their tries for today', busy: 'another run is under way' }[why]}`)
  }
}

/** A message can repeat a line of what was handed over, so for a visitor only the kind of failure is written down. */
const whatWentWrong = (kind: Kind, e: Error) => (kind === 'night' ? e.message.slice(0, 200) : e.name)

/** Does paid work inside the limits the ledger gives it, and always tells the ledger how it ended. */
export async function paid<T extends { spent: Spent }>(ledger: Ledger, kind: Kind, who: string, work: (limits: Limits) => Promise<T>): Promise<T> {
  const answer = ledger.start(kind, who)
  if (!answer.ok) throw new Refused(answer.why)
  try {
    const done = await work(answer.limits)
    ledger.end(answer.id, { spent: done.spent, good: true, note: done.spent.gaveUp ? 'on the backup' : '' })
    return done
  } catch (e) {
    ledger.end(answer.id, { ...(e instanceof DrillFailed ? { spent: e.spent } : {}), note: whatWentWrong(kind, e as Error) })
    throw e
  }
}
