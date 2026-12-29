/** What the keeper remembers besides money: every night, and every answer. Plain files that a person can open. */
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { How } from '../story/question'
import type { Began, SavedDrill } from '../story/story'

export interface FiledAnswer { ask: string; said: string; how: How; file: string; at: string; /** The night that asked. */ runId: string }

export interface FailedNight { at: string; began: Began; why: string }

/** Written whole and then given its name, so a crash can't leave half a file and nobody ever reads one. */
export function writeWhole(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  // Two programs can write the same file at once, so each has its own half.
  const part = `${file}.${process.pid}.part`
  writeFileSync(part, JSON.stringify(value))
  renameSync(part, file)
}

function readOr<T>(file: string, otherwise: T): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return otherwise
  }
}

export class HomeState {
  readonly nightsFolder: string

  constructor(private readonly folder: string) {
    this.nightsFolder = join(folder, 'nights')
  }

  /** Newest first. */
  nights(): SavedDrill[] {
    let names: string[] = []
    try { names = readdirSync(this.nightsFolder) } catch { /* none yet */ }
    return names.filter((n) => n.endsWith('.json')).sort().reverse().map((n) => readOr<SavedDrill | null>(join(this.nightsFolder, n), null)).filter((n) => n !== null)
  }
  addNight(night: SavedDrill): void { writeWhole(join(this.nightsFolder, `${night.runId}.json`), night) }

  /** Nights that came to nothing, newest first, with the reason. They never take the place of a good one. */
  failures(): FailedNight[] { return readOr<FailedNight[]>(join(this.folder, 'failures.json'), []) }
  addFailure(failure: FailedNight): void { writeWhole(join(this.folder, 'failures.json'), [failure, ...this.failures()].slice(0, 100)) }

  answers(): FiledAnswer[] { return readOr<FiledAnswer[]>(join(this.folder, 'answers.json'), []) }
  addAnswer(answer: FiledAnswer): void { writeWhole(join(this.folder, 'answers.json'), [answer, ...this.answers()]) }
}

/** When a drill began, from its name. */
export const beganAt = (runId: string): number => {
  const [, day = '', h = '', m = '', s = ''] = runId.match(/^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})/) ?? []
  return Date.parse(`${day}T${h}:${m}:${s}Z`)
}
