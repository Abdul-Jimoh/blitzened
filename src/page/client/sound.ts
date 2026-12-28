/** The music box, the small noises and the narrator. Nothing is fetched and nothing is heard until somebody asks for sound. */
import { heard, wants } from './settings'

export type Effect = 'reindeer' | 'lamp' | 'paper' | 'out' | 'clip' | 'filed' | 'firework'
/** What the narrator has recorded, by name, with the captions: what to show, from which second. */
interface Voice { made: string; lines: Record<string, [from: number, words: string][]> }

const MUSIC = 0.42
const UNDER_WORDS = 0.13

export class Sound {
  private context: AudioContext | undefined
  private tune: { source: AudioBufferSourceNode; gain: GainNode } | undefined
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>()
  private voice: Promise<Voice> | undefined
  private speaking: { source?: AudioBufferSourceNode; going: boolean } | undefined
  private wound = true
  private turn = 0
  /** Told whenever sound goes on or off. */
  changed: (on: boolean) => void = () => {}
  /** Told the words that are being said, or nothing when it is quiet. */
  caption: (words: string) => void = () => {}

  get on(): boolean { return this.context !== undefined && heard.on }

  /** Must be called from a tap or a key: browsers allow sound only then. */
  begin(): void {
    heard.on = true
    this.context ??= new AudioContext()
    void this.context.resume()
    this.music()
    this.changed(true)
  }
  end(): void {
    heard.on = false
    this.hush()
    this.music()
    this.changed(false)
  }

  /** On the next page of the same visit it goes on by itself, as soon as the browser lets it. */
  carryOn(): void {
    if (!heard.on) return
    this.context = new AudioContext()
    this.music()
    this.changed(true)
    if (this.context.state === 'running') return
    const kinds = ['pointerdown', 'keydown'] as const
    const go = () => { for (const k of kinds) removeEventListener(k, go); if (heard.on) void this.context?.resume() }
    for (const k of kinds) addEventListener(k, go)
  }

  constructor() {
    document.addEventListener('visibilitychange', () => { if (this.on) void (document.hidden ? this.context!.suspend() : this.context!.resume()) })
  }

  private load(file: string, version = '1'): Promise<AudioBuffer | null> {
    let kept = this.buffers.get(file)
    if (!kept) {
      kept = fetch(`/sound/${file}.mp3?v=${version}`).then(async (r) => (r.ok ? this.context!.decodeAudioData(await r.arrayBuffer()) : null)).catch(() => null)
      this.buffers.set(file, kept)
    }
    return kept
  }

  /** Makes what is heard match the switches. */
  music(): void {
    const { context } = this
    if (!context) return
    const wanted = heard.on && wants('music')
    if (!wanted && this.tune) {
      const { source, gain } = this.tune
      this.tune = undefined
      gain.gain.setTargetAtTime(0, context.currentTime, 0.25)
      source.stop(context.currentTime + 1.2)
    }
    const turn = ++this.turn
    if (!wanted || this.tune) return
    void Promise.all([this.load('music'), fetch('/sound/music.json').then((r) => r.json() as Promise<{ long: number }>)]).then(([buffer, { long }]) => {
      if (!buffer || turn !== this.turn || this.tune) return
      const source = context.createBufferSource()
      source.buffer = endless(context, buffer, long)
      source.loop = true
      source.playbackRate.value = this.wound ? 1 : 0.5
      const gain = context.createGain()
      gain.gain.value = 0
      source.connect(gain).connect(context.destination)
      source.start()
      this.tune = { source, gain }
      this.loudness(1.2)
    }).catch(() => {})
  }

  /** The music box runs down when the papers run out, and is wound up again when the answer is filed. */
  wind(up: boolean): void {
    if (this.wound === up) return
    this.wound = up
    if (!this.tune || !this.context) return
    const { playbackRate } = this.tune.source
    const now = this.context.currentTime
    playbackRate.cancelScheduledValues(now)
    playbackRate.setValueAtTime(playbackRate.value, now)
    playbackRate.linearRampToValueAtTime(up ? 1 : 0.5, now + (up ? 1.4 : 3.2))
    this.loudness(up ? 0.5 : 1.6)
  }
  private loudness(over: number): void {
    if (!this.tune || !this.context) return
    this.tune.gain.gain.setTargetAtTime((this.speaking ? UNDER_WORDS : MUSIC) * (this.wound ? 1 : 0.35), this.context.currentTime, over / 3)
  }

  effect(name: Effect, after = 0, loud = 0.7): void {
    const { context } = this
    if (!context || !heard.on) return
    const asked = context.currentTime
    void this.load(name).then((buffer) => {
      if (!buffer || !heard.on) return
      const source = context.createBufferSource()
      source.buffer = buffer
      const gain = context.createGain()
      gain.gain.value = loud
      source.connect(gain).connect(context.destination)
      source.start(Math.max(context.currentTime, asked + after))
    })
  }

  private recordings(): Promise<Voice> {
    return this.voice ??= fetch('/sound/voice.json').then((r) => r.json() as Promise<Voice>).catch(() => ({ made: '', lines: {} }))
  }
  /** Whether there is a narrator to turn on. */
  async narrated(): Promise<boolean> { return Object.keys((await this.recordings()).lines).length > 0 }

  /** Says some lines one after another, with their captions. It is over when the last word has been said, or at once when nobody is listening. */
  async say(names: string[]): Promise<void> {
    this.hush()
    const { context } = this
    if (!context || !heard.on || !wants('narrator')) return
    const me: NonNullable<typeof this.speaking> = { going: true }
    this.speaking = me
    const { lines, made } = await this.recordings()
    const clips = await Promise.all(names.filter((n) => n in lines).map(async (n) => ({ cues: lines[n]!, clip: await this.load(`voice-${n}`, made) })))
    for (const { cues, clip } of clips) {
      if (!me.going || !clip) continue
      this.loudness(0.5)
      const from = context.currentTime + 0.12
      // The clock of the sound itself, so that the captions wait when the sound does.
      const follow = setInterval(() => { if (me.going) this.caption(cues.findLast(([at]) => context.currentTime - from >= at)?.[1] ?? cues[0]?.[1] ?? '') }, 80)
      await new Promise<void>((done) => {
        const source = context.createBufferSource()
        source.buffer = clip
        source.connect(context.destination)
        source.onended = () => done()
        me.source = source
        source.start(from)
      })
      clearInterval(follow)
    }
    if (this.speaking === me) this.hush()
  }
  hush(): void {
    const was = this.speaking
    this.speaking = undefined
    this.caption('')
    this.loudness(1.2)
    if (!was) return
    was.going = false
    try { was.source?.stop() } catch { /* it had not begun */ }
  }
}

/** The last notes ring on into the first ones, so the tune goes round without a gap. */
function endless(context: AudioContext, from: AudioBuffer, long: number): AudioBuffer {
  const length = Math.round(long * from.sampleRate)
  const to = context.createBuffer(from.numberOfChannels, length, from.sampleRate)
  for (let c = 0; c < from.numberOfChannels; c++) {
    const [a, b] = [from.getChannelData(c), to.getChannelData(c)]
    b.set(a.subarray(0, length))
    for (let i = length; i < a.length; i++) b[i - length]! += a[i]!
  }
  return to
}
