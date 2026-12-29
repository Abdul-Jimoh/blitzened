import { afterEach, describe, expect, it, vi } from 'vitest'
import { MONEY } from '../src/keeper/ledger'
import { writeDown } from '../src/keeper/deepgram'
import { isRecording, MOST_SECONDS, RATE, recordingOf } from '../src/page/recording'

const speech = (seconds: number) => recordingOf(Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin(i / 9) / 2))

describe('a recording', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('is taken up to half a minute, and is cut there', () => {
    expect(isRecording(speech(2))).toBe(true)
    expect(speech(40).length).toBe(speech(MOST_SECONDS).length)
    expect(isRecording(speech(MOST_SECONDS))).toBe(true)
  })
  it.each([['a slower rate', 24, 8000], ['more channels', 22, 2], ['a squeezed kind', 20, 85]])('is refused with %s, which would make it longer than its size says', (_, at, value) => {
    const audio = speech(2)
    new DataView(audio.buffer).setUint16(at as number, value as number, true)
    expect(isRecording(audio)).toBe(false)
  })
  it.each([['the whole', 4], ['the sound', 40]])('is refused when its head gives another size for %s', (_, at) => {
    const audio = speech(2)
    new DataView(audio.buffer).setUint32(at as number, 900_000_000, true)
    expect(isRecording(audio)).toBe(false)
  })
  it('is always sent as plain sound, so nothing squeezed behind the head can be heard', async () => {
    const types: (string | null)[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      types.push(new Headers(init.headers).get('content-type'))
      return Response.json({ metadata: { duration: 2 }, results: {} })
    })
    await writeDown('http://deepgram', Buffer.from(speech(2).fill(0xff, 44)))
    expect(types).toEqual(['audio/wav'])
  })
  it('is never sent to be paid for if it is anything else', async () => {
    await expect(writeDown('http://127.0.0.1:1', Buffer.alloc(1_900_000))).rejects.toThrow('not a recording')
  })
  it('can’t cost more than is set aside for it', () => {
    expect((MOST_SECONDS / 60) * 0.01).toBeLessThanOrEqual(MONEY.voice)
  })
})
