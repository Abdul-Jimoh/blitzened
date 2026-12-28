/** The public page. It holds no key and starts nothing that costs money by itself: paid work is handed in, and refused work shows a saved run. */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import type { Paper } from '../core/types'
import type { Refusal } from '../keeper/ledger'
import { pageOf, type Progress, type VisitorRun } from '../keeper/visitor'
import { storyOf } from '../story/story'
import type { PublicData } from './data'
import { home } from './home'
import { Html } from './html'
import { type Assets, layout } from './layout'
import { howPage, paperPage, testPage } from './other-pages'
import { reportPage } from './report'
import { outcomeOf, type PageOutcome, REFUSALS, runPage, savedLabel } from './run-page'
import { takeOutPage, withoutPapers } from './take-out-page'

export type RunAnswer = { ok: true; run: VisitorRun } | { ok: false; why: Refusal | 'failed' }

export interface PageDeps {
  data: () => PublicData
  /** Folders whose files are served as they are, by the first part of the address. */
  folders: Record<string, string>
  runOver: (page: Paper, who: string, onProgress: (p: Progress) => void) => Promise<RunAnswer>
  /** Writes down a recording. Missing when there is nothing to do it with. */
  listen?: (audio: Buffer, type: string, who: string) => Promise<{ ok: true; text: string } | { ok: false; why: Refusal | 'failed' }>
  log?: (line: string) => void
  /** Mixed into every visitor's address before it is hashed, so that no address is ever written down. */
  salt?: string
  now?: () => Date
}

const TYPES: Record<string, string> = { '.avif': 'image/avif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json' }
const SMALLER = new Set(['.css', '.js', '.svg', '.json'])
const MOST_JSON = 60_000
const MOST_AUDIO = 2_000_000
const HEARTBEAT_MS = 10_000

interface Kept { body: Buffer; br?: Buffer; gzip?: Buffer; type: string; tag: string }

