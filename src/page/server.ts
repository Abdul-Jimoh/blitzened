/** The public page. It holds no key and starts nothing that costs money by itself: paid work is handed in, and refused work shows a saved run. */
import { readdirSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { isIPv6 } from 'node:net'
import type { Paper } from '../core/types'
import type { Refusal } from '../keeper/ledger'
import { pageOf, type Progress, type VisitorRun } from '../keeper/visitor'
import { BUILD } from '../platform/build'
import { storyOf } from '../story/story'
import type { PublicData } from './data'
import { home } from './home'
import { Html } from './html'
import { fileCaching, filesFrom, hash, HEADERS, type Kept, pack, sendJson } from './files'
import { layout } from './layout'
import { howPage, paperPage, testPage } from './other-pages'
import { reportPage } from './report'
import { isRecording, MOST_AUDIO, RECORDING_TYPE } from './recording'
import { outcomeOf, type PageOutcome, REFUSALS, runPage, savedLabel, UNWIPED } from './run-page'
import { takeOutPage, withoutPapers } from './take-out-page'

export type RunAnswer = { ok: true; run: VisitorRun } | { ok: false; why: Refusal | 'failed' }

export interface PageDeps {
  data: () => PublicData
  /** Folders whose files are served as they are, by the first part of the address. */
  folders: Record<string, string>
  runOver: (page: Paper, who: string, onProgress: (p: Progress) => void) => Promise<RunAnswer>
  /** Writes down a recording. Missing when there is nothing to do it with. */
  listen?: (audio: Buffer, who: string) => Promise<{ ok: true; text: string } | { ok: false; why: Refusal | 'failed' }>
  log?: (line: string) => void
  /** Mixed into every visitor's address before it is hashed, so that no address is ever written down. */
  salt?: string
  now?: () => Date
  /** The address that everybody is given, when it isn't the one this server was asked at. */
  site?: string
  /** Shared with the server in front of this one, which then says which visitor it is asking for. */
  frontKey?: string
  /** Set on the server in front: work that needs the machines is handed on to them. */
  handOn?: (path: string, headers: Record<string, string>, body: Buffer) => Promise<Response>
}

const MOST_JSON = 60_000
const HEARTBEAT_MS = 10_000
const MOST_PAGES = 300

/** The same network however its address is written: `::` stands for any number of zeros, and an IPv4 address can come dressed as an IPv6 one. */
function networkOf(address: string): string {
  if (!isIPv6(address)) return address
  const [head = '', tail] = new URL(`http://[${address.replace(/%.*/, '')}]/`).hostname.slice(1, -1).split('::').map((part) => part.split(':').filter(Boolean).join(':'))
  const [front, back] = [head, tail ?? ''].map((part) => (part ? part.split(':') : [])) as [string[], string[]]
  const groups = [...front, ...Array<string>(8 - front.length - back.length).fill('0'), ...back]
  if (groups.slice(0, 6).join() === '0,0,0,0,0,ffff') return groups.slice(6).map((g) => parseInt(g, 16)).flatMap((n) => [n >> 8, n & 255]).join('.')
  return groups.slice(0, 4).join(':')
}

/** Whether a form was sent by some other site. Browsers say so themselves; one too old to say it still names where the form came from. */
export function fromElsewhere({ headers }: Pick<IncomingMessage, 'headers'>): boolean {
  const { 'sec-fetch-site': from, origin, host } = headers
  if (from !== undefined) return from !== 'same-origin'
  return origin !== undefined && safely(() => new URL(origin).host) !== host
}

/** A visitor for the day's count: their address, hashed. Fly's proxy sets fly-client-ip itself, over anything a visitor sends (checked on the live address, 28 December). A whole IPv6 network counts as one, because one person can have all of it. */
export function whoIs(req: Pick<IncomingMessage, 'headers' | 'socket'>, salt: string, frontKey?: string): string {
  const { 'x-blitzened-key': key, 'x-blitzened-visitor': visitor } = req.headers
  // The front server sees the visitor's address, and hands on only its hash.
  if (frontKey && typeof key === 'string' && typeof visitor === 'string' && hash(key) === hash(frontKey)) return hash(`${salt} front ${visitor}`)
  const given = req.headers['fly-client-ip'] ?? req.headers['x-forwarded-for']
  const address = (Array.isArray(given) ? given[0] : given)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown'
  return hash(`${salt} ${networkOf(address)}`)
}

export async function read(req: IncomingMessage, most: number): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > most) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export function pageServer(deps: PageDeps): Server {
  const { data, folders, log = () => {}, salt = hash(String(Math.random())), now = () => new Date(), site, frontKey, handOn } = deps
  const { fileAt, assets, send } = filesFrom(folders)
  const pages = new Map<string, Kept>()
  let pagesOf: PublicData | undefined

  function render(url: URL, origin: string): { text: string; status: number } | null {
    const all = data()
    const path = url.pathname
    const page = (title: string, description: string, kind: 'home' | 'paper', body: Html, head?: Html) => ({ status: 200, text: layout({ title, description, path, kind, body, ...(head ? { head } : {}), assets: assets(), origin }) })
    if (path === '/') {
      const { body, head, story } = home(all, url.searchParams.get('answer')?.slice(0, 300))
      return page('Blitzened: could your home cope without you?', `Every night a stand-in tries to run a home for ${story.days} days on its papers alone. Last time it managed ${story.daysCoped}. Then it asks one question.`, 'home', body, head)
    }
    if (path === '/report') {
      const { body, title } = reportPage(all)
      return page(`${title}. Blitzened`, 'Day by day: what the stand-in tried, which line it relied on, and where the papers ran out.', 'paper', body)
    }
    const day = path.match(/^\/report\/day-(\d{1,2})$/)
    if (day) {
      const n = Number(day[1])
      if (n < 1 || n > all.nights[0]!.result.days) return null
      const { body, title } = reportPage(all, n)
      return page(`${title}. Blitzened`, title, 'paper', body)
    }
    if (path === '/take-a-page-out') {
      const { body, title } = takeOutPage(all, url.searchParams.getAll('without'))
      return page(`${title}. Blitzened`, 'Remove any paper from the sample house and see which day falls over.', 'home', body)
    }
    if (path === '/run-me-over') {
      const { body, title } = runPage(all, all.pages.find((p) => p.runId === url.searchParams.get('saved')))
      return page(`${title}. Blitzened`, 'Hand over one page of your own and see how long a stand-in could run your home on it.', 'home', body)
    }
    if (path === '/can-you-trust-it') {
      const { body, title } = testPage(all)
      return page(`${title} Blitzened`, 'Facts were hidden in invented homes on purpose. How many does the drill find, and where was it wrong?', 'paper', body)
    }
    if (path === '/how-it-works') {
      const { body, title } = howPage(all)
      return page(`${title}. Blitzened`, 'One machine remembers, one forgets, and code decides what counts.', 'paper', body)
    }
    const paper = path.match(/^\/papers\/([^/]+)$/)
    if (paper) {
      const job = storyOf(all.nights[0]!, all.papers).jobs.find((j) => j.id === url.searchParams.get('job'))
      const name = safely(() => decodeURIComponent(paper[1]!))
      const found = name && paperPage(all, name, job?.source?.paper === name ? job.source.quote : undefined)
      if (!found) return null
      return page(`${found.title}. Blitzened`, `A paper of the sample house: ${found.title}`, 'paper', found.body)
    }
    return null
  }

  function pageAt(url: URL, origin: string): Kept & { status: number } {
    if (pagesOf !== data()) {
      pages.clear()
      pagesOf = data()
    }
    // An address is kept only if everything in it is this site's own. What a visitor typed never is, and made-up addresses can't fill the memory.
    const ours = [...url.searchParams.keys()].every((k) => k === 'saved' || k === 'without' || k === 'job')
    const key = `${origin} ${now().toISOString().slice(0, 10)} ${url.pathname}${url.search}`
    const known = pages.get(key)
    if (known) return { ...known, status: 200 }
    const made = render(url, origin) ?? { status: 404, text: layout({ title: 'Not here. Blitzened', description: 'There is no such page.', path: url.pathname, kind: 'paper', assets: assets(), origin, body: new Html('<article class="one"><h1>No paper says where that is.</h1><p><a href="/">Back to the house</a></p></article>') }) }
    const kept = pack(made.text)
    if (made.status === 200 && ours) {
      if (pages.size >= MOST_PAGES) pages.delete(pages.keys().next().value!)
      pages.set(key, kept)
    }
    return { ...kept, status: made.status }
  }

  const savedOutcome = (): PageOutcome => {
    const all = data().pages
    const p = all[Math.floor(Math.random() * all.length)]!
    return outcomeOf(p, p.paper, savedLabel(p))
  }

  async function runOver(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await read(req, MOST_JSON)
    const page = body === null ? 'big' : pageOf(safely(() => JSON.parse(body.toString('utf8'))))
    if (typeof page === 'string') return sendJson(res, 422, { problem: page })
    // Only what was kept of it: a file's own name can say who somebody is, and goes no further than here.
    if (handOn && await passedOn('/api/run-me-over', 'application/json', Buffer.from(JSON.stringify(page)), req, res)) return
    res.writeHead(200, { ...HEADERS, 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    const line = (value: object) => void (res.writableEnded || res.destroyed || res.write(`${JSON.stringify(value)}\n`))
    line({ type: 'started' })
    const heart = setInterval(() => line({ type: 'waiting' }), HEARTBEAT_MS)
    let unwiped = false
    const tell = (progress: Progress) => {
      if (progress.step === 'unwiped') {
        unwiped = true
        log("the reset after a visitor's run could not be confirmed")
      }
      line({ type: 'progress', progress })
    }
    try {
      const answer = await deps.runOver(page, whoIs(req, salt, frontKey), tell).catch((e: Error) => {
        log(`a visitor's run failed: ${e.name}`)
        return { ok: false as const, why: 'failed' as const }
      })
      if (answer.ok) {
        const { result, handedOver, reset } = answer.run
        line({ type: 'outcome', outcome: outcomeOf({ runId: handedOver, result, handedOver, ...(reset ? { reset } : {}) }, page) })
      } else line({ type: 'instead', why: unwiped ? `${REFUSALS[answer.why]} ${UNWIPED}` : REFUSALS[answer.why], outcome: savedOutcome() })
    } finally {
      clearInterval(heart)
      res.end()
    }
  }

  async function voice(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const audio = req.headers['content-type'] === RECORDING_TYPE ? await read(req, MOST_AUDIO) : null
    if (!audio || !isRecording(audio)) return sendJson(res, 200, { ok: false, why: 'failed' })
    if (handOn && await passedOn('/api/voice', RECORDING_TYPE, audio, req, res)) return
    if (!deps.listen) return sendJson(res, 200, { ok: false, why: 'failed' })
    sendJson(res, 200, await deps.listen(audio, whoIs(req, salt, frontKey)).catch(() => ({ ok: false, why: 'failed' })))
  }

  /** Hands a request on, and sends the answer back as it comes in. False when nothing came, so that a saved run can be shown instead. */
  async function passedOn(path: string, type: string, body: Buffer, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const answer = await handOn!(path, { 'content-type': type, 'x-blitzened-visitor': whoIs(req, salt) }, body).catch(() => null)
    if (!answer?.body || (answer.status !== 200 && answer.status !== 422)) {
      log(`the machines did not answer: ${answer?.status ?? 'no line'}`)
      return false
    }
    res.writeHead(answer.status, { ...HEADERS, 'content-type': answer.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    try {
      for await (const chunk of answer.body) if (!res.destroyed) res.write(chunk)
    } catch {
      // The page notices that the last line is missing, and plays a saved run.
      log('the line to the machines was cut')
    }
    res.end()
    return true
  }

  return createServer(async (req, res) => {
    try {
      // An address that begins with two slashes would be read as the name of another host.
      const url = new URL((req.url ?? '/').replace(/^\/{2,}/, '/.//'), 'http://here')
      // Fly's proxy sets Host. It hands on x-forwarded-host as the visitor sent it, so that one is not believed.
      const host = req.headers.host ?? 'localhost'
      const origin = site ?? `${/^(?:localhost|127\.)/.test(host) ? 'http' : 'https'}://${/^[\w.:-]+$/.test(host) ? host : 'localhost'}`
      if (req.method === 'POST') {
        // Only this site's own pages may start paid work.
        if (fromElsewhere(req)) return sendJson(res, 403, { problem: 'elsewhere' })
        if (url.pathname === '/api/run-me-over') return await runOver(req, res)
        if (url.pathname === '/api/voice') return await voice(req, res)
        return sendJson(res, 404, {})
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, { allow: 'GET, HEAD, POST' }).end()
      if (url.pathname === '/health') return sendJson(res, 200, { ok: true, build: BUILD })
      // The nights without their list of calls, for the server in front.
      if (url.pathname === '/api/nights') return sendJson(res, 200, data().nights.slice(0, 30).map(({ calls: _, ...night }) => night))
      if (url.pathname === '/api/without') return sendJson(res, 200, withoutPapers(data(), url.searchParams.getAll('without')))
      if (url.pathname === '/api/saved') {
        const p = data().pages.find((x) => x.runId === url.searchParams.get('run'))
        return sendJson(res, p ? 200 : 404, p ? { ...outcomeOf(p, p.paper, savedLabel(p)), paper: p.paper } : {})
      }
      const file = fileAt(url.pathname === '/icon.svg' ? '/pictures/icon.svg' : url.pathname)
      if (file) return send(req, res, file, fileCaching(url))
      // The page's first name. Links to it still work.
      if (url.pathname === '/the-test-of-the-test') return void res.writeHead(301, { ...HEADERS, location: '/can-you-trust-it', 'cache-control': 'no-cache' }).end()
      const page = pageAt(url, origin)
      send(req, res, page, { 'cache-control': 'no-cache' }, page.status)
    } catch (e) {
      log(`a request failed: ${(e as Error).name} ${(e as Error).message.slice(0, 120)}`)
      if (!res.headersSent) sendJson(res, 500, {})
      else res.end()
    }
  })
}

function safely<T>(work: () => T): T | undefined {
  try {
    return work()
  } catch {
    return undefined
  }
}

export const filesIn = (folder: string): string[] => safely(() => readdirSync(folder)) ?? []
