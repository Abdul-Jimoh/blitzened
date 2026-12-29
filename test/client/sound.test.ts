import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** Sound as a phone gives it: it starts only during a tap, can be stopped from outside, and can say that it runs while it stands still. */
class PhoneSound {
  static made: PhoneSound[] = []
  static tapped = false
  state = 'suspended'
  frozen = false
  resumed = 0
  onstatechange: (() => void) | null = null
  private at = 0
  private since = 0
  constructor() { PhoneSound.made.push(this) }
  get currentTime(): number { return this.at + (this.state === 'running' && !this.frozen ? Date.now() - this.since : 0) }
  turn(state: string): void {
    this.at = this.currentTime
    this.since = Date.now()
    this.state = state
    this.onstatechange?.()
  }
  async resume(): Promise<void> {
    this.resumed++
    if (PhoneSound.tapped && this.state !== 'running') { this.frozen = false; this.turn('running') }
  }
  async suspend(): Promise<void> { if (this.state === 'running') this.turn('suspended') }
}

let page: EventTarget & { hidden: boolean }
let world: EventTarget
let session: { type: string }
let kept: Map<string, string>
const tap = (...kinds: string[]) => {
  for (const kind of kinds) {
    // Putting a finger down is no tap yet, as far as sound goes.
    PhoneSound.tapped = kind !== 'pointerdown' && kind !== 'touchstart'
    world.dispatchEvent(new Event(kind))
    PhoneSound.tapped = false
  }
}
const newSound = async () => new (await import('../../src/page/client/sound')).Sound()

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  PhoneSound.made = []
  page = Object.assign(new EventTarget(), { hidden: false })
  world = new EventTarget()
  session = { type: 'auto' }
  kept = new Map()
  vi.stubGlobal('document', page)
  vi.stubGlobal('addEventListener', world.addEventListener.bind(world))
  vi.stubGlobal('removeEventListener', world.removeEventListener.bind(world))
  vi.stubGlobal('navigator', { audioSession: session })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('AudioContext', PhoneSound)
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  vi.stubGlobal('fetch', async () => { throw new Error('no line') })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('says what the sound is for, so that the silent switch of an iPhone does not turn it off', async () => {
  const sound = await newSound()
  expect(session.type).toBe('auto')
  sound.begin()
  expect(session.type).toBe('playback')
  sound.microphone(true)
  expect(session.type).toBe('play-and-record')
  sound.microphone(false)
  expect(session.type).toBe('playback')
  sound.end()
  expect(session.type).toBe('auto')
  sound.microphone(true)
  sound.microphone(false)
  expect(session.type).toBe('auto')
})

it('does without that where a browser has no such thing', async () => {
  vi.stubGlobal('navigator', {})
  const sound = await newSound()
  expect(() => { sound.begin(); sound.microphone(true); sound.microphone(false); sound.end() }).not.toThrow()
})

it('goes on by itself on the next page at the first real tap, however many touches came before', async () => {
  kept.set('sound', 'on')
  const sound = await newSound()
  sound.carryOn()
  const [context] = PhoneSound.made
  expect(session.type).toBe('playback')
  tap('pointerdown')
  tap('pointerdown')
  expect(context!.state).toBe('suspended')
  tap('pointerdown', 'pointerup')
  expect(context!.state).toBe('running')
  await vi.advanceTimersByTimeAsync(1_000)
  // It runs, so taps are left alone from now on.
  const { resumed } = context!
  tap('pointerup', 'click', 'keydown')
  expect(context!.resumed).toBe(resumed)
})

it.each(['suspended', 'interrupted'])('starts again at the next tap when the phone has stopped it: %s', async (state) => {
  const sound = await newSound()
  PhoneSound.tapped = true
  sound.begin()
  PhoneSound.tapped = false
  await vi.advanceTimersByTimeAsync(1_000)
  const [context] = PhoneSound.made
  context!.turn(state)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(context!.state).toBe(state)
  tap('touchend')
  expect(context!.state).toBe('running')
})

it('starts afresh when the phone says that it runs but its clock stands still', async () => {
  const sound = await newSound()
  PhoneSound.tapped = true
  sound.begin()
  PhoneSound.tapped = false
  const [context] = PhoneSound.made
  context!.frozen = true
  await vi.advanceTimersByTimeAsync(1_000)
  tap('click')
  expect(context).toMatchObject({ state: 'running', frozen: false })
})

it('is quiet while the page is out of sight, and tries again when it is back', async () => {
  const sound = await newSound()
  PhoneSound.tapped = true
  sound.begin()
  PhoneSound.tapped = false
  const [context] = PhoneSound.made
  page.hidden = true
  page.dispatchEvent(new Event('visibilitychange'))
  expect(context!.state).toBe('suspended')
  tap('click')
  expect(context!.state).toBe('suspended')
  const { resumed } = context!
  page.hidden = false
  page.dispatchEvent(new Event('visibilitychange'))
  expect(context!.resumed).toBeGreaterThan(resumed)
  tap('pointerup')
  expect(context!.state).toBe('running')
})

it('stays off once it is turned off, whatever is tapped', async () => {
  const sound = await newSound()
  sound.begin()
  sound.end()
  tap('pointerup', 'touchend', 'click', 'keydown')
  world.dispatchEvent(new Event('pageshow'))
  expect(PhoneSound.made[0]!.state).toBe('suspended')
})
