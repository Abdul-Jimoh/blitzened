/** The sum that puts the house together from one photograph for each light. Used by the page's script and by the pictures made ahead. */
export interface Box { x: number; y: number; w: number; h: number }
export interface Places {
  lights: Record<string, Box>
  lamps: Record<string, [number, number]>
  cords: Record<string, [number, number][]>
  hooks: [number, number][]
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

/** How much of the picture shows this near an edge, so that the wall runs into the page without a line. */
export function edge(u: number, v: number): number {
  const soft = (d: number, over: number) => smooth(d / over)
  return soft(u, 0.16) * soft(1 - u, 0.14) * soft(v, 0.05) * soft(1 - v, 0.2)
}

const STEPS = 4096
/** From light to what a screen is given, with bright parts rolled off instead of clipped. Looked up, because there are millions of these. */
const SCREEN = Float32Array.from({ length: STEPS + 1 }, (_, i) => {
  const x = (i / STEPS) ** 2 * 60
  const v = Math.min(1, (x * (1 + x / 9)) / (1 + x))
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
})
const screen = (light: number) => SCREEN[Math.min(STEPS, Math.round(Math.sqrt(light / 60) * STEPS))]!
const toLight = (byte: number) => { const v = byte / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }

/** The finished pixels, on a wall that is never darker than the page around it. */
export function develop(sum: Float32Array, wide: number, high: number, out: Uint8ClampedArray, channels: 3 | 4, page: readonly [number, number, number]): void {
  const base = page.map(toLight)
  for (let y = 0, from = 0, to = 0; y < high; y++) {
    for (let x = 0; x < wide; x++, from += 3, to += channels) {
      const shown = edge(x / wide, y / high)
      out[to] = screen(sum[from]! * shown + base[0]!)
      out[to + 1] = screen(sum[from + 1]! * shown + base[1]!)
      out[to + 2] = screen(sum[from + 2]! * shown + base[2]!)
      if (channels === 4) out[to + 3] = 255
    }
  }
}
