import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export interface Call { time: string; provider: string; method: string; path: string; status: number }
export type LogCall = (call: Call) => void

/** Keeps a line for every connector call. Ids are taken out of the path. */
export function callsFile(file: string): LogCall {
  mkdirSync(dirname(file), { recursive: true })
  return (call) => appendFileSync(file, `${JSON.stringify(call)}\n`)
}

export function withoutIds(path: string): string {
  return path.replace(/\?.*$/, '').replace(/\/\d+(?=\/|$)/g, '/:id')
}
