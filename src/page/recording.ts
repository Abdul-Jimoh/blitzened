/**
 * The one kind of recording that is taken: plain 16-bit sound, one channel, 16,000 samples a second. Its size gives its
 * length, so what listening can cost is known before anything is paid for. A squeezed recording could hide an hour in the same space.
 */
export const RATE = 16_000
export const MOST_SECONDS = 30
const HEAD = 44
/** What it is sent as. Told anything else, a listener would read past the head and could find an hour of squeezed sound behind it. */
export const RECORDING_TYPE = 'audio/wav'
export const MOST_AUDIO = HEAD + MOST_SECONDS * RATE * 2
/** Shorter than this, nobody has said anything. */
const LEAST_AUDIO = HEAD + RATE * 0.1

export function isRecording(audio: Uint8Array): boolean {
  if (audio.length < LEAST_AUDIO || audio.length > MOST_AUDIO) return false
  const view = new DataView(audio.buffer, audio.byteOffset, audio.byteLength)
  const word = (at: number) => String.fromCharCode(...audio.subarray(at, at + 4))
  return word(0) === 'RIFF' && view.getUint32(4, true) === audio.length - 8 && view.getUint32(40, true) === audio.length - HEAD && word(8) === 'WAVE' && word(12) === 'fmt ' && view.getUint32(16, true) === 16 && view.getUint16(20, true) === 1
    && view.getUint16(22, true) === 1 && view.getUint32(24, true) === RATE && view.getUint32(28, true) === RATE * 2 && view.getUint16(32, true) === 2 && view.getUint16(34, true) === 16 && word(36) === 'data'
}

export function recordingOf(sound: Float32Array): Uint8Array<ArrayBuffer> {
  const heard = sound.subarray(0, MOST_SECONDS * RATE)
  const audio = new Uint8Array(HEAD + heard.length * 2)
  const view = new DataView(audio.buffer)
  const word = (at: number, text: string) => { for (let i = 0; i < 4; i++) audio[at + i] = text.charCodeAt(i) }
  word(0, 'RIFF'); word(8, 'WAVE'); word(12, 'fmt '); word(36, 'data')
  view.setUint32(4, audio.length - 8, true)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  view.setUint32(40, heard.length * 2, true)
  heard.forEach((v, i) => view.setInt16(HEAD + i * 2, Math.max(-1, Math.min(1, v)) * 32_767, true))
  return audio
}
