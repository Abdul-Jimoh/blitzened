/** The small server that is always awake: every page and every saved run comes from here, and only real runs are handed on to the Sprites. */
import { join } from 'node:path'
import { savedData } from '../page/saved'
import { pageServer } from '../page/server'
import { KEEPER, SITE } from '../platform/site'
import { due, nightsFrom } from './nights'

const APP = process.env.APP ?? '/app'
const port = Number(process.env.PORT ?? 8080)
const key = process.env.FRONT_KEY ?? ''
const site = (name: string) => join(APP, 'site', name)
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`)

const { data, refresh } = nightsFrom(savedData(join(APP, 'data', 'public')), () => fetch(`${KEEPER}/api/nights`, { signal: AbortSignal.timeout(60_000) }), log)
pageServer({
  data,
  folders: { assets: site('assets'), fonts: site('fonts'), pictures: site('pictures'), house: site('house'), sound: site('sound') },
  runOver: async () => ({ ok: false, why: 'failed' }),
  // A real run takes about a minute. The keeper writes a line every ten seconds, so a long silence means that it is gone.
  handOn: (path, headers, body) => fetch(KEEPER + path, { method: 'POST', headers: { ...headers, 'x-blitzened-key': key }, body: new Uint8Array(body), signal: AbortSignal.timeout(300_000) }),
  salt: key,
  site: process.env.SITE ?? SITE,
  log,
}).listen({ port, backlog: 4096 }, () => log(`the front is on port ${port}`))

void refresh()
setInterval(() => { if (due(data().nights[0]!.runId, new Date())) void refresh() }, 30 * 60_000)
