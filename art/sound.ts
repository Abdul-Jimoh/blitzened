/**
 * Makes every sound on the page from sums: the music box and the small noises. Nothing is recorded or borrowed.
 * The tune is "God Rest You Merry, Gentlemen", which is traditional and centuries old. The arrangement is ours.
 * Usage: npm run sound (needs ffmpeg)
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const RATE = 44_100
const TO = join(import.meta.dirname, '..', 'site', 'sound')
mkdirSync(TO, { recursive: true })

let seed = 7
const dice = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
type Two = [Float32Array, Float32Array]
const silence = (seconds: number): Two => [new Float32Array(Math.ceil(seconds * RATE)), new Float32Array(Math.ceil(seconds * RATE))]
const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12)

function put([left, right]: Two, at: number, sound: Float32Array, loud: number, pan = 0): void {
  const from = Math.round(at * RATE)
  const [l, r] = [Math.cos(((pan + 1) * Math.PI) / 4) * loud, Math.sin(((pan + 1) * Math.PI) / 4) * loud]
  for (let i = 0; i < sound.length && from + i < left.length; i++) { left[from + i]! += sound[i]! * l; right[from + i]! += sound[i]! * r }
}
const make = (seconds: number, of: (t: number, i: number) => number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => of(i / RATE, i))

/** A steel tooth of a music box: a few partials that are not quite in tune with each other, and the tick of the pin. */
const tooth = (note: number) => {
  const f = pitch(note)
  const parts: [number, number, number][] = [[1, 1, 1.5], [2.003, 0.32, 0.8], [3.01, 0.1, 0.5], [5.43, 0.12, 0.16], [8.9, 0.05, 0.07]]
  return make(3.2, (t) => Math.min(1, t * 900) * parts.reduce((n, [k, a, d]) => n + a * Math.sin(2 * Math.PI * f * k * t) * Math.exp(-t / d), 0) + (t < 0.004 ? (dice() - 0.5) * 0.25 : 0))
}
/** Soft strings, far away: a few slightly different saw waves with their edge taken off. */
const strings = (note: number, seconds: number) => {
  const f = pitch(note)
  const voices = [0.996, 1, 1.0035].map((k) => ({ k, p: dice() }))
  let a = 0, b = 0
  const soft = 0.045
  return make(seconds + 1.4, (t) => {
    let v = 0
    for (const o of voices) v += (((f * o.k * t + o.p + 0.0015 * Math.sin(t * 5 + o.p * 6)) % 1) * 2 - 1) / 3
    a += (v - a) * soft; b += (a - b) * soft
    return b * Math.min(1, t / 0.7) * Math.min(1, Math.max(0, (seconds + 1.4 - t) / 1.4))
  })
}
const pluck = (note: number) => { const f = pitch(note); return make(1.6, (t) => (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 5)) * Math.min(1, t * 300) * Math.exp(-t * 2.6)) }
/** Sleigh bells: many tiny high bells that don't agree. */
const jingle = (seconds: number, fall: number) => {
  const bells = Array.from({ length: 14 }, () => ({ f: 4200 + dice() * 5200, a: 0.3 + dice() * 0.7, at: dice() * 0.03 }))
  return make(seconds, (t) => bells.reduce((n, b) => n + (t > b.at ? b.a * Math.sin(2 * Math.PI * b.f * t) * Math.exp(-(t - b.at) * fall) : 0), 0) / 9)
}
const noise = (seconds: number, soft: number, shape: (t: number) => number) => { let v = 0; return make(seconds, (t) => { v += (dice() * 2 - 1 - v) * soft; return v * shape(t) }) }

/** A small hall. */
function room(dry: Two, wet: number, long: number): Two {
  const out = dry.map((d) => Float32Array.from(d)) as Two
  const combs = [1557, 1617, 1491, 1422, 1277, 1356]
  for (const [side, d] of dry.entries()) {
    const sum = new Float32Array(d.length)
    for (const c of combs) {
      const line = new Float32Array(c + side * 23)
      let k = 0, dull = 0
      const back = Math.exp((-6.9 * line.length) / RATE / long)
      for (let i = 0; i < d.length; i++) { const v = line[k]!; dull += (v - dull) * 0.55; line[k] = d[i]! + dull * back; sum[i]! += v / combs.length; k = (k + 1) % line.length }
    }
    for (const a of [225, 556, 441]) {
      const line = new Float32Array(a + side * 23)
      let k = 0
      for (let i = 0; i < sum.length; i++) { const v = line[k]!; const x = sum[i]! + v * 0.5; line[k] = x; sum[i] = v - x * 0.5; k = (k + 1) % line.length }
    }
    for (let i = 0; i < d.length; i++) out[side]![i]! += sum[i]! * wet
  }
  return out
}

