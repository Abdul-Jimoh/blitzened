import type { Paper, StuckKind } from '../../core/types'
import { answers } from '../../story/question'
import type { Scene, StepKind } from '../../story/scene'
import type { Without } from '../take-out-page'
import { type Change, loadPlaces, type Picture, type Stage, stageIn } from './picture'
import { runOver } from './over'
import { Still } from './still'
import { listenIn } from './voice'

const one = <T extends Element>(what: string, within: ParentNode = document) => within.querySelector<T>(what)
const all = <T extends Element>(what: string, within: ParentNode = document) => [...within.querySelectorAll<T>(what)]
const dataIn = <T>(id: string): T | null => { const e = document.getElementById(id); return e ? JSON.parse(e.textContent ?? 'null') as T : null }

const calm = matchMedia('(prefers-reduced-motion: reduce)')
const CHOICE = 'picture'
const remembered = () => { try { return localStorage.getItem(CHOICE) } catch { return null } }
const remember = (value: string) => { try { localStorage.setItem(CHOICE, value) } catch { /* a private window keeps nothing */ } }

/** Whether movement is wanted at all. The device's own setting counts until somebody chooses here. */
const wantsStill = () => (remembered() ?? (calm.matches ? 'still' : 'moving')) === 'still'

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
    if ('requestIdleCallback' in window) requestIdleCallback(begin, { timeout: 1500 })
    else setTimeout(begin, 300)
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
    if (this.scene) picture.show(this.scene, { animate: false })
  }

  papers(list: Paper[]): void { this.known = list; this.picture?.papers(list) }
  show(scene: Scene, change: Change): void { this.scene = scene; this.picture?.show(scene, change) }
  fit(): void { this.picture?.fit() }
  voice(level: number | null): void { this.picture?.voice?.(level) }
}

interface StepData { id: string; kind: StepKind; day?: number; scene: Scene; after?: true }
interface StoryData { steps: StepData[]; papers: Paper[]; question?: { what: string; kind: StuckKind }; days: number }

