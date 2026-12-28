import type { Server } from 'node:http'
import { join } from 'node:path'
import { savedData } from '../page/saved'
import { SITE } from '../platform/site'
import { pageServer, type RunAnswer } from '../page/server'
import type { LogCall } from './calls'
import { writeDown } from './deepgram'
import type { Ledger } from './ledger'
import { paid, Refused } from './paid'
import type { StandinDoor } from './standin'
import { runOnePage } from './visitor'

export interface ServeOptions {
  /** Where the page's own files are: `site` and `public`. */
  app: string
  /** Where each night's drill is kept. */
  nights: string
  ledger: Ledger
  standin: StandinDoor
  /** Where to reach Deepgram, asked for only when somebody speaks. */
  deepgram: () => Promise<string>
  salt: string
  /** Shared with the server in front. */
  frontKey?: string
  log: (line: string) => void
  calls?: LogCall
  /** Told of every request, so that a missed night can be noticed. */
  onVisit?: () => void
  now?: () => Date
}

const tomorrow = (now: Date): string => new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)

/** The public page with real runs behind it. Whatever goes wrong with a run, the visitor sees a saved one. */
export function serve({ app, nights, ledger, standin, deepgram, salt, frontKey, log, calls, onVisit = () => {}, now = () => new Date() }: ServeOptions): Server {
  const site = (name: string) => join(app, 'site', name)
  const refused = (e: unknown): { ok: false; why: 'failed' } | Extract<RunAnswer, { ok: false }> => {
    if (e instanceof Refused) return { ok: false, why: e.why }
    // Only the kind of failure is logged, because a message could repeat something from the visitor's page.
    log(`a visitor's run failed: ${(e as Error).name}`)
    return { ok: false, why: 'failed' }
  }
  const server = pageServer({
    data: savedData(join(app, 'public'), nights),
    folders: { assets: site('assets'), fonts: site('fonts'), pictures: site('pictures'), house: site('house'), sound: site('sound') },
    runOver: (page, who, onProgress) => paid(ledger, 'visitor', who, (limits) => runOnePage(standin, page, tomorrow(now()), limits, onProgress))
      .then((run): RunAnswer => ({ ok: true, run }), refused),
    listen: (audio, type, who) => paid(ledger, 'voice', who, async () => writeDown(await deepgram(), audio, type, calls))
      .then(({ text }) => (text ? { ok: true as const, text } : { ok: false as const, why: 'failed' as const }), refused),
    log,
    salt,
    ...(frontKey ? { frontKey } : {}),
    site: SITE,
    now,
  })
  server.on('request', () => onVisit())
  return server
}
