import type { Places } from '../light'
import type { Picture, Stage } from './picture'

export async function moving(_stage: Stage, _places: Places, _size: 'small' | 'large', _giveUp: () => void): Promise<Picture | null> {
  return null
}
