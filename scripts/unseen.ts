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

/** These runs come from several prompt versions, so the verdicts saved at the time are marked, not worked out again. */
export function markUnseen(): UnseenMark[] {
  const base = join(ROOT, 'proof', 'unseen')
  return readdirSync(base).sort().flatMap((version) => readdirSync(join(base, version)).sort().map((file) => {
    const { result } = JSON.parse(readFileSync(join(base, version, file), 'utf8')) as { result: DrillResult }
    const house = file.replace(/-\d{17}-\d+\.json$/, '')
    const key = JSON.parse(readFileSync(join(ROOT, 'data', 'answers', `${house}.json`), 'utf8')) as AnswerKey
    const { missed, falseAlarms } = grade(result, key)
    return { run: file.replace('.json', ''), house, promptVersion: result.promptVersion, daysCoped: result.daysCoped, rightCount: rightCount(key, result.days), missed, falseAlarms, usd: Math.round(result.cost.usd * 1e4) / 1e4 }
  }))
}

if (process.argv[1]?.endsWith('unseen.mjs')) {
  const runs = markUnseen()
  const versions = [...new Set(runs.map((r) => r.promptVersion))].map((v) => {
    const own = runs.filter((r) => r.promptVersion === v)
    return { promptVersion: v, houses: new Set(own.map((r) => r.house)).size, drills: own.length, countRight: own.filter((r) => r.daysCoped === r.rightCount).length }
  })
  const about = 'Drills on houses written by other companies’ models. Each house and its answer key were committed before the first drill on it. "missed" is strict: a gap found by a different line than the one in the key is listed there and under falseAlarms.'
  writeFileSync(join(ROOT, 'proof', 'unseen.json'), `${JSON.stringify({ about, versions, runs }, null, 1)}\n`)
  console.table(versions)
}
