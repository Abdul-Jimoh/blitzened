/** Fetches each new night from the keeper once, so that visitors never wait for it to wake up. */
import { withNights } from '../page/saved'
import type { PublicData } from '../page/data'
import type { SavedDrill } from '../story/story'

/** The drill begins at 02:14 UTC and takes a few minutes. */
const READY = 2 * 60 + 25

/** Whether last night's drill should be there by now, and isn't. */
export function due(newest: string, now: Date): boolean {
  const day = now.toISOString().slice(0, 10)
  return newest.slice(0, 10) < day && now.getUTCHours() * 60 + now.getUTCMinutes() >= READY
}

export function nightsFrom(shipped: () => PublicData, ask: () => Promise<Response>, log: (line: string) => void): { data: () => PublicData; refresh: () => Promise<void> } {
  let current = shipped()
  const refresh = async () => {
    try {
      const answer = await ask()
      if (!answer.ok) throw new Error(`status ${answer.status}`)
      const nights = (await answer.json() as SavedDrill[]).filter((n) => Array.isArray(n.result?.verdicts) && n.result.problems.length > 0)
      const next = withNights(shipped(), nights)
      if (next.nights[0]!.runId === current.nights[0]!.runId && next.nights.length === current.nights.length) return
      current = next
      log(`the newest night is ${next.nights[0]!.runId}`)
    } catch (e) {
      // The last good night stays on show.
      log(`no news from the keeper: ${(e as Error).message.slice(0, 80)}`)
    }
  }
  return { data: () => current, refresh }
}