const hash = (what: string | Buffer) => createHash('sha256').update(what).digest('base64url').slice(0, 16)
const INLINE = "document.documentElement.classList.add('js')"
const HEADERS = {
  'content-security-policy': `default-src 'none'; script-src 'self' 'sha256-${createHash('sha256').update(INLINE).digest('base64')}'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(self)',
}

const br = (body: Buffer, quality: number) => brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } })

function keep(file: string): Kept {
  const body = readFileSync(file)
  const ext = extname(file)
  return { body, type: TYPES[ext] ?? 'application/octet-stream', tag: `"${hash(body)}"`, ...(SMALLER.has(ext) ? { br: br(body, 9), gzip: gzipSync(body) } : {}) }
}

/** A visitor for the day's count: their address, hashed. A whole IPv6 network counts as one, because one person can have all of it. */
export function whoIs(req: Pick<IncomingMessage, 'headers' | 'socket'>, salt: string): string {
  const given = req.headers['fly-client-ip'] ?? req.headers['x-forwarded-for']
  const address = (Array.isArray(given) ? given[0] : given)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown'
  return hash(`${salt} ${address.includes(':') ? address.split(':').slice(0, 4).join(':') : address}`)
}

async function read(req: IncomingMessage, most: number): Promise<Buffer | null> {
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
  const { data, folders, log = () => {}, salt = hash(String(Math.random())), now = () => new Date() } = deps
  const files = new Map<string, Kept>()
  const pages = new Map<string, Kept>()
  let pagesOf: PublicData | undefined

  /** Read once and kept. A file that the nightly run replaces is read again. */
  const fileAt = (path: string): Kept | null => {
    const [, first = '', name = '', ...more] = path.split('/')
    const folder = Object.hasOwn(folders, first) ? folders[first] : undefined
    if (!folder || more.length > 0 || !/^[\w-]+(?:\.[\w-]+)+$/.test(name) || !(extname(name) in TYPES)) return null
    const file = join(folder, name)
    try {
      const key = `${file} ${statSync(file).mtimeMs}`
      let kept = files.get(key)
      if (!kept) files.set(key, kept = keep(file))
      return kept
    } catch {
      return null
    }
  }
  const versioned = (path: string) => `${path}?v=${fileAt(path)?.tag.slice(1, -1) ?? '0'}`
  const assets = (): Assets => ({ css: versioned('/assets/site.css'), js: versioned('/assets/site.js') })

  const send = (req: IncomingMessage, res: ServerResponse, kept: Kept, headers: Record<string, string>, status = 200) => {
    if (status === 200 && req.headers['if-none-match'] === kept.tag) return void res.writeHead(304, { etag: kept.tag, ...headers }).end()
    const accepts = String(req.headers['accept-encoding'] ?? '')
    const [body, encoding] = kept.br && /\bbr\b/.test(accepts) ? [kept.br, 'br'] : kept.gzip && /\bgzip\b/.test(accepts) ? [kept.gzip, 'gzip'] : [kept.body, '']
    res.writeHead(status, { ...HEADERS, 'content-type': kept.type, 'content-length': String(body.length), etag: kept.tag, ...(kept.br ? { vary: 'accept-encoding' } : {}), ...(encoding ? { 'content-encoding': encoding } : {}), ...headers })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  const sendJson = (res: ServerResponse, status: number, value: unknown) => void res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value))

  function render(url: URL, origin: string): { text: string; status: number } | null {
    const all = data()
    const today = now().toISOString().slice(0, 10)
    const path = url.pathname
    const page = (title: string, description: string, kind: 'home' | 'paper', body: Html, head?: Html) => ({ status: 200, text: layout({ title, description, path, kind, body, ...(head ? { head } : {}), assets: assets(), origin }) })
    if (path === '/') {
      const answer = url.searchParams.get('answer')?.slice(0, 300)
      const { body, head, story } = home(all, { today, answered: answer !== undefined, ...(answer ? { answer } : {}) })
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
      return page(`${title}. Blitzened`, 'Hand over one page of your own and see how long a stranger could run your home on it.', 'home', body)
    }
    if (path === '/the-test-of-the-test') {
      const { body, title } = testPage(all)
      return page(`${title}. Blitzened`, 'Facts were hidden in invented homes on purpose. How many does the drill find, and where was it wrong?', 'paper', body)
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
    // What a visitor typed is never kept, and an address made up of anything else can't fill the memory.
    const key = `${origin} ${now().toISOString().slice(0, 10)} ${url.pathname}${url.search}`
    const known = pages.get(key)
    if (known) return { ...known, status: 200 }
    const made = render(url, origin) ?? { status: 404, text: layout({ title: 'Not here. Blitzened', description: 'There is no such page.', path: url.pathname, kind: 'paper', assets: assets(), origin, body: new Html('<article class="one"><h1>No paper says where that is.</h1><p><a href="/">Back to the house</a></p></article>') }) }
    const body = Buffer.from(made.text)
    const kept: Kept = { body, br: br(body, 5), gzip: gzipSync(body), type: 'text/html; charset=utf-8', tag: `"${hash(body)}"` }
    if (made.status === 200 && !url.searchParams.has('answer') && pages.size < 300) pages.set(key, kept)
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
    res.writeHead(200, { ...HEADERS, 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    const line = (value: object) => void (res.writableEnded || res.destroyed || res.write(`${JSON.stringify(value)}\n`))
    line({ type: 'started' })
    const heart = setInterval(() => line({ type: 'waiting' }), HEARTBEAT_MS)
    try {
      const answer = await deps.runOver(page, whoIs(req, salt), (progress) => line({ type: 'progress', progress })).catch((e: Error) => {
        log(`a visitor's run failed: ${e.name}`)
        return { ok: false as const, why: 'failed' as const }
      })
      if (answer.ok) {
        const { result, handedOver, reset } = answer.run
        line({ type: 'outcome', outcome: outcomeOf({ runId: handedOver, result, handedOver, ...(reset ? { reset } : {}) }, page) })
      } else line({ type: 'instead', why: REFUSALS[answer.why], outcome: savedOutcome() })
    } finally {
      clearInterval(heart)
      res.end()
    }
  }

  async function voice(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const type = String(req.headers['content-type'] ?? '')
    const audio = /^audio\/[\w.+-]+/.test(type) ? await read(req, MOST_AUDIO) : null
    if (!deps.listen || !audio || audio.length < 500) return sendJson(res, 200, { ok: false, why: 'failed' })
    sendJson(res, 200, await deps.listen(audio, type, whoIs(req, salt)).catch(() => ({ ok: false, why: 'failed' })))
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://here')
      const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')
      const origin = `${/^(?:localhost|127\.)/.test(host) ? 'http' : 'https'}://${/^[\w.:-]+$/.test(host) ? host : 'localhost'}`
      if (req.method === 'POST') {
        // Only this site's own pages may start paid work.
        const from = req.headers['sec-fetch-site']
        if (from !== undefined && from !== 'same-origin') return sendJson(res, 403, { problem: 'elsewhere' })
        if (url.pathname === '/api/run-me-over') return await runOver(req, res)
        if (url.pathname === '/api/voice') return await voice(req, res)
        return sendJson(res, 404, {})
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, { allow: 'GET, HEAD, POST' }).end()
      if (url.pathname === '/health') return sendJson(res, 200, { ok: true })
      if (url.pathname === '/api/without') return sendJson(res, 200, withoutPapers(data(), url.searchParams.getAll('without')))
      if (url.pathname === '/api/saved') {
        const p = data().pages.find((x) => x.runId === url.searchParams.get('run'))
        return sendJson(res, p ? 200 : 404, p ? { ...outcomeOf(p, p.paper, savedLabel(p)), paper: p.paper } : {})
      }
      const file = fileAt(url.pathname === '/icon.svg' ? '/pictures/icon.svg' : url.pathname)
      if (file) return send(req, res, file, { 'cache-control': url.searchParams.has('v') || /^\/(?:fonts|house)\//.test(url.pathname) ? 'public, max-age=31536000, immutable' : 'public, max-age=600' })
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
