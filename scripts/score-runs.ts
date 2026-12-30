import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { type AnswerKey, grade } from '../src/core/score'
import type { DrillResult, Paper } from '../src/core/types'
import type { House } from '../src/drill/problems'
import { runDrill } from '../src/drill/run'
import { promptVersion } from '../src/drill/version'
import type { Call } from '../src/keeper/calls'
import { RecordedModel, type Recording } from '../src/model/recorded'

const ROOT = join(import.meta.dirname, '..')
const json = <T>(...path: string[]) => JSON.parse(readFileSync(join(ROOT, ...path), 'utf8')) as T

/** A drill as the keeper saved it, with every raw model reply. */
export interface Run { runId: string; reportName: string; result: DrillResult; recording: Recording; calls: Call[] }

export function readRuns(folder: string): Run[] {
  // A folder may hold the summary of its drills too, which is not a drill.
  return readdirSync(join(ROOT, folder)).filter((f) => f.endsWith('.json')).sort().map((f) => json<Run>(folder, f)).filter((r) => r.recording !== undefined)
}

export function readHouse(name: string): { house: House; papers: Paper[]; key: AnswerKey } {
  const dir = join(ROOT, 'data', name, 'papers')
  return {
    house: json<House>('data', name, 'house.json'),
    papers: readdirSync(dir).sort((a, b) => a.localeCompare(b)).map((f) => ({ name: f, text: readFileSync(join(dir, f), 'utf8') })),
    key: json<AnswerKey>('data', 'answers', `${name}.json`),
  }
}

export interface RunScore {
  runId: string
  promptVersion: string
  found: string[]
  missed: string[]
  falseAlarms: string[]
  invented: string[]
  daysCoped: number
  seconds: number
  usd: number
  connectors: { boxReads: number; boxUploads: number; modelCalls: number; failed: number }
}

/**
 * Marks a run from its raw replies: the checks run again here, so the verdicts saved with the run are not taken on trust.
 * A drill from an earlier version of the prompts was asked for other things than today's checks need, so its saved verdicts are marked instead.
 */
export async function scoreRun(run: Run, name: string): Promise<RunScore> {
  const { house, papers, key } = readHouse(name)
  let replies = JSON.stringify(run.recording)
  for (const [was, now] of Object.entries(key.renamed ?? {})) replies = replies.replaceAll(was, now)
  const again = run.result.promptVersion === promptVersion() ? await runDrill({ house, papers, model: new RecordedModel(JSON.parse(replies) as Recording) }) : run.result
  const marks = grade(again, key)
  const good = run.calls.filter((c) => c.status >= 200 && c.status < 300)
  return {
    runId: run.runId,
    promptVersion: run.result.promptVersion,
    found: marks.found,
    missed: marks.missed,
    falseAlarms: marks.falseAlarms,
    invented: marks.inventedCrises,
    daysCoped: again.daysCoped,
    seconds: run.result.seconds,
    usd: Math.round(again.cost.usd * 1e5) / 1e5,
    connectors: {
      boxReads: good.filter((c) => c.provider === 'box' && c.method === 'GET').length,
      boxUploads: good.filter((c) => c.provider === 'box' && c.path.startsWith('/upload/')).length,
      modelCalls: good.filter((c) => c.provider === 'claude' || c.provider === 'openrouter').length,
      failed: run.calls.length - good.length,
    },
  }
}

export const passes = (s: RunScore): boolean => s.found.length >= 4 && s.falseAlarms.length <= 1 && s.invented.length === 0
