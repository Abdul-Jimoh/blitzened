/** The house without movement: finished pictures, with the lamps added up when they change and the cords drawn over them. */
import type { Paper } from '../../core/types'
import { isStuck, type Scene } from '../../story/scene'
import { drawing, place, TALL, WIDE } from '../cords'
import { addLight, develop, FAIRY, FAIRY_LEVEL, FAIRY_LOW, type Places } from '../light'
import { type Change, loadLight, type Picture, type Stage } from './picture'

export class Still implements Picture {
  private scene: Scene | undefined
  private known: Paper[] = []
  private readonly pixels = new Map<string, Promise<ImageData>>()
  private turn = 0
  private shown = ''
  private lights = true

  constructor(private readonly stage: Stage, private readonly places: Places, private readonly size: 'small' | 'large' = 'small') {}

  papers(list: Paper[]): void { this.known = list }
  festive(on: boolean): void { this.lights = on; if (this.scene) void this.light(this.scene) }

  show(scene: Scene, _change: Change): void {
    this.scene = scene
    this.stage.cords.innerHTML = drawing(scene, this.places, this.known)
    this.fit()
    void this.light(scene)
  }

  fit(): void {
    if (!this.scene) return
    const stage = this.stage.root.getBoundingClientRect()
    const a = this.stage.area.getBoundingClientRect()
    const { left, top, scale } = place(this.scene.framing, { left: a.left - stage.left, top: a.top - stage.top, width: a.width, height: a.height })
    const { style } = this.stage.frame
    style.width = `${WIDE * scale}px`
    style.height = `${TALL * scale}px`
    style.transform = `translate(${left}px, ${top}px)`
  }

  stop(): void { this.turn++ }

  private read(name: string): Promise<ImageData> {
    let data = this.pixels.get(name)
    if (!data) {
      data = loadLight(name, this.size, this.places.made).then((picture) => {
        const canvas = new OffscreenCanvas(picture.width, picture.height)
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        context.drawImage(picture, 0, 0)
        return context.getImageData(0, 0, picture.width, picture.height)
      })
      this.pixels.set(name, data)
    }
    return data
  }

  /** The finished picture that is already there shows every lamp lit, so it stays until something else is wanted. */
  private async light(scene: Scene): Promise<void> {
    const { hangs } = scene
    const levels = { ...Object.fromEntries(FAIRY.map((f) => [f, this.lights ? FAIRY_LEVEL * (isStuck(scene) ? FAIRY_LOW : 1) : 0])), ...Object.fromEntries(hangs.map((h) => [h.lamp, h.level])) }
    const key = JSON.stringify(levels)
    if (key === this.shown) return
    const turn = ++this.turn
    const wide = this.size === 'small' ? 900 : 1400
    const high = Math.round((wide * TALL) / WIDE)
    const on = Object.entries({ moon: 1, ...levels }).filter(([, level]) => level > 0)
    const parts = await Promise.all(on.map(async ([name, level]) => ({ name, level, data: await this.read(name) }))).catch(() => null)
    const matte = await this.read('matte').catch(() => null)
    if (!parts || !matte || turn !== this.turn) return
    const sum = new Float32Array(wide * high * 3)
    for (const { name, level, data } of parts) addLight(sum, wide, high, data.data, data.width, data.height, 4, this.places.lights[name]!, level)
    const canvas = this.stage.lights
    if (canvas.width !== wide) Object.assign(canvas, { width: wide, height: high })
    const out = new ImageData(wide, high)
    develop(sum, wide, high, matte.data, 4, out.data)
    canvas.getContext('2d')!.putImageData(out, 0, 0)
    canvas.hidden = false
    this.shown = key
  }
}
