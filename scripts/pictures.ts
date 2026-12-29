/** Adds the light pictures up into finished ones, for anybody without a moving picture. Usage: npm run finished */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { finished } from '../src/page/finished'
import type { PublicData } from '../src/page/data'
import { drawing } from '../src/page/cords'
import { FAIRY_LOW, type Places } from '../src/page/light'
import { stepsOf } from '../src/story/scene'
import { storyOf } from '../src/story/story'

const ROOT = join(import.meta.dirname, '..')
const to = join(ROOT, 'site', 'pictures')
const read = <T>(name: string) => JSON.parse(readFileSync(join(ROOT, 'data', 'public', `${name}.json`), 'utf8')) as T
mkdirSync(to, { recursive: true })
const story = storyOf(read<PublicData['nights']>('nights')[0]!, read<PublicData['papers']>('papers'))
const steps = stepsOf(story)
const levels = (id: string) => Object.fromEntries(steps.find((s) => s.id === id)!.scene.hangs.map((h) => [h.lamp, h.level]))
// The report's picture is the house as it stopped, with its papers and the empty clip.
const over = drawing(steps.find((s) => s.id === 'stop')?.scene ?? steps.at(-1)!.scene, JSON.parse(readFileSync(join(ROOT, 'site', 'house', 'places.json'), 'utf8')) as Places, read<PublicData['papers']>('papers'))
for (const [name, lamps] of Object.entries({ lit: levels('start'), dark: {}, night: levels(story.daysCoped < story.days ? 'stop' : `day-${story.days}`) })) {
  for (const [file, bytes] of Object.entries(await finished(join(ROOT, 'site', 'house'), name, lamps, { ...(name === 'lit' ? { sky: join(to, 'sky-wide.webp') } : {}), ...(name === 'night' ? { fairy: FAIRY_LOW, over } : {}) }))) {
    writeFileSync(join(to, file), bytes)
    console.log(file, `${Math.round(bytes.length / 1024)} KB`)
  }
}
