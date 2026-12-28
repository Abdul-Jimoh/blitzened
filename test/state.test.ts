import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { beganAt, HomeState, writeWhole } from '../src/keeper/state'
import type { SavedDrill } from '../src/story/story'

const folder = () => mkdtempSync(join(tmpdir(), 'blitzened-state-'))
const nightOf = (runId: string) => ({ runId, house: 'x', result: {} }) as unknown as SavedDrill

it('gives the nights newest first', () => {
  const state = new HomeState(folder())
  expect(state.nights()).toEqual([])
  for (const id of ['2026-12-28-021400000', '2026-12-30-021400000', '2026-12-29-021400000']) state.addNight(nightOf(id))
  expect(state.nights().map((n) => n.runId)).toEqual(['2026-12-30-021400000', '2026-12-29-021400000', '2026-12-28-021400000'])
})
it('still has the state from before when a write is cut off halfway', () => {
  const at = folder()
  const state = new HomeState(at)
  state.addAnswer({ ask: 'Who?', said: 'Ines', how: 'typed', file: 'a.md', at: '', runId: '1' })
  state.addNight(nightOf('2026-12-28-021400000'))
  // What a crash leaves behind: part of a new file, beside the whole old one.
  writeFileSync(join(at, 'answers.json.part'), '[{"ask":"Wh')
  writeFileSync(join(at, 'nights', '2026-12-29-021400000.json.part'), '{"runId":')
  expect(new HomeState(at).answers()).toHaveLength(1)
  expect(new HomeState(at).nights().map((n) => n.runId)).toEqual(['2026-12-28-021400000'])
})
it('replaces a file whole and leaves nothing beside it', () => {
  const at = folder()
  writeWhole(join(at, 'a.json'), { n: 1 })
  writeWhole(join(at, 'a.json'), { n: 2 })
  expect(readdirSync(at)).toEqual(['a.json'])
  expect(readFileSync(join(at, 'a.json'), 'utf8')).toBe('{"n":2}')
})
it('knows when a drill began from its name', () => {
  expect(new Date(beganAt('2026-12-28-021403123')).toISOString()).toBe('2026-12-28T02:14:03.000Z')
})
