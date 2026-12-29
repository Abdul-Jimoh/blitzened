/** "Run me over": hands one page over, says what is happening while it happens, and shows a saved run when a new one can't be made. */
import type { Paper } from '../../core/types'
import type { Progress } from '../../keeper/visitor'
import type { Scene } from '../../story/scene'
import { writtenOn } from '../html'
import type { PageOutcome } from '../run-page'
import type { Change } from './picture'

interface House { show(scene: Scene, change: Change): void; papers(list: Paper[]): void }
type Line = { type: 'started' | 'waiting' } | { type: 'progress'; progress: Progress } | { type: 'outcome'; outcome: PageOutcome } | { type: 'instead'; why: string; outcome: PageOutcome }

const LAMPS = ['way-in', 'pet', 'heating', 'power', 'regular-bills', 'internet', 'game', 'water', 'owner-phone', 'boiler'] as const
const empty = (): Scene => ({ key: false, framing: 'papers', hangs: LAMPS.map((lamp) => ({ lamp, end: 'clip', level: 0 })) })
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', kind = ''): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { textContent: text, className: kind })

const PROBLEMS: Record<string, string> = {
  empty: 'There is nothing to go by yet. A few sentences are enough.',
  big: 'That is more than one page. Up to 8,000 characters, please.',
  kind: "That file isn't plain text, so the stand-in can't read it. Copy the words out of it and paste them here.",
}
/** The endings of files that are plain text. */
const PLAIN = /\.(?:txt|md|csv|eml)$/i
const BASICS: Record<string, string> = { 'way-in': 'getting in', heating: 'the heating', power: 'the power', internet: 'getting online', water: 'shutting off the water', 'regular-bills': 'the regular bills' }
const jobName = (id: string) => BASICS[id.replace('basic-', '')] ?? 'a job it found on your page'

