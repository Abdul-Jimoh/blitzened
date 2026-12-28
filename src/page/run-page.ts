import type { DrillResult, Paper } from '../core/types'
import type { Refusal } from '../keeper/ledger'
import { MOST_BYTES } from '../keeper/visitor'
import { hangingAll, inWords, type Scene } from '../story/scene'
import { dateLine, LAMP_NAMES, storyOf } from '../story/story'
import type { PublicData, SavedPage } from './data'
import { type Html, html, jsonScript, marked } from './html'

export interface PageOutcome {
  /** "0 of 12 days". */
  score: string
  says: string
  jobs: { title: string; day: number; ok: boolean; said: string; quote?: string }[]
  scene: Scene
  words: string
  /** The page itself, with the lines that helped marked. */
  page: string
  /** Lines from the log. Only what really happened. */
  log: { what: string; at: string }[]
  /** Set on a run that was kept, with the words that say so. */
  saved?: string
}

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
  return {
    score: `${story.daysCoped} of ${story.days} days`,
    says,
    jobs: story.jobs.map((j) => ({ title: j.title, day: j.day, ok: j.ok, said: j.said, ...(j.ok && j.source ? { quote: j.source.quote } : {}) })),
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

export const savedLabel = (p: SavedPage): string => `Saved run, ${dateLine(p.runId.match(/\d{4}-\d{2}-\d{2}/)![0], false)}: ${p.about}${p.through ? ' Run on the builder’s computer through Claude Code.' : ' Run on the live machines.'}`

export function outcomeHtml(o: PageOutcome): Html {
  return html`${o.saved && html`<p class="saved"><b>${o.saved}</b></p>`}
<p class="big-score">${o.score}</p>
<p class="says">${o.says}</p>
<ul class="also">${o.jobs.map((j) => html`<li><b>Day ${j.day}, ${j.ok ? 'held' : 'stuck'}:</b> ${j.title} ${j.said}</li>`)}</ul>`
}

export function runPage(data: PublicData, shown?: SavedPage): { body: Html; title: string } {
  const outcome = shown && outcomeOf(shown, shown.paper, savedLabel(shown))
  return {
    title: 'Run me over',
    body: html`<div class="out over">
<div class="stage" aria-hidden="true"><div class="area"></div><div class="frame"><picture><source type="image/avif" srcset="/pictures/dark-small.avif"><img src="/pictures/dark-small.webp" width="900" height="1064" alt=""></picture><canvas class="lights" hidden></canvas><svg class="cords" viewBox="0 0 110 130"></svg></div></div>
<div class="pull">
<h1>Give me one page. I'll run your home on it.</h1>
<form class="hand-over" data-run>
<div class="drop"><label for="file">Choose a page, or drop it here</label><input type="file" id="file" accept=".txt,.md,.csv,.eml,text/plain,text/markdown,text/csv,message/rfc822"></div>
<label for="page">Or type or paste it</label>
<textarea id="page" name="page" rows="7" placeholder="The spare key is…" data-most="${MOST_BYTES}"></textarea>
<p class="wrong" role="alert" hidden></p>
<div class="row"><button class="main" type="submit">Run me over</button><button type="button" data-sample>Use a page from the sample house</button></div>
<div class="promise"><p>What happens to your page: this site passes it, without saving it, to one machine that is reset before and after. That machine can reach its language model and nothing else, so the text of your page goes to that model's company, Anthropic (or, if Anthropic is down, through OpenRouter). Then the machine is reset and the page is gone from it.</p>
<p>Plain text, up to ${Math.round(MOST_BYTES / 1000)},000 characters. Two runs a day each, one at a time. Leave out anything you would not hand to a stranger.</p></div>
</form>
<div class="progress" hidden><p class="says" role="status" data-progress></p><ul class="also" data-live></ul></div>
<div class="outcome" data-outcome${!outcome && html` hidden`}>${outcome && outcomeHtml(outcome)}</div>
<h2>Or watch one that was run before</h2>
<ul class="papers">${data.pages.map((p) => html`<li><span><span class="file">${p.about}</span> <span class="rests">${p.result.daysCoped} of ${p.result.days} days</span></span><a class="button" href="/run-me-over?saved=${p.runId}" data-saved="${p.runId}">Play it</a></li>`)}</ul>
</div>
${jsonScript('over', { scene: outcome?.scene, papers: shown ? [shown.paper] : [], sample: data.pages[0]?.paper.text ?? '' })}
</div>`,
  }
}
