import { MOST_AUDIO, recordingOf } from '../src/page/recording'
import { readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { due, nightsFrom } from '../src/front/nights'
import type { SavedDrill } from '../src/story/story'
import { savedData } from '../src/page/saved'
import { pageServer, type PageDeps, whoIs } from '../src/page/server'

const ROOT = join(import.meta.dirname, '..')
const data = savedData(join(ROOT, 'data', 'public'))
const open: Server[] = []
const at = async (deps: Partial<PageDeps>) => {
  const server = pageServer({ data, folders: {}, runOver: async () => ({ ok: false, why: 'failed' }), ...deps })
  open.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
afterAll(() => { for (const s of open) { s.closeAllConnections(); s.close() } })
const PAGE = JSON.stringify({ name: 'Vera.md', text: 'The spare key is under the blue pot by the back door.' })
const over = async (base: string, who = '1.2.3.4') => {
  const r = await fetch(`${base}/api/run-me-over`, { method: 'POST', headers: { 'fly-client-ip': who }, body: PAGE })
  return (await r.text()).trim().split('\n').map((l) => JSON.parse(l) as { type: string; why?: string; outcome?: { saved?: string } })
}
/** A front with a real keeper's page behind it. */
const pair = async (keeper: Partial<PageDeps>, key = 'shared') => {
  const behind = await at({ ...keeper, frontKey: 'shared' })
  return at({ salt: 'front', handOn: (path, headers, body) => fetch(behind + path, { method: 'POST', headers: { ...headers, 'x-blitzened-key': key }, body: new Uint8Array(body) }) })
}

describe('the server in front', () => {
  it('hands a real run on, and each visitor stays their own', async () => {
    const seen: string[] = []
    const front = await pair({ runOver: async (page, who) => { seen.push(who); expect(page.text).toContain('blue pot'); return { ok: false, why: 'tries' } } })
    expect((await over(front, '1.2.3.4')).at(-1)).toMatchObject({ type: 'instead', why: 'You have had your two runs for today.' })
    await over(front, '1.2.3.4')
    await over(front, '5.6.7.8')
    expect(seen[0]).toBe(seen[1])
    expect(seen[2]).not.toBe(seen[0])
    expect(seen.join()).not.toContain('1.2.3.4')
  })
  it('is not believed without the key, so nobody can hand themselves more runs', async () => {
    const seen: string[] = []
    const keeper = { runOver: async (_: unknown, who: string) => { seen.push(who); return { ok: false as const, why: 'tries' as const } } }
    const front = await pair(keeper, 'guessed')
    await over(front, '1.2.3.4')
    await over(front, '5.6.7.8')
    expect(seen[0]).toBe(seen[1])
    const req = (visitor: string, key?: string) => ({ headers: { 'fly-client-ip': '9.9.9.9', 'x-blitzened-visitor': visitor, ...(key ? { 'x-blitzened-key': key } : {}) }, socket: {} }) as never
    expect(whoIs(req('a'), 's', 'shared')).toBe(whoIs(req('b'), 's', 'shared'))
    expect(whoIs(req('a', 'shared'), 's')).toBe(whoIs(req('b', 'shared'), 's'))
    expect(whoIs(req('a', 'shared'), 's', 'shared')).not.toBe(whoIs(req('b', 'shared'), 's', 'shared'))
  })
  it('plays a saved run when the machines can’t be reached, or answer with an error', async () => {
    for (const handOn of [async () => { throw new Error('gone') }, async () => new Response('{}', { status: 502 })]) {
      const last = (await over(await at({ handOn }))).at(-1)!
      expect(last.type).toBe('instead')
      expect(last.outcome!.saved).toMatch(/^Saved run/)
    }
  })
  it('hands on the page and nothing else that came with it, least of all the name of the file', async () => {
    let handed = ''
    const front = await at({ handOn: async (_path, _headers, body) => { handed = body.toString('utf8'); return new Response('{"type":"started"}\n') } })
    const text = 'The spare key is under the blue pot by the back door.'
    await (await fetch(`${front}/api/run-me-over`, { method: 'POST', body: JSON.stringify({ name: 'Vera Holm, 4 Mill Lane.md', text, from: 'my computer' }) })).text()
    expect(JSON.parse(handed)).toEqual({ name: 'your-page.md', text })
  })
  it('never hands on a page that is refused anyway', async () => {
    let asked = 0
    const front = await at({ handOn: async () => { asked++; return new Response('{}') } })
    expect((await fetch(`${front}/api/run-me-over`, { method: 'POST', body: '{"text":"short"}' })).status).toBe(422)
    expect(asked).toBe(0)
  })
  it('passes a recording on, and says so plainly when it can’t', async () => {
    const say = async (base: string) => (await fetch(`${base}/api/voice`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: recordingOf(new Float32Array(4000)) })).json()
    expect(await say(await pair({ listen: async (audio) => ({ ok: true, text: String(audio.length) }) }))).toEqual({ ok: true, text: '8044' })
    expect(await say(await at({ handOn: async () => { throw new Error('gone') } }))).toEqual({ ok: false, why: 'failed' })
  })
  it('refuses a recording that is too long, or squeezed, before it is handed on', async () => {
    let asked = 0
    const front = await at({ handOn: async () => { asked++; return new Response('{"ok":true}') } })
    const say = async (body: Uint8Array<ArrayBuffer>, type = 'audio/wav') => (await fetch(`${front}/api/voice`, { method: 'POST', headers: { 'content-type': type }, body })).json()
    const long = new Uint8Array(MOST_AUDIO + 2)
    long.set(recordingOf(new Float32Array(30 * 16_000)))
    expect(await say(long)).toEqual({ ok: false, why: 'failed' })
    expect(await say(new Uint8Array(1_900_000), 'audio/ogg')).toEqual({ ok: false, why: 'failed' })
    expect(asked).toBe(0)
    expect(await say(recordingOf(new Float32Array(30 * 16_000)))).toEqual({ ok: true })
  })
  it('gives everybody the one public address, in the sharing preview too', async () => {
    const text = await (await fetch(await at({ site: 'https://blitzened.fly.dev' }))).text()
    expect(text).toContain('<meta property="og:image" content="https://blitzened.fly.dev/pictures/share.jpg">')
    expect(text).toContain('<link rel="canonical" href="https://blitzened.fly.dev/">')
    expect(text).not.toContain('127.0.0.1')
  })
})

describe('each new night', () => {
  const night = JSON.parse(readFileSync(join(ROOT, 'data', 'public', 'nights.json'), 'utf8'))[0] as SavedDrill
  it('is told by the keeper without its list of calls', async () => {
    const nights = await (await fetch(`${await at({ data: () => ({ ...data(), nights: [{ ...night, calls: [{ time: 't', provider: 'box', method: 'GET', path: '/x', status: 200 }] }] }) })}/api/nights`)).json() as SavedDrill[]
    expect(nights).toHaveLength(1)
    expect(nights[0]!.result.daysCoped).toBe(night.result.daysCoped)
    expect(nights[0]).not.toHaveProperty('calls')
  })
  it('is shown once it is there, and the last good one stays when it isn’t', async () => {
    let answer = async () => Response.json([{ ...night, runId: '2026-12-29-021500000' }, { runId: '2026-12-30-021500000', result: {} }])
    const { data: now, refresh } = nightsFrom(data, () => answer(), () => {})
    const before = now()
    await refresh()
    expect(now().nights[0]!.runId).toBe('2026-12-29-021500000')
    expect(now()).not.toBe(before)
    const kept = now()
    await refresh()
    expect(now()).toBe(kept)
    answer = async () => { throw new Error('asleep') }
    await refresh()
    expect(now()).toBe(kept)
  })
  it('is only asked for once it should be ready, so the keeper can sleep', () => {
    expect(due('2026-12-28-084245437', new Date('2026-12-29T02:20:00Z'))).toBe(false)
    expect(due('2026-12-28-084245437', new Date('2026-12-29T02:25:00Z'))).toBe(true)
    expect(due('2026-12-29-021500000', new Date('2026-12-29T23:00:00Z'))).toBe(false)
  })
})
