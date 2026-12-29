/** The house that moves: the same photographs added up by the graphics card, with real cords, clips and papers in front of them. */
import {
  MeshBasicMaterial,
  AdditiveBlending,
  AddEquation, AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CustomBlending, DirectionalLight, DoubleSide, ExtrudeGeometry, Group, HalfFloatType, LinearFilter, Matrix4, Mesh,
  MeshLambertMaterial, MeshStandardMaterial, NoColorSpace, type Object3D, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene as World, ShaderMaterial, Shape, SRGBColorSpace, Texture, TorusGeometry, Vector3, WebGLRenderer, WebGLRenderTarget, Vector4
} from 'three'
import type { Paper } from '../../core/types'
import { type End, type Hang, isStuck, type Scene } from '../../story/scene'
import { type Lamp, LAMPS } from '../../story/story'
import { CLIP_GROWN, dropOf, ORDER, PAPER, place, type Placed, sheetLines, TALL, WIDE } from '../cords'
import { FAIRY, FAIRY_LEVEL, FAIRY_LOW, type Places } from '../light'
import { BOXES, CORDS, DEPTH, EAVE, EYE, HALF, RIDGE, type Spot, WALL_BEHIND } from '../model'
import { type Change, loadLight, type Picture, type Stage } from './picture'

const CM = 0.1
const RED = '#ea4a35'
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v))
const ease = {
  none: (t: number) => t,
  in: (t: number) => t * t,
  out: (t: number) => 1 - (1 - t) ** 3,
  both: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  sine: (t: number) => Math.sin((t * Math.PI) / 2),
  back: (over: number) => (t: number) => 1 + (over + 1) * (t - 1) ** 3 + over * (t - 1) ** 2,
}

/** Movements with a beginning and an end. Whatever comes next finishes them first, so the picture is never between two states. */
class Moves {
  private list: { from: number; for: number; ease: (t: number) => number; step: (t: number) => void; begun: boolean; begin?: () => void }[] = []
  private clock = 0
  add(after: number, lasts: number, how: (t: number) => number, step: (t: number) => void, begin?: () => void): void {
    this.list.push({ from: this.clock + after, for: lasts, ease: how, step, begun: false, ...(begin ? { begin } : {}) })
  }
  tick(seconds: number): boolean {
    this.clock += seconds
    this.list = this.list.filter((m) => {
      if (this.clock < m.from) return true
      if (!m.begun) { m.begun = true; m.begin?.() }
      const t = m.for === 0 ? 1 : clamp((this.clock - m.from) / m.for)
      m.step(m.ease(t))
      return t < 1
    })
    return this.list.length > 0
  }
  finish(): void { for (const m of this.list.splice(0).sort((a, b) => a.from + a.for - b.from - b.for)) { if (!m.begun) m.begin?.(); m.step(m.ease(1)) } }
}

const HOUSE_VERTEX = `uniform mat4 projector; varying vec4 onPicture; varying vec3 at;
void main(){ vec4 world = modelMatrix * vec4(position,1.); at = world.xyz; onPicture = projector * world; gl_Position = projectionMatrix * viewMatrix * world; }`
/** The same sum, see-through surroundings and roll-off as in light.ts. */
const HOUSE_FRAGMENT = `precision highp float;
uniform sampler2D light, daylight, shadow, matte; uniform vec4 dayAt; uniform float day, sweep, passing;
varying vec4 onPicture; varying vec3 at;
float soft(float d){ float t = clamp(d/.08,0.,1.); return t*t*(3.-2.*t); }
vec3 undo(vec3 c){ vec3 v = pow(c, vec3(2.2)); return v / max(vec3(.004), 1.-v); }
float noise(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
void main(){
  vec2 uv = onPicture.xy / onPicture.w * .5 + .5;
  if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) discard;
  float covered = texture2D(matte, vec2(uv.x, 1.-uv.y)).r;
  float shown = mix(soft(uv.x)*soft(1.-uv.x)*soft(1.-uv.y)*soft(uv.y), 1., covered);
  vec3 x = vec3(0.);
  if (shown > 0.) {
    x = texture2D(light, uv).rgb;
    if (day > 0.) { float band = smoothstep(.42, 0., abs(uv.x + (uv.y-.5)*.35 - sweep)); vec2 d = (vec2(uv.x, 1.-uv.y) - dayAt.xy) / dayAt.zw; if (d.x > 0. && d.x < 1. && d.y > 0. && d.y < 1.) x += undo(texture2D(daylight, d).rgb) * day * band; }
    if (passing > -1.) { vec2 s = (uv - vec2(passing, .36)) / vec2(.62, .5); if (s.x > 0. && s.x < 1. && s.y > 0. && s.y < 1.) x *= 1. - .93 * texture2D(shadow, s).r; }
  }
  x *= shown;
  vec3 v = min(vec3(1.), x*(1.+x/9.)/(1.+x));
  v = mix(1.055*pow(v, vec3(1./2.4))-.055, 12.92*v, step(v, vec3(.0031308)));
  float solid = max(covered, max(v.r, max(v.g, v.b)));
  if (solid < .004) discard;
  gl_FragColor = vec4(v + solid*(noise(gl_FragCoord.xy)-.5)/255., solid);
}`
const LIGHT_VERTEX = 'varying vec2 at; void main(){ at = vec2(uv.x, 1.-uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }'
const LIGHT_FRAGMENT = 'precision highp float; uniform sampler2D picture; uniform float level, whole; varying vec2 at; void main(){ vec2 d = smoothstep(0., .09, at) * smoothstep(0., .09, 1.-at); vec3 v = pow(texture2D(picture, at).rgb, vec3(2.2)); gl_FragColor = vec4(max(whole, d.x*d.y) * level * v / max(vec3(.004), 1.-v), 1.); }'
const CORD_VERTEX = 'attribute vec2 twist; varying vec2 way; varying vec3 facing; void main(){ way = twist; facing = normalize(normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }'
const CORD_FRAGMENT = `precision highp float; uniform vec3 colour; uniform float shine; varying vec2 way; varying vec3 facing;
void main(){ float ply = abs(fract(way.y*7. + way.x*2.) - .5)*2.; float lit = .5 + .62*max(0., dot(facing, normalize(vec3(-.45,-.75,.5))));
  vec3 c = colour * lit * mix(.6, 1.06, smoothstep(.05,.6,ply)) * shine; gl_FragColor = vec4(pow(min(c,vec3(1.)), vec3(1./2.2)), 1.); }`

