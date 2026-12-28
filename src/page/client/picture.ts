import type { Paper } from '../../core/types'
import type { Scene } from '../../story/scene'
import type { Places } from '../light'

export interface Change {
  /** False when somebody jumps, or doesn't want movement: the picture is simply right. */
  animate: boolean
  event?: 'accident' | 'day' | 'stop' | 'filed' | 'out' | 'back'
}

/** One of the ways of showing the house. The words never wait for it. */
export interface Picture {
  show(scene: Scene, change: Change): void
  /** The window, the folder or the space for the picture changed. */
  fit(): void
  /** Papers that can hang, by name. */
  papers(list: Paper[]): void
  /** How loudly somebody speaks while they hold the cord, from 0 to 1, or null when they don't. */
  voice?(level: number | null): void
  /** The strings of coloured lights. */
  festive(on: boolean): void
  stop(): void
}

export interface Stage { root: HTMLElement; area: HTMLElement; frame: HTMLElement; lights: HTMLCanvasElement; cords: SVGSVGElement; finished: HTMLElement }

export function stageIn(root: ParentNode): Stage | null {
  const stage = root.querySelector<HTMLElement>('.stage')
  if (!stage) return null
  const find = <T extends Element>(what: string) => stage.querySelector<T>(what)!
  return { root: stage, area: find('.area'), frame: find('.frame'), lights: find('.lights'), cords: find('.cords'), finished: find('picture') }
}

export const loadPlaces = async (): Promise<Places> => (await fetch('/house/places.json?winter')).json() as Promise<Places>

export async function loadLight(name: string, size: 'small' | 'large', made = ''): Promise<ImageBitmap> {
  for (const kind of ['avif', 'webp']) {
    const res = await fetch(`/house/${name}-${size}.${kind}?v=${made}`)
    if (!res.ok) continue
    // The numbers in these files are amounts of light, so the browser must not adjust them.
    const picture = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }).catch(() => null)
    if (picture) return picture
  }
  throw new Error(`no picture of ${name}`)
}
