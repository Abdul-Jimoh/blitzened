import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Box } from '../src/keeper/box'
import { fileAnswer, papersFrom, seed } from '../src/keeper/commands'
import { Ledger, MONEY } from '../src/keeper/ledger'
import { missed, night, type NightOptions } from '../src/keeper/night'
import { ownerServer } from '../src/keeper/owner'
import { HomeState } from '../src/keeper/state'
import type { DrillRequest } from '../src/standin/server'
import { PRETEND_PAPER, pretendAnswer, questions } from '../src/story/question'
import type { SavedDrill } from '../src/story/story'
import { closeAll, fakeBox, listen } from './fakes'

const ROOT = join(import.meta.dirname, '..')
const read = (...p: string[]) => JSON.parse(readFileSync(join(ROOT, ...p), 'utf8'))
const saved = (read('data', 'public', 'nights.json') as SavedDrill[]).find((n) => n.result.daysCoped === 3 && questions(n.result)[0]!.ask === "What is Ines's phone number?")!
const papers = read('data', 'public', 'papers.json') as { name: string; text: string }[]
const house = read('data', 'sample-house', 'house.json')
const NOW = new Date('2026-12-29T02:14:00.000Z')

let asked: DrillRequest[] = []
let works: (r: DrillRequest) => boolean = () => true
let breaks = 0
beforeEach(() => { asked = []; works = () => true; breaks = 0 })
afterEach(closeAll)

async function setUp(money: Partial<typeof MONEY> = {}) {
  const fake = await fakeBox()
  const box = new Box(fake.base, () => {}, { waits: [0] })
  await seed(box, house, papers, () => {})
  let wipes = 0
  const url = await listen(createServer(async (req, res) => {
    if (req.url === '/health') return res.end('{}')
    let text = ''
    for await (const c of req) text += c
    const r = JSON.parse(text) as DrillRequest
    asked.push(r)
    if (breaks-- > 0) return res.end(`${JSON.stringify({ type: 'error', message: 'broke', spent: { usd: 0.002, backupUsd: 0 } })}\n`)
    const result = r.only ? { ...saved.result, verdicts: saved.result.verdicts.filter((v) => r.only!.includes(v.problemId)).map(({ stuck, ...v }) => (works(r) ? { ...v, ok: true } : { ...v, stuck })) } : saved.result
    res.end(`${JSON.stringify({ type: 'result', result, spent: { usd: r.only ? 0.004 : 0.02, backupUsd: 0 } })}\n`)
  }))
  const state = new HomeState(mkdtempSync(join(tmpdir(), 'blitzened-night-')))
  const ledger = new Ledger(':memory:', { ...MONEY, ...money })
  const waits: number[] = []
  const options: NightOptions = { ledger, box: async () => box, standin: { url, restore: async () => { wipes++ } }, state, root: 'Blitzened', say: () => {}, now: () => NOW, wait: async (ms) => void waits.push(ms) }
  return { fake, box, state, ledger, options, waits, wipes: () => wipes }
}

describe('a night', () => {
  it('drills, tries the best questions with a made-up answer, files the report with the question, and is kept', async () => {
    const { options, state, fake, ledger, wipes } = await setUp()
    expect((await night(options)).ran).not.toBeNull()
    const [first, trial] = asked
    expect(first!.papers.map((p) => p.name)).not.toContain(PRETEND_PAPER)
    expect(trial!.only).toEqual(questions(saved.result)[0]!.jobs)
    expect(trial!.papers.at(-1)!.text).toContain("Ines's phone number is 555-")
    // The machine is reset before every drill it is given.
    expect(wipes()).toBe(asked.length)
    expect(fake.reports()[0]!.versions[0]).toContain("**The one question:** What is Ines's phone number? Simulated: an answer takes the home from 3 days to 7.")
    const [kept] = state.nights()
    expect(kept!.tried![0]).toMatchObject({ question: "What is Ines's phone number?", failed: [] })
    expect(kept!.papers).toHaveLength(papers.length)
    expect(ledger.standing(NOW).total).toBeGreaterThan(0.02)
    // A made-up answer never reaches the owner's own papers.
    expect(fake.items.map((i) => i.name)).not.toContain(PRETEND_PAPER)
  })
  it('asks another question when the best one turns out not to be enough', async () => {
    works = (r) => !r.papers.at(-1)!.text.includes('Ines')
    const { options, state, fake } = await setUp()
    await night(options)
    expect(state.nights()[0]!.tried!.find((t) => t.question.includes('Ines'))!.worked).toEqual([])
    expect(fake.reports()[0]!.versions[0]).not.toContain('takes the home from 3 days to 7')
  })
  it('happens once, even if the schedule and the check for a missed night both ask', async () => {
    const { options } = await setUp()
    await night(options)
    expect(await night(options)).toEqual({ ran: null, why: 'done already' })
    expect((await night({ ...options, again: true })).ran).not.toBeNull()
  })
  it('is tried once more when it breaks off, and what it had spent is counted', async () => {
    breaks = 1
    const { options, waits, state } = await setUp()
    expect((await night(options)).ran).not.toBeNull()
    expect(waits).toEqual([60_000])
    expect(state.nights()).toHaveLength(1)
  })
  it('keeps nothing when it breaks twice, so the page goes on telling the last good one', async () => {
    breaks = 2
    const { options, state, fake } = await setUp()
    expect(await night(options)).toEqual({ ran: null, why: 'failed' })
    expect(state.nights()).toEqual([])
    expect(fake.reports()).toEqual([])
  })
  it('waits for a visitor to finish', async () => {
    const { options, ledger } = await setUp({ judges: 0 })
    const visitor = ledger.start('visitor', 'ann', NOW)
    // The ledger looks at the real clock, so the visitor began just now.
    let waited = 0
    const end = await night({ ...options, wait: async () => { if (++waited === 3 && visitor.ok) ledger.end(visitor.id, { spent: { usd: 0, backupUsd: 0 } }) } })
    expect(end.ran).not.toBeNull()
  })
  it('does not start without money', async () => {
    const { options } = await setUp({ total: 0 })
    expect(await night(options)).toEqual({ ran: null, why: 'total' })
    expect(asked).toEqual([])
  })
})