export function runOver(house: House, start: { scene?: Scene; papers: Paper[]; sample: string; outline: string[] }, moves: () => boolean): void {
  const root = document.querySelector<HTMLElement>('.over')!
  const find = <T extends Element>(what: string) => root.querySelector<T>(what)!
  const form = find<HTMLFormElement>('[data-run]')
  const field = find<HTMLTextAreaElement>('#page')
  const file = find<HTMLInputElement>('#file')
  const drop = find<HTMLElement>('.drop')
  const wrong = find<HTMLElement>('.wrong')
  const progress = find<HTMLElement>('.progress')
  const says = find<HTMLElement>('[data-progress]')
  const live = find<HTMLElement>('[data-live]')
  const outcome = find<HTMLElement>('[data-outcome]')
  const button = find<HTMLButtonElement>('.main')
  let name = 'your-page.txt'
  button.disabled = false

  house.papers(start.papers)
  house.show(start.scene ?? empty(), { animate: false })

  const problem = (key: string | null) => { wrong.hidden = key === null; wrong.textContent = key === null ? '' : (PROBLEMS[key] ?? PROBLEMS.empty!) }
  const take = async (picked: File | undefined) => {
    if (!picked) return
    problem(null)
    if (picked.size > 40_000) return problem(PLAIN.test(picked.name) ? 'big' : 'kind')
    const text = await picked.text()
    if (/[\u0000-\u0008\u000E-\u001F\uFFFD]/.test(text)) return problem('kind')
    // The file's own name can say who somebody is, so only its ending is sent.
    name = `your-page${picked.name.match(PLAIN)?.[0].toLowerCase() ?? '.txt'}`
    field.value = text
    field.focus()
  }
  file.addEventListener('change', () => void take(file.files?.[0]))
  for (const what of ['dragover', 'dragleave', 'drop'] as const) {
    drop.addEventListener(what, (e) => {
      e.preventDefault()
      drop.classList.toggle('over', what === 'dragover')
      if (what === 'drop') void take(e.dataTransfer?.files[0])
    })
  }
  find<HTMLButtonElement>('[data-sample]').addEventListener('click', () => { problem(null); name = 'your-page.md'; field.value = start.sample; field.focus() })

  /** Adds headings under whatever is there, so nothing typed is lost, and puts the cursor behind the first. */
  const addLines = (lines: string[]) => {
    problem(null)
    const before = field.value.trimEnd()
    const from = before ? `${before}\n\n` : ''
    field.value = from + lines.map((l) => `${l} `).join('\n')
    field.focus({ preventScroll: true })
    const at = from.length + lines[0]!.length + 1
    field.setSelectionRange(at, at)
    field.scrollTop = field.scrollHeight
    inSight()
  }
  /** Moves the page only when the box isn't all there, and then to the line above it, so that no heading is left half under the bar. */
  const inSight = () => {
    const { top, bottom } = field.getBoundingClientRect()
    if (top < 120 || bottom > innerHeight - 20) find('.ask-for').scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  find<HTMLButtonElement>('[data-outline]').addEventListener('click', () => addLines(start.outline))

  /** A heading and its list, or nothing. */
  const listed = (kind: string, title: string, items: (string | Node)[][]) => {
    if (items.length === 0) return null
    const box = make('div', '', kind)
    const list = make('ul', '', 'also')
    for (const i of items) { const li = make('li'); li.append(...i); list.append(li) }
    box.append(make('h3', title), list)
    return box
  }

  const show = (o: PageOutcome, paper: Paper | undefined, why = '') => {
    progress.hidden = true
    outcome.hidden = false
    root.classList.add('shown')
    const words = (j: PageOutcome['jobs'][number]) => [make('b', `Day ${j.day}, ${j.ok ? 'covered' : 'stuck'}: `), `${j.title} ${j.said}`]
    // What stopped it is said at once. The rest is a list that opens.
    const stopped = o.jobs.find((j) => !j.ok)
    const stop = make('p')
    if (stopped) stop.append(...words(stopped))
    const jobs = make('details', '', 'more')
    const list = make('ul', '', 'also')
    for (const j of o.jobs) { const li = make('li'); li.append(...words(j)); list.append(li) }
    jobs.append(make('summary', `All ${o.jobs.length} jobs, day by day`), list)
    // An answer from the machines' last version has neither list.
    const missing = listed('missing', "What's missing", (o.missing ?? []).map((m) => [make('b', m.line), ` ${m.add}`]))
    const skipped = listed('skipped', 'Skipped, because the note gives no day', (o.skipped ?? []).map((s) => [s]))
    const own = !o.saved
    // Whoever has something to add keeps their words. They were never anywhere but on this screen and on the machine that was wiped.
    const tryAgain = own && (o.missing?.length || o.skipped?.length || o.score.startsWith('0 '))
    const again = make('p', '', 'row')
    if (tryAgain) {
      const add = make('button', 'Add it and try again', 'main')
      add.type = 'button'
      add.addEventListener('click', () => {
        const lines = (o.missing ?? []).map((m) => m.line)
        if (lines.length) addLines(lines)
        else { field.focus({ preventScroll: true }); inSight() }
      })
      again.append(add)
    }
    const page = make('pre', '', 'page-shown')
    // Made on the server, where everything in the page has been escaped.
    page.innerHTML = o.page
    const log = make('p', '', 'log')
    outcome.replaceChildren(...[
      why || o.saved ? make('p', [why, why ? 'Here is one that was run before.' : '', o.saved].filter(Boolean).join(' '), 'saved') : null,
      make('p', o.score, 'big-score'), make('p', o.says, 'says'), stopped ? stop : null, missing, skipped, tryAgain ? again : null, jobs, page, o.log.length ? log : null, make('p', o.words, 'hush'),
    ].filter((e) => e !== null))
    // A saved run that stands in for a new one brings its page only as shown here.
    const shown = paper ?? { name: o.scene.hangs.find((h) => h.paper)?.paper ?? 'page.txt', text: writtenOn(page) }
    house.papers([shown])
    house.show(o.scene, { animate: moves(), event: 'back' })
    outcome.tabIndex = -1
    outcome.focus({ preventScroll: true })
    outcome.scrollIntoView({ block: 'start', behavior: 'instant' })
    if (o.log.length) log.textContent = o.log.map((l) => `${l.what} ${l.at}`).join('. ') + '.'
    const reset = o.log.some((l) => l.what.startsWith('Machine reset'))
    if (!o.saved && !reset) log.textContent += ' The reset could not be confirmed, so the machine is reset again before anybody else uses it.'
    // Shown only because the log says that it happened.
    if (!o.saved && reset) {
      setTimeout(() => {
        page.classList.add('wiped')
        page.setAttribute('aria-label', 'Your page, now wiped')
        if (!tryAgain && field.value === paper?.text) field.value = ''
      }, 15_000)
    }
  }

  const run = async () => {
    problem(null)
    const text = field.value
    if (text.trim().length < 20) { problem('empty'); field.focus(); return }
    button.disabled = true
    outcome.hidden = true
    progress.hidden = false
    root.classList.add('shown')
    live.replaceChildren()
    says.textContent = 'Resetting the machine first, so that it knows nothing.'
    house.show(empty(), { animate: false })
    progress.scrollIntoView({ block: 'start', behavior: 'instant' })
    let done = false
    try {
      const res = await fetch('/api/run-me-over', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, text }) })
      if (res.status === 422) {
        progress.hidden = true
        problem((await res.json() as { problem: string }).problem)
        return
      }
      if (!res.ok || !res.body) throw new Error('no answer')
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let rest = ''
      for (;;) {
        const { value, done: end } = await reader.read()
        const lines = (rest + (value ?? '')).split('\n')
        rest = lines.pop() ?? ''
        for (const l of lines.filter(Boolean)) {
          const line = JSON.parse(l) as Line
          if (line.type === 'progress') tell(line.progress)
          if (line.type === 'outcome') { done = true; show(line.outcome, { name, text }) }
          if (line.type === 'instead') { done = true; show(line.outcome, undefined, line.why) }
        }
        if (end) break
      }
      if (!done) throw new Error('cut off')
    } catch {
      if (!done) await saved(document.querySelector<HTMLElement>('[data-saved]')?.dataset.saved, 'The line to the machine was lost.')
    } finally {
      button.disabled = false
      progress.hidden = true
    }
  }
  const tell = (p: Progress) => {
    if (p.step === 'ready') says.textContent = 'The machine is clean. Handing it your page.'
    if (p.step === 'reading') says.textContent = 'The stand-in is reading your page. This takes about a minute.'
    if (p.step === 'job') {
      says.textContent = 'The stand-in is trying to run your home on it.'
      const li = make('li')
      li.append(make('b', p.ok ? 'Covered: ' : 'Stuck: '), jobName(p.job))
      live.append(li)
    }
  }
  const saved = async (id: string | undefined, why = '') => {
    const res = await fetch(`/api/saved?run=${encodeURIComponent(id ?? '')}`).catch(() => null)
    if (!res?.ok) return
    const o = await res.json() as PageOutcome & { paper: Paper }
    show(o, o.paper, why)
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); void run() })
  root.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('[data-saved]')
    if (!a || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    void saved(a.dataset.saved)
  })
}
