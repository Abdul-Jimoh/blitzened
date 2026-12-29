/** Makes a finished picture of the house from the light pictures, the same sum that the page's script does. Needs sharp, so it runs on the builder's computer. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { addLight, develop, FAIRY, FAIRY_LEVEL, type Places } from './light'

/** The picture that other sites show: the lit house in front of the night. */
async function share(house: Buffer, sky: string): Promise<Buffer> {
  const front = await sharp(house).resize({ height: 640 }).extract({ left: 0, top: 0, width: 541, height: 600 }).toBuffer()
  return sharp(sky).resize({ width: 1200, height: 630, fit: 'cover', position: 'bottom' }).composite([{ input: front, left: 600, top: 24 }]).jpeg({ quality: 86 }).toBuffer()
}

export async function finished(folder: string, name: string, lamps: Record<string, number>, { sky, fairy = 1, over }: { sky?: string | undefined; /** How much of the coloured lights is on. */ fairy?: number; /** Cords and papers, as a drawing 110 wide and 130 tall. */ over?: string } = {}): Promise<Record<string, Buffer>> {
  const places = JSON.parse(readFileSync(join(folder, 'places.json'), 'utf8')) as Places & { picture: { pixels: [number, number] }; sizes: Record<string, number> }
  const out: Record<string, Buffer> = {}
  for (const [size, wide] of Object.entries(places.sizes)) {
    const high = Math.round((wide * places.picture.pixels[1]) / places.picture.pixels[0])
    const sum = new Float32Array(wide * high * 3)
    for (const [light, level] of Object.entries({ moon: 1, ...Object.fromEntries(FAIRY.map((f) => [f, FAIRY_LEVEL * fairy])), ...lamps })) {
      if (level <= 0) continue
      const { data, info } = await sharp(join(folder, `${light}-${size}.webp`)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      addLight(sum, wide, high, data, info.width, info.height, 3, places.lights[light]!, level)
    }
    const pixels = new Uint8ClampedArray(wide * high * 4)
    const matte = await sharp(join(folder, `matte-${size}.webp`)).resize(wide, high, { fit: 'fill' }).removeAlpha().raw().toBuffer()
    develop(sum, wide, high, matte, 3, pixels)
    const bare = sharp(Buffer.from(pixels.buffer), { raw: { width: wide, height: high, channels: 4 } })
    const drawn = over && await bare.composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${high}" viewBox="0 0 110 130" preserveAspectRatio="none"><style>.cord{fill:none;stroke:#ea4a35;stroke-width:.45;stroke-linejoin:round;stroke-linecap:round}.cord-clip{fill:#d9aa49;stroke:#d9aa49;stroke-width:.3}.cord-clip.open{fill:none;stroke-width:.7}.cord-name{font:600 .82px sans-serif;fill:#14213f}.cord-line{font:.58px monospace;fill:#2b3655}</style>${over}</svg>`) }]).png().toBuffer()
    const picture = () => (drawn ? sharp(drawn) : bare.clone())
    out[`${name}-${size}.avif`] = await picture().avif({ quality: 62, effort: 6 }).toBuffer()
    out[`${name}-${size}.webp`] = await picture().webp({ quality: 82, effort: 6 }).toBuffer()
    if (sky && size === 'large') out['share.jpg'] = await share(await picture().png().toBuffer(), sky)
  }
  return out
}
