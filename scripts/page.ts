/** The public page on your own computer, from the saved drills. It costs nothing and needs no account. Usage: npm run page */
import { join } from 'node:path'
import { savedData } from '../src/page/saved'
import { pageServer } from '../src/page/server'

const ROOT = join(import.meta.dirname, '..')
const port = Number(process.env.PORT ?? 4321)
const site = (name: string) => join(ROOT, 'site', name)
pageServer({
  data: savedData(join(ROOT, 'data', 'public')),
  folders: { assets: site('assets'), fonts: site('fonts'), pictures: site('pictures'), house: site('house'), sound: site('sound') },
  // New runs need the two Sprites, so here "Run me over" always plays a saved one, as it does online when the money is used up.
  runOver: async () => ({ ok: false, why: 'total' }),
  log: (line) => console.log(line),
}).listen(port, () => console.log(`http://localhost:${port}`))
