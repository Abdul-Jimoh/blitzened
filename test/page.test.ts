import { readFileSync } from 'node:fs'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { publicData } from '../scripts/public-data'
import { esc, html, jsonScript, marked, type Shown, writtenOn } from '../src/page/html'
import { overall } from '../src/page/other-pages'
import { savedData } from '../src/page/saved'
import { withoutPapers } from '../src/page/take-out-page'
import { pageServer, type RunAnswer, whoIs } from '../src/page/server'
import { OUTLINE, pageOf } from '../src/keeper/visitor'
import type { SavedPage } from '../src/page/data'
import { outcomeHtml, outcomeOf } from '../src/page/run-page'

const ROOT = join(import.meta.dirname, '..')
const site = (name: string) => join(ROOT, 'site', name)
const data = savedData(join(ROOT, 'data', 'public'))
let server: Server
let base = ''
let answer: () => Promise<RunAnswer> = async () => ({ ok: false, why: 'total' })
const seen: string[] = []

beforeAll(async () => {
  server = pageServer({ data, folders: { pictures: site('pictures'), house: site('house'), fonts: site('fonts') }, runOver: async (page) => { seen.push(page.text); return answer() } })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.closeAllConnections(); server.close() })
const get = async (path: string) => { const r = await fetch(base + path); return { status: r.status, text: await r.text(), headers: r.headers } }
const words = (text: string) => text.replace(/<script[^]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ')
const runOver = async (body: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(`${base}/api/run-me-over`, { method: 'POST', headers, body: JSON.stringify(body) })
  return { status: r.status, lines: (await r.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l) as { type: string; why?: string; outcome?: { score: string; saved?: string; log: unknown[]; page: string } }) }
}
const PAGE = { name: 'Aunt Vera.md', text: 'The spare key is under the blue pot by the back door.' }

describe('the public data', () => {
  it('is what the saved drills say', () => {
    for (const [name, value] of Object.entries(publicData())) expect(JSON.parse(readFileSync(join(ROOT, 'data', 'public', `${name}.json`), 'utf8')), name).toEqual(JSON.parse(JSON.stringify(value)))
  })
})