const SIDES = 7

/** A length of cotton that follows its points. */
class Tube {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>
  private readonly at: BufferAttribute
  private readonly out: BufferAttribute
  private readonly way: BufferAttribute
  constructor(private readonly count: number, material: ShaderMaterial) {
    const geometry = new BufferGeometry()
    this.at = new BufferAttribute(new Float32Array(count * SIDES * 3), 3)
    this.out = new BufferAttribute(new Float32Array(count * SIDES * 3), 3)
    this.way = new BufferAttribute(new Float32Array(count * SIDES * 2), 2)
    const index: number[] = []
    for (let i = 0; i < count - 1; i++) for (let s = 0; s < SIDES; s++) { const [a, b] = [i * SIDES + s, i * SIDES + (s + 1) % SIDES]; index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES) }
    geometry.setIndex(index).setAttribute('position', this.at).setAttribute('normal', this.out).setAttribute('twist', this.way)
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
  }
  follow(points: Vector3[], radius: number): void {
    const [along, side, up] = [new Vector3(), new Vector3(), new Vector3()]
    let far = 0
    for (let i = 0; i < this.count; i++) {
      const p = points[i]!
      along.subVectors(points[Math.min(this.count - 1, i + 1)]!, points[Math.max(0, i - 1)]!).normalize()
      side.set(-along.z, 0.001, along.x)
      if (side.lengthSq() < 0.01) side.set(1, 0, 0)
      side.addScaledVector(along, -side.dot(along)).normalize()
      up.crossVectors(along, side)
      if (i > 0) far += p.distanceTo(points[i - 1]!)
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2
        const [c, d] = [Math.cos(a), Math.sin(a)]
        const [nx, ny, nz] = [side.x * c + up.x * d, side.y * c + up.y * d, side.z * c + up.z * d]
        const k = i * SIDES + s
        this.out.setXYZ(k, nx, ny, nz)
        this.at.setXYZ(k, p.x + nx * radius, p.y + ny * radius, p.z + nz * radius)
        this.way.setXY(k, s / SIDES, far)
      }
    }
    this.at.needsUpdate = this.out.needsUpdate = this.way.needsUpdate = true
  }
}

const HANG = 14
const WALL = 26
const GRAVITY = 38

const spot = (s: Spot) => new Vector3(...s)

/** One lamp's cord: down the wall, over the shelf, and then free with whatever hangs from it. */
class Cord {
  readonly group = new Group()
  readonly end = new Group()
  private readonly wall: Tube
  private readonly free: Tube
  private readonly route: Vector3[]
  private readonly eye: Vector3
  private readonly now: Vector3[]
  private readonly before: Vector3[]
  private readonly wallAt: Vector3[]
  /** How long the hanging part is, how slack the part on the wall, and where the end is held if it is. */
  length = 1
  slack = 0
  pin: Vector3 | null = null
  heavy = false
  still = true
  private quiet = 0

  constructor(readonly lamp: Lamp, material: ShaderMaterial) {
    const corners = CORDS[lamp].map(spot)
    this.eye = corners.at(-1)!
    // Many points on the long drop, so that it can bow when it goes loose.
    this.route = Array.from({ length: WALL }, (_, i) => (i < WALL - 5 ? corners[0]!.clone().lerp(corners[1]!, i / (WALL - 6)) : corners[i - (WALL - 5) + 1]!.clone()))
    this.wallAt = this.route.map((p) => p.clone())
    this.now = Array.from({ length: HANG }, () => this.eye.clone())
    this.before = this.now.map((p) => p.clone())
    this.wall = new Tube(WALL, material)
    this.free = new Tube(HANG, material)
    this.group.add(this.wall.mesh, this.free.mesh, this.end)
  }

  /** Straight to where it would come to rest. */
  settle(): void {
    const to = this.pin ?? this.eye.clone().add(new Vector3(0, 0, -this.length))
    this.now.forEach((p, i) => {
      p.lerpVectors(this.eye, to, i / (HANG - 1))
      if (!this.heavy && !this.pin) p.x += Math.sin((i / (HANG - 1)) * 4 + ORDER.indexOf(this.lamp)) * 0.07 * (i / HANG)
    })
    this.before.forEach((p, i) => p.copy(this.now[i]!))
    this.still = true
  }
  push(x: number, y = 0): void { this.before.forEach((p, i) => { p.x -= (x * i) / HANG; p.y -= (y * i) / HANG }); this.wake() }
  wake(): void { this.still = false; this.quiet = 0 }

