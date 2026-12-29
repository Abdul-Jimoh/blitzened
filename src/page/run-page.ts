import type { DrillResult, Paper } from '../core/types'
import type { Refusal } from '../keeper/ledger'
import { MOST_BYTES, OUTLINE } from '../keeper/visitor'
import { hangingAll, inWords, type Scene } from '../story/scene'
import { dateLine, LAMP_NAMES, storyOf } from '../story/story'
import type { PublicData, SavedPage } from './data'
import { Html, html, jsonScript, marked } from './html'

export interface PageOutcome {
  /** "0 of 12 days". */
  score: string
  says: string
  jobs: { title: string; day: number; ok: boolean; said: string; quote?: string }[]
  /** Which of the six things every run tests the page didn't cover, and what to write. `line` is its heading in the outline. */
  missing: { line: string; add: string }[]
  /** Jobs the page brings up without saying when, so they were never tried. */
  skipped: string[]
  scene: Scene
  words: string
  /** The page itself, with the lines that helped marked. */
  page: string
  /** Lines from the log. Only what really happened. */
  log: { what: string; at: string }[]
  /** Set on a run that was kept, with the words that say so. */
  saved?: string
}

/** What to write for each of the six, in the order of the outline. */
const ADD: [id: string, add: string][] = [
  ['basic-way-in', 'where the key is, or the code for the door.'],
  ['basic-heating', 'how to turn it on.'],
  ['basic-power', 'where the fuse box is, and what to do there.'],
  ['basic-internet', 'the name of the network and its password.'],
  ['basic-water', 'where the tap is, and which way it turns.'],
  ['basic-regular-bills', 'which ones pay themselves, and how to pay the others.'],
]
/** Said of a job that the page doesn't mention. Anything else says what was missing, and that helps more than the advice above. */
const NOTHING = 'No paper says how to do this.'
const NO_DAY = /^no (?:paper says when|day can be read)/

const clock = (iso: string) => `${iso.slice(11, 19)} UTC`

export function outcomeOf(run: { runId: string; result: DrillResult; handedOver?: string; reset?: string }, paper: Paper, saved?: string): PageOutcome {
  const story = storyOf({ runId: run.runId, house: 'page', result: run.result }, [paper])
  const held = story.jobs.filter((j) => j.ok)
  const covered = held.filter((j) => j.id.startsWith('basic-') && j.lamp).map((j) => LAMP_NAMES[j.lamp!].toLowerCase())
  const own = story.jobs.filter((j) => !j.id.startsWith('basic-'))
  const says = [
    "It's one page.",
    covered.length > 0 ? `It does cover: ${covered.join(', ')}.` : 'It covers nothing that every home needs.',
    own.length > 0 ? `It brings up ${own.length === 1 ? '1 job' : `${own.length} jobs`} of its own, and ${own.filter((j) => j.ok).length} can be done from it.` : '',
  ].filter(Boolean).join(' ')
  const scene = hangingAll(story.jobs)
  const missing = ADD.flatMap(([id, add], i) => {
    const job = story.jobs.find((j) => j.id === id && !j.ok)
    return job ? [{ line: OUTLINE[i]!, add: job.said === NOTHING ? add : job.said }] : []
  })
  return {
    score: `${story.daysCoped} of ${story.days} days`,
    says,
    jobs: story.jobs.map((j) => ({ title: j.title, day: j.day, ok: j.ok, said: j.said, ...(j.ok && j.source ? { quote: j.source.quote } : {}) })),
    missing,
    skipped: run.result.dropped.filter((d) => NO_DAY.test(d.reason)).map((d) => d.problem.title.replace(/\.$/, '')),
    scene,
    words: inWords(scene),
    page: marked(paper.text, held.flatMap((j) => j.steps.map((s) => s.source.quote))).text,
    log: [...(run.handedOver ? [{ what: 'Page handed over', at: clock(run.handedOver) }] : []), ...(run.reset ? [{ what: 'Machine reset, page gone', at: clock(run.reset) }] : [])],
    ...(saved ? { saved } : {}),
  }
}

/** What the page says when a new run can't be made. Never an error: a saved run is played instead. */
export const REFUSALS: Record<Refusal | 'failed', string> = {
  day: "Today's money for new runs is used up.",
  total: 'The money set aside for visitors is used up for now.',
  tries: 'You have had your two runs for today.',
  busy: 'Somebody else is being run over at the moment, and there is only one stand-in.',
  failed: 'This run could not be finished.',
}

/** Added when a run broke off with the visitor's page on the machine. A finished run says the same under its log. */
export const UNWIPED = 'The reset could not be confirmed, so the machine is reset again before anybody else uses it.'

export const savedLabel = (p: SavedPage): string => `Saved run, ${dateLine(p.runId.match(/\d{4}-\d{2}-\d{2}/)![0], false)}: ${p.about}${p.through ? ' Run on the builder’s computer through Claude Code.' : ' Run on the live machines.'}`