it('a missed night is noticed after 26 hours, and never on a home that has had none', async () => {
  const { options, state } = await setUp()
  expect(missed(state, NOW)).toBe(false)
  await night(options)
  expect(missed(state, new Date('2026-12-30T03:00:00Z'))).toBe(false)
  expect(missed(state, new Date('2026-12-30T05:00:00Z'))).toBe(true)
})

it('a made-up answer is only offered for a fact, never for what replaces a paper or a phone', () => {
  const kinds = questions(saved.result).map((q) => [q.kind, pretendAnswer(q) !== null])
  for (const [kind, offered] of kinds) expect(offered).toBe(kind === 'missing')
})

describe("the owner's page", () => {
  const KEY = 'a-long-secret'
  async function open(over: Partial<Parameters<typeof ownerServer>[0]> = {}) {
    const s = await setUp()
    await night(s.options)
    const url = await listen(ownerServer({
      state: s.state, key: KEY, folders: {}, log: () => {}, mayRun: () => true, now: () => NOW,
      file: (ask, said) => fileAnswer(s.box, { ask }, said, { now: NOW }), run: (say) => night({ ...s.options, say, again: true }),
      listen: async () => ({ ok: true, text: 'Ines is on 555-0147.' }), ...over,
    }))
    const cookie = `blitzened_owner=${KEY}`
    const page = async (path = '/') => { const r = await fetch(url + path, { headers: { cookie }, redirect: 'manual' }); return { status: r.status, text: (await r.text()).replace(/&#39;/g, "'") } }
    const send = async (answer: string, path = '/answer', headers: Record<string, string> = {}) => { const r = await fetch(url + path, { method: 'POST', redirect: 'manual', headers: { cookie, ...headers }, body: new URLSearchParams({ q: '0', run: s.state.nights()[0]!.runId, answer }) }); return { status: r.status, text: (await r.text()).replace(/&#39;/g, "'") } }
    return { ...s, url, page, send }
  }
  it('opens only with the link, and takes the secret out of the address', async () => {
    const { url } = await open()
    expect((await fetch(url)).status).toBe(403)
    expect((await fetch(`${url}/?key=wrong`)).status).toBe(403)
    const r = await fetch(`${url}/?key=${KEY}`, { redirect: 'manual' })
    expect(r.status).toBe(303)
    expect(r.headers.get('location')).toBe('/')
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly; Secure; SameSite=Strict/)
    expect((await fetch(`${url}/answer`, { method: 'POST', body: 'answer=x' })).status).toBe(403)
  })
  it('asks the one question, files the answer beside the papers in Box, and lets go', async () => {
    const { page, send, fake, box, state } = await open()
    expect((await page()).text).toContain("<h1>What is Ines's phone number?</h1>")
    expect((await send('Ines is on 555-0147. She works days.')).status).toBe(303)
    const { text } = await page()
    expect(text).toContain('The paper holds it now. You can let go.')
    expect(text).toContain('7 of 12 days with this answer')
    const name = 'answer-2026-12-29-ines-phone-number.md'
    expect(state.answers()[0]).toMatchObject({ file: name, said: 'Ines is on 555-0147. She works days.' })
    expect((await papersFrom(box)).papers.find((p) => p.name === name)!.text).toBe("Question: What is Ines's phone number?\nAnswered by the owner on 29 December 2026.\n\nInes is on 555-0147. She works days.\n")
    // Pressed twice, it is still filed once.
    await send('Ines is on 555-0147. She works days.')
    expect(fake.items.find((i) => i.name === name)!.versions).toHaveLength(1)
  })
  it('hands the next drill the answer', async () => {
    const { send, state, options } = await open()
    await send('Ines is on 555-0147.')
    asked = []
    await night({ ...options, again: true, now: () => new Date('2026-12-30T02:14:00Z') })
    expect(asked[0]!.papers.some((p) => p.text.includes('555-0147'))).toBe(true)
    expect(state.nights()).toHaveLength(2)
  })
  it('does not file words that hold no answer, and keeps what was typed', async () => {
    const { send, fake } = await open()
    const { status, text } = await send('I will look it up tomorrow')
    expect(status).toBe(422)
    expect(text).toContain("That doesn't give me a phone number for Ines.")
    expect(text).toContain('I will look it up tomorrow')
    expect(fake.items.some((i) => i.name.startsWith('answer-'))).toBe(false)
  })
  it('says so and keeps the words when Box fails', async () => {
    const { send, state } = await open({ file: async () => { throw new Error('Box POST: 503') } })
    const { status, text } = await send('Ines is on 555-0147.')
    expect(status).toBe(422)
    expect(text).toContain('not filed yet')
    expect(text).toContain('555-0147')
    expect(state.answers()).toEqual([])
  })
  it('runs the drill again when asked, and refuses a form from another site', async () => {
    const { send, page, state } = await open()
    expect((await send('x', '/again', { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await send('', '/again')).status).toBe(303)
    await expect.poll(async () => (await page()).text.includes('struck by a reindeer')).toBe(false)
    expect(state.nights().length).toBeGreaterThanOrEqual(1)
  })
})