  step(dt: number): void {
    if (this.still) return
    const part = this.length / (HANG - 1)
    let moved = 0
    for (let i = 1; i < HANG; i++) {
      const [p, b] = [this.now[i]!, this.before[i]!]
      const drag = this.heavy ? 0.982 : 0.965
      const [vx, vy, vz] = [(p.x - b.x) * drag, (p.y - b.y) * drag, (p.z - b.z) * drag]
      b.copy(p)
      p.set(p.x + vx, p.y + vy, p.z + vz - GRAVITY * dt * dt)
      moved = Math.max(moved, Math.abs(vx) + Math.abs(vy) + Math.abs(vz))
    }
    for (let k = 0; k < 24; k++) {
      this.now[0]!.copy(this.eye)
      if (this.pin) this.now[HANG - 1]!.copy(this.pin)
      for (let i = 1; i < HANG; i++) {
        const [a, b] = [this.now[i - 1]!, this.now[i]!]
        const d = a.distanceTo(b) || 1e-6
        // A cord pulls and never pushes.
        if (d <= part && !this.heavy) continue
        const share = (d - part) / d
        const fixedA = i === 1
        const weightB = i === HANG - 1 ? (this.pin ? 0 : this.heavy ? 0.12 : 0.5) : 0.5
        const [wa, wb] = fixedA ? [0, 1] : [1 - weightB, weightB]
        const [dx, dy, dz] = [(b.x - a.x) * share, (b.y - a.y) * share, (b.z - a.z) * share]
        a.set(a.x + dx * wa, a.y + dy * wa, a.z + dz * wa)
        b.set(b.x - dx * wb, b.y - dy * wb, b.z - dz * wb)
      }
    }
    // At the end of a swing it is slow too, so it only rests after being slow for a while.
    this.quiet = moved < 0.0012 ? this.quiet + 1 : 0
    if (this.quiet > 40) this.still = true
  }

  draw(radius: number): void {
    this.route.forEach((p, i) => {
      const t = clamp(i / (WALL - 6))
      const bow = i < WALL - 5 ? Math.sin(t * Math.PI) * Math.sin(t * 5 + ORDER.indexOf(this.lamp) * 2) * 0.09 : 0
      this.wallAt[i]!.set(p.x + bow * this.slack, p.y - Math.abs(bow) * this.slack * 0.6, p.z)
    })
    this.wall.follow(this.wallAt, radius)
    this.free.follow(this.now, radius)
    const [last, near] = [this.now[HANG - 1]!, this.now[HANG - 3]!]
    this.end.position.copy(last)
    const tilt = Math.atan2(last.x - near.x, near.z - last.z)
    this.end.rotation.set(-Math.atan2(last.y - near.y, near.z - last.z) * 0.8, -tilt, 0)
  }
}

/** A soft round light. */
function glowing(): CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 128 })
  const c = canvas.getContext('2d')!
  const light = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  light.addColorStop(0, 'rgb(255 190 95 / .75)')
  light.addColorStop(0.4, 'rgb(255 170 70 / .28)')
  light.addColorStop(1, 'rgb(255 160 60 / 0)')
  c.fillStyle = light
  c.fillRect(0, 0, 128, 128)
  return new CanvasTexture(canvas)
}

function drawSheet(name: string, paper: Paper | undefined, quote: string | undefined): CanvasTexture {
  const [w, h] = [530, 700]
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fbfaf5'
  c.fillRect(0, 0, w, h)
  c.fillStyle = '#141c17'
  c.font = '600 34px Atkinson, Arial, sans-serif'
  c.fillText(name, 34, 92, w - 60)
  c.font = '400 26px AtkinsonMono, Menlo, monospace'
  sheetLines(paper, quote, 28, 15).forEach((l, i) => {
    const y = 146 + i * 36
    if (l.marked) { c.fillStyle = '#f3dc80'; c.fillRect(26, y - 27, w - 52, 36) }
    c.fillStyle = l.marked ? '#141c17' : '#3b463f'
    c.fillText(l.text, 34, y, w - 62)
  })
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** A reindeer at a gallop, going left to right, as a soft shadow. */
function reindeer(): CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 420 })
  const c = canvas.getContext('2d')!
  c.fillStyle = '#000'
  c.fillRect(0, 0, 512, 420)
  c.filter = 'blur(3px)'
  c.strokeStyle = c.fillStyle = '#fff'
  c.lineCap = c.lineJoin = 'round'
  const stroke = (width: number, ...points: [number, number][]) => { c.lineWidth = width; c.beginPath(); points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke() }
  c.beginPath(); c.ellipse(210, 226, 98, 44, -0.06, 0, Math.PI * 2); c.fill()
  stroke(44, [282, 212], [330, 160], [348, 140])
  c.beginPath(); c.ellipse(372, 142, 36, 17, 0.32, 0, Math.PI * 2); c.fill()
  stroke(9, [336, 124], [318, 106]); stroke(12, [116, 208], [98, 192])
  for (const [ax, lean] of [[350, 0], [338, -16]] as const) {
    stroke(8, [ax, 126], [ax - 8 + lean, 88], [ax - 34 + lean, 54], [ax - 30 + lean, 14])
    stroke(7, [ax - 8 + lean, 88], [ax + 22 + lean, 66], [ax + 30 + lean, 40])
    stroke(7, [ax - 26 + lean, 62], [ax - 58 + lean, 46]); stroke(6, [ax - 33 + lean, 36], [ax - 12 + lean, 14])
  }
  stroke(17, [282, 246], [336, 280], [384, 268]); stroke(15, [268, 252], [310, 306], [356, 316])
  stroke(19, [136, 244], [92, 296], [40, 306]); stroke(16, [150, 254], [118, 318], [70, 346])
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = NoColorSpace
  return texture
}

const pixelsPer = (placed: Placed) => placed.scale / CM

export async function moving(stage: Stage, places: Places, size: 'small' | 'large', giveUp: () => void): Promise<Picture | null> {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, failIfMajorPerformanceCaveat: true, powerPreference: 'default' })
  if (!context || !(context.getExtension('EXT_color_buffer_half_float') || context.getExtension('EXT_color_buffer_float'))) return null
  const names = Object.keys(places.lights)
  const [matte, ...bitmaps] = await Promise.all(['matte', ...names].map((n) => loadLight(n, size, places.made)))
  await document.fonts?.ready
  const picture = new Moving(stage, canvas, context, places, names, bitmaps, matte!, size, giveUp)
  return picture.quickEnough() ? picture : null
}

type Thing = { kind: 'paper' | 'clip'; object: Object3D }

