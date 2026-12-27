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

/** The house with every light at full, added up the way the page does it, as the 0 to 255 a screen is given. */
async function allLit(size: 'small' | 'large'): Promise<{ wide: number; high: number; at: (x: number, y: number) => number[] }> {
  const wide = places.sizes[size]
  const high = Math.round((wide * places.picture.pixels[1]) / places.picture.pixels[0])
  const sum = new Float32Array(wide * high * 3)
  for (const light of lights.filter((l) => l !== 'day')) {
    const { data, info } = await sharp(join(folder, `${light}-${size}.webp`)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const { x, y } = places.lights[light]!
    const [left, top] = [Math.round(x * wide), Math.round(y * high)]
    for (let j = 0; j < info.height && top + j < high; j++) {
      for (let i = 0; i < info.width && left + i < wide; i++) {
        for (let c = 0; c < 3; c++) {
          const squeezed = (data[(j * info.width + i) * 3 + c]! / 255) ** places.picture.curve
          sum[((top + j) * wide + left + i) * 3 + c]! += squeezed / Math.max(0.004, 1 - squeezed)
        }
      }
    }
  }
  // Bright parts roll off instead of clipping.
  const rolled = (v: number) => Math.min(1, (v * (1 + v / 9)) / (1 + v))
  const screen = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  return { wide, high, at: (x, y) => [0, 1, 2].map((c) => screen(rolled(sum[(y * wide + x) * 3 + c]!))) }
}

describe('the pictures of the house', () => {
  it('has the moon, the day and every lamp, at both sizes and in both formats', () => {
    expect(lights.sort()).toEqual(['moon', 'day', ...Object.keys(places.lamps)].sort())
    for (const l of lights) for (const size of ['small', 'large']) for (const kind of ['avif', 'webp']) expect(existsSync(join(folder, `${l}-${size}.${kind}`)), `${l}-${size}.${kind}`).toBe(true)
  })
  it('leaves room in the budget: every light together under 600 KB on a phone and 1.2 MB on a large screen', () => {
    expect(weight('small', 'avif')).toBeLessThan(600)
    expect(weight('large', 'avif')).toBeLessThan(1200)
  })
  it('keeps the wall behind the words darker than #4a5046 with every lamp on, so that chalk can be read on it', async () => {
    const { wide, high, at } = await allLit('small')
    const limit = [0x4a, 0x50, 0x46]
    // The words sit beside the picture, on the wall at its two sides.
    for (let y = 0; y < high; y += 6) {
      for (const x of [2, Math.round(wide * 0.03), Math.round(wide * 0.97), wide - 3]) {
        at(x, y).forEach((v, c) => expect(v, `at ${x},${y}`).toBeLessThanOrEqual(limit[c]!))
      }
    }
  })
})
