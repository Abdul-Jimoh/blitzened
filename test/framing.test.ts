import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { along, dropOf, KEY, ORDER, PAPER, place, WIDE } from '../src/page/cords'
import type { Places } from '../src/page/light'
import type { End, Framing } from '../src/story/scene'

const places = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'site', 'house', 'places.json'), 'utf8')) as Places
/** The space left for the picture on a small phone, a phone, a phone held sideways, a tablet and three computers. */
const AREAS = [[320, 200], [390, 340], [390, 150], [400, 330], [768, 560], [742, 650], [835, 830], [1113, 1000], [300, 900]] as const
const walls = ORDER.flatMap((lamp) => along(places, lamp))
const ends = (end: End, half: number, below: number) => ORDER.flatMap((lamp) => {
  const [x, y] = along(places, lamp).at(-1)!
  const low = y + dropOf({ lamp, end }) + below
  return [[x - half, low], [x + half, low]] as [number, number][]
})

describe('the whole house stays in view', () => {
  const cases: [Framing, string, [number, number][]][] = [
    ['opening', 'with the key', [...walls, [KEY[0], KEY[1] + 9]]],
    ['papers', 'with every paper hanging', [...walls, ...ends('paper', PAPER.w / 2, PAPER.h)]],
    ['papers', 'with every clip empty', [...walls, ...ends('clip', 1.7, 2.8)]],
  ]
  it.each(cases)('%s, %s', (framing, _, points) => {
    for (const [width, height] of AREAS) {
      const { left, top, scale } = place(framing, { left: 10, top: 20, width, height })
      for (const [x, y] of points) {
        const at = `${width} by ${height}: ${x.toFixed(1)}, ${y.toFixed(1)}`
        expect(left + x * scale, at).toBeGreaterThanOrEqual(10)
        expect(left + x * scale, at).toBeLessThanOrEqual(10 + width)
        expect(top + y * scale, at).toBeGreaterThanOrEqual(20)
        expect(top + y * scale, at).toBeLessThanOrEqual(20 + height)
      }
    }
  })
  it('and stands in the middle', () => {
    for (const framing of ['opening', 'papers'] as const) for (const [width, height] of AREAS) {
      const { left, scale } = place(framing, { left: 0, top: 0, width, height })
      expect(Math.abs(left + (WIDE / 2) * scale - width / 2)).toBeLessThan(width * 0.02)
    }
  })
})
