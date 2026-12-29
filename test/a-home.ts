/** A home with its papers in a pretend Box and a stand-in that always finds the same trouble. */
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Box } from '../src/keeper/box'
import { seed } from '../src/keeper/commands'
import { Ledger, MONEY } from '../src/keeper/ledger'
import type { NightOptions } from '../src/keeper/night'
import { HomeState } from '../src/keeper/state'
import type { DrillRequest } from '../src/standin/server'
import { questions } from '../src/story/question'
import type { SavedDrill } from '../src/story/story'
import { fakeBox, listen } from './fakes'

const ROOT = join(import.meta.dirname, '..')
const read = (...p: string[]) => JSON.parse(readFileSync(join(ROOT, ...p), 'utf8'))
export const saved = (read('data', 'public', 'nights.json') as SavedDrill[]).find((n) => n.result.daysCoped === 3 && questions(n.result)[0]!.ask === "What is Ines's phone number?")!
export const papers = read('data', 'public', 'papers.json') as { name: string; text: string }[]
const house = read('data', 'sample-house', 'house.json')
export const NOW = new Date('2026-12-29T02:14:00.000Z')

/** What the stand-in was asked, whether a trial works, how many drills break off first, and which lose the line. */
export const standin: { asked: DrillRequest[]; works: (r: DrillRequest) => boolean; breaks: number; cuts: (r: DrillRequest) => boolean } = { asked: [], works: () => true, breaks: 0, cuts: () => false }
export function afresh(): void { Object.assign(standin, { asked: [], works: () => true, breaks: 0, cuts: () => false }) }

export async function aHome(money: Partial<typeof MONEY> = {}) {
  const fake = await fakeBox()
  const box = new Box(fake.base, () => {}, { waits: [0] })
  await seed(box, house, papers, () => {})
  let wipes = 0
  const url = await listen(createServer(async (req, res) => {
    if (req.url === '/health') return res.end('{}')
    let text = ''
    for await (const c of req) text += c
    const r = JSON.parse(text) as DrillRequest
    standin.asked.push(r)
    if (standin.cuts(r)) return void req.socket.destroy()
    if (standin.breaks-- > 0) return res.end(`${JSON.stringify({ type: 'error', message: 'broke', spent: { usd: 0.002, backupUsd: 0 } })}\n`)
    const result = r.only ? { ...saved.result, verdicts: saved.result.verdicts.filter((v) => r.only!.includes(v.problemId)).map(({ stuck, ...v }) => (standin.works(r) ? { ...v, ok: true } : { ...v, stuck })) } : saved.result
    res.end(`${JSON.stringify({ type: 'result', result, spent: { usd: r.only ? 0.004 : 0.02, backupUsd: 0 } })}\n`)
  }))
  const state = new HomeState(mkdtempSync(join(tmpdir(), 'blitzened-night-')))
  const ledger = new Ledger(':memory:', { ...MONEY, ...money })
  const waits: number[] = []
  const options: NightOptions = { ledger, box: async () => box, standin: { url, restore: async () => { wipes++ } }, state, root: 'Blitzened', say: () => {}, now: () => NOW, wait: async (ms) => void waits.push(ms) }
  return { fake, box, state, ledger, options, waits, wipes: () => wipes }
}
