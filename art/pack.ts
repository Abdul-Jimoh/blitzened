/** Makes the page's pictures, in AVIF and WebP at two sizes, from art/cache/cropped. Usage: npm run pictures */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

export const SIZES = { small: 900, large: 1400 }
const [from = 'art/cache/cropped', to = 'site/house'] = process.argv.slice(2)
const places = JSON.parse(readFileSync(join(from, 'places.json'), 'utf8')) as { picture: { pixels: [number, number] }; lights: Record<string, object> }
mkdirSync(to, { recursive: true })
const bytes: Record<string, Record<string, number>> = {}
for (const [size, wide] of Object.entries(SIZES)) {
  for (const light of Object.keys(places.lights)) {
    const file = join(from, `${light}.png`)
    const { width = 0 } = await sharp(file).metadata()
    const shrunk = await sharp(file).resize({ width: Math.max(1, Math.round((width * wide) / places.picture.pixels[0])) }).png().toBuffer()
    // High, because these are added together: weak compression would show as bands in the soft shades and blur the plaster.
    const avif = await sharp(shrunk).avif({ quality: 82, effort: 6, chromaSubsampling: '4:4:4' }).toBuffer()
    const webp = await sharp(shrunk).webp({ quality: 92, effort: 6 }).toBuffer()
    writeFileSync(join(to, `${light}-${size}.avif`), avif)
    writeFileSync(join(to, `${light}-${size}.webp`), webp)
    bytes[light] = { ...bytes[light], [`${size} avif`]: avif.length, [`${size} webp`]: webp.length }
  }
}
writeFileSync(join(to, 'places.json'), `${JSON.stringify({ ...places, sizes: SIZES })}\n`)
console.table(bytes)
for (const kind of Object.keys(bytes.moon!)) console.log(kind, Math.round(Object.values(bytes).reduce((n, b) => n + b[kind]!, 0) / 1024), 'KB')
