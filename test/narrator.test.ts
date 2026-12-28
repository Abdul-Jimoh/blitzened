import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cuesOf } from '../art/cues'
import { savedData } from '../src/page/saved'
import { DAYS, LINES, saidAt } from '../src/story/narrator'
import { stepsOf } from '../src/story/scene'
import { asTheStandIn, LAMPS, storyOf } from '../src/story/story'

const ROOT = join(import.meta.dirname, '..')
const timing = (text: string) => ({ characters: [...text], character_start_times_seconds: [...text].map((_, i) => i / 10) })

describe('the narrator', () => {
  it('has a line for whatever a night can bring', () => {
    for (const l of LAMPS) for (const how of ['held', 'stuck']) expect(LINES).toHaveProperty(`${how}-${l}`)
    for (let n = 0; n < DAYS; n++) for (const id of [`day-${n + 1}`, `stop-${n}`, `filed-${n + 1}`]) expect(LINES).toHaveProperty(id)
    const data = savedData(join(ROOT, 'data', 'public'))()
    for (const night of data.nights) {
      const story = storyOf(night, data.papers)
      for (const step of stepsOf(story)) for (const id of saidAt(step, story)) expect(LINES).toHaveProperty(id)
    }
  })
  it('says "stranger" once, in the accident, and the stand-in is never "you"', () => {
    expect(Object.entries(LINES).filter(([, words]) => /stranger/i.test(words)).map(([id]) => id)).toEqual(['accident'])
    expect(Object.values(LINES).join(' ').match(/stranger/gi)).toHaveLength(1)
    expect(LINES['held-way-in']).toMatch(/^The stand-in arrives/)
  })
  it('has a caption for every recording there is, in the words that are said', () => {
    const { lines } = JSON.parse(readFileSync(join(ROOT, 'site', 'sound', 'voice.json'), 'utf8')) as { lines: Record<string, [number, string][]> }
    for (const [id, cues] of Object.entries(lines)) {
      expect(cues.map(([, words]) => words).join(' '), id).toBe(LINES[id])
      expect(existsSync(join(ROOT, 'site', 'sound', `voice-${id}.mp3`)), id).toBe(true)
    }
    // All of them or none: half a narrator would fall silent in the middle of the story.
    expect([0, Object.keys(LINES).length]).toContain(Object.keys(lines).length)
  })
})

describe('the captions', () => {
  it.each(Object.entries(LINES))('cut %s into short pieces without losing a word', (_, text) => {
    const cues = cuesOf(timing(text))
    expect(cues.map(([, words]) => words).join(' ')).toBe(text)
    for (const [at, words] of cues) {
      expect(words.length).toBeLessThanOrEqual(75)
      expect(at).toBeCloseTo(text.indexOf(words) / 10, 1)
    }
  })
})

it('tells what the stand-in wrote to itself about the stand-in, and leaves the phone yours', () => {
  expect(asTheStandIn('Let yourself in with your key.')).toBe('Let itself in with its key.')
  expect(asTheStandIn('A code goes to your mobile phone.')).toBe('A code goes to your mobile phone.')
})
