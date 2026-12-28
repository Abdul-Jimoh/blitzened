/** Snow in front of the house, and fireworks when there is something to celebrate. It never catches a tap, and it rests when nobody can see it. */
interface Flake { x: number; y: number; near: number; phase: number; turn: number }
interface Spark { x: number; y: number; vx: number; vy: number; age: number; lasts: number; colour: string }

const COLOURS = ['#ffcb66', '#ff6a5c', '#7be3a6', '#fff7e8', '#8fb8ff']
const CLOSE = 0.62

/** Two flakes, drawn once: a soft one for far away, and a six-armed one for close by. */
function drawn(close: boolean): HTMLCanvasElement {
  const size = 48
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const c = canvas.getContext('2d')!
  c.translate(size / 2, size / 2)
  if (!close) {
    const soft = c.createRadialGradient(0, 0, 0, 0, 0, size / 2)
    soft.addColorStop(0, 'rgb(255 255 255 / 1)')
    soft.addColorStop(0.35, 'rgb(255 255 255 / .8)')
    soft.addColorStop(1, 'rgb(255 255 255 / 0)')
    c.fillStyle = soft
    c.fillRect(-size / 2, -size / 2, size, size)
    return canvas
  }
  c.strokeStyle = '#fff'
  c.lineWidth = 2.6
  c.lineCap = 'round'
  for (let i = 0; i < 6; i++) {
    c.beginPath()
    c.moveTo(0, 0); c.lineTo(0, -20)
    for (const [at, arm] of [[-9, 5], [-15, 4]] as const) { c.moveTo(-arm, at - arm); c.lineTo(0, at); c.lineTo(arm, at - arm) }
    c.stroke()
    c.rotate(Math.PI / 3)
  }
  return canvas
}

export class Snow {
  private readonly canvas = Object.assign(document.createElement('canvas'), { className: 'snow' })
  private readonly c = this.canvas.getContext('2d')!
  private readonly soft = drawn(false)
  private readonly star = drawn(true)
  private flakes: Flake[] = []
  private sparks: Spark[] = []
  private shells: { at: number; x: number; y: number; colour: string }[] = []
  private clock = 0
  private last = 0
  private frame = 0
  private wind = 0
  private on = false
  private late = 0
  /** Called as each firework opens. */
  opened: () => void = () => {}

  constructor() {
    this.canvas.setAttribute('aria-hidden', 'true')
    addEventListener('resize', () => { if (this.on) this.fit() })
    document.addEventListener('visibilitychange', () => this.wake())
  }

  begin(): void {
    if (this.on) return
    this.on = true
    document.body.prepend(this.canvas)
    this.fit()
    this.wake()
  }
  end(): void {
    this.on = false
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.canvas.remove()
    this.sparks = []
    this.shells = []
  }

  /** Something rushes past. */
  gust(): void { this.wind = 1 }

  celebrate(many = 5): void {
    if (!this.on) return
    for (let i = 0; i < many; i++) this.shells.push({ at: this.clock + 0.25 + i * 0.55 + Math.random() * 0.2, x: 0.08 + Math.random() * 0.84, y: 0.1 + Math.random() * 0.28, colour: COLOURS[i % COLOURS.length]! })
  }

  private fit(): void {
    const sharp = Math.min(devicePixelRatio, 1.5)
    Object.assign(this.canvas, { width: Math.round(innerWidth * sharp), height: Math.round(innerHeight * sharp) })
    this.c.setTransform(sharp, 0, 0, sharp, 0, 0)
    const many = Math.round(Math.min(150, Math.max(45, (innerWidth * innerHeight) / 8500)))
    while (this.flakes.length < many) this.flakes.push({ x: Math.random(), y: Math.random(), near: Math.random() ** 2.2, phase: Math.random() * 6.3, turn: Math.random() * 6.3 })
    this.flakes.length = many
  }

  private wake(): void {
    if (!this.on || document.hidden || this.frame) return
    this.last = 0
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (time: number): void => {
    this.frame = 0
    if (!this.on || document.hidden) return
    const passed = this.last ? (time - this.last) / 1000 : 1 / 60
    this.last = time
    // A device that can't keep up gets half the snow.
    this.late = passed > 0.04 && passed < 0.25 ? this.late + 1 : Math.max(0, this.late - 0.2)
    if (this.late > 40 && this.flakes.length > 24) { this.flakes.length = Math.ceil(this.flakes.length / 2); this.late = 0 }
    const dt = Math.min(0.05, passed)
    this.clock += dt
    this.wind *= Math.exp(-dt * 0.9)
    const { c } = this
    const [w, h] = [innerWidth, innerHeight]
    c.clearRect(0, 0, w, h)
    for (const f of this.flakes) {
      const size = 3 + f.near * 13
      f.y += ((26 + f.near * 62) * dt * (1 + this.wind * 0.8)) / h
      f.x += ((Math.sin(this.clock * 0.7 + f.phase) * 12 + 7 + this.wind * (420 + f.near * 900)) * dt) / w
      f.turn += dt * (0.25 + f.near * 0.5)
      if (f.y > 1.04) { f.y = -0.04; f.x = Math.random() }
      if (f.x > 1.04) f.x -= 1.08
      c.globalAlpha = 0.4 + f.near * 0.45
      if (f.near < CLOSE) c.drawImage(this.soft, f.x * w - size / 2, f.y * h - size / 2, size, size)
      else {
        c.save()
        c.translate(f.x * w, f.y * h)
        c.rotate(f.turn)
        c.drawImage(this.star, -size / 2, -size / 2, size, size)
        c.restore()
      }
    }
    this.fireworks(dt, w, h)
    c.globalAlpha = 1
    this.frame = requestAnimationFrame(this.tick)
  }

  private fireworks(dt: number, w: number, h: number): void {
    const { c } = this
    this.shells = this.shells.filter((s) => {
      if (this.clock < s.at) return true
      const reach = Math.min(w, h) * 0.34
      for (let i = 0; i < 64; i++) {
        const [a, fast] = [(i / 64) * Math.PI * 2 + Math.random() * 0.1, reach * (i % 2 ? 1 : 0.62) * (0.85 + Math.random() * 0.3)]
        this.sparks.push({ x: s.x * w, y: s.y * h, vx: Math.cos(a) * fast, vy: Math.sin(a) * fast, age: 0, lasts: 1.3 + Math.random() * 0.7, colour: s.colour })
      }
      this.opened()
      return false
    })
    if (this.sparks.length === 0) return
    c.lineCap = 'round'
    c.lineWidth = 2.4
    this.sparks = this.sparks.filter((s) => {
      s.age += dt
      const drag = Math.exp(-dt * 1.9)
      s.vx *= drag
      s.vy = s.vy * drag + 62 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      c.globalAlpha = Math.max(0, 1 - s.age / s.lasts)
      c.strokeStyle = s.colour
      c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(s.x - s.vx * 0.05, s.y - s.vy * 0.05); c.stroke()
      return s.age < s.lasts
    })
  }
}