function save(name: string, [left, right]: Two, top: number, kbps: number): void {
  let most = 0
  for (const c of [left, right]) for (const v of c) most = Math.max(most, Math.abs(v))
  const bytes = Buffer.alloc(44 + left.length * 4)
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + left.length * 4, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(2, 22); bytes.writeUInt32LE(RATE, 24); bytes.writeUInt32LE(RATE * 4, 28); bytes.writeUInt16LE(4, 32); bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36); bytes.writeUInt32LE(left.length * 4, 40)
  for (let i = 0; i < left.length; i++) { bytes.writeInt16LE(Math.round((left[i]! / most) * top * 32000), 44 + i * 4); bytes.writeInt16LE(Math.round((right[i]! / most) * top * 32000), 46 + i * 4) }
  const wav = join(TO, `${name}.wav`)
  writeFileSync(wav, bytes)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, join(TO, `${name}.mp3`)])
  rmSync(wav)
  console.log(name, `${(left.length / RATE).toFixed(1)} s`)
}

// --- the music box -----------------------------------------------------------------------------------------------------
const E = 76, Fs = 78, G = 79, A = 81, B = 83, C = 84, D = 74, HIGH_D = 86, HIGH_E = 88
/** Bars of four beats. The first note is on the beat before the first bar. */
const TUNE: [number, number][] = [
  [E, 1],
  [E, 1], [B, 1], [B, 1], [A, 1], [G, 1], [Fs, 1], [E, 1], [D, 1], [E, 1], [Fs, 1], [G, 1], [A, 1], [B, 3], [E, 1],
  [E, 1], [B, 1], [B, 1], [A, 1], [G, 1], [Fs, 1], [E, 1], [D, 1], [E, 1], [Fs, 1], [G, 1], [A, 1], [B, 3], [B, 1],
  [C, 1], [A, 1], [B, 1], [C, 1], [HIGH_D, 1], [HIGH_E, 1], [B, 1], [A, 1], [G, 1], [E, 1], [Fs, 1], [G, 1], [A, 2], [G, 1], [A, 1],
  [B, 3], [C, 1], [B, 1], [A, 1], [G, 1], [Fs, 1], [E, 2], [G, 0.5], [Fs, 0.5], [E, 1], [A, 2], [G, 1], [A, 1],
  [B, 1], [C, 1], [HIGH_D, 1], [HIGH_E, 1], [B, 1], [A, 1], [G, 1], [Fs, 1], [E, 4], [0, 3],
]
const em = [52, 59, 64, 67], am = [57, 60, 64, 69], c = [48, 55, 64, 67], d = [50, 57, 62, 66], g = [55, 59, 62, 67], b = [47, 54, 63, 66]
const CHORDS = [em, d, c, b, em, d, c, b, am, g, em, d, g, em, c, d, g, b, em, em]
const BEAT = 60 / 92
const bars = CHORDS.length
const long = (1 + bars * 4) * BEAT
const music = silence(long + 4)
let beat = 0
for (const [note, beats] of TUNE) {
  if (note) {
    // A music box is a machine, but an old one.
    const at = beat * BEAT + 0.05 + dice() * 0.012
    put(music, at, tooth(note), 0.34 + dice() * 0.05, 0.12)
    if (beats >= 2) put(music, at + BEAT, tooth(note + 12), 0.07, -0.3)
  }
  beat += beats
}
CHORDS.forEach((chord, bar) => {
  const at = (1 + bar * 4) * BEAT + 0.05
  put(music, at, pluck(chord[0]! - 12), 0.3, -0.1)
  put(music, at + 2 * BEAT, pluck(chord[1]! - 12), 0.18, -0.1)
  chord.forEach((n, i) => put(music, at, strings(n, 4 * BEAT), 0.2, (i - 1.5) * 0.4))
  for (let i = 0; i < 8; i++) if (i !== 0) put(music, at + i * 0.5 * BEAT + dice() * 0.01, tooth([chord[1]!, chord[2]!, chord[3]!, chord[2]!][i % 4]! + 12), 0.065, i % 2 ? 0.5 : -0.5)
  for (const i of [1, 3]) put(music, at + i * BEAT, jingle(0.35, 14), 0.022, 0.35)
})
save('music', room(music, 0.55, 2.2), 0.8, 96)
writeFileSync(join(TO, 'music.json'), `${JSON.stringify({ long: Math.round(long * 1000) / 1000 })}\n`)

