import type { Paper, StuckKind } from '../../core/types'
import { tidyAnswer } from '../../story/question'
import type { Scene } from '../../story/scene'
import type { Without } from '../take-out-page'
import { drill, type StoryData } from './drill'
import { runOver } from './over'
import { type Change, loadPlaces, type Picture, type Stage, stageIn } from './picture'
import { choose, lightsOn, type Switch, wants } from './settings'
import { Snow } from './snow'
import { Sound } from './sound'
import { Still } from './still'
import { listenIn } from './voice'

const one = <T extends Element>(what: string, within: ParentNode = document) => within.querySelector<T>(what)
const all = <T extends Element>(what: string, within: ParentNode = document) => [...within.querySelectorAll<T>(what)]
const dataIn = <T>(id: string): T | null => { const e = document.getElementById(id); return e ? JSON.parse(e.textContent ?? 'null') as T : null }

const wantsStill = () => !wants('picture')
const snow = new Snow()
const sound = new Sound()
snow.opened = () => sound.effect('firework', 0, 0.5)

/** Shows the house, still at first, and changes to the moving one when that has proved itself quick enough. */
class House {
  private picture: Picture | undefined
  private scene: Scene | undefined
  private known: Paper[] = []
  private still: Still | undefined

  constructor(private readonly stage: Stage) {}

  async start(): Promise<void> {
    const places = await loadPlaces()
    const size = this.stage.area.getBoundingClientRect().height * devicePixelRatio > 1300 ? 'large' : 'small'
    this.still = new Still(this.stage, places, size)
    this.use(this.still)
    const fit = () => this.picture?.fit()
    new ResizeObserver(fit).observe(this.stage.area)
    addEventListener('resize', fit)
    if (wantsStill() || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
    const begin = () => void this.move(places, size)
    const soon = () => { if ('requestIdleCallback' in window) requestIdleCallback(begin, { timeout: 1500 }); else setTimeout(begin, 300) }
    if (this.stage.root.offsetHeight > 0) return soon()
    // A house that isn't on the screen can't be tried out for speed, so that waits until it is.
    const seen = new ResizeObserver(() => { if (this.stage.root.offsetHeight > 0) { seen.disconnect(); soon() } })
    seen.observe(this.stage.root)
  }

  private async move(places: Awaited<ReturnType<typeof loadPlaces>>, size: 'small' | 'large'): Promise<void> {
    try {
      const { moving } = await import('./moving')
      const picture = await moving(this.stage, places, size, () => this.still && this.use(this.still))
      if (picture && !wantsStill()) this.use(picture)
      else picture?.stop()
    } catch (error) {
      // The still house is already there, and says the same.
      console.info('The moving house could not start, so the still one is shown.', error)
    }
  }

  private use(picture: Picture): void {
    this.picture?.stop()
    this.picture = picture
    picture.papers(this.known)
    picture.festive(lightsOn())
    if (this.scene) picture.show(this.scene, { animate: false })
  }

  papers(list: Paper[]): void { this.known = list; this.picture?.papers(list) }
  show(scene: Scene, change: Change): void { this.scene = scene; this.picture?.show(scene, change) }
  fit(): void { this.picture?.fit() }
  festive(on: boolean): void { this.picture?.festive(on) }
  voice(level: number | null): void { this.picture?.voice?.(level) }
}

/** Papers can be taken out without leaving the page. The addresses are the same ones the links have. */
function takeOut(house: House, start: { scene: Scene; papers: Paper[] }): void {
  house.papers(start.papers)
  house.show(start.scene, { animate: false })
  const root = one<HTMLElement>('.out')!
  let latest = 0
  const names = () => new URLSearchParams(location.search).getAll('without')
  const address = (list: string[]) => (list.length ? `/take-a-page-out?${list.map((n) => `without=${encodeURIComponent(n)}`).join('&')}` : '/take-a-page-out')
  const update = async (event: 'out' | 'back') => {
    const turn = ++latest
    const res = await fetch(`/api/without${location.search}`).catch(() => null)
    if (!res?.ok) return location.reload()
    const now = await res.json() as Without
    if (turn !== latest) return
    for (const e of all('[data-score]', root)) e.textContent = `${now.daysCoped} of ${now.days} days`
    one('[data-says]', root)!.textContent = now.says
    one('[data-words]', root)!.textContent = now.words
    one('[data-short]', root)!.textContent = now.short
    one('[data-lost]', root)!.replaceChildren(...now.lost.map((l) => {
      const li = document.createElement('li')
      li.append(Object.assign(document.createElement('b'), { textContent: `Day ${l.day}: ` }), l.title + (l.nobodyKnows ? ' Nobody knows.' : ''))
      return li
    }))
    for (const li of all<HTMLElement>('[data-name]', root)) {
      const name = li.dataset.name!
      const out = now.without.includes(name)
      li.classList.toggle('gone', out)
      const a = one<HTMLAnchorElement>('[data-toggle]', li)!
      a.firstChild!.textContent = out ? 'Put it back' : 'Take it out'
      a.href = address(out ? now.without.filter((n) => n !== name) : [...now.without, name])
    }
    house.show(now.scene, { animate: !wantsStill(), event })
    sound.effect(event === 'out' ? 'paper' : 'clip')
    sound.effect(event === 'out' && now.lost.length > 0 ? 'out' : 'lamp', 0.4)
  }
  root.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('[data-toggle]')
    if (!a || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    const back = names().includes(a.dataset.toggle!)
    history.pushState(null, '', a.href)
    void update(back ? 'back' : 'out')
  })
  root.addEventListener('keydown', (e) => { if (e.key === ' ' && (e.target as Element).matches('[data-toggle]')) { e.preventDefault(); (e.target as HTMLElement).click() } })
  addEventListener('popstate', () => void update('back'))
}