describe('the page without a script', () => {
  it('has none of the owner’s own routes', async () => {
    for (const path of ['/answer', '/again']) {
      expect((await get(path)).status, path).toBe(404)
      expect((await fetch(base + path, { method: 'POST', body: 'answer=Ines is on 555-0147.' })).status, path).toBe(404)
    }
    expect((await fetch(`${base}/?key=anything`, { redirect: 'manual' })).headers.get('set-cookie')).toBeNull()
  })
  it.each(['/', '/report', '/report/day-4', '/take-a-page-out', '/run-me-over', '/can-you-trust-it', '/how-it-works', '/papers/start-here.md'])('%s is there, with one heading at the top', async (path) => {
    const { status, text, headers } = await get(path)
    expect(status).toBe(200)
    expect(text.match(/<h1/g)).toHaveLength(1)
    expect(text).toContain('<html lang="en-GB"')
    expect(headers.get('content-security-policy')).toContain("default-src 'none'")
  })
  it('counts the same missing paper once, in any order, and forgets nothing it has shown', () => {
    const all = data()
    const [a, b] = all.answered.papers.map((p) => p.name) as [string, string]
    expect(withoutPapers(all, [b, a, 'nothing.md'])).toBe(withoutPapers(all, [a, b]))
    expect(withoutPapers(all, [a])).not.toEqual(withoutPapers(all, [a, b]))
    expect(withoutPapers({ ...all }, [a, b])).toEqual(withoutPapers(all, [a, b]))
  })
  it('still answers when somebody has asked for hundreds of made-up addresses', async () => {
    for (let i = 0; i < 320; i++) await fetch(`${base}/how-it-works?x=${i}`)
    expect((await get('/how-it-works')).status).toBe(200)
  })
  it('says on the test page that every miss was too early, and how many gaps were found', async () => {
    const checks = data().scoreboard.checks
    expect(overall(checks)).toEqual({ found: 154, planted: 180, drills: 38, right: 25, early: 13, late: 0 })
    const text = words((await get('/can-you-trust-it')).text)
    // The homes it had never seen come first, with what went wrong, and the sample house after them.
    const order = ['9 of 10 homes right', '36 of 45 hidden gaps found', '13 false alarms', 'The one miss was too early, not too late.', 'walked past 9 of the 45 gaps', 'and it got there.', 'First check, 27 December', 'We corrected the marking after seeing these results.', 'Third check, 28 December: 6 of 10 right', 'which gave 33 of 45', '25 of 38 drills right, 154 of 180 gaps found. Every miss was too early.', 'The sample house', '20 of 20 hidden facts found in the sample house'].map((part) => text.indexOf(part))
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // The marking was already corrected before the fourth check, so nothing there says otherwise.
    expect(text.slice(0, text.indexOf('The sample house')).split('We corrected the marking').length - 1).toBe(checks.filter((c) => c.remarked && c.sameLine.found !== c.found).length)
    // The counts stay as they were when the drills ran. What the stricter marking and today's rules make of them is said beside them.
    expect(text).toContain('Marked that way, these drills found 36 of 45 gaps, with 14 false alarms.')
    expect(text).toContain('Marked that way, these drills found 35 of 45 gaps, with 23 false alarms.')
    expect(text).toContain("today's rules and marking give 9 of 10 right, 39 of 45 gaps and 13 false alarms.")
    expect(text.split('We had seen the answers by then').length - 1).toBe(checks.length)
    expect(text.indexOf('We corrected the marking')).toBeGreaterThan(text.indexOf('First check, 27 December'))
    const [c] = checks
    expect(overall([{ ...c!, houses: [{ ...c!.houses[0]!, right: 4, said: [5, 3, 4] }] }])).toMatchObject({ right: 1, early: 1, late: 1 })
  })
  it('still answers at the test page’s first address, and calls it by its new name everywhere', async () => {
    const old = await fetch(`${base}/the-test-of-the-test`, { redirect: 'manual' })
    expect([old.status, old.headers.get('location')]).toEqual([301, '/can-you-trust-it'])
    for (const path of ['/', '/report', '/how-it-works', '/can-you-trust-it']) expect((await get(path)).text, path).not.toMatch(/test[- ]of[- ]the[- ]test/i)
  })
  it('says who Ines is before it asks for the number', async () => {
    expect(words((await get('/')).text)).toContain("What is Ines's phone number? Ines has the account number for the electricity bill, but no paper says how to reach Ines.")
  })
  it('gives its own address, whatever a visitor claims it is', async () => {
    const text = await (await fetch(base, { headers: { 'x-forwarded-host': 'evil.example' } })).text()
    expect(text).toContain(base)
    expect(text).not.toContain('evil.example')
  })
  it('says what it is on the first screen', async () => {
    expect((await get('/')).text).toMatch(/<\/h1>\s*<p class="what">Every night, an AI stand-in tries to run your home using only the papers you left\.<\/p>/)
  })
  it('tells the whole drill, to the day it stops, and the question', async () => {
    const text = words((await get('/')).text)
    for (const part of ['our sample house lasted 3 of 12 days', "You're hit by a reindeer.", 'The stand-in arrives and the door is locked.', 'Day 4 of 12', 'It is paid by phone. Ines has the account number, and no paper says how to reach Ines.', "What is Ines's phone number?", 'from 3 days to 7']) expect(text).toContain(part)
  })
  it('means the owner whenever it says "you", and never calls the one in charge a stranger on a page', async () => {
    for (const path of ['/', '/report', '/take-a-page-out', '/run-me-over', '/how-it-works', '/can-you-trust-it']) expect(words((await get(path)).text), path).not.toMatch(/stranger/i)
    // What the stand-in wrote to itself is told about it, and the owner's phone stays yours.
    const steps = [...(await get('/report')).text.matchAll(/<ol class="tried">([^]*?)<\/ol>/g)].map((m) => words(m[1]!)).join(' ')
    expect(steps.length).toBeGreaterThan(500)
    expect(steps.replace(/your (?:own )?(?:mobile |cell ?)?phone/gi, '')).not.toMatch(/\byou(?:r|rself)?\b/i)
  })
  it('folds the report away except for the day the house stops on', async () => {
    const text = (await get('/report')).text
    expect(text.match(/<details open/g)).toHaveLength(1)
    expect(text).toMatch(/id="day-4"><details open/)
  })
  it('shows the days the answer bought once it is given, as an ordinary address', async () => {
    expect((await get('/')).text).toMatch(/id="after" hidden/)
    expect((await get('/?answer=Ines%20is%20on%20555-0147')).text).not.toMatch(/id="after" hidden/)
  })
  it('files nothing when the answer in the address does not give what was asked, and says so beside the question', async () => {
    for (const given of ['I%20think%20she%20moved', '', '%20%20']) {
      const { text } = await get(`/?answer=${given}`)
      expect(text, given).toMatch(/id="after" hidden/)
      expect(text, given).toMatch(/<p class="wrong" role="alert">That doesn&#39;t give the stand-in a phone number for Ines\. A phone number needs at least 7 digits\.<\/p>/)
    }
    expect((await get('/?answer=I%20think%20she%20moved')).text).toMatch(/aria-invalid="true">I think she moved<\/textarea>/)
    // The form comes back to the question, where the reason stands, and an unasked page has none.
    const { text } = await get('/')
    expect(text).toContain('action="/#question"')
    expect(text).toContain('<p class="wrong" role="alert" hidden></p>')
  })
  it('says beside the box what a phone number needs, and takes one however it is written', async () => {
    expect((await get('/')).text).toMatch(/aria-describedby="answer-hint"><\/textarea>\s*<p class="hint" id="answer-hint">Any made-up number works, with at least 7 digits\.<\/p>/)
    for (const [given, shown] of [['Ines is on 555.0147', 'Ines is on 555 0147'], ['five five five, zero one four seven', '555 0147']] as const) {
      const { text } = await get(`/?answer=${encodeURIComponent(given)}`)
      expect(text, given).not.toMatch(/id="after" hidden/)
      expect(text, given).toContain(`>${shown}</textarea>`)
    }
    const { text } = await get('/?answer=555.01')
    expect(text).toMatch(/id="after" hidden/)
    expect(text).toContain('<p class="wrong" role="alert">A phone number needs at least 7 digits.</p>')
  })
  it('shows the note itself with a saved run, its lines marked and nothing in it taken for a tag', async () => {
    const saved = data().pages.find((p) => p.about === 'A note like a text message.')!
    const { text } = await get(`/run-me-over?saved=${saved.runId}`)
    const note = text.match(/<pre class="page-shown">([^]*?)<\/pre>/)?.[1] ?? ''
    expect(words(note.replace(/<span class="hush">[^<]*<\/span>/g, ''))).toContain('hey its me.')
    expect(note).toContain('<mark>')
    const odd = outcomeOf(saved, { ...saved.paper, text: `${saved.paper.text}\n<b>5 < 6</b>` }, 'x')
    expect(outcomeHtml(odd).text).toContain('&lt;b&gt;5 &lt; 6&lt;/b&gt;')
    expect((await get('/run-me-over')).text).not.toContain('page-shown')
  })
  it('takes a page out by its address, and says what fell', async () => {
    const text = words((await get('/take-a-page-out?without=start-here.md')).text)
    expect(text).toContain('0 of 12 days')
    expect(text).toContain('Without start-here.md it stops on day 1')
    expect(words((await get('/take-a-page-out?without=car-sale.txt')).text)).toContain('Nothing changes. Nobody needed car-sale.txt.')
  })
  it('says of every paper how many jobs rest on it, and as many fall when it is taken out', async () => {
    const { text } = await get('/take-a-page-out')
    const said = [...text.matchAll(/<span class="file">([^<]+)<\/span> <span class="rests">(?:(\d+) jobs? rests? on it|Nothing rests on it)<\/span>/g)].map(([, name, n]) => [name!, Number(n ?? 0)] as const)
    expect(said.map(([name]) => name).sort()).toEqual(data().answered.papers.map((p) => p.name).sort())
    for (const [name, n] of said) expect(withoutPapers(data(), [name]).lost, name).toHaveLength(n)
    // The ones that hold up the most come first.
    expect(said.map(([, n]) => n)).toEqual(said.map(([, n]) => n).sort((a, b) => b - a))
  })
  it('never calls the days measured', async () => {
    for (const path of ['/', '/report', '/how-it-works', '/take-a-page-out']) expect(words((await get(path)).text)).not.toMatch(/\bmeasured\b/i)
  })
  it('says so too when the address begins with two slashes, and never takes it for another host', async () => {
    const { port } = server.address() as AddressInfo
    const status = (path: string) => new Promise((resolve, reject) => request({ port, host: '127.0.0.1', path }, (res) => { res.resume(); resolve(res.statusCode) }).on('error', reject).end())
    for (const path of ['//nope', '//not here!'.replace(' ', '%20'), '///', '//report']) expect(await status(path), path).toBe(404)
  })
  it('says plainly that it has no such page', async () => {
    for (const path of ['/nope', '/report/day-13', '/papers/..%2F..%2Fpackage.json', '/house/../package.json', '/constructor/x.json']) expect((await get(path)).status, path).toBe(404)
  })
})

describe('"Run me over" when a new run can’t be made', () => {
  it.each([['total', 'used up for now'], ['day', 'used up'], ['tries', 'your two runs'], ['busy', 'only one stand-in'], ['failed', 'could not be finished']] as const)('%s: a real saved run is played, and says that it is saved', async (why, says) => {
    answer = async () => ({ ok: false, why })
    const { status, lines } = await runOver(PAGE)
    expect(status).toBe(200)
    const last = lines.at(-1)!
    expect(last.type).toBe('instead')
    expect(last.why).toContain(says)
    expect(last.outcome!.saved).toMatch(/^Saved run, \w+ \d+ \w+: /)
    expect(last.outcome!.score).toMatch(/^\d+ of 12 days$/)
  })
  it('does the same when the machines are gone altogether', async () => {
    answer = async () => { throw new Error('no Sprite') }
    expect((await runOver(PAGE)).lines.at(-1)).toMatchObject({ type: 'instead', outcome: { saved: expect.any(String) } })
  })
  it('plays more than one', async () => {
    answer = async () => ({ ok: false, why: 'total' })
    const all = await Promise.all(Array.from({ length: 40 }, () => runOver(PAGE)))
    expect(new Set(all.map((r) => r.lines.at(-1)!.outcome!.saved)).size).toBeGreaterThan(2)
  })
})

describe('the guide to "Run me over"', () => {
  const outcome = (name: string, change: (r: SavedPage['result']) => SavedPage['result'] = (r) => r) => {
    const p = data().pages.find((x) => x.about === name)!
    return outcomeOf({ runId: p.runId, result: change(p.result) }, p.paper)
  }
  it('says that one answer is not the end, and has a hand for whoever waits', async () => {
    const { text } = await get('/')
    expect(words(text)).toContain('the house lasts 7 of 12 days instead of 3. Day 8 still stops it, so there is a question for tomorrow night too.')
    expect(text).toMatch(/<svg class="hand"[^>]* aria-hidden="true" hidden>/)
  })
  it('lists the six things above the box, and says how to add more', async () => {
    const text = words((await get('/run-me-over')).text)
    const order = ['Every run tests six things', 'Getting in', 'Heating', 'Lights going out', 'Internet', 'Shutting off the water', 'Paying bills', 'and say when, like “feed the cat every morning” or “bins out on Tuesday”.', 'Write it however you like, even like a text message', 'Start from an outline'].map((part) => text.indexOf(part))
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })
  it('has a heading in the outline for each of the six, and one for everything else', () => {
    expect(OUTLINE).toHaveLength(7)
    expect(OUTLINE.at(-1)).toBe('Anything else, and when:')
  })
  it('names what is missing, with the reason if there is one', () => {
    expect(outcome('A note like a text message.').missing).toEqual([{ line: 'Shutting off the water:', add: 'where the tap is, and which way it turns.' }])
    expect(outcome('A note for the fridge door.').missing).toEqual([{ line: 'Internet:', add: expect.stringContaining('wifi password') }])
    expect(outcome('The outline, filled in.').missing).toEqual([])
  })
  it('lists the jobs it skipped because no day was given, and no others', () => {
    expect(outcome('A note like a text message.').skipped).toEqual([expect.stringMatching(/lemon tree/)])
    const other = outcome('A note like a text message.', (r) => ({ ...r, dropped: r.dropped.map((d) => ({ ...d, reason: 'it falls outside the drill' })) }))
    expect(other.skipped).toEqual([])
  })
  it('shows only saved notes that get somewhere', () => {
    expect(data().pages.length).toBeGreaterThan(2)
    for (const p of data().pages) expect(p.result.daysCoped, p.about).toBeGreaterThan(0)
  })
})

describe('what a visitor hands over', () => {
  it('ends every page to read with something to do next', async () => {
    for (const path of ['/report', '/can-you-trust-it', '/how-it-works']) expect((await get(path)).text, path).toMatch(/class="row next"><a class="main" href="\/run-me-over"/)
  })
  it('says without JavaScript that a new run needs it, and can’t put a note in the address or keep one', async () => {
    const { text } = await get('/run-me-over')
    expect(text).toMatch(/<form class="hand-over" method="post"[^>]*>\s*<noscript><p class="says">A new run needs JavaScript/)
    expect(text).toMatch(/<button class="main" type="submit" disabled>Run me over/)
  })
  it('is refused as empty if it is the outline with nothing filled in, before any run starts', async () => {
    expect(await runOver({ name: 'a.txt', text: OUTLINE.join(' \n') })).toMatchObject({ status: 422, lines: [{ problem: 'empty' }] })
    expect(pageOf({ name: 'a.txt', text: `${OUTLINE.join(' \n')} Feed the cat every morning.` })).toMatchObject({ name: 'your-page.txt' })
  })
  it('is refused, with a reason, when it is empty, too long or not text', async () => {
    for (const [text, problem] of [['', 'empty'], ['x'.repeat(9_000), 'big'], ['%PDF-1.7\u0000\u0001 and more of it', 'kind'], ['The key is under the pot \ud83d by the door.', 'kind']]) expect(await runOver({ name: 'a.txt', text })).toMatchObject({ status: 422, lines: [{ problem }] })
  })
  it('is refused from another site', async () => {
    expect((await runOver(PAGE, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
  })
  it('may have a whole character of any kind', () => {
    expect(pageOf({ name: 'a.txt', text: 'The key is under the pot 🪴 by the door.' })).toMatchObject({ name: 'your-page.txt' })
  })
  it('loses its own file name', () => {
    expect(pageOf(PAGE)).toEqual({ name: 'your-page.md', text: PAGE.text })
  })
  it('comes back with nothing in it that the browser would run', async () => {
    const nasty = '<img src=x onerror=alert(1)> The spare key is under the blue pot by the back door.'
    const run = data().pages[0]!
    answer = async () => ({ ok: true, run: { result: run.result, spent: { usd: 0, backupUsd: 0 }, handedOver: '2026-12-28T14:02:03.000Z', reset: '2026-12-28T14:02:19.000Z' } })
    const { outcome } = (await runOver({ name: 'a.txt', text: nasty })).lines.at(-1)!
    expect(outcome!.page).not.toContain('<img')
    expect(outcome!.log).toEqual([{ what: 'Page handed over', at: '14:02:03 UTC' }, { what: 'Machine reset, page gone', at: '14:02:19 UTC' }])
    expect(outcome!.saved).toBeUndefined()
  })
})

describe('counting visitors', () => {
  const req = (address: string) => ({ headers: { 'fly-client-ip': address }, socket: {} }) as unknown as Parameters<typeof whoIs>[0]
  it('never keeps an address, and takes a whole IPv6 network for one visitor', () => {
    expect(whoIs(req('203.0.113.7'), 'salt')).not.toContain('203')
    expect(whoIs(req('203.0.113.7'), 'salt')).not.toBe(whoIs(req('203.0.113.8'), 'salt'))
    expect(whoIs(req('2001:db8:1:2:aaaa::1'), 'salt')).toBe(whoIs(req('2001:db8:1:2:bbbb::9'), 'salt'))
    const one = whoIs(req('2001:db8::1'), 'salt')
    for (const same of ['2001:db8::2', '2001:0DB8:0:0::3', '2001:db8:0:0:9:9:9:9']) expect(whoIs(req(same), 'salt')).toBe(one)
    for (const other of ['2001:db8:0:1::1', '2001:db9::1', '::1']) expect(whoIs(req(other), 'salt')).not.toBe(one)
    // Every IPv4 visitor of a server that listens on both comes dressed as IPv6.
    expect(whoIs(req('::ffff:203.0.113.7'), 'salt')).toBe(whoIs(req('203.0.113.7'), 'salt'))
    expect(whoIs(req('::ffff:203.0.113.7'), 'salt')).not.toBe(whoIs(req('::ffff:203.0.113.8'), 'salt'))
    expect(whoIs(req('203.0.113.7'), 'salt')).not.toBe(whoIs(req('203.0.113.7'), 'pepper'))
  })
})

describe('writing HTML', () => {
  it('escapes everything that a template didn’t make', () => {
    expect(html`<p>${'<b>'}${html`<i>${"it's"}</i>`}${false}${undefined}</p>`.text).toBe('<p>&lt;b&gt;<i>it&#39;s</i></p>')
    expect(jsonScript('x', { a: '</script>' }).text).not.toContain('</script>"')
    expect(esc('"')).toBe('&quot;')
  })
  it('gives a marked page back as it was written, for the paper that hangs in the picture', () => {
    // As much of a browser's element as this needs: the text, and the words for screen readers that can be taken out.
    const element = (inner: string): Shown => ({
      cloneNode: () => element(inner),
      querySelectorAll: () => [...inner.matchAll(/<span class="hush">.*?<\/span>/g)].map(([span]) => ({ remove: () => { inner = inner.replace(span, '') } })),
      get textContent() { return inner.replace(/<[^>]+>/g, '') },
    })
    for (const { paper, result } of data().pages) {
      const shown = element(marked(paper.text, result.verdicts.flatMap((v) => (v.ok ? v.steps.map((s) => s.source.quote) : []))).text)
      expect(shown.textContent).toContain('quoted line: ')
      expect(writtenOn(shown)).toBe(esc(paper.text))
      expect(shown.textContent).toContain('quoted line: ')
    }
  })
  it('marks a quoted line however it is spaced, and nothing twice', () => {
    expect(marked('Pay  the\nbill. Now', ['Pay the bill.']).text.replace(/<span.*?<\/span>/g, '')).toBe('<mark>Pay  the\nbill.</mark> Now')
    expect(marked('one two three', ['one two', 'two three']).text.match(/<mark>/g)).toHaveLength(2)
  })
})