class Moving implements Picture {
  private readonly renderer: WebGLRenderer
  private readonly world = new World()
  private readonly sky = new World()
  private readonly flat = new OrthographicCamera(0, 1, 1, 0, -1, 1)
  private readonly camera = new PerspectiveCamera(EYE.angle, WIDE / TALL, 5, 80)
  private readonly sum: WebGLRenderTarget
  private readonly lights = new Map<string, ShaderMaterial>()
  private readonly house: ShaderMaterial
  private readonly cotton: ShaderMaterial
  private readonly rooms = new Group()
  private readonly front: Mesh
  private readonly cords = new Map<Lamp, Cord>()
  private readonly things = new Map<Lamp, Thing>()
  private readonly level = new Map<string, number>(FAIRY.map((f) => [f, FAIRY_LEVEL]))
  /** Which half of the coloured lights is the brighter one, or null when they are off. */
  private turnOf: 0 | 1 | null = 0
  private readonly taking: number
  private readonly key = new Group()
  private readonly keyAt = new Vector3()
  private readonly moves = new Moves()
  private readonly sheets = new Map<string, CanvasTexture>()
  private readonly metal = new MeshStandardMaterial({ color: '#c09a52', metalness: 0.55, roughness: 0.38 })
  private readonly steel = new MeshStandardMaterial({ color: '#c9ccc4', metalness: 0.55, roughness: 0.32 })
  private readonly brass = new MeshStandardMaterial({ color: '#e6b85c', metalness: 0.4, roughness: 0.35, emissive: '#c98a2a', emissiveIntensity: 0.55 })
  private glow: CanvasTexture | undefined
  private known: Paper[] = []
  private scene: Scene | undefined
  private placed: Placed | undefined
  private frame = 0
  private last = 0
  private lit = false
  private running = false
  private stopped = false
  private sharp: number
  private slow: number[] = []
  private lean = { x: 0, y: 0, toX: 0, toY: 0 }
  private deep = false
  private readonly watch: IntersectionObserver
  private seen = true

