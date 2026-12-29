/** Where cords, papers and clips hang. Centimetres on the picture, which is 110 wide and 130 tall. Both kinds of picture use this. */
import type { Paper } from '../core/types'
import type { Framing, Hang, Scene } from '../story/scene'
import type { Lamp } from '../story/story'
import { esc } from './html'
import type { Places } from './light'

export const WIDE = 110
export const TALL = 130
export const PAPER = { w: 10.6, h: 14 }
export type Point = [number, number]

/** The order in which the cords leave the shelf, left to right. Neighbours hang at two lengths, so that papers don't cover each other. */
export const ORDER: Lamp[] = ['regular-bills', 'owner-phone', 'way-in', 'game', 'heating', 'pet', 'water', 'boiler', 'power', 'internet']
export const DROP = { short: 5, long: 22, clip: 17, loose: 12 }
export const KEY: Point = [53.7, 108]

export const dropOf = (hang: Pick<Hang, 'lamp' | 'end'>): number => {
  if (hang.end === 'clip') return DROP.clip + (ORDER.indexOf(hang.lamp) % 2) * 9
  if (hang.end === 'loose') return DROP.loose + (ORDER.indexOf(hang.lamp) * 7) % 5
  return ORDER.indexOf(hang.lamp) % 2 === 0 ? DROP.short : DROP.long
}
export const along = (places: Pick<Places, 'cords'>, lamp: Lamp): Point[] => places.cords[lamp]!.map(([x, y]) => [x * WIDE, y * TALL])

export interface Placed { left: number; top: number; scale: number }

/** Puts the whole house in the middle of the space there is. Pixels per centimetre, and where the picture's corner goes. A narrow screen may lose the ends of the shelf, never a room, a cord or a paper. */
export function place(framing: Framing, area: { left: number; top: number; width: number; height: number }): Placed {
  const box = framing === 'opening' ? { x: 55, w: 67, top: 1, bottom: 118.5 } : { x: 54.2, w: 75, top: 1, bottom: 127.5 }
  const scale = Math.min(area.height / (box.bottom - box.top), area.width / box.w)
  return { scale, left: area.left + area.width / 2 - box.x * scale, top: area.top + area.height / 2 - ((box.top + box.bottom) / 2) * scale }
}

