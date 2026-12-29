import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { DrillResult, Paper } from '../src/core/types'
import { runDrill } from '../src/drill/run'
import type { Call } from '../src/keeper/calls'
import { type Recording, RecordedModel } from '../src/model/recorded'
import { answers, questions } from '../src/story/question'
import { readHouse } from '../scripts/score-runs'

interface Run { runId: string; result: DrillResult; recording: Recording; calls: Call[] }
const loop = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'proof', 'loop.json'), 'utf8')) as { first: Run; question: string; transcript: string; answer: Paper; second: Run }
const { house, papers } = readHouse('sample-house')
const again = (run: Run, extra: Paper[] = []) => runDrill({ house, papers: [...papers, ...extra], model: new RecordedModel(run.recording, { repeat: true }) })

it('one turn of the loop, worked out again from the raw replies: the answer that was asked for buys the days it was said to', async () => {
  const first = await again(loop.first)
  const [question] = questions(first)
  expect(question!.ask).toBe(loop.question)
  expect(answers(question!, loop.transcript)).toBe(true)
  expect(loop.answer.text).toContain(loop.transcript)
  const second = await again(loop.second, [loop.answer])
  expect([first.daysCoped, second.daysCoped]).toEqual([3, question!.copes])
  expect(second.daysCoped).toBe(loop.second.result.daysCoped)
  // The jobs that were stuck now rest on the new paper, and the plan quotes it.
  for (const id of question!.jobs.slice(0, 1)) {
    const same = second.verdicts.find((v) => v.day === first.verdicts.find((f) => f.problemId === id)!.day)!
    expect(same.ok).toBe(true)
  }
  const quoted = second.verdicts.filter((v) => v.ok).flatMap((v) => v.steps).flatMap((s) => [s.source, ...s.needs.map((n) => n.source)]).filter((q) => q.paper === loop.answer.name)
  expect(quoted.length).toBeGreaterThan(0)
})
it('both drills ran on the Sprites, with the papers read from Box and the model behind the connector', () => {
  for (const { calls } of [loop.first, loop.second]) {
    expect(calls.filter((c) => c.provider === 'box' && c.method === 'GET' && c.path.endsWith('/content')).length).toBeGreaterThanOrEqual(papers.length)
    expect(calls.filter((c) => c.provider === 'claude').length).toBeGreaterThan(0)
    expect(calls.filter((c) => c.status >= 400)).toEqual([])
  }
  // The answer is one more paper for the second drill to fetch.
  const fetched = (run: Run) => run.calls.filter((c) => c.provider === 'box' && c.method === 'GET' && c.path.endsWith('/content')).length
  expect(fetched(loop.second)).toBe(fetched(loop.first) + 1)
  expect(loop.second.runId > loop.first.runId).toBe(true)
})
