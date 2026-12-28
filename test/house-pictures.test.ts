import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

const folder = join(import.meta.dirname, '..', 'site', 'house')
interface Box { x: number; y: number; w: number; h: number }
const places = JSON.parse(readFileSync(join(folder, 'places.json'), 'utf8')) as {
  picture: { pixels: [number, number]; curve: number }
  lights: Record<string, Box>
  lamps: Record<string, object>
  sizes: Record<'small' | 'large', number>
}
const lights = Object.keys(places.lights)
const weight = (size: string, kind: string) => lights.reduce((n, l) => n + statSync(join(folder, `${l}-${size}.${kind}`)).size, 0) / 1024

/** How far apart two colours are, the way the accessibility rules (WCAG 2.2) count it. */
const light = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i]!, 0)
const contrast = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05) }
describe('the pictures of the house', () => {
  it('has the moon, the day, the two strings of coloured lights, every lamp and the edge of the house, at both sizes and in both formats', () => {
    expect(lights.sort()).toEqual(['moon', 'day', 'fairy-a', 'fairy-b', ...Object.keys(places.lamps)].sort())
    for (const l of [...lights, 'matte']) for (const size of ['small', 'large']) for (const kind of ['avif', 'webp']) expect(existsSync(join(folder, `${l}-${size}.${kind}`)), `${l}-${size}.${kind}`).toBe(true)
  })
  it('leaves room in the budget: every light together under 600 KB on a phone and 1.2 MB on a large screen', () => {
    expect(weight('small', 'avif')).toBeLessThan(600)
    expect(weight('large', 'avif')).toBeLessThan(1200)
  })
  it('is see-through at its corners, where the night sky shows, and solid in the middle', async () => {
    const { data, info } = await sharp(join(folder, 'matte-small.webp')).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => data[(Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 3]!
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) expect(at(x, y)).toBeLessThan(8)
    expect(at(0.5, 0.45)).toBeGreaterThan(247)
  })
  it.each([
    // Where the words stand on the sky: beside the house on a wide window, and above it on a phone.
    ['sky-wide', 640, [0, 0.45], [0, 0.78]],
    ['sky-tall', 240, [0, 1], [0, 0.34]],
  ] as const)('keeps %s dark enough behind the words for chalk and frost to be read', async (name, width, [left, right], [top, low]) => {
    const { data, info } = await sharp(join(folder, '..', 'pictures', `${name}.webp`)).removeAlpha().resize({ width, kernel: 'cubic' }).raw().toBuffer({ resolveWithObject: true })
    // Patches of about two pixels on a screen, the stroke of a letter. A star may be brighter, but no more than one patch in a thousand.
    let [all, short] = [0, 0]
    for (let y = Math.floor(top * info.height); y < low * info.height; y++) {
      for (let x = Math.floor(left * info.width); x < right * info.width; x++) {
        const pixel = [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)]
        for (const words of [[0xff, 0xf7, 0xe8], [0xc6, 0xd3, 0xf0]]) { all++; if (contrast(words, pixel) < 4.5) short++ }
      }
    }
    expect(all).toBeGreaterThan(10_000)
    expect(short / all).toBeLessThan(0.001)
  })
})