export const MISSING = "What's missing"
export const SKIPPED = 'Skipped, because the note gives no day'

export function outcomeHtml(o: PageOutcome): Html {
  const one = (j: PageOutcome['jobs'][number]) => html`<b>Day ${j.day}, ${j.ok ? 'covered' : 'stuck'}:</b> ${j.title} ${j.said}`
  const stopped = o.jobs.find((j) => !j.ok)
  return html`${o.saved && html`<p class="saved"><b>${o.saved}</b></p>`}
<p class="big-score">${o.score}</p>
<p class="says">${o.says}</p>
${stopped && html`<p>${one(stopped)}</p>`}
${o.missing.length > 0 && html`<div class="missing"><h3>${MISSING}</h3><ul class="also">${o.missing.map((m) => html`<li><b>${m.line}</b> ${m.add}</li>`)}</ul></div>`}
${o.skipped.length > 0 && html`<div class="skipped"><h3>${SKIPPED}</h3><ul class="also">${o.skipped.map((s) => html`<li>${s}</li>`)}</ul></div>`}
<details class="more"><summary>All ${o.jobs.length} jobs, day by day</summary><ul class="also">${o.jobs.map((j) => html`<li>${one(j)}</li>`)}</ul></details>
<pre class="page-shown">${new Html(o.page)}</pre>`
}

export function runPage(data: PublicData, shown?: SavedPage): { body: Html; title: string } {
  const outcome = shown && outcomeOf(shown, shown.paper, savedLabel(shown))
  return {
    title: 'Run me over',
    body: html`<div class="out over${shown && ' shown'}">
<div class="stage" aria-hidden="true"><div class="area"></div><div class="frame"><picture><source type="image/avif" srcset="/pictures/dark-small.avif"><img src="/pictures/dark-small.webp" width="900" height="1064" alt=""></picture><canvas class="lights" hidden></canvas><svg class="cords" viewBox="0 0 110 130"></svg></div></div>
<div class="pull">
<h1>Could a <span class="kept">stand-in</span> run your home on one page?</h1>
<div class="guide"><h2>Every run tests six things</h2>
<ul class="six"><li>Getting in</li><li>Heating</li><li>Lights going out</li><li>Internet</li><li>Shutting off the water</li><li>Paying bills</li></ul>
<p>Add anything else your home needs, and say when, like “feed the cat every morning” or “bins out on Tuesday”.</p></div>
<form class="hand-over" method="post" action="/run-me-over" data-run>
<noscript><p class="says">A new run needs JavaScript. The saved ones below play without it.</p></noscript>
<label class="ask-for" for="page">Write it however you like, even like a text message</label>
<div class="starts"><button class="link" type="button" data-outline>Start from an outline</button><button class="link" type="button" data-sample>Use an example</button></div>
<textarea id="page" name="page" rows="7" placeholder="The spare key is…" data-most="${MOST_BYTES}"></textarea>
<p class="wrong" role="alert" hidden></p>
<div class="row"><button class="main" type="submit" disabled>Run me over</button></div>
<div class="drop"><label for="file">Or choose a file, or drop it here</label><input type="file" id="file" accept=".txt,.md,.csv,.eml,text/plain,text/markdown,text/csv,message/rfc822"></div>
<div class="promise"><p>Your page isn't saved here. It goes to one machine that is reset before and after, and from there to Anthropic, the company behind its model. Leave out anything you wouldn't show to somebody you don't know.</p>
<details class="more"><summary>What happens to your page, in full</summary><p>This site passes it, without saving it, to one machine that is reset before and after. That machine can reach its language model and nothing else, so the text of your page goes to that model's company, Anthropic (or, if Anthropic is down, through OpenRouter). Then the machine is reset and the page is gone from it.</p>
<p>Plain text, up to ${Math.round(MOST_BYTES / 1000)},000 characters. Two runs a day each, one at a time.</p></details></div>
</form>
<div class="progress" hidden><p class="says" role="status" data-progress></p><ul class="also" data-live></ul></div>
<div class="outcome" data-outcome${!outcome && html` hidden`}>${outcome && outcomeHtml(outcome)}</div>
<h2>Or watch one that was run before</h2>
<ul class="papers">${data.pages.map((p) => html`<li><span><span class="file">${p.about}</span> <span class="rests">${p.result.daysCoped} of ${p.result.days} days</span></span><a class="button" href="/run-me-over?saved=${p.runId}" data-saved="${p.runId}">Play it</a></li>`)}</ul>
</div>
${jsonScript('over', { scene: outcome?.scene, papers: shown ? [shown.paper] : [], sample: data.pages[0]?.paper.text ?? '', outline: OUTLINE })}
</div>`,
  }
}