/** The owner's own question. Sending it is an ordinary form; only the voice and the light need a script. */
function owner(house: House, start: { scene: Scene; papers: Paper[] }): void {
  house.papers(start.papers)
  house.show(start.scene, { animate: false })
  const form = one<HTMLFormElement>('[data-owner]')
  const field = one<HTMLTextAreaElement>('#answer')
  if (form && field) listenIn(form, field, (level) => house.voice(level), () => {}, (open) => sound.microphone(open), (words) => tidyAnswer({ what: form.dataset.what ?? '', kind: form.dataset.kind as StuckKind }, words))
}

/** A paper opens over the page instead of leading away from it. */
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('[data-paper]')
  const dialog = a && document.getElementById(`paper-${a.dataset.paper}`) as HTMLDialogElement | null
  if (!dialog?.showModal || e.metaKey || e.ctrlKey) return
  e.preventDefault()
  dialog.showModal()
})
for (const d of all<HTMLDialogElement>('dialog.paper')) d.addEventListener('click', (e) => { if (e.target === d) d.close() })

const menu = one<HTMLDetailsElement>('.menu')
addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu?.open) { menu.open = false; one<HTMLElement>('summary', menu)?.focus() } })
addEventListener('pointerdown', (e) => { if (menu?.open && !menu.contains(e.target as Node)) menu.open = false })

const stage = stageIn(document)
const house = stage && new House(stage)

/** The switches in the menu, and the one button that turns all sound on and off. */
const speaker = one<HTMLButtonElement>('[data-sound]')
const switches = one<HTMLElement>('.switches')
const switchOf = (key: Switch) => one<HTMLButtonElement>(`[data-switch="${key}"]`)
const settle = () => {
  document.documentElement.classList.toggle('dull', !lightsOn())
  if (wants('festive') && !one('.out')) snow.begin(); else snow.end()
  for (const key of ['music', 'narrator', 'festive', 'picture'] as const) switchOf(key)?.setAttribute('aria-checked', String(wants(key)))
}
const press = (key: Switch) => {
  const on = !wants(key)
  choose(key, on)
  settle()
  if (key === 'music' || key === 'narrator') {
    // Asking for music is asking for sound.
    if (on && !sound.on) sound.begin()
    else if (key === 'music') sound.music()
    else if (!on) sound.hush()
  }
  if (key === 'festive') house?.festive(on)
  if (key === 'picture') location.reload()
}

const story = dataIn<StoryData>('story')
if (house && story) drill(house, story, { snow, sound, still: wantsStill })
sound.changed = (on) => { speaker?.setAttribute('aria-pressed', String(on)) }
if (speaker && switches) {
  speaker.hidden = switches.hidden = false
  speaker.addEventListener('click', () => (sound.on ? sound.end() : sound.begin()))
  switches.addEventListener('click', (e) => {
    const key = (e.target as Element).closest<HTMLButtonElement>('[data-switch]')?.dataset.switch
    if (key) press(key as Switch)
  })
  menu?.addEventListener('toggle', () => void sound.narrated().then((there) => { switchOf('narrator')!.parentElement!.hidden = !there }), { once: true })
}
settle()

if (house) {
  const out = dataIn<{ scene: Scene; papers: Paper[] }>('out')
  const over = dataIn<{ scene?: Scene; papers: Paper[]; sample: string; outline: string[] }>('over')
  const own = dataIn<{ scene: Scene; papers: Paper[] }>('owner')
  if (out) takeOut(house, out)
  if (over) runOver(house, over, () => !wantsStill())
  if (own) owner(house, own)
  void house.start()
}
sound.carryOn()