const n = (v: number) => String(Math.round(v * 100) / 100)
const line = (points: Point[]) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`

/** The first lines of a paper as they fit on a small sheet, with the quoted one picked out. */
export function sheetLines(paper: Paper | undefined, quote: string | undefined, wide = 27, most = 15): { text: string; marked: boolean }[] {
  if (!paper) return []
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim()
  const wanted = flat(quote ?? '')
  const all = paper.text.split('\n').map(flat).filter(Boolean).flatMap((l) => {
    const marked = wanted !== '' && (l.includes(wanted) || (l.length > 12 && wanted.includes(l)))
    const words = l.split(' ')
    const rows = ['']
    for (const w of words) {
      if (rows.at(-1)!.length + w.length + 1 > wide && rows.at(-1)) rows.push('')
      rows[rows.length - 1] += `${rows.at(-1) ? ' ' : ''}${w.slice(0, wide)}`
    }
    return rows.map((text) => ({ text, marked }))
  })
  const at = all.findIndex((l) => l.marked)
  const from = at < most - 3 ? 0 : at - 4
  return all.slice(from, from + most)
}

function paperAt([x, y]: Point, name: string, paper: Paper | undefined, quote: string | undefined): string {
  const left = x - PAPER.w / 2
  const rows = sheetLines(paper, quote)
  return `<g><rect x="${n(left)}" y="${n(y)}" width="${PAPER.w}" height="${PAPER.h}" fill="#fbfaf5"/><text class="cord-name" x="${n(left + 0.7)}" y="${n(y + 2)}">${esc(name.slice(0, 26))}</text>${rows.map((r, i) => `${r.marked ? `<rect x="${n(left + 0.5)}" y="${n(y + 2.6 + i * 0.72)}" width="${PAPER.w - 1}" height=".72" fill="#f3dc80"/>` : ''}<text class="cord-line" x="${n(left + 0.7)}" y="${n(y + 3.15 + i * 0.72)}">${esc(r.text)}</text>`).join('')}</g><path class="cord-clip" d="M${n(x - 1)} ${n(y - 1)}h2l.4 2h-2.8z"/>`
}

/** How much larger the clip is that the day is about. */
export const CLIP_GROWN = 2.2
const GLOW = '<radialGradient id="clip-light"><stop offset="0" stop-color="#ffbe5f" stop-opacity=".75"/><stop offset=".4" stop-color="#ffaa46" stop-opacity=".28"/><stop offset="1" stop-color="#ffa03c" stop-opacity="0"/></radialGradient>'
const wantedClip = ([x, y]: Point) => `${GLOW}<circle cx="${n(x)}" cy="${n(y + 1.5)}" r="9" fill="url(#clip-light)"/><g transform="translate(${n(x)} ${n(y)}) scale(${CLIP_GROWN})">${openClip([0, 1.2])}</g>`
const openClip = ([x, y]: Point) => `<path class="cord-clip open" d="M${n(x)} ${n(y - 1.2)}L${n(x - 1.7)} ${n(y + 1.8)}M${n(x)} ${n(y - 1.2)}L${n(x + 1.7)} ${n(y + 1.8)}"/><circle class="cord-clip" cx="${n(x)}" cy="${n(y - 1.2)}" r=".55"/>`

const KEY_DRAWING = `<circle cx="${KEY[0]}" cy="${KEY[1]}" r="1.7" class="cord-ring"/><path class="cord-key" d="M${KEY[0]} ${KEY[1] + 1.7}v7.2m0-3h1.9m-1.9 2.1h1.5"/><circle class="cord-key" cx="${KEY[0]}" cy="${KEY[1] + 3}" r="1.5"/>`

/** Cords, clips and papers as a drawing: straight is tight, curved is loose, an open clip is empty. */
export function drawing(scene: Scene, places: Pick<Places, 'cords'>, papers: Paper[]): string {
  const cords = scene.hangs.map((hang) => {
    if (hang.end === 'none') return ''
    const wall = along(places, hang.lamp)
    const ring = wall.at(-1)!
    if (hang.end === 'coil') return `<path class="cord coiled" d="M${n(ring[0])} ${n(ring[1])}c1.5 .7 1.3 2.6 0 2.6s-1.5-1.9-.2-2.4c1.8-.4 2 3.4 .3 3.4"/>`
    if (hang.end === 'key') return `<path class="cord" d="${line([...wall, KEY])}"/>`
    const end: Point = [ring[0], ring[1] + dropOf(hang)]
    if (hang.end === 'paper') return `<path class="cord" d="${line([...wall, end])}"/>${paperAt(end, hang.paper ?? '', papers.find((p) => p.name === hang.paper), hang.quote)}`
    const loose = `${line(wall.slice(0, 1))}C${n(wall[0]![0] - 1.6)} ${n((wall[0]![1] + wall[1]![1]) / 2)} ${n(wall[1]![0] + 1.4)} ${n(wall[1]![1] - 8)} ${n(wall[1]![0])} ${n(wall[1]![1])}${line(wall.slice(1)).replace('M', 'L')}`
    return `<path class="cord" d="${loose}q${hang.end === 'loose' ? 2.2 : 1.2} ${n(dropOf(hang) / 2)} 0 ${n(dropOf(hang))}"/>${hang.end !== 'clip' ? '' : hang.lamp === scene.about ? wantedClip([end[0], end[1] + 1]) : openClip([end[0], end[1] + 1])}`
  })
  return cords.join('') + (scene.key ? KEY_DRAWING : '')
}
