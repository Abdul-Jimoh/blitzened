import type { DrillResult, Paper } from '../core/types'
import type { Limits, Spent } from '../model/live'
import { drillOn, RUN_MS, type StandinDoor, waitUntilHealthy, wipe } from './standin'

/** One page is a few hundred words. This is room for a long one, and keeps the price of a run inside its limit. */
export const MOST_BYTES = 8_000
const PAGE = /\.(?:md|txt|csv|eml)$/i
/** What no written page has: a photo or a PDF read as if it were text, or half of a character, which a model's address may refuse. */
const NOT_TEXT = /[\u0000-\u0008\u000E-\u001F\uFFFD]|\p{Surrogate}/u

/** The six things every run tests, as headings that a visitor can fill in, and a last line for everything else. */
export const OUTLINE = ['Getting in:', 'Heating:', 'If the lights go out:', 'Internet:', 'Shutting off the water:', 'How the bills are paid:', 'Anything else, and when:']

export type PageProblem = 'empty' | 'big' | 'kind'

/** The visitor's page as a paper, or what is wrong with it. Only the end of the file name is kept: a name can say who somebody is. */
export function pageOf(value: unknown): Paper | PageProblem {
  const { name, text } = (value ?? {}) as { name?: unknown; text?: unknown }
  // An outline that nobody filled in is an empty page.
  if (typeof text !== 'string' || OUTLINE.reduce((t, line) => t.replace(line, ''), text).trim().length < 20) return 'empty'
  if (NOT_TEXT.test(text)) return 'kind'
  if (Buffer.byteLength(text) > MOST_BYTES) return 'big'
  const end = typeof name === 'string' ? (name.match(PAGE)?.[0].toLowerCase() ?? '.txt') : '.txt'
  return { name: `your-page${end}`, text: text.replace(/\r\n?/g, '\n') }
}

export interface VisitorRun {
  result: DrillResult
  spent: Spent
  /** When the page was handed over, and when the machine that read it had been put back to its clean state. */
  handedOver: string
  /** Missing if the reset could not be confirmed. The page says so, and the next run starts with another reset. */
  reset?: string
}

/** `unwiped` means that the page had been handed over, and the reset after it could not be confirmed. */
export type Progress = { step: 'ready' | 'reading' | 'waiting' | 'unwiped' } | { step: 'job'; job: string; day: number; ok: boolean }

/** Resets the machine, lets it try to run a home on one page, and resets it again. The page is never written down here. */
export async function runOnePage(standin: StandinDoor, page: Paper, startDate: string, limits: Limits, onProgress: (p: Progress) => void = () => {}): Promise<VisitorRun> {
  const timed = { ...standin, signal: AbortSignal.timeout(RUN_MS.visitor) }
  await wipe(timed)
  onProgress({ step: 'ready' })
  const handedOver = new Date().toISOString()
  try {
    const { result, spent } = await drillOn(timed,{ papers: [page], startDate, days: 12, limits }, (line) => {
      if (line.type === 'started') onProgress({ step: 'reading' })
      if (line.type === 'waiting') onProgress({ step: 'waiting' })
      if (line.type === 'progress') onProgress({ step: 'job', job: line.problem, day: line.day, ok: line.ok })
    })
    const reset = await wipedAfter(standin, onProgress)
    return { result, spent, handedOver, ...(reset ? { reset } : {}) }
  } catch (e) {
    await wipedAfter(standin, onProgress)
    throw e
  }
}

/** The reset that takes the page off the machine again. A machine that has fallen asleep refuses it, so it is woken and asked once more. */
async function wipedAfter(standin: StandinDoor, onProgress: (p: Progress) => void): Promise<string | undefined> {
  try {
    await standin.restore().catch(async () => {
      await waitUntilHealthy(standin)
      await standin.restore()
    })
    return new Date().toISOString()
  } catch {
    onProgress({ step: 'unwiped' })
    return undefined
  }
}
