import { report } from '../core/report'
import type { DrillResult, Paper } from '../core/types'
import type { House } from '../drill/problems'
import type { Limits, Spent } from '../model/live'
import type { Recording } from '../model/recorded'
import { afterTrying, answerPaper, type How, pretendAnswer, type Question, questions, type Tried } from '../story/question'
import type { Box } from './box'
import type { Call } from './calls'
import { DrillFailed, drillOn, type StandinDoor, waitUntilHealthy } from './standin'

export const ROOT = 'Blitzened'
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

export interface Drilled {
  runId: string
  reportName: string
  result: DrillResult
  spent: Spent
  papers: Paper[]
  tried?: Tried[]
  recording?: Recording
  calls?: Call[]
}

export interface DrillOptions {
  limits: Limits
  record?: boolean
  now?: Date
  root?: string
  /** How many of the best questions to try, each as if it had been answered. */
  tryOut?: number
  /** Questions the owner has answered already. They aren't asked again. */
  answered?: string[]
}

/** A trial is a job or two on papers the model has just read. With less than this left there is no room for one. */
const TRIAL_USD = 0.015

const add = (a: Spent, b: Spent): Spent => ({ usd: a.usd + b.usd, backupUsd: a.backupUsd + b.backupUsd, ...((a.gaveUp ?? b.gaveUp) ? { gaveUp: a.gaveUp ?? b.gaveUp } : {}) })

async function wipe(standin: StandinDoor): Promise<void> {
  // A sleeping Sprite can't be restored, and at night it is always asleep. The first request wakes it.
  await waitUntilHealthy(standin)
  await standin.restore()
  await waitUntilHealthy(standin)
}

/** Runs the stuck jobs of the best questions again, each with a made-up answer beside the papers. */
async function tryQuestions(standin: StandinDoor, house: House, papers: Paper[], result: DrillResult, found: Question[], limits: Limits, say: (line: string) => void): Promise<{ tried: Tried[]; spent: Spent }> {
  const tried: Tried[] = []
  let spent: Spent = { usd: 0, backupUsd: 0 }
  for (const q of found) {
    const pretend = pretendAnswer(q)
    const left = limits.usd - spent.usd
    if (!pretend || left < TRIAL_USD) continue
    const usd = Math.min(left, 2 * TRIAL_USD)
    const most = { usd, backupUsd: Math.max(0, Math.min(usd, limits.backupUsd - spent.backupUsd)) }
    try {
      await wipe(standin)
      const trial = await drillOn(standin, { papers: [...papers, pretend], ...house, limits: most, problems: result.problems, only: q.jobs })
      spent = add(spent, trial.spent)
      const jobs = (ok: boolean) => trial.result.verdicts.filter((v) => v.ok === ok).map((v) => v.problemId)
      tried.push({ question: q.ask, worked: jobs(true), failed: jobs(false) })
      say(`as if answered: ${q.ask} ${jobs(true).length} of ${q.jobs.length} jobs done`)
    } catch (e) {
      // The drill itself is sound. Without a trial the question stands on the count alone.
      spent = add(spent, e instanceof DrillFailed ? e.spent : { usd: most.usd, backupUsd: most.backupUsd })
      say(`one question could not be tried: ${(e as Error).name}`)
    }
  }
  return { tried, spent }
}

/** Wipes the stand-in, hands it the papers, finds the one question, and files the report beside the papers. */
export async function drill(box: Box, standin: StandinDoor, say: (line: string) => void, options: DrillOptions): Promise<Drilled> {
  const { limits, now = new Date(), root = ROOT, tryOut = 0 } = options
  await wipe(standin)
  say('the stand-in is wiped and ready')
  const { house, papers } = await papersFrom(box, root)
  say(`handing over ${papers.length} papers`)
  const { result, spent, recording, calls } = await drillOn(standin, { papers, ...house, limits, ...(options.record ? { record: true } : {}) }, (line) => {
    if (line.type === 'progress') say(`day ${line.day}: ${line.problem} ${line.ok ? 'ok' : 'STUCK'}`)
  })
  const found = questions(result).filter((q) => !options.answered?.includes(q.ask))
  const trials = await tryQuestions(standin, house, papers, result, found.slice(0, tryOut), { usd: limits.usd - spent.usd, backupUsd: limits.backupUsd - spent.backupUsd }, say)
  const [question] = afterTrying(found, trials.tried, result)
  const date = now.toISOString().slice(0, 10)
  const runId = `${date}-${now.toISOString().slice(11, 23).replace(/\D/g, '')}`
  const reportName = `${runId}.md`
  await box.upload(await box.folder(root, 'reports'), reportName, report(result, date, question))
  say(`coped for ${result.daysCoped} of ${result.days} days; report filed as ${reportName}`)
  if (question) say(`the question: ${question.ask}`)
  return { runId, reportName, result, spent: add(spent, trials.spent), papers, ...(tryOut > 0 ? { tried: trials.tried } : {}), ...(recording ? { recording } : {}), ...(calls ? { calls } : {}) }
}

const SMALL_WORDS = new Set('what is the are how can you say where who when does do somebody this a an of for to has have its it your without in on or and out run takes place'.split(' '))

/** What the owner said becomes a paper of its own beside the others. Nothing they wrote is ever changed: a name that something else has is not used again. */
export async function fileAnswer(box: Box, question: Pick<Question, 'ask'>, said: string, { now = new Date(), root = ROOT, how }: { now?: Date; root?: string; how?: How } = {}): Promise<string> {
  const words = question.ask.toLowerCase().replace(/['’]s\b/g, '').split(/[^a-z0-9]+/).filter((w) => w && !SMALL_WORDS.has(w)).slice(0, 4)
  const start = `answer-${now.toISOString().slice(0, 10)}-${words.join('-') || 'note'}`
  const folder = await box.folder(root, 'house')
  const there = await box.list(folder)
  for (let n = 1; ; n++) {
    const name = `${start}${n > 1 ? `-${n}` : ''}.md`
    const taken = there.find((i) => i.name === name)
    // The same question answered again is a new version of the same paper.
    if (taken && !(taken.type === 'file' && (await box.download(taken.id)).startsWith(`Question: ${question.ask}\n`))) continue
    await box.upload(folder, name, answerPaper(question.ask, said, now, how))
    return name
  }
}
