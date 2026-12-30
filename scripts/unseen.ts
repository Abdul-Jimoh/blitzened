/** Marks every saved drill on an unseen house and writes proof/unseen.json. Usage: npm run unseen */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type AnswerKey, grade } from '../src/core/score'
import type { DrillResult } from '../src/core/types'

const ROOT = join(import.meta.dirname, '..')

export interface UnseenMark {
  run: string
  house: string
  promptVersion: string
  /** Which way the model was reached. The prompts, checks and score are the same. */
  through: 'OpenRouter, on the Sprites' | 'Claude Code, on the builder’s computer'
  daysCoped: number
  rightCount: number
  missed: string[]
  falseAlarms: string[]
  usd: number
}

/** The days a home should cope for: up to the day before its first planted gap, or all of them. */
export function rightCount(key: AnswerKey, days: number): number {
  return key.hidden.length === 0 ? days : Math.min(...key.hidden.map((h) => h.day)) - 1
}

const PLACES = [
  { folder: 'unseen', through: 'OpenRouter, on the Sprites' },
  { folder: 'through-claude-code', through: 'Claude Code, on the builder’s computer' },
] as const

/** These runs come from several prompt versions, so the verdicts saved at the time are marked, not worked out again. */
export function markUnseen(): UnseenMark[] {
  return PLACES.flatMap(({ folder, through }) => {
    const base = join(ROOT, 'proof', folder)
    return readdirSync(base).sort().flatMap((version) => readdirSync(join(base, version)).filter((f) => f.startsWith('unseen-')).sort().map((file) => {
      const { result } = JSON.parse(readFileSync(join(base, version, file), 'utf8')) as { result: DrillResult }
      const house = file.replace(/-\d{17}-\d+\.json$/, '')
      const key = JSON.parse(readFileSync(join(ROOT, 'data', 'answers', `${house}.json`), 'utf8')) as AnswerKey
      const { missed, falseAlarms } = grade(result, key)
      return { run: file.replace('.json', ''), house, promptVersion: result.promptVersion, through, daysCoped: result.daysCoped, rightCount: rightCount(key, result.days), missed, falseAlarms, usd: Math.round(result.cost.usd * 1e4) / 1e4 }
    }))
  })
}

if (process.argv[1]?.endsWith('unseen.mjs')) {
  const runs = markUnseen()
  const versions = [...new Set(runs.map((r) => `${r.promptVersion} ${r.through}`))].map((v) => {
    const own = runs.filter((r) => `${r.promptVersion} ${r.through}` === v)
    return { promptVersion: own[0]!.promptVersion, through: own[0]!.through, houses: new Set(own.map((r) => r.house)).size, drills: own.length, countRight: own.filter((r) => r.daysCoped === r.rightCount).length }
  })
  const about = 'Drills on houses that a model wrote from a short brief: other companies’ models for unseen-1 to unseen-10, Claude Haiku through Claude Code for the later ones. Each house and its answer key were committed before the first drill on it. For unseen-1 to unseen-10 "missed" is strict: a gap found by a different line than the one in the key is listed there and under falseAlarms. From unseen-11 on, a gap also counts if the drill says on the same day that the same fact is missing. That correction was made on 28 December, after seeing the results of unseen-16 to unseen-25. On 30 December the marking was made stricter for all of them: a gap counts only on its own day, and a paper that had run out only if the drill says that it had. Drills through Claude Code used the builder’s own Claude plan (claude-haiku-5-5, medium effort) to save the live product’s credit: same prompts, checks and score, but no Box, Sprite or wipe, and nothing charged by the token.'
  writeFileSync(join(ROOT, 'proof', 'unseen.json'), `${JSON.stringify({ about, versions, runs }, null, 1)}\n`)
  console.table(versions)
}
