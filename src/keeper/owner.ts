/** The owner's own page: one question, one button. It is reached only with the link that `keeper owner-link` prints. */
import { isRecording, MOST_AUDIO, RECORDING_TYPE } from '../page/recording'
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { fileCaching, filesFrom, HEADERS, pack, sendJson } from '../page/files'
import { layout } from '../page/layout'
import { ownerPage, type OwnerView, questionAt } from '../page/owner-page'
import { fromElsewhere, read } from '../page/server'
import { BUILD } from '../platform/build'
import { answers, type How, refusal, tidyAnswer } from '../story/question'
import type { Refusal } from './ledger'
import type { NightEnd } from './night'
import type { HomeState } from './state'

export interface OwnerDeps {
  state: HomeState
  /** The secret in the owner's link. */
  key: string
  folders: Record<string, string>
  /** Files the answer in Box and gives the name it got. */
  file: (ask: string, said: string, how: How) => Promise<string>
  run: (say: (line: string) => void) => Promise<NightEnd>
  mayRun: () => boolean
  listen: (audio: Buffer) => Promise<{ ok: true; text: string } | { ok: false; why: Refusal | 'failed' }>
  log: (line: string) => void
  now?: () => Date
}

const digest = (text: string) => createHash('sha256').update(text).digest()
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))
const COOKIE = 'blitzened_owner'
const WHY_NOT: Record<Exclude<NightEnd, { ran: object }>['why'], string> = {
  day: "Today's money for drills is used up. The next one runs tonight.",
  total: 'The money for drills is used up. Your papers and your last drill are still here.',
  tries: 'That was the last drill for today.',
  busy: 'The stand-in is busy with somebody else. Try again in a few minutes.',
  'done already': 'Tonight’s drill has already been run.',
  failed: 'The drill broke off, so nothing was counted. The last good one is shown.',
}

export function ownerServer({ state, key, folders, file, run, mayRun, listen, log, now = () => new Date() }: OwnerDeps): Server {
  const { fileAt, assets, send } = filesFrom(folders)
  let running: string[] | undefined
  let notRun: string | undefined

  const show = (req: IncomingMessage, res: ServerResponse, more: Partial<OwnerView> = {}, status = 200) => {
    const { title, body, head } = ownerPage({ nights: state.nights(), answers: state.answers(), canRun: !running && mayRun(), ...(running ? { running } : {}), ...(notRun ? { notRun } : {}), ...more })
    const text = layout({ title: `${title} Blitzened`, description: 'Your own home, and tonight’s one question.', path: '/', kind: 'home', body, ...(head ? { head } : {}), assets: assets(), origin: '', nav: [] })
    send(req, res, pack(text), { 'cache-control': 'no-store' }, status)
  }
  const back = (res: ServerResponse) => void res.writeHead(303, { ...HEADERS, location: '/' }).end()

  /** One at a time, so that the second press of a double click finds the answer already filed. */
  let filing = Promise.resolve()
  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const form = new URLSearchParams((await read(req, 10_000))?.toString('utf8') ?? '')
    const mine = filing.then(() => fileOne(form, req, res))
    filing = mine.catch(() => {})
    return mine
  }

  async function fileOne(form: URLSearchParams, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const typed = (form.get('answer') ?? '').trim().slice(0, 600)
    const how: How = form.get('how') === 'aloud' ? 'aloud' : 'typed'
    const nights = state.nights()
    const { question, at, answered } = questionAt({ nights, answers: state.answers(), at: Number(form.get('q')) || 0 })
    // Pressed twice, or a page left open since before the last drill: the page as it is now says what happened.
    if (!question || answered || nights[0]!.runId !== form.get('run')) return back(res)
    const said = tidyAnswer(question, typed)
    const retry = (wrong: string) => show(req, res, { at, given: said, how, wrong }, 422)
    if (!answers(question, said)) return retry(refusal(question, said))
    try {
      const name = await file(question.ask, said, how)
      state.addAnswer({ ask: question.ask, said, how, file: name, at: now().toISOString(), runId: nights[0]!.runId })
    } catch (e) {
      log(`an answer could not be filed: ${(e as Error).message.slice(0, 120)}`)
      return retry('Box did not take it, so it is not filed yet. Your words are still here: try again in a minute.')
    }
    back(res)
  }

  function start(res: ServerResponse): void {
    if (!running && mayRun()) {
      running = []
      notRun = undefined
      void run((line) => running?.push(line)).catch((): NightEnd => ({ ran: null, why: 'failed' })).then((end) => {
        if (!end.ran) notRun = WHY_NOT[end.why]
        running = undefined
      })
    }
    back(res)
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://here')
      if (url.pathname === '/health') return sendJson(res, 200, { ok: true, build: BUILD })
      const given = url.searchParams.get('key')
      if (given !== null && same(given, key)) {
        // The link's secret moves into a cookie at once, so that it isn't left in the address bar.
        return void res.writeHead(303, { ...HEADERS, location: '/', 'set-cookie': `${COOKIE}=${key}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000` }).end()
      }
      // Another site beside this one can leave a cookie of the same name, so each is looked at.
      const cookies = [...String(req.headers.cookie ?? '').matchAll(new RegExp(`(?<=^|; )${COOKIE}=([\\w-]+)`, 'g'))]
      if (!cookies.some(([, value]) => same(value!, key))) return void res.writeHead(403, { ...HEADERS, 'content-type': 'text/plain; charset=utf-8' }).end('This is somebody’s own home. It opens only with their link.')
      if (req.method === 'POST') {
        if (fromElsewhere(req)) return sendJson(res, 403, {})
        if (url.pathname === '/answer') return await answer(req, res)
        if (url.pathname === '/again') return start(res)
        if (url.pathname === '/api/voice') {
          const audio = req.headers['content-type'] === RECORDING_TYPE ? await read(req, MOST_AUDIO) : null
          return sendJson(res, 200, audio && isRecording(audio) ? await listen(audio) : { ok: false, why: 'failed' })
        }
        return sendJson(res, 404, {})
      }
      const asset = fileAt(url.pathname === '/icon.svg' ? '/pictures/icon.svg' : url.pathname)
      if (asset) return send(req, res, asset, fileCaching(url))
      if (url.pathname !== '/') return back(res)
      show(req, res, { at: Number(url.searchParams.get('q')) || 0 })
    } catch (e) {
      log(`the owner's page failed: ${(e as Error).name} ${(e as Error).message.slice(0, 120)}`)
      if (!res.headersSent) sendJson(res, 500, {})
      else res.end()
    }
  })
}
