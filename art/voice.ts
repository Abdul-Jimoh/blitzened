/**
 * Records the narrator once, with ElevenLabs, so that visitors cost nothing. A line that is recorded already is kept, unless its words change.
 * The key is read from a private file and is never printed. Usage: VOICE_KEY_FILE=<file> npm run voice [-- <line> …]
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LINES } from '../src/story/narrator'
import { cuesOf, type Timing } from './cues'

const VOICE = 'JZLRveCQJFXmsuP4k8sq'
const SETTINGS = { model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true, speed: 0.95 } }
const ROOT = join(import.meta.dirname, '..')
const [KEPT, TO] = [join(ROOT, 'art', 'cache', 'voice'), join(ROOT, 'site', 'sound')]
mkdirSync(KEPT, { recursive: true })
const key = readFileSync(process.env.VOICE_KEY_FILE ?? '', 'utf8').match(/^ELEVENLABS_API_KEY=\s*"?([^"\s]+)/m)?.[1]
if (!key) throw new Error('no key in the file')

const only = process.argv.slice(2)
const lines: Record<string, [number, string][]> = {}
let spent = 0

async function record(name: string, text: string): Promise<void> {
  const id = createHash('sha256').update(JSON.stringify([VOICE, SETTINGS, text])).digest('hex').slice(0, 16)
  const file = join(KEPT, `${id}.json`)
  if (!existsSync(file)) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': key!, 'content-type': 'application/json' }, body: JSON.stringify({ ...SETTINGS, text }) })
    if (!res.ok) throw new Error(`${name}: ${res.status} ${(await res.text()).slice(0, 200)}`)
    writeFileSync(file, await res.text())
    spent += text.length
  }
  const { audio_base64, alignment } = JSON.parse(readFileSync(file, 'utf8')) as { audio_base64: string; alignment: Timing }
  // Every clip is brought to the same loudness, whatever the voice did that time: measured first, then turned up or down as a whole.
  const input = Buffer.from(audio_base64, 'base64')
  const heard = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', 'pipe:0', '-af', 'ebur128', '-f', 'null', '-'], { input, encoding: 'utf8' }).stderr
  const loud = Number([...heard.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1)?.[1])
  if (!Number.isFinite(loud) || loud < -50) throw new Error(`${name}: nothing to hear`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'pipe:0', '-af', `volume=${(-18 - loud).toFixed(2)}dB,alimiter=limit=0.84:level=false`, '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', join(TO, `voice-${name}.mp3`)], { input })
  lines[name] = cuesOf(alignment)
}

const wanted = Object.entries(LINES).filter(([name]) => only.length === 0 || only.includes(name))
// Two at a time, which every plan allows.
const queue = [...wanted]
await Promise.all([0, 1].map(async () => { for (let next = queue.shift(); next; next = queue.shift()) await record(...next) }))
const sorted = Object.fromEntries(wanted.map(([name]) => [name, lines[name]!]))
writeFileSync(join(TO, 'voice.json'), `${JSON.stringify({ made: createHash('sha256').update(JSON.stringify([sorted, 'even'])).digest('hex').slice(0, 10), lines: sorted })}\n`)
console.log(`${wanted.length} lines, ${spent} characters spoken just now`)
