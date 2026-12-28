/** Makes a finished picture of the house from the light pictures, the same sum that the page's script does. Needs sharp, so it runs on the builder's computer. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { addLight, develop, type Places } from './light'

const NIGHT = [0x10, 0x17, 0x14] as const

export async function finished(folder: string, name: string, lamps: Record<string, number>): Promise<Record<string, Buffer>> {
  const places = JSON.parse(readFileSync(join(folder, 'places.json'), 'utf8')) as Places & { picture: { pixels: [number, number] }; sizes: Record<string, number> }
  const out: Record<string, Buffer> = {}
  for (const [size, wide] of Object.entries(places.sizes)) {
    const high = Math.round((wide * places.picture.pixels[1]) / places.picture.pixels[0])
    const sum = new Float32Array(wide * high * 3)
    for (const [light, level] of Object.entries({ moon: 1, ...lamps })) {
      if (level <= 0) continue
      const { data, info } = await sharp(join(folder, `${light}-${size}.webp`)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      addLight(sum, wide, high, data, info.width, info.height, 3, places.lights[light]!, level)
    }
    const pixels = new Uint8ClampedArray(wide * high * 3)
    develop(sum, wide, high, pixels, 3, NIGHT)
    const picture = () => sharp(Buffer.from(pixels.buffer), { raw: { width: wide, height: high, channels: 3 } })
    out[`${name}-${size}.avif`] = await picture().avif({ quality: 62, effort: 6 }).toBuffer()
    out[`${name}-${size}.webp`] = await picture().webp({ quality: 82, effort: 6 }).toBuffer()
    if (name === 'lit' && size === 'large') {
      out['share.jpg'] = await picture().extract({ left: 90, top: 60, width: 1220, height: 1180 }).resize({ width: 1200, height: 630, fit: 'contain', background: '#101714' }).jpeg({ quality: 84 }).toBuffer()
    }
  }
  return out
}
