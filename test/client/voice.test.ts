import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { listenIn } from '../../src/page/client/voice'
import { tidyAnswer } from '../../src/story/question'

const happened: string[] = []
let opensIn = 0
let refused = false

class Recorder {
  static isTypeSupported = () => true
  state = 'inactive'
  mimeType = 'audio/mp4'
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start(): void { this.state = 'recording'; happened.push('recording') }
  stop(): void { this.state = 'inactive'; happened.push('recorded'); this.ondataavailable?.({ data: new Blob(['x']) }); this.onstop?.() }
}
class Meter {
  createAnalyser() { return { fftSize: 8, getFloatTimeDomainData: () => {} } }
  createMediaStreamSource() { return { connect: () => {} } }
  async close() {}
  async decodeAudioData() { return { duration: 0.1 } }
}

class Slower {
  destination = {}
  createBufferSource() { return { buffer: null, connect: () => {}, start: () => {} } }
  async startRendering() { return { getChannelData: () => new Float32Array(16) } }
}

const element = () => Object.assign(new EventTarget(), { value: '', hidden: true, disabled: false, textContent: '', setPointerCapture: () => {}, focus: () => {}, getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 40 }) })
const setUp = () => {
  const [button, note, wrong] = [element(), element(), element()]
  const form = { querySelector: (what: string) => ({ '[data-voice]': button, '.voice-note': note, '.wrong': wrong })[what] ?? null }
  const field = element()
  listenIn(form as unknown as HTMLElement, field as unknown as HTMLTextAreaElement, () => {}, () => {}, (open) => happened.push(open ? 'sound makes room' : 'sound is back'), (words) => tidyAnswer({ what: 'a phone number for Ines', kind: 'missing' }, words))
  const point = async (kind: string) => { button.dispatchEvent(Object.assign(new Event(kind), { pointerId: 1, clientX: 50, clientY: 20 })); await vi.advanceTimersByTimeAsync(0) }
  const press = async (ms: number) => { await point('pointerdown'); await vi.advanceTimersByTimeAsync(ms); await point('pointerup') }
  return { button, press, field }
}

beforeEach(() => {
  vi.useFakeTimers()
  happened.length = 0
  opensIn = 0
  refused = false
  const getUserMedia = async () => {
    happened.push('microphone asked for')
    await new Promise((r) => setTimeout(r, opensIn))
    if (refused) throw new Error('no')
    const stream = { active: true, getTracks: () => [{ stop: () => { stream.active = false; happened.push('microphone let go') } }] }
    return stream
  }
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.stubGlobal('MediaRecorder', Recorder)
  vi.stubGlobal('AudioContext', Meter)
  vi.stubGlobal('OfflineAudioContext', Slower)
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ ok: true, text: 'Five five five, zero one four seven.' }) }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('works with a tap to begin and a tap to end, and says so', async () => {
  const { button, press } = setUp()
  await press(50)
  expect(button.textContent).toBe('Ready. Tap and say it')
  await press(50)
  expect(button.textContent).toBe('Listening. Tap to end')
  await vi.advanceTimersByTimeAsync(2_000)
  await press(50)
  expect(happened).toEqual(['sound makes room', 'microphone asked for', 'recording', 'recorded', 'microphone let go', 'sound is back'])
  expect(button.textContent).toBe('Tap and say it')
})

it('puts what was said in the box with the number in figures, to be checked before it is filed', async () => {
  const { press, field } = setUp()
  await press(50)
  await press(50)
  await vi.advanceTimersByTimeAsync(1_000)
  await press(50)
  await vi.waitFor(() => expect(field.value).toBe('555 0147.'))
})

it('begins at once the second time, and works by holding too', async () => {
  const { button, press } = setUp()
  await press(50)
  await press(2_000)
  expect(happened.at(-1)).toBe('sound is back')
  happened.length = 0
  opensIn = 100
  await press(2_000)
  expect(happened).toEqual(['sound makes room', 'microphone asked for', 'recording', 'recorded', 'microphone let go', 'sound is back'])
  expect(button.textContent).toBe('Tap and say it')
})

it('waits for another tap when the browser has asked its question again', async () => {
  const { button, press } = setUp()
  await press(50)
  await press(2_000)
  happened.length = 0
  opensIn = 3_000
  await press(50)
  await vi.advanceTimersByTimeAsync(3_000)
  expect(happened).toEqual(['sound makes room', 'microphone asked for'])
  expect(button.textContent).toBe('Ready. Tap and say it')
})

it('lets the microphone go when nobody speaks after all, or when it is refused', async () => {
  const first = setUp()
  await first.press(50)
  await vi.advanceTimersByTimeAsync(31_000)
  expect(happened.slice(-2)).toEqual(['microphone let go', 'sound is back'])
  refused = true
  const second = setUp()
  await second.press(50)
  expect(happened.at(-1)).toBe('sound is back')
  expect(second.button.hidden).toBe(true)
})