function drill(house: House, data: StoryData): void {
  const root = one<HTMLElement>('.drill')!
  const sections = all<HTMLElement>('.step', root)
  const after = one<HTMLElement>('#after', root)!
  const controls = one<HTMLElement>('.controls', root)!
  const list = one<HTMLOListElement>('#all-days', root)!
  const status = one<HTMLElement>('[data-status]', root)!
  const button = (name: string) => one<HTMLButtonElement>(`[data-go="${name}"]`, controls)!
  const small = matchMedia('(max-width: 37.49rem) and (max-height: 26.25rem)')
  const here = () => sections.filter((s) => !after.contains(s) || !after.hidden)
  const sceneOf = (s: HTMLElement) => data.steps.find((x) => x.id === s.dataset.step) ?? (s.dataset.step === 'end' ? data.steps.at(-1) : undefined)
  let now = -1
  let playing: number | undefined
  let quiet = false

  const measure = () => {
    const card = one<HTMLElement>('.step.now .card', root)
    if (!card || small.matches) return
    const fromBelow = innerHeight - card.getBoundingClientRect().top
    root.style.setProperty('--folder', `${Math.round(fromBelow)}px`)
    const title = one<HTMLElement>('.title', root)
    if (title) root.style.setProperty('--headline', `${Math.round(title.offsetHeight)}px`)
    house.fit()
  }

  const enter = (next: number) => {
    const list_ = here()
    const section = list_[next]
    if (!section || (next === now && section.classList.contains('now'))) return
    const jumped = Math.abs(next - now) !== 1 || next < now
    now = next
    for (const s of sections) s.classList.toggle('now', s === section)
    root.classList.toggle('at-start', section.dataset.step === 'start')
    const step = sceneOf(section)
    measure()
    if (step) {
      const event = step.kind === 'accident' ? 'accident' : step.kind === 'filed' ? 'filed' : step.kind === 'day' && step.scene.hangs.some((h) => h.end === 'clip') && !step.after ? 'stop' : 'day'
      house.show(step.scene, { animate: !jumped && !wantsStill(), event })
    }
    button('back').disabled = next === 0
    button('next').disabled = next === list_.length - 1
    for (const b of all<HTMLButtonElement>('button', list)) { if (b.dataset.to === section.id) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current') }
    if (!quiet) status.textContent = `${one('h1, h2', section)?.textContent ?? ''}. ${one('.job', section)?.textContent ?? ''}`
  }

  /** The step whose words belong on screen: the one that the middle of the window is in. */
  const look = () => {
    if (small.matches) return
    const middle = innerHeight * 0.55
    const at = here().findLastIndex((s) => s.getBoundingClientRect().top <= middle)
    enter(Math.max(0, at))
  }
  const go = (to: number) => {
    const list_ = here()
    const section = list_[Math.min(list_.length - 1, Math.max(0, to))]
    if (!section) return
    const top = section.getBoundingClientRect().top + scrollY - (section.dataset.step === 'start' ? innerHeight : innerHeight * 0.45)
    scrollTo({ top: Math.max(0, top), behavior: 'instant' })
    look()
  }
  const stop = () => {
    clearTimeout(playing)
    playing = undefined
    button('play').textContent = 'Play'
  }
  const play = () => {
    stop()
    if (now >= here().length - 1) return
    button('play').textContent = 'Pause'
    const words = (one('.now .card', root)?.textContent ?? '').replace(/In the picture:[^]*$/, '').length
    playing = window.setTimeout(() => {
      go(now + 1)
      // The question waits for an answer.
      if (here()[now]?.dataset.step === 'question') stop()
      else play()
    }, 1200 + Math.min(words, 220) * 55)
  }

  for (const s of sections.filter((x) => x.dataset.step !== 'end')) {
    const item = document.createElement('li')
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: nameOf(s) })
    b.dataset.to = s.id
    item.append(b)
    item.hidden = after.contains(s) && after.hidden
    list.append(item)
  }
  const days = (open: boolean) => { list.hidden = !open; button('all').setAttribute('aria-expanded', String(open)) }

  controls.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button')
    if (!b) return
    if (b.dataset.to) { stop(); days(false); go(here().findIndex((s) => s.id === b.dataset.to)); button('all').focus(); return }
    switch (b.dataset.go) {
      case 'back': stop(); go(now - 1); break
      case 'next': stop(); go(now + 1); break
      case 'all': stop(); days(Boolean(list.hidden)); break
      case 'play': if (playing) stop(); else { go(now + 1); play() }
    }
  })
  list.addEventListener('keydown', (e) => {
    const buttons = all<HTMLButtonElement>('li:not([hidden]) button', list)
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    buttons[Math.min(buttons.length - 1, Math.max(0, to))]?.focus()
  })
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !list.hidden) { days(false); button('all').focus() } })
  // A list that opens makes the folder taller.
  for (const d of all('details', root)) d.addEventListener('toggle', () => measure())
  one('[data-play]', root)?.addEventListener('click', (e) => { e.preventDefault(); go(1); if (!wantsStill()) play() })
  // Any hand on the page takes over from the playing.
  for (const what of ['wheel', 'touchmove', 'pointerdown'] as const) addEventListener(what, (e) => { if (playing && !(e.target as Element).closest?.('.controls, [data-play]')) stop() }, { passive: true })
  // Tabbing into words that aren't showing brings them forward.
  root.addEventListener('focusin', (e) => {
    const s = (e.target as Element).closest<HTMLElement>('.step')
    const at = s ? here().indexOf(s) : -1
    if (at >= 0 && at !== now && !small.matches) go(at)
  })

  const form = one<HTMLFormElement>('[data-answer]', root)
  const field = one<HTMLTextAreaElement>('#answer', root)
  const wrong = form && one<HTMLElement>('.wrong', form)
  const file = () => {
    if (!data.question || !field || !wrong) return
    const good = answers(data.question, field.value)
    wrong.hidden = good
    if (!good) {
      wrong.textContent = `That doesn't give me ${data.question.what}.`
      field.setAttribute('aria-invalid', 'true')
      field.focus()
      return measure()
    }
    field.removeAttribute('aria-invalid')
    after.hidden = false
    for (const li of all<HTMLLIElement>('li', list)) li.hidden = false
    const paper = { name: 'your-answer.md', text: `The question: ${one('.question', root)?.textContent}\n\n${field.value.trim()}` }
    for (const s of data.steps) if (s.after) for (const h of s.scene.hangs) if (h.paper === paper.name) h.quote = field.value.trim()
    house.papers([...data.papers, paper])
    field.blur()
    go(now + 1)
    if (!wantsStill()) play()
    status.textContent = `Filed. The paper holds it now. ${one('.filed .job', root)?.textContent ?? ''}`
  }
  form?.addEventListener('submit', (e) => { e.preventDefault(); file() })
  one<HTMLButtonElement>('[data-fill]', root)?.addEventListener('click', (e) => {
    field!.value = (e.currentTarget as HTMLElement).dataset.fill ?? ''
    wrong!.hidden = true
    field!.focus()
  })
  if (form && field) listenIn(form, field, (level) => house.voice(level), measure)

  house.papers(data.papers)
  controls.hidden = false
  root.classList.toggle('calm', wantsStill())
  let asked = false
  addEventListener('scroll', () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; look() }) } }, { passive: true })
  addEventListener('resize', () => { look(); measure() })
  void document.fonts?.ready.then(measure)
  quiet = true
  root.classList.add('at-start')
  look()
  quiet = false
  stop()
}

function nameOf(section: HTMLElement): string {
  switch (section.dataset.step) {
    case 'start': return 'Before'
    case 'accident': return 'The accident'
    case 'stop': return 'Where it stops'
    case 'question': return 'The question'
    case 'filed': return 'Answered'
    default: return `Day ${section.id.replace(/\D/g, '')}`
  }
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
  if (form && field) listenIn(form, field, (level) => house.voice(level), () => {})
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
if (stage) {
  const house = new House(stage)
  const choice = one<HTMLElement>('.picture-choice')
  const which = one<HTMLButtonElement>('[data-picture]')
  if (choice && which) {
    choice.hidden = false
    which.textContent = `Picture: ${wantsStill() ? 'still' : 'moving'}`
    which.addEventListener('click', () => { remember(wantsStill() ? 'moving' : 'still'); location.reload() })
  }
  const story = dataIn<StoryData>('story')
  const out = dataIn<{ scene: Scene; papers: Paper[] }>('out')
  const over = dataIn<{ scene?: Scene; papers: Paper[]; sample: string }>('over')
  if (story) drill(house, story)
  if (out) takeOut(house, out)
  if (over) runOver(house, over, () => !wantsStill())
  const own = dataIn<{ scene: Scene; papers: Paper[] }>('owner')
  if (own) owner(house, own)
  void house.start()
}
