import { report } from '../core/report'
import type { DrillResult, Paper } from '../core/types'
import type { House } from '../drill/problems'
import type { Limits, Spent } from '../model/live'
import type { Recording } from '../model/recorded'
import type { Box } from './box'
import type { Call } from './calls'
import { drillOn, type StandinDoor, waitUntilHealthy } from './standin'

const ROOT = 'Blitzened'
/** A whole drill costs about 3 cents. */
export const DRILL_LIMITS: Limits = { usd: 0.1, backupUsd: 0.1 }
const PAPER = /\.(?:md|txt|csv|eml)$/i

export async function seed(box: Box, house: House, papers: Paper[], say: (line: string) => void, root = ROOT): Promise<void> {
  const folder = await box.folder(root, 'house')
  for (const p of papers) say(`${await box.upload(folder, p.name, p.text)}: ${p.name}`)
  await box.upload(await box.folder(root), 'house.json', JSON.stringify(house))
}

export async function papersFrom(box: Box, root = ROOT): Promise<{ house: House; papers: Paper[] }> {
  const settings = (await box.list(await box.folder(root))).find((i) => i.name === 'house.json')
  if (!settings) throw new Error('there is no house in Box yet: run seed first')
  const files = (await box.list(await box.folder(root, 'house'))).filter((i) => i.type === 'file' && PAPER.test(i.name))
  const papers = await Promise.all(files.map(async (f) => ({ name: f.name, text: await box.download(f.id) })))
  return { house: JSON.parse(await box.download(settings.id)) as House, papers: papers.sort((a, b) => a.name.localeCompare(b.name)) }
}

export interface Drilled { runId: string; reportName: string; result: DrillResult; spent: Spent; recording?: Recording; calls?: Call[] }

/** Wipes the stand-in, hands it the papers, and files its report beside them. */
export async function drill(box: Box, standin: StandinDoor, say: (line: string) => void, options: { record?: boolean; now?: Date; root?: string; limits?: Limits } = {}): Promise<Drilled> {
  const now = options.now ?? new Date()
  const root = options.root ?? ROOT
  // A sleeping Sprite can't be restored, and at night it is always asleep. The first request wakes it.
  await waitUntilHealthy(standin)
  await standin.restore()
  await waitUntilHealthy(standin)
  say('the stand-in is wiped and ready')
  const { house, papers } = await papersFrom(box, root)
  say(`handing over ${papers.length} papers`)
  const { result, spent, recording, calls } = await drillOn(standin, { papers, ...house, limits: options.limits ?? DRILL_LIMITS, ...(options.record ? { record: true } : {}) }, (line) => {
    if (line.type === 'progress') say(`day ${line.day}: ${line.problem} ${line.ok ? 'ok' : 'STUCK'}`)
  })
  const date = now.toISOString().slice(0, 10)
  const runId = `${date}-${now.toISOString().slice(11, 23).replace(/\D/g, '')}`
  const reportName = `${runId}.md`
  await box.upload(await box.folder(root, 'reports'), reportName, report(result, date))
  say(`coped for ${result.daysCoped} of ${result.days} days; report filed as ${reportName}`)
  return { runId, reportName, result, spent, ...(recording ? { recording } : {}), ...(calls ? { calls } : {}) }
}
