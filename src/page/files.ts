/** Files and pages as they are sent: packed once, kept in memory, and never sent again to somebody who has them. */
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import type { Assets } from './layout'

const TYPES: Record<string, string> = { '.avif': 'image/avif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json' }
const SMALLER = new Set(['.css', '.js', '.svg', '.json'])

export interface Kept { body: Buffer; br?: Buffer; gzip?: Buffer; type: string; tag: string }

export const hash = (what: string | Buffer) => createHash('sha256').update(what).digest('base64url').slice(0, 16)
const INLINE = "document.documentElement.classList.add('js')"
export const HEADERS = {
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

/** A page made just now. */
export function pack(text: string): Kept {
  const body = Buffer.from(text)
  return { body, br: br(body, 5), gzip: gzipSync(body), type: 'text/html; charset=utf-8', tag: `"${hash(body)}"` }
}

export const sendJson = (res: ServerResponse, status: number, value: unknown) => void res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value))

/** An address with a version in it never changes what it holds. */
export const fileCaching = (url: URL): Record<string, string> => ({ 'cache-control': url.searchParams.has('v') || url.pathname.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'public, max-age=600' })

export interface Files {
  fileAt: (path: string) => Kept | null
  assets: () => Assets
  send: (req: IncomingMessage, res: ServerResponse, kept: Kept, headers: Record<string, string>, status?: number) => void
}

export function filesFrom(folders: Record<string, string>): Files {
  const files = new Map<string, Kept>()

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
  return { fileAt, assets, send }
}
