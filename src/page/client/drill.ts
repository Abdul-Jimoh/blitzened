/** The story: twelve bulbs, one step on screen at a time, and an answer that lights the house again. */
import type { Paper, StuckKind } from '../../core/types'
import { answers } from '../../story/question'
import type { Scene, StepKind } from '../../story/scene'
import type { Change } from './picture'
import type { Snow } from './snow'
import type { Sound } from './sound'
import { listenIn } from './voice'

const one = <T extends Element>(what: string, within: ParentNode = document) => within.querySelector<T>(what)
const all = <T extends Element>(what: string, within: ParentNode = document) => [...within.querySelectorAll<T>(what)]
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

interface StepData { id: string; kind: StepKind; day?: number; scene: Scene; after?: true; said: string[] }
export interface StoryData { steps: StepData[]; end: string[]; coped: number; copes?: number; papers: Paper[]; question?: { what: string; kind: StuckKind } }
interface House { show(scene: Scene, change: Change): void; papers(list: Paper[]): void; fit(): void; voice(level: number | null): void }
type Moment = 'accident' | 'stop' | 'day' | 'filed' | 'end' | 'still'

export function drill(house: House, data: StoryData, { snow, sound, still }: { snow: Snow; sound: Sound; still: () => boolean }): { heard: () => void } {
  const root = one<HTMLElement>('.drill')!
  const sections = all<HTMLElement>('.step', root)
  const after = one<HTMLElement>('#after', root)!
  const controls = one<HTMLElement>('.controls', root)!
  const garland = one<HTMLElement>('.garland', root)!
  const bulbs = all<HTMLButtonElement>('button', garland)
  const spoken = one<HTMLElement>('.spoken', root)!
  const status = one<HTMLElement>('[data-status]', root)!
  const button = (name: string) => one<HTMLButtonElement>(`[data-go="${name}"]`, controls)!
  const small = matchMedia('(max-width: 37.49rem) and (max-height: 26.29rem)')
  const here = () => sections.filter((s) => !after.contains(s) || !after.hidden)
  const sceneOf = (s: HTMLElement) => data.steps.find((x) => x.id === s.dataset.step) ?? (s.dataset.step === 'end' ? data.steps.at(-1) : undefined)
  let now = -1
  /** Counts up whenever the playing starts or stops, so that an old one knows it is over. */
  let turn = 0
  let playing = false
  let quiet = false
  let speech: Promise<void> = Promise.resolve()
  let soon: number | undefined

  const measure = () => {
    const card = one<HTMLElement>('.step.now .card', root)
    if (!card || small.matches) return
    root.style.setProperty('--folder', `${Math.round(innerHeight - card.getBoundingClientRect().top)}px`)
    const title = one<HTMLElement>('.title', root)
    if (title) root.style.setProperty('--headline', `${Math.round(title.offsetHeight)}px`)
    house.fit()
  }

  /** Where a day's bulb leads: the day itself, or the same day once the question is answered. */
  const sectionOf = (day: number) => here().find((s) => s.id === `day-${day}` || s.id === `then-day-${day}`)
  const light = (section: HTMLElement, step: StepData | undefined) => {
    const held = step?.after ? data.copes ?? data.coped : data.coped
    const reached = step?.day ?? (step?.kind === 'question' ? data.coped + 1 : 0)
    bulbs.forEach((b, i) => {
      const day = i + 1
      const state = day > reached ? '' : day <= held ? 'held' : 'stuck'
      b.dataset.lit = state
      one<HTMLElement>('[data-state]', b)!.textContent = state === 'held' ? ', covered' : state ? ', stuck' : ', not reached'
      const to = sectionOf(day)
      b.disabled = !to
      if (to === section) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current')
    })
  }

  const noises = (what: Moment, jumped: boolean) => {
    const at = sections.indexOf(here()[now]!)
    const stopped = sections.findIndex((s) => s.dataset.step === `day-${data.coped + 1}`)
    const filed = sections.findIndex((s) => s.dataset.step === 'filed')
    sound.wind(stopped < 0 || at < stopped || (filed >= 0 && at >= filed))
    if (what === 'filed' || what === 'end') snow.celebrate(what === 'end' ? 7 : 5)
    if (what === 'accident') snow.gust()
    if (jumped) return
    if (what === 'accident') sound.effect('reindeer', 0.1, 0.9)
    if (what === 'filed') { sound.effect('clip'); sound.effect('filed', 0.35) }
    if (what === 'day') { sound.effect('paper', 0.4); sound.effect('lamp', 1.05) }
    if (what === 'stop') sound.effect('out', 2)
  }

  const enter = (next: number) => {
    const list = here()
    const section = list[next]
    if (!section || (next === now && section.classList.contains('now'))) return
    const jumped = Math.abs(next - now) !== 1 || next < now
    now = next
    for (const s of sections) s.classList.toggle('now', s === section)
    root.classList.toggle('at-start', section.dataset.step === 'start')
    const step = sceneOf(section)
    light(section, step)
    measure()
    if (step) {
      const event = step.kind === 'accident' ? 'accident' : step.kind === 'filed' ? 'filed' : step.kind === 'day' && step.scene.hangs.some((h) => h.end === 'clip') && !step.after ? 'stop' : 'day'
      house.show(step.scene, { animate: !jumped && !still(), event })
      if (!quiet) noises(section.dataset.step === 'end' ? 'end' : event === 'day' && step.kind !== 'day' ? 'still' : event, jumped)
    }
    button('back').disabled = next === 0
    // Only an answer leads on from the question, so that is the one thing to do there.
    const last = next === list.length - 1
    button('next').hidden = button('play').hidden = last
    // The story's last screen leads to the doors.
    one<HTMLElement>('a.main', controls)!.hidden = section.dataset.step !== 'end'
    if (quiet) return
    status.textContent = all('.card > :is(.date, h2, .said)', section).map((e) => e.textContent).join(' ')
    // Somebody who scrolls past five days wants to hear only the last.
    clearTimeout(soon)
    sound.hush()
    const lines = section.dataset.step === 'end' ? data.end : step?.said ?? []
    speech = new Promise((done) => { soon = window.setTimeout(() => void sound.say(lines).then(done), jumped ? 450 : 250) })
  }

  /** The step whose words belong on screen: the one that the middle of the window is in. */
  const look = () => {
    if (small.matches) return
    const middle = innerHeight * 0.55
    enter(Math.max(0, here().findLastIndex((s) => s.getBoundingClientRect().top <= middle)))
  }
  const go = (to: number) => {
    const list = here()
    const section = list[Math.min(list.length - 1, Math.max(0, to))]
    if (!section) return
    const top = section.getBoundingClientRect().top + scrollY - (section.dataset.step === 'start' ? innerHeight : innerHeight * 0.45)
    scrollTo({ top: Math.max(0, top), behavior: 'instant' })
    look()
  }
  const stop = () => {
    turn++
    playing = false
    button('play').textContent = 'Play all days'
    point()
  }
  /** When the story waits and nobody moves for a second, a hand shows the two buttons that go on. Whoever has used one doesn't need it. */
  const hand = one<SVGElement>('.hand', controls)!
  let known = false
  let idle: number | undefined
  let shown: Animation[] = []
  const point = () => {
    clearTimeout(idle)
    for (const a of shown) a.cancel()
    shown = []
    hand.toggleAttribute('hidden', true)
    if (known || playing || small.matches) return
    idle = window.setTimeout(() => {
      const kind = here()[now]?.dataset.step
      if (root.classList.contains('speaking') || !kind || ['start', 'question', 'end'].includes(kind)) return
      hand.toggleAttribute('hidden', false)
      const from = controls.getBoundingClientRect()
      const spots = [button('next'), button('play')].filter((b) => b.offsetWidth > 0).map((b) => { const r = b.getBoundingClientRect(); return { b, x: r.left - from.left + r.width * 0.72, y: r.top - from.top + r.height * 0.5 } })
      const [a, b = a!] = spots
      if (!a) return
      const at = (s: { x: number; y: number }, scale = 1, away = 0) => `translate(${s.x + away}px, ${s.y + away}px) scale(${scale})`
      const ring = (s: { b: HTMLElement }, peak: number, time: KeyframeAnimationOptions) => s.b.animate([{ boxShadow: '0 0 0 0 rgb(255 203 102 / 0)', offset: 0 }, { boxShadow: '0 0 0 0 rgb(255 203 102 / .9)', offset: peak }, { boxShadow: '0 0 0 .8rem rgb(255 203 102 / 0)', offset: peak + 0.16 }, { boxShadow: '0 0 0 0 rgb(255 203 102 / 0)', offset: 1 }], time)
      // With the house still, the hand only rests on the button.
      if (still()) { hand.style.transform = at(a); return }
      const time = { duration: 4200, iterations: Infinity, easing: 'ease-in-out' }
      shown = [hand.animate([
        { transform: at(a, 1, 26), opacity: 0, offset: 0 }, { transform: at(a), opacity: 1, offset: 0.12 }, { transform: at(a, 0.84), offset: 0.18 }, { transform: at(a), offset: 0.24 }, { transform: at(a), offset: 0.4 },
        { transform: at(b), offset: 0.56 }, { transform: at(b, 0.84), offset: 0.62 }, { transform: at(b), offset: 0.68 }, { transform: at(b), opacity: 1, offset: 0.88 }, { transform: at(b, 1, 14), opacity: 0, offset: 1 },
      ], time), ring(a, 0.18, time), ...(b === a ? [] : [ring(b, 0.62, time)])]
    }, 1000)
  }
  for (const what of ['pointermove', 'pointerdown', 'keydown', 'scroll'] as const) addEventListener(what, () => point(), { passive: true })

  const play = async () => {
    const mine = ++turn
    playing = true
    pushed = 0
    point()
    button('play').textContent = 'Pause'
    while (now < here().length - 1) {
      const words = all('.card > :is(.date, h2, .said, .quote)', here()[now]!).reduce((n, e) => n + (e.textContent ?? '').length, 0)
      await Promise.all([wait(now === 0 ? 0 : 1500 + Math.min(words, 230) * 42), speech.then(() => wait(500))])
      if (mine !== turn) return
      go(now + 1)
      // The question waits for an answer.
      if (here()[now]?.dataset.step === 'question') break
    }
    if (mine === turn) stop()
  }

  controls.addEventListener('click', (e) => {
    if ((e.target as Element).closest('button')) known = true
    switch ((e.target as Element).closest<HTMLButtonElement>('button')?.dataset.go) {
      case 'back': stop(); go(now - 1); break
      case 'next': stop(); go(now + 1); break
      case 'play': if (playing) stop(); else { go(now + 1); void play() }
    }
  })
  garland.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button')
    const to = b && sectionOf(Number(b.dataset.day))
    if (to) { stop(); go(here().indexOf(to)) }
  })
  garland.addEventListener('keydown', (e) => {
    const open = bulbs.filter((b) => !b.disabled)
    const at = open.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: open.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    open[Math.min(open.length - 1, Math.max(0, to))]?.focus()
  })
  // A list that opens makes the words taller.
  for (const d of all('details', root)) d.addEventListener('toggle', measure)
  for (const a of all<HTMLElement>('[data-play]', root)) {
    a.addEventListener('click', (e) => {
      e.preventDefault()
      const loud = a.dataset.play === 'sound'
      if (loud) sound.begin(); else if (sound.on) sound.end()
      if (!loud) { go(1); if (!still()) void play(); return }
      // The narrator begins on this screen, and the story goes on when the first line has been said.
      speech = sound.say(data.steps[0]!.said)
      void play()
    })
  }
  // Somebody who really scrolls, or uses the words on screen, takes over from the playing. A trackpad that is only touched doesn't.
  let pushed = 0
  let touched = 0
  addEventListener('wheel', (e) => { if (playing && (pushed += Math.abs(e.deltaY)) > 60) stop() }, { passive: true })
  addEventListener('touchstart', (e) => { touched = e.touches[0]?.clientY ?? 0 }, { passive: true })
  addEventListener('touchmove', (e) => { if (playing && Math.abs((e.touches[0]?.clientY ?? 0) - touched) > 24) stop() }, { passive: true })
  addEventListener('pointerdown', (e) => { if (playing && (e.target as Element).closest?.('.card') && !(e.target as Element).closest?.('[data-play]')) stop() }, { passive: true })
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
      wrong.textContent = `That doesn't give the stand-in ${data.question.what}.`
      field.setAttribute('aria-invalid', 'true')
      field.focus()
      return measure()
    }
    field.removeAttribute('aria-invalid')
    after.hidden = false
    const paper = { name: 'your-answer.md', text: `The question: ${one('.question', root)?.textContent}\n\n${field.value.trim()}` }
    for (const s of data.steps) if (s.after) for (const h of s.scene.hangs) if (h.paper === paper.name) h.quote = field.value.trim()
    house.papers([...data.papers, paper])
    field.blur()
    go(now + 1)
    if (!still() || sound.on) void play()
  }
  form?.addEventListener('submit', (e) => { e.preventDefault(); file() })
  one<HTMLButtonElement>('[data-fill]', root)?.addEventListener('click', (e) => {
    field!.value = (e.currentTarget as HTMLElement).dataset.fill ?? ''
    wrong!.hidden = true
    field!.focus()
  })
  if (form && field) listenIn(form, field, (level) => house.voice(level), measure)

  /** The narrator's words, above the buttons, for as long as they are being said. */
  sound.caption = (words) => {
    if (spoken.textContent === words) return
    spoken.textContent = words
    root.classList.toggle('speaking', words !== '')
    measure()
    if (words === '') point()
  }
  /** With the house still, going on by itself is only wanted together with sound. */
  const heard = () => root.classList.toggle('calm', still() && !sound.on)

  house.papers(data.papers)
  controls.hidden = garland.hidden = false
  heard()
  let asked = false
  addEventListener('scroll', () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; look() }) } }, { passive: true })
  addEventListener('resize', () => { look(); measure() })
  void document.fonts?.ready.then(measure)
  quiet = true
  root.classList.add('at-start')
  look()
  quiet = false
  stop()
  return { heard }
}
