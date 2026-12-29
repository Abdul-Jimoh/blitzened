/** Page building without a framework. Everything put into a template is escaped, unless it was made by a template itself. */
export class Html {
  constructor(readonly text: string) {}
  toString(): string { return this.text }
}
type Part = Html | string | number | false | null | undefined | Part[]

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!)
const show = (part: Part): string => (Array.isArray(part) ? part.map(show).join('') : part instanceof Html ? part.text : part === false || part === null || part === undefined ? '' : esc(String(part)))

export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(strings.reduce((out, s, i) => out + s + (i < parts.length ? show(parts[i]) : ''), ''))
}

/** Data for the page's script. "<" is written so that no text in it can close the element. */
export const jsonScript = (id: string, value: unknown): Html => new Html(`<script type="application/json" id="${id}">${JSON.stringify(value).replaceAll('<', '\\u003c')}</script>`)

const pattern = (quote: string) => quote.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['\u2018\u2019]/g, "['\u2018\u2019]").replace(/["\u201C\u201D]/g, '["\u201C\u201D]').replace(/[-\u2010-\u2015]/g, '[-\u2010-\u2015]').replace(/\s+/g, '\\s+')

/** A paper's text with the quoted lines marked. */
export function marked(text: string, quotes: string[]): Html {
  const spans = quotes.filter((q) => q.trim()).flatMap((q) => {
    const m = text.match(new RegExp(pattern(q)))
    return m?.index === undefined ? [] : [{ from: m.index, to: m.index + m[0].length }]
  }).sort((a, b) => a.from - b.from)
  let at = 0
  let out = ''
  for (const { from, to } of spans) {
    if (to <= at) continue
    const start = Math.max(from, at)
    out += `${esc(text.slice(at, start))}<mark><span class="hush">quoted line: </span>${esc(text.slice(start, to))}</mark>`
    at = to
  }
  return new Html(out + esc(text.slice(at)))
}

/** The little that is needed of a browser's element, so that this can be tested without a browser. */
export interface Shown { cloneNode(deep: true): unknown; querySelectorAll(what: string): Iterable<{ remove(): void }>; readonly textContent: string | null }

/** The other way round: what is written on a marked paper that is on the screen, without the words that go with each mark for screen readers. */
export function writtenOn(paper: Shown): string {
  const copy = paper.cloneNode(true) as Shown
  for (const e of copy.querySelectorAll('.hush')) e.remove()
  return copy.textContent ?? ''
}
