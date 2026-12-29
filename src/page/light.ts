/** The sum that puts the house together from one photograph for each light. Used by the page's script and by the pictures made ahead. */
export interface Box { x: number; y: number; w: number; h: number }
export interface Places {
  lights: Record<string, Box>
  lamps: Record<string, [number, number]>
  cords: Record<string, [number, number][]>
  hooks: [number, number][]
  /** Changes with the pictures, so that nobody is shown old ones from their own memory. */
  made?: string
  camera: { at: [number, number, number]; turn: [number, number, number]; angle: number }
}

/** The pictures are saved squeezed, so that bright bulbs fit in 8 bits. This brings back the light itself. */
export const LIGHT = Float32Array.from({ length: 256 }, (_, i) => {
  const v = (i / 255) ** 2.2
  return v / Math.max(0.004, 1 - v)
})

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c) }
/** One lamp's picture is cut to where its light reaches. The last of it fades, so that the cut doesn't show on the wall. */
const FADE = 0.09
const fade = (u: number) => smooth(u / FADE) * smooth((1 - u) / FADE)

export function addLight(sum: Float32Array, wide: number, high: number, data: ArrayLike<number>, w: number, h: number, channels: 3 | 4, at: Box, level: number): void {
  const [left, top] = [Math.round(at.x * wide), Math.round(at.y * high)]
  const across = Float32Array.from({ length: w }, (_, i) => (at.w === 1 ? 1 : fade((i + 0.5) / w)))
  for (let j = 0; j < h && top + j < high; j++) {
    let from = j * w * channels
    let to = ((top + j) * wide + left) * 3
    const down = level * (at.w === 1 ? 1 : fade((j + 0.5) / h))
    for (let i = 0; i < w && left + i < wide; i++, from += channels, to += 3) {
      const share = down * across[i]!
      sum[to]! += share * LIGHT[data[from]!]!
      sum[to + 1]! += share * LIGHT[data[from + 1]!]!
      sum[to + 2]! += share * LIGHT[data[from + 2]!]!
    }
  }
}

/** Light in the air around the house dies away before the picture ends, so that no line shows on the sky. */
export function edge(u: number, v: number): number {
  const soft = (d: number) => smooth(d / 0.08)
  return soft(u) * soft(1 - u) * soft(v) * soft(1 - v)
}

const STEPS = 4096
/** From light to what a screen is given, with bright parts rolled off instead of clipped. Looked up, because there are millions of these. */
const SCREEN = Float32Array.from({ length: STEPS + 1 }, (_, i) => {
  const x = (i / STEPS) ** 2 * 60
  const v = Math.min(1, (x * (1 + x / 9)) / (1 + x))
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
})
const screen = (light: number) => SCREEN[Math.min(STEPS, Math.round(Math.sqrt(light / 60) * STEPS))]!

/** The finished pixels with see-through surroundings. `matte` says how much of each pixel the house covers, 0 to 255, one number every `stride`. What glows beside the house is light on the sky. */
export function develop(sum: Float32Array, wide: number, high: number, matte: ArrayLike<number>, stride: number, out: Uint8ClampedArray): void {
  for (let y = 0, at = 0; y < high; y++) {
    for (let x = 0; x < wide; x++, at++) {
      const covered = matte[at * stride]! / 255
      const shown = covered + (1 - covered) * edge(x / wide, y / high)
      const [r, g, b] = [screen(sum[at * 3]! * shown), screen(sum[at * 3 + 1]! * shown), screen(sum[at * 3 + 2]! * shown)]
      const solid = Math.max(covered, r / 255, g / 255, b / 255)
      const undo = solid > 0 ? 1 / solid : 0
      out[at * 4] = r * undo
      out[at * 4 + 1] = g * undo
      out[at * 4 + 2] = b * undo
      out[at * 4 + 3] = solid * 255
    }
  }
}

/** The strings of coloured lights on the roof and the trees. They come in two halves, so that they can take turns. */
export const FAIRY = ['fairy-a', 'fairy-b'] as const
export const FAIRY_LEVEL = 0.8
/** How much of them is left on a day the house can't cope with. */
export const FAIRY_LOW = 0.04
