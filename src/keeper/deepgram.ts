import type { Spent } from '../model/live'
import { isRecording, MOST_SECONDS, RECORDING_TYPE } from '../page/recording'
import type { LogCall } from './calls'

/** More than Deepgram asks for a minute of a finished recording, so the count is never too low. */
const USD_PER_MINUTE = 0.01

interface Reply { metadata?: { duration?: number }; results?: { channels?: { alternatives?: { transcript?: string }[] }[] } }

/** What was said in a recording. It is asked not to keep the recording, and nothing here does. */
export async function writeDown(baseUrl: string, audio: Buffer, log: LogCall = () => {}): Promise<{ text: string; spent: Spent }> {
  if (!isRecording(audio)) throw new Error(`not a recording of up to ${MOST_SECONDS} seconds`)
  const path = '/v1/listen'
  const res = await fetch(`${baseUrl.replace(/\/v1$/, '')}${path}?model=nova-3&smart_format=true&mip_opt_out=true`, { method: 'POST', headers: { 'content-type': RECORDING_TYPE }, body: new Uint8Array(audio), signal: AbortSignal.timeout(20_000) })
  log({ time: new Date().toISOString(), provider: 'deepgram', method: 'POST', path, status: res.status })
  if (!res.ok) throw new Error(`Deepgram answered ${res.status}`)
  const reply = await res.json() as Reply
  return { text: reply.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim().slice(0, 300) ?? '', spent: { usd: ((reply.metadata?.duration ?? 30) / 60) * USD_PER_MINUTE, backupUsd: 0 } }
}
