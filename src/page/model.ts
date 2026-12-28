/** The house's measurements, as in art/house.py: tenths of a metre, x to the right, y away from you, z up. */
import type { Lamp } from '../story/story'

export type Spot = [number, number, number]
type Span = [number, number]

const W = 3, T = 0.12, DEEP = 3, BASE = 0.14, G1 = 2.32, F0 = 2.46, F1 = 4.56, L0 = 4.7
export const EAVE = 5.25
export const RIDGE = 7.4
const HALL: Span = [-W + T, -0.98], LIVING: Span = [-0.88, 1.02], KITCHEN: Span = [1.12, W - T], BED: Span = [-W + T, 0.92], BATH: Span = [1.02, W - T]
export const HALF = W
export const DEPTH = DEEP

/** The plain boxes that the photographs are laid over, so that rooms have real depth when the view leans. */
export const BOXES: [Span, Span, Span][] = [
  [[-W - 0.05, W + 0.05], [-0.03, DEEP + 0.03], [0, 0.06]],
  [[-W + T, W - T], [0, DEEP], [0.06, BASE]],
  [[-W + T, W - T], [0, DEEP], [G1, F0]],
  [[-W + T, W - T], [0, DEEP], [F1, L0]],
  [[-W + T, W - T], [DEEP - T, DEEP], [BASE, EAVE]],
  [[HALL[1], LIVING[0]], [0, DEEP - T], [BASE, G1]],
  [[LIVING[1], KITCHEN[0]], [0, DEEP - T], [BASE, G1]],
  [[BED[1], BATH[0]], [0, DEEP - T], [F0, F1]],
  [[-W + 0.02, W - 0.02], [DEEP / 2 - 0.07, DEEP / 2 + 0.05], [RIDGE - 0.22, RIDGE - 0.02]],
  [[0.1, 0.82], [1.55, DEEP - T], [L0, RIDGE - 0.15]],
  [[0.16, 0.76], [1.45, 1.95], [RIDGE - 0.3, RIDGE + 0.55]],
  [[0.1, 0.82], [1.39, 2.01], [RIDGE + 0.5, RIDGE + 0.84]],
  [[-4.65, 4.65], [-0.6, DEEP + 0.5], [-0.32, 0]],
]
export const WALL_BEHIND = DEEP + 0.5

const WALLS = { left: -W + T / 2, hall: (HALL[1] + LIVING[0]) / 2, kitchen: (LIVING[1] + KITCHEN[0]) / 2, right: W - T / 2 }
const ROUTES: [Lamp, keyof typeof WALLS, number, number][] = [
  ['regular-bills', 'left', -0.043, L0 + 0.68], ['owner-phone', 'left', 0, F1], ['way-in', 'left', 0.043, G1],
  ['game', 'hall', -0.025, G1], ['heating', 'hall', 0.025, G1],
  ['pet', 'kitchen', -0.043, G1], ['water', 'kitchen', 0, F1], ['boiler', 'kitchen', 0.043, G1],
  ['power', 'right', -0.025, G1], ['internet', 'right', 0.025, L0 + 0.68],
]

/** The way each cord takes from its lamp's room to the brass eye under the shelf. */
export const CORDS = Object.fromEntries(ROUTES.map(([lamp, wall, aside, top], i): [Lamp, Spot[]] => {
  const [x, z, over] = [WALLS[wall] + aside, top - 0.2, -3.15 + i * 0.7]
  return [lamp, [[x, -0.05, z], [x, -0.05, 0.1], [x, -0.09, 0.025], [over, -0.58, 0.025], [over, -0.66, -0.02], [over, -0.66, -0.1]]]
})) as Record<Lamp, Spot[]>

/** The photographs were taken from here. The picture is 11 wide and 13 tall at the front of the house. */
export const EYE = { angle: 22, wide: 11, tall: 13, middle: [0, 0, 2.2] as Spot }