// --- small noises ----------------------------------------------------------------------------------------------------------
const small = (name: string, seconds: number, fill: (to: Two) => void, top: number, wet = 0.25, tail = 0.8) => { const to = silence(seconds); fill(to); save(name, room(to, wet, tail), top, 80) }

small('reindeer', 3, (to) => {
  for (let i = 0; i < 9; i++) put(to, i * 0.13, jingle(0.4, 11), 0.25 + 0.5 * Math.sin((Math.PI * i) / 9), -1 + i * 0.24)
  for (let i = 0; i < 9; i++) put(to, 0.03 + i * 0.13 + (i % 2) * 0.03, noise(0.12, 0.12, (t) => Math.exp(-t * 45)), 0.9 * Math.sin((Math.PI * (i + 1)) / 10), -1 + i * 0.24)
  put(to, 0.62, make(0.6, (t) => Math.sin(2 * Math.PI * (52 * t + 9 * (1 - Math.exp(-t * 18)))) * Math.exp(-t * 7)), 1.5)
  put(to, 0.62, noise(0.5, 0.35, (t) => Math.exp(-t * 11)), 0.5)
  // The key, on the way down.
  for (const [at, f] of [[1.15, 3100], [1.27, 3650], [1.36, 2900]] as const) put(to, at, make(0.5, (t) => (Math.sin(2 * Math.PI * f * t) + 0.6 * Math.sin(2 * Math.PI * f * 1.51 * t)) * Math.exp(-t * 16)), 0.16, 0.2)
}, 0.75, 0.35, 1.4)
small('lamp', 1.6, (to) => { put(to, 0, noise(0.02, 0.8, (t) => Math.exp(-t * 300)), 0.5); put(to, 0.03, tooth(88), 0.35); put(to, 0.09, tooth(95), 0.16, 0.3) }, 0.42, 0.4, 1.3)
small('paper', 0.8, (to) => { for (let i = 0; i < 7; i++) put(to, i * 0.045 + dice() * 0.03, noise(0.13, 0.75, (t) => Math.sin(Math.min(1, t / 0.13) * Math.PI) * (0.4 + 0.6 * dice())), 0.4 + dice() * 0.4, dice() - 0.5) }, 0.3, 0.12, 0.4)
small('out', 1.9, (to) => { put(to, 0, noise(0.02, 0.8, (t) => Math.exp(-t * 260)), 0.6); put(to, 0.05, make(1.3, (t) => Math.sin(2 * Math.PI * (330 * t - 95 * t * t)) * Math.min(1, t * 60) * Math.exp(-t * 2.6)), 0.5); put(to, 0.08, tooth(64), 0.3) }, 0.5, 0.4, 1.3)
small('clip', 0.7, (to) => { put(to, 0, noise(0.012, 0.9, (t) => Math.exp(-t * 400)), 0.9); put(to, 0.004, make(0.3, (t) => (Math.sin(2 * Math.PI * 2350 * t) + Math.sin(2 * Math.PI * 3710 * t)) * Math.exp(-t * 30)), 0.35) }, 0.4)
small('filed', 3.6, (to) => { [64, 68, 71, 76, 80, 83, 88].forEach((n, i) => { put(to, i * 0.095, tooth(n + 12), 0.3, -0.6 + i * 0.2); put(to, i * 0.095, tooth(n), 0.2, 0.6 - i * 0.2) }); put(to, 0.66, jingle(0.9, 5), 0.35); put(to, 0.66, tooth(92), 0.4) }, 0.7, 0.5, 2)
small('firework', 1.8, (to) => { put(to, 0, noise(0.9, 0.05, (t) => Math.exp(-t * 6)), 2.6); for (let i = 0; i < 26; i++) put(to, 0.16 + dice() * 0.9, noise(0.02, 0.85, (t) => Math.exp(-t * 260)), 0.09 + dice() * 0.12, dice() * 1.6 - 0.8) }, 0.4, 0.45, 1.8)
