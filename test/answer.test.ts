import { MOST_AUDIO, recordingOf } from '../src/page/recording'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { phoneNumbers } from '../src/core/text'
import { fileAnswer, papersFrom } from '../src/keeper/commands'
import { night } from '../src/keeper/night'
import { ownerServer } from '../src/keeper/owner'
import { afresh, aHome, NOW, standin } from './a-home'
import { closeAll, listen } from './fakes'

beforeEach(afresh)
afterEach(closeAll)

describe("the owner's page", () => {
  const KEY = 'a-long-secret'
  async function open(over: Partial<Parameters<typeof ownerServer>[0]> = {}) {
    const s = await aHome()
    await night(s.options)
    const url = await listen(ownerServer({
      state: s.state, key: KEY, folders: {}, log: () => {}, mayRun: () => true, now: () => NOW,
      file: (ask, said, how) => fileAnswer(s.box, { ask }, said, { now: NOW, how }), run: (say) => night({ ...s.options, say, again: true }),
      listen: async () => ({ ok: true, text: 'Ines is on 555-0147.' }), ...over,
    }))
    const cookie = `blitzened_owner=${KEY}`
    const page = async (path = '/') => { const r = await fetch(url + path, { headers: { cookie }, redirect: 'manual' }); return { status: r.status, text: (await r.text()).replace(/&#39;/g, "'") } }
    const send = async (answer: string, path = '/answer', headers: Record<string, string> = {}, how = 'typed') => { const r = await fetch(url + path, { method: 'POST', redirect: 'manual', headers: { cookie, ...headers }, body: new URLSearchParams({ q: '0', run: s.state.nights()[0]!.runId, answer, how }) }); return { status: r.status, text: (await r.text()).replace(/&#39;/g, "'") } }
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
    expect((await papersFrom(box)).papers.find((p) => p.name === name)!.text).toBe("Question: What is Ines's phone number?\nAnswered by the owner on 29 December 2026, typed.\n\nInes is on 555-0147. She works days.\n")
    // Pressed twice, it is still filed once.
    await send('Ines is on 555-0147. She works days.')
    expect(fake.items.find((i) => i.name === name)!.versions).toHaveLength(1)
  })
  it('files it once when the button is pressed twice in one breath', async () => {
    const { send, fake, state } = await open()
    const both = await Promise.all([send('Ines is on 555-0147.'), send('Ines is on 555-0147.')])
    expect(both.map((r) => r.status)).toEqual([303, 303])
    expect(state.answers()).toHaveLength(1)
    expect(fake.items.filter((i) => i.name.startsWith('answer-')).map((i) => i.versions.length)).toEqual([1])
  })
  it('keeps two answers of one day apart when their questions begin alike', async () => {
    const { box, fake } = await open()
    const ask = (who: string) => ({ ask: `What is the emergency contact phone number for ${who}?` })
    const names = [await fileAnswer(box, ask('Ines'), '555-0147', { now: NOW }), await fileAnswer(box, ask('Marek'), '555-0199', { now: NOW }), await fileAnswer(box, ask('Ines'), '555-0148', { now: NOW })]
    expect(names).toEqual([1, 2, 1].map((n) => `answer-2026-12-29-emergency-contact-phone-number${n > 1 ? `-${n}` : ''}.md`))
    const filed = (await papersFrom(box)).papers.filter((p) => p.name.startsWith('answer-')).map((p) => p.text)
    expect(filed.filter((t) => t.includes('555-0199'))).toHaveLength(1)
    expect(filed.filter((t) => t.includes('555-0148'))).toHaveLength(1)
    expect(fake.items.find((i) => i.name === names[0])!.versions).toHaveLength(2)
  })
  it('opens with the right cookie even when another of its name comes first', async () => {
    const { url } = await open()
    expect((await fetch(url, { headers: { cookie: `blitzened_owner=stale; blitzened_owner=${KEY}` } })).status).toBe(200)
    expect((await fetch(url, { headers: { cookie: 'blitzened_owner=stale; blitzened_owner=older' } })).status).toBe(403)
  })
  it('hands the next drill the answer', async () => {
    const { send, state, options } = await open()
    await send('Ines is on 555-0147.')
    standin.asked = []
    await night({ ...options, again: true, now: () => new Date('2026-12-30T02:14:00Z') })
    expect(standin.asked[0]!.papers.some((p) => p.text.includes('555-0147'))).toBe(true)
    expect(state.nights()).toHaveLength(2)
  })
  it('does not file words that hold no answer, and keeps what was typed', async () => {
    const { send, fake } = await open()
    const { status, text } = await send('I will look it up tomorrow')
    expect(status).toBe(422)
    expect(text).toContain("That doesn't give the stand-in a phone number for Ines.")
    expect(text).toContain('I will look it up tomorrow')
    expect(fake.items.some((i) => i.name.startsWith('answer-'))).toBe(false)
  })
  it('says what a phone number needs, and files one that the drill can read, typed or said', async () => {
    for (const [said, how] of [['Ines is on 555.0147.', 'typed'], ['five five five, zero one four seven', 'aloud']] as const) {
      await closeAll()
      afresh()
      const { page, send, fake, state } = await open()
      expect((await page()).text).toContain('<p class="hint" id="answer-hint">Any number works, with at least 7 digits.</p>')
      const refused = await send('555.01')
      expect(refused.status).toBe(422)
      expect(refused.text).toContain('role="alert">A phone number needs at least 7 digits.</p>')
      expect(state.answers()).toEqual([])
      expect((await send(said, '/answer', {}, how)).status).toBe(303)
      expect(state.answers()[0]!.said).toMatch(/555 0147/)
      expect(phoneNumbers(fake.items.find((i) => i.name.startsWith('answer-'))!.versions[0]!)).toContain('555 0147')
      expect((await page()).text).toContain('555 0147')
    }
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
    const { send, page, state, url } = await open()
    expect((await send('x', '/again', { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    // A browser too old to say so still names the site the form was on.
    for (const origin of ['https://elsewhere.example', 'null']) for (const path of ['/again', '/answer']) expect((await send('Ines is on 555-0147.', path, { origin })).status).toBe(403)
    expect(state.answers()).toEqual([])
    expect((await send('x', '/answer', { origin: url })).status).toBe(422)
    expect((await send('', '/again')).status).toBe(303)
    await expect.poll(async () => (await page()).text.includes('struck by a reindeer')).toBe(false)
    expect(state.nights().length).toBeGreaterThanOrEqual(1)
  })
  const say = (url: string, bytes: number, type = 'audio/wav') => fetch(`${url}/api/voice`, { method: 'POST', headers: { cookie: `blitzened_owner=${KEY}`, 'content-type': type }, body: bytes > MOST_AUDIO ? new Uint8Array(bytes) : recordingOf(new Float32Array(Math.max(0, (bytes - 44) / 2))) }).then((r) => r.json())
  it('writes down what was said and files nothing until it is confirmed; what is filed is the words as corrected', async () => {
    const { url, send, state, fake } = await open()
    expect(await say(url, 5000)).toEqual({ ok: true, text: 'Ines is on 555-0147.' })
    expect(state.answers()).toEqual([])
    expect(fake.items.some((i) => i.name.startsWith('answer-'))).toBe(false)
    await send('Ines is on 555-0148.', '/answer', {}, 'aloud')
    const filed = fake.items.find((i) => i.name.startsWith('answer-'))!.versions[0]
    expect(filed).toContain('said aloud and checked by them.\n\nInes is on 555-0148.')
    expect(filed).not.toContain('0147')
  })
  it('refuses a recording that is too long or is no recording', async () => {
    const heard: number[] = []
    const { url } = await open({ listen: async (audio) => { heard.push(audio.length); return { ok: true, text: 'x' } } })
    expect(await say(url, MOST_AUDIO + 1)).toEqual({ ok: false, why: 'failed' })
    expect(await say(url, 5000, 'text/plain')).toEqual({ ok: false, why: 'failed' })
    expect(await say(url, 10)).toEqual({ ok: false, why: 'failed' })
    expect(heard).toEqual([])
  })
  it('still takes a typed answer when Deepgram is down', async () => {
    const { url, send, state } = await open({ listen: async () => ({ ok: false, why: 'failed' }) })
    expect(await say(url, 5000)).toEqual({ ok: false, why: 'failed' })
    expect((await send('Ines is on 555-0147.')).status).toBe(303)
    expect(state.answers()).toHaveLength(1)
  })
})