  constructor(private readonly stage: Stage, private readonly canvas: HTMLCanvasElement, context: WebGL2RenderingContext, private readonly places: Places, names: string[], bitmaps: ImageBitmap[], matte: ImageBitmap, size: 'small' | 'large', private readonly giveUp: () => void) {
    this.renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true, premultipliedAlpha: true })
    this.renderer.autoClear = false
    this.sharp = Math.min(devicePixelRatio, 2)
    const wide = size === 'small' ? 900 : 1400
    this.sum = new WebGLRenderTarget(wide, Math.round((wide * TALL) / WIDE), { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false })
    const texture = (b: ImageBitmap) => Object.assign(new Texture(b as unknown as HTMLImageElement), { colorSpace: NoColorSpace, generateMipmaps: false, minFilter: LinearFilter, flipY: false, needsUpdate: true })
    let day: Texture | undefined
    names.forEach((name, i) => {
      const map = texture(bitmaps[i]!)
      if (name === 'day') { day = map; return }
      const material = new ShaderMaterial({ vertexShader: LIGHT_VERTEX, fragmentShader: LIGHT_FRAGMENT, uniforms: { picture: { value: map }, level: { value: name === 'moon' ? 1 : 0 }, whole: { value: name === 'moon' ? 1 : 0 } }, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, depthTest: false, depthWrite: false })
      const box = places.lights[name]!
      const quad = new Mesh(new PlaneGeometry(box.w, box.h), material)
      quad.position.set(box.x + box.w / 2, 1 - box.y - box.h / 2, 0)
      this.sky.add(quad)
      this.lights.set(name, material)
    })

    // Set exactly where the photographs were taken from.
    this.camera.position.set(...places.camera.at)
    this.camera.rotation.set(...places.camera.turn, 'ZYX')
    this.camera.updateMatrixWorld()
    const projector = new Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    this.house = new ShaderMaterial({ vertexShader: HOUSE_VERTEX, fragmentShader: HOUSE_FRAGMENT, side: DoubleSide, transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, uniforms: { matte: { value: texture(matte) }, projector: { value: projector }, light: { value: this.sum.texture }, dayAt: { value: new Vector4(places.lights.day!.x, places.lights.day!.y, places.lights.day!.w, places.lights.day!.h) }, daylight: { value: day }, shadow: { value: reindeer() }, day: { value: 0 }, sweep: { value: 0 }, passing: { value: -2 } } })
    this.front = new Mesh(new PlaneGeometry(60, 60), this.house)
    this.front.rotation.x = Math.PI / 2
    this.front.position.set(0, 0, 2.2)
    for (const [x, y, z] of BOXES) {
      const box = new Mesh(new BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]), this.house)
      box.position.set((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2)
      this.rooms.add(box)
    }
    for (const side of [-1, 1]) this.rooms.add(gable(side, this.house))
    const roof = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-HALF - 0.1, DEPTH + 0.18, EAVE - 0.24, HALF + 0.1, DEPTH + 0.18, EAVE - 0.24, HALF + 0.1, DEPTH / 2 - 0.02, RIDGE, -HALF - 0.1, DEPTH / 2 - 0.02, RIDGE]), 3))
    roof.setIndex([0, 1, 2, 0, 2, 3])
    this.rooms.add(new Mesh(roof, this.house))
    const behind = new Mesh(new PlaneGeometry(90, 90), this.house)
    behind.rotation.x = Math.PI / 2
    behind.position.set(0, WALL_BEHIND, 2.2)
    // First, so that everything else is laid over it: the trees, the snow and the light in the air.
    behind.renderOrder = -2
    this.rooms.add(behind)
    this.world.add(this.front, this.rooms)

    this.cotton = new ShaderMaterial({ vertexShader: CORD_VERTEX, fragmentShader: CORD_FRAGMENT, uniforms: { colour: { value: new Color(RED) }, shine: { value: 1 } } })
    for (const lamp of LAMPS) {
      const cord = new Cord(lamp, this.cotton)
      this.cords.set(lamp, cord)
      this.level.set(lamp, 0)
      this.world.add(cord.group)
    }
    this.makeKey()
    const lampLight = new DirectionalLight('#fff0d8', 2.3)
    lampLight.position.set(-4, -9, 7)
    this.world.add(lampLight, new AmbientLight('#cfe0d6', 0.85))

    canvas.className = 'moving'
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.fail() })
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) addEventListener('pointermove', this.point, { passive: true })
    document.addEventListener('visibilitychange', this.wake)
    this.watch = new IntersectionObserver(([e]) => { this.seen = e?.isIntersecting ?? true; this.wake() })
    this.watch.observe(stage.root)
    this.taking = window.setInterval(() => { if (this.turnOf !== null) { this.turnOf = this.turnOf ? 0 : 1; this.wake() } }, 2600)
  }

  /** Draws the heaviest picture some times out of sight and takes the middle value. */
  quickEnough(): boolean {
    const { width, height } = this.stage.root.getBoundingClientRect()
    this.renderer.setPixelRatio(this.sharp)
    this.renderer.setSize(width, height, false)
    this.rooms.visible = true
    this.front.visible = false
    for (const lamp of LAMPS) this.level.set(lamp, 1)
    const gl = this.renderer.getContext()
    const pixel = new Uint8Array(4)
    const times: number[] = []
    const began = performance.now()
    for (let i = 0; i < 24 && performance.now() - began < 900; i++) {
      const from = performance.now()
      this.lit = false
      this.render()
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      if (i >= 6) times.push(performance.now() - from)
    }
    const middle = times.sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? 99
    this.canvas.dataset.took = middle.toFixed(1)
    if (middle > 24) { this.stop(); return false }
    this.setDeep(middle <= 10)
    if (middle > 14) this.setSharp(1)
    this.stage.root.append(this.canvas)
    return true
  }

  private setDeep(deep: boolean): void {
    this.deep = deep
    this.rooms.visible = deep
    this.front.visible = !deep
    this.canvas.dataset.kind = deep ? 'full' : 'light'
  }
  private setSharp(to: number): void { this.sharp = to; this.resize() }

  papers(list: Paper[]): void { this.known = list }
  festive(on: boolean): void { this.turnOf = on ? 0 : null; this.wake() }

  /** The coloured lights take turns, slowly. True while they are changing. */
  private twinkle(seconds: number): boolean {
    let changing = false
    FAIRY.forEach((name, i) => {
      const to = this.turnOf === null ? 0 : (this.turnOf === i ? 1 : 0.42) * (this.scene && isStuck(this.scene) ? FAIRY_LOW : 1)
      const from = this.level.get(name)!
      if (Math.abs(to - from) < 0.01) return
      this.level.set(name, from + (to - from) * Math.min(1, seconds * 3.2))
      this.lit = false
      changing = true
    })
    return changing
  }

  // --- what the scene says ---------------------------------------------------------------------------------------------

  show(scene: Scene, { animate, event }: Change): void {
    this.moves.finish()
    const was = this.scene
    this.scene = scene
    this.stage.frame.style.visibility = 'hidden'
    if (!animate || !was) {
      this.resize()
      this.placed = this.target()
      for (const hang of scene.hangs) this.set(hang)
      this.key.visible = scene.key
      this.key.position.copy(this.keyAt)
      this.uniform('day', 0)
      this.uniform('passing', -2)
      this.wake()
      return
    }
    const changed = scene.hangs.filter((h) => { const b = was.hangs.find((x) => x.lamp === h.lamp)!; return b.end !== h.end || b.paper !== h.paper || b.level !== h.level })
    if (event === 'accident') this.accident(scene)
    else if (event === 'stop') this.stopHere(scene, was)
    else if (event === 'out') this.takeOut(scene, changed)
    else if (event === 'filed') this.letGo(scene, changed)
    else this.aDay(changed, event === 'day')
    this.wake()
  }

  /** Everything about one lamp, at once. */
  private set(hang: Hang): void {
    const cord = this.cords.get(hang.lamp)!
    this.hold(hang)
    cord.length = this.lengthOf(hang)
    cord.settle()
    this.level.set(hang.lamp, hang.level)
    this.lit = false
  }
  private lengthOf(hang: Pick<Hang, 'lamp' | 'end'>): number { return hang.end === 'coil' ? 0.26 : dropOf(hang) * CM }

  /** Puts the right thing on the end of a cord. */
  private hold(hang: Hang): void {
    const cord = this.cords.get(hang.lamp)!
    this.drop(hang.lamp)
    cord.pin = hang.end === 'key' ? this.keyAt.clone() : null
    cord.heavy = hang.end === 'paper' || hang.end === 'clip'
    cord.slack = hang.end === 'paper' || hang.end === 'key' ? 0 : 1
    cord.group.visible = hang.end !== 'none'
    if (hang.end === 'paper' || hang.end === 'clip') {
      const thing: Thing = { kind: hang.end, object: hang.end === 'paper' ? this.sheet(hang) : hang.lamp === this.scene?.about ? this.wanted() : this.clip(true) }
      this.things.set(hang.lamp, thing)
      cord.end.add(thing.object)
    }
  }
  private drop(lamp: Lamp): void {
    const thing = this.things.get(lamp)
    if (!thing) return
    thing.object.removeFromParent()
    this.things.delete(lamp)
  }

  private lamp(lamp: Lamp, to: number, after: number, lasts: number, how = ease.sine): void {
    let from = 0
    this.moves.add(after, lasts, how, (t) => { this.level.set(lamp, from + (to - from) * t); this.lit = false }, () => { from = this.level.get(lamp)! })
  }
  private look(after: number, lasts: number): void {
    let from: Placed | undefined
    this.moves.add(after, lasts, ease.both, (t) => {
      const to = this.target()
      if (from) this.placed = { scale: from.scale + (to.scale - from.scale) * t, left: from.left + (to.left - from.left) * t, top: from.top + (to.top - from.top) * t }
    }, () => { from = this.placed })
  }

  private accident(scene: Scene): void {
    this.moves.add(0, 1.1, ease.none, (t) => this.uniform('passing', t < 1 ? -0.62 + t * 1.66 : -2))
    const from = this.key.position.clone()
    this.moves.add(0.5, 0.5, ease.in, (t) => {
      this.key.position.set(from.x + t * 0.8, from.y - t * 0.6, from.z - t * 7)
      this.key.rotation.set(t * 1.4, t * 2.6, t * 1.1)
      if (t === 1) { this.key.visible = false; this.key.rotation.set(0, 0, 0) }
    })
    const middle = (LAMPS.length - 1) / 2
    for (const hang of scene.hangs) {
      const after = 0.52 + Math.abs(ORDER.indexOf(hang.lamp) - middle) * 0.06
      const cord = this.cords.get(hang.lamp)!
      this.moves.add(after, 0.3, ease.out, (t) => { cord.slack = t; cord.wake() }, () => { this.hold(hang); cord.length = this.lengthOf(hang); cord.push(0.05, 0.01) })
      this.lamp(hang.lamp, 0, after + 0.05, 0.12)
    }
  }

  private aDay(changed: Hang[], passes: boolean): void {
    if (passes) this.moves.add(0, 0.9, ease.none, (t) => { this.uniform('sweep', -0.5 + t * 2); this.uniform('day', t < 1 ? 0.16 * Math.sin(Math.PI * t) : 0) })
    this.look(0, 0.9)
    let after = passes ? 0.35 : 0
    for (const hang of changed) {
      if (hang.end === 'paper') { this.hang(hang, after); after += 0.28 } else this.quietly(hang, 0.2)
    }
  }

  /** The paper comes up from the folder, the cord takes its weight, and then the lamp comes on. */
  private hang(hang: Hang, after: number): void {
    const cord = this.cords.get(hang.lamp)!
    const long = this.lengthOf(hang)
    const eye = spot(CORDS[hang.lamp].at(-1)!)
    let sheet: Object3D | undefined
    const from = new Vector3(eye.x - 2.6, eye.y - 1.6, eye.z - 6.5)
    const to = new Vector3(eye.x, eye.y, eye.z - long + 0.12)
    this.moves.add(after, 0.6, ease.out, (t) => {
      sheet?.position.lerpVectors(from, to, t)
      sheet?.rotation.set(0, (1 - t) * 0.5, 0)
      if (t === 1) sheet?.removeFromParent()
    }, () => {
      this.drop(hang.lamp)
      cord.pin = null
      cord.group.visible = true
      sheet = this.sheet(hang)
      this.world.add(sheet)
    })
    let begin = 0
    this.moves.add(after + 0.05, 0.45, ease.out, (t) => { cord.length = begin + (long - 0.12 - begin) * t; cord.wake() }, () => { begin = cord.length })
    this.moves.add(after + 0.6, 0.45, ease.back(1.6), (t) => { cord.length = long - 0.12 + 0.12 * t; cord.slack = Math.max(0, 1 - t); cord.wake() }, () => { this.hold(hang); cord.slack = 1; cord.push(0.012, 0.004) })
    this.lamp(hang.lamp, hang.level, after + 0.72, 0.35)
  }

  private quietly(hang: Hang, after: number): void {
    const cord = this.cords.get(hang.lamp)!
    let from = 0
    this.moves.add(after, 0.4, ease.out, (t) => { cord.length = from + (this.lengthOf(hang) - from) * t; cord.wake() }, () => { from = cord.length; this.hold(hang) })
    this.lamp(hang.lamp, hang.level, after, 0.5)
  }

  /** Nothing comes out of the folder. It holds still a moment, and then a cord comes down with an empty clip. */
  private stopHere(scene: Scene, was: Scene): void {
    this.moves.add(0, 0.9, ease.none, (t) => { this.uniform('sweep', -0.5 + t * 2); this.uniform('day', t < 1 ? 0.16 * Math.sin(Math.PI * t) : 0) })
    const clips = scene.hangs.filter((h) => h.end === 'clip' && was.hangs.find((b) => b.lamp === h.lamp)!.end !== 'clip').sort((a, b) => Number(b.lamp === scene.about) - Number(a.lamp === scene.about))
    this.look(0, 0.9)
    clips.forEach((hang, i) => {
      const after = 1.8 + i * 0.45
      const cord = this.cords.get(hang.lamp)!
      this.moves.add(after, 0.5, ease.out, (t) => { cord.length = 0.26 + (this.lengthOf(hang) - 0.26) * t; cord.wake() }, () => { this.hold(hang); cord.length = 0.26; cord.settle(); cord.push(0.05, 0.015) })
      this.lamp(hang.lamp, 0, after + 0.25, 0.35)
    })
    const later = 1.8 + clips.length * 0.45 + 0.3
    for (const hang of scene.hangs) {
      if (hang.end !== 'none') continue
      this.lamp(hang.lamp, 0, later, 0.8)
      const cord = this.cords.get(hang.lamp)!
      this.moves.add(later + 0.4, 0, ease.none, () => { cord.group.visible = false })
    }
  }

  /** The button lets the cord go. For a moment it looks as if it will fail, and then the sheet takes the weight. */
  private letGo(scene: Scene, changed: Hang[]): void {
    const first = changed.find((h) => h.lamp === scene.about) ?? changed.find((h) => h.end === 'paper')
    if (first) {
      const cord = this.cords.get(first.lamp)!
      const long = this.lengthOf(first)
      this.moves.add(0, 0.14, ease.none, (t) => { cord.length = long + 0.1 * t; cord.wake() }, () => { this.hold(first); cord.length = long; cord.settle(); cord.heavy = true })
      this.lamp(first.lamp, 0.7, 0, 0.14)
      this.moves.add(0.14, 0.38, ease.back(2.2), (t) => { cord.length = long + 0.1 * (1 - t); cord.wake() }, () => cord.push(0.015, 0.005))
      this.lamp(first.lamp, first.level, 0.14, 0.38)
    }
    let after = 0.6
    for (const hang of changed) {
      if (hang === first) continue
      if (hang.end === 'paper') { this.hang(hang, after); after += 0.35 } else this.quietly(hang, after)
    }
    this.look(0.3, 1.4)
  }

  private takeOut(_scene: Scene, changed: Hang[]): void {
    changed.forEach((hang, i) => {
      if (hang.end === 'paper') return this.hang(hang, 0.1)
      const cord = this.cords.get(hang.lamp)!
      const old = this.things.get(hang.lamp)
      const after = i * 0.45
      if (old?.kind === 'paper') {
        let z = 0
        const sheet = old.object
        this.moves.add(after, 0.6, ease.in, (t) => { sheet.position.z = z - t * 8; sheet.rotation.x = t * 0.7; if (t === 1) sheet.removeFromParent() }, () => { this.world.attach(sheet); z = sheet.position.z })
      }
      let from = 0
      this.moves.add(after, 0.3, ease.out, (t) => { cord.length = from + (this.lengthOf(hang) - from) * t; cord.slack = t; cord.wake() }, () => { this.things.delete(hang.lamp); this.hold(hang); from = cord.length; cord.push(0.035, 0.01) })
      this.lamp(hang.lamp, hang.level, after + 0.05, 0.35)
    })
  }

  voice(level: number | null): void {
    const lamp = this.scene?.about
    if (!lamp) return
    this.level.set(lamp, level === null ? 0.6 : Math.max(this.level.get(lamp)!, 0.35 + level * 0.5))
    const cord = this.cords.get(lamp)!
    cord.slack = 0
    this.lit = false
    this.wake()
  }

  // --- things ----------------------------------------------------------------------------------------------------------

  private sheet({ paper = '', quote }: Hang): Object3D {
    const id = `${paper}\n${quote}`
    let map = this.sheets.get(id)
    if (!map) this.sheets.set(id, map = drawSheet(paper, this.known.find((p) => p.name === paper), quote))
    const [w, h] = [PAPER.w * CM, PAPER.h * CM]
    const geometry = new PlaneGeometry(w, h, 6, 8)
    const at = geometry.getAttribute('position')
    // Paper is never quite flat: it curls towards you at its lower corners.
    for (let i = 0; i < at.count; i++) { const [x, y] = [at.getX(i) / (w / 2), 0.5 - at.getY(i) / h]; at.setZ(i, (x * x * 0.035 + (x + 0.3) * 0.02) * y * y + Math.sin(y * 3) * 0.012) }
    geometry.computeVertexNormals()
    const mesh = new Mesh(geometry, new MeshLambertMaterial({ map, side: DoubleSide }))
    mesh.rotation.x = Math.PI / 2
    mesh.position.set(0, 0, -h / 2 - 0.05)
    const group = new Group()
    group.add(mesh, this.clip(false))
    return group
  }

  private clip(open: boolean): Object3D {
    const group = new Group()
    const jaw = new Shape().moveTo(-0.14, -0.1).lineTo(0.14, -0.1).lineTo(0.1, 0.1).lineTo(-0.1, 0.1).lineTo(-0.14, -0.1)
    for (const side of [-1, 1]) {
      const plate = new Mesh(new ExtrudeGeometry(jaw, { depth: 0.02, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 }), this.metal)
      const hinge = new Group()
      plate.rotation.x = Math.PI / 2
      plate.position.set(0, side * 0.015, -0.1)
      hinge.add(plate)
      hinge.rotation.x = open ? side * -0.42 : side * -0.05
      hinge.scale.z = open ? 1.5 : 1
      group.add(hinge)
    }
    const loop = new Mesh(new TorusGeometry(0.06, 0.014, 6, 16), this.metal)
    loop.rotation.x = Math.PI / 2
    loop.position.z = 0.05
    group.add(loop)
    if (open) group.rotation.z = 0.9
    return group
  }

  /** The clip that the day is about: larger than the others, and the one thing with a light on it. */
  private wanted(): Object3D {
    const group = new Group()
    const clip = this.clip(true)
    clip.scale.setScalar(CLIP_GROWN)
    clip.position.z = -0.12
    clip.traverse((o) => { if (o instanceof Mesh) o.material = this.brass })
    const glow = new Mesh(new PlaneGeometry(2.6, 2.6), new MeshBasicMaterial({ map: this.glow ??= glowing(), transparent: true, depthWrite: false, blending: AdditiveBlending }))
    glow.rotation.x = Math.PI / 2
    glow.position.set(0, 0.2, -0.3)
    group.add(glow, clip)
    return group
  }

  private makeKey(): void {
    // Straight below the middle of the shelf.
    this.keyAt.set(0, -0.66, -1.85)
    const ring = new Mesh(new TorusGeometry(0.17, 0.028, 8, 32), this.metal)
    ring.rotation.x = Math.PI / 2
    ring.position.z = -0.17
    const outline = new Shape().absarc(0, 0, 0.17, 0, Math.PI * 2)
    outline.holes.push(new Shape().absarc(0, 0.03, 0.07, 0, Math.PI * 2, true))
    const blade = new Shape().moveTo(-0.04, -0.14).lineTo(-0.04, -0.82).lineTo(0.03, -0.88).lineTo(0.08, -0.8).lineTo(0.05, -0.74).lineTo(0.1, -0.68).lineTo(0.05, -0.62).lineTo(0.09, -0.54).lineTo(0.04, -0.48).lineTo(0.04, -0.14)
    const settings = { depth: 0.03, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1, curveSegments: 20 }
    const key = new Group()
    for (const shape of [outline, blade]) key.add(new Mesh(new ExtrudeGeometry(shape, settings), this.steel))
    key.rotation.set(Math.PI / 2, 0.35, 0, 'YXZ')
    key.position.z = -0.46
    this.key.add(ring, key)
    this.key.scale.setScalar(0.78)
    this.world.add(this.key)
  }

  // --- drawing ---------------------------------------------------------------------------------------------------------

  private uniform(name: 'day' | 'sweep' | 'passing', value: number): void { this.house.uniforms[name]!.value = value }

  private target(): Placed {
    const stage = this.stage.root.getBoundingClientRect()
    const a = this.stage.area.getBoundingClientRect()
    return place(this.scene?.framing ?? 'opening', { left: a.left - stage.left, top: a.top - stage.top, width: a.width, height: a.height })
  }
  private resize(): void {
    const { width, height } = this.stage.root.getBoundingClientRect()
    if (width === 0 || height === 0) return
    this.renderer.setPixelRatio(this.sharp)
    this.renderer.setSize(width, height, false)
  }

  fit(): void {
    if (!this.scene) return
    this.resize()
    const to = this.target()
    const from = this.placed
    if (from && this.running && Math.abs(from.scale - to.scale) < 2) this.look(0, 0.25)
    else this.placed = to
    this.wake()
  }

  private readonly point = (e: PointerEvent): void => {
    if (!this.deep || e.pointerType !== 'mouse') return
    this.lean.toX = clamp(e.clientX / innerWidth, 0, 1) * 2 - 1
    this.lean.toY = clamp(e.clientY / innerHeight, 0, 1) * 2 - 1
    this.wake()
  }

  private readonly wake = (): void => {
    if (this.running || this.stopped || document.hidden || !this.seen) return
    this.running = true
    this.last = 0
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (time: number): void => {
    if (this.stopped || document.hidden || !this.seen) { this.running = false; return }
    const passed = this.last ? (time - this.last) / 1000 : 1 / 60
    this.last = time
    const seconds = Math.min(passed, 0.05)
    const busy = this.moves.tick(seconds)
    const twinkling = this.twinkle(seconds)
    let swinging = false
    const steps = Math.max(1, Math.round(seconds * 120))
    for (const cord of this.cords.values()) {
      if (!cord.group.visible) continue
      for (let i = 0; i < steps; i++) cord.step(1 / 120)
      swinging ||= !cord.still
    }
    const { lean } = this
    lean.x += (lean.toX - lean.x) * Math.min(1, seconds * 5)
    lean.y += (lean.toY - lean.y) * Math.min(1, seconds * 5)
    const leaning = Math.abs(lean.toX - lean.x) + Math.abs(lean.toY - lean.y) > 0.002
    try { this.render() } catch (error) { console.info('The moving house stopped, so the still one is shown.', error); return this.fail() }
    this.keepUp(passed * 1000)
    if (busy || twinkling || swinging || leaning) this.frame = requestAnimationFrame(this.tick)
    else this.running = false
  }

  /** If a quarter of the last frames were late, something is taken away, and never given back during a visit. */
  private keepUp(ms: number): void {
    if (ms > 250) return
    this.slow.push(ms)
    if (this.slow.length < 60) return
    const late = this.slow.filter((t) => t > 22).length
    const steady = this.slow.every((t) => t > 28 && t < 39)
    this.slow = []
    if (late < 15 || steady) return
    if (this.deep) this.setDeep(false)
    else if (this.sharp > 1.25) this.setSharp(1.25)
    else if (this.sharp > 1) this.setSharp(1)
  }

  private render(): void {
    const { renderer, camera } = this
    if (!this.lit) {
      for (const [lamp, level] of this.level) this.lights.get(lamp)!.uniforms.level!.value = level
      renderer.setRenderTarget(this.sum)
      renderer.setClearColor(0, 1)
      renderer.clear()
      renderer.render(this.sky, this.flat)
      renderer.setRenderTarget(null)
      this.lit = true
    }
    const placed = this.placed ?? this.target()
    const { width, height } = this.stage.root.getBoundingClientRect()
    camera.setViewOffset(WIDE * placed.scale, TALL * placed.scale, -placed.left, -placed.top, width, height)
    // The eye goes round the middle of the house, so that near and far slide past each other.
    const about = spot(EYE.middle)
    const back = spot(this.places.camera.at).sub(about)
    const [turn, tilt] = this.deep ? [this.lean.x * 0.045, this.lean.y * 0.016] : [0, 0]
    const up = new Vector3(0, 0, 1)
    const side = new Vector3().crossVectors(up, back).normalize()
    camera.position.copy(back.applyAxisAngle(side, -tilt).applyAxisAngle(up, turn)).add(about)
    camera.rotation.set(...this.places.camera.turn, 'ZYX')
    camera.rotateOnWorldAxis(side, -tilt)
    camera.rotateOnWorldAxis(up, turn)
    camera.updateMatrixWorld()
    const radius = Math.max(0.022, 0.8 / pixelsPer(placed))
    for (const cord of this.cords.values()) if (cord.group.visible) cord.draw(radius)
    renderer.setClearColor(0, 0)
    renderer.clear()
    renderer.render(this.world, camera)
  }

  private fail(): void { this.stop(); this.giveUp() }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    cancelAnimationFrame(this.frame)
    clearInterval(this.taking)
    removeEventListener('pointermove', this.point)
    document.removeEventListener('visibilitychange', this.wake)
    this.watch.disconnect()
    this.stage.frame.style.visibility = ''
    this.canvas.remove()
    this.sum.dispose()
    this.renderer.dispose()
  }
}

function gable(side: number, material: ShaderMaterial): Mesh {
  const outline = new Shape().moveTo(0, 0.06).lineTo(DEPTH, 0.06).lineTo(DEPTH, EAVE).lineTo(DEPTH / 2, RIDGE).lineTo(0, EAVE).lineTo(0, 0.06)
  const wall = new Mesh(new ExtrudeGeometry(outline, { depth: 0.12, bevelEnabled: false }), material)
  // Drawn in depth and height, then stood up: its thickness runs along x.
  wall.matrixAutoUpdate = false
  wall.matrix.makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)).setPosition(side < 0 ? -HALF : HALF - 0.12, 0, 0)
  return wall
}

export type { End }
