import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { SavedDrill } from '../story/story'
import type { PublicData } from './data'

const NAMES = ['nights', 'papers', 'answered', 'pages', 'scoreboard'] as const

/** Newest night first, each night once. */
export function withNights(base: PublicData, nights: SavedDrill[]): PublicData {
  const all = new Map([...base.nights, ...nights].map((n) => [n.runId, n]))
  const newest = [...all.values()].sort((a, b) => b.runId.localeCompare(a.runId))
  // A night's quotes are only true of the papers it was given.
  return { ...base, nights: newest, papers: newest[0]!.papers ?? base.papers }
}

/**
 * What the page shows: the data that ships with it, and any nights the keeper has added since. The same object comes back until a
 * night is added, so that pages can be kept. A night that can't be read is left out: the page tells the last good one.
 */
export function savedData(shipped: string, added?: string): () => PublicData {
  const base = Object.fromEntries(NAMES.map((n) => [n, JSON.parse(readFileSync(join(shipped, `${n}.json`), 'utf8'))])) as unknown as PublicData
  let seen = ''
  let current = base
  return () => {
    if (!added) return current
    let stamp = ''
    try { stamp = String(statSync(added).mtimeMs) } catch { return current }
    if (stamp === seen) return current
    seen = stamp
    const nights = readdirSync(added).filter((f) => f.endsWith('.json')).flatMap((f): SavedDrill[] => {
      try {
        const night = JSON.parse(readFileSync(join(added, f), 'utf8')) as SavedDrill
        return Array.isArray(night.result?.verdicts) && night.result.problems.length > 0 ? [night] : []
      } catch { return [] }
    })
    return current = withNights(base, nights)
  }
}
