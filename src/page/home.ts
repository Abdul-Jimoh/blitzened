import type { Paper } from '../core/types'
import type { Question } from '../story/question'
import { inWords, type Step, stepsOf } from '../story/scene'
import { dateLine, dayDate, type Job, LAMP_NAMES, type Quoted, type SavedDrill, type Story, storyOf } from '../story/story'
import type { PublicData } from './data'
import { type Html, html, jsonScript, marked } from './html'

export const paperHref = (name: string): string => `/papers/${encodeURIComponent(name)}`

/** "Last night" only when it was. */
export function whenRun(ranOn: string, today: string): string {
  const ago = Math.round((Date.parse(today) - Date.parse(ranOn)) / 86_400_000)
  const date = dateLine(ranOn, false)
  return ago <= 1 ? `Last drill, ${date}` : `Last good drill, ${date}`
}

const quoteOf = (source: Quoted | undefined): Html | false => source !== undefined && html`<figure class="quote"><blockquote><p><mark><span class="hush">quoted line: </span>${source.quote}</mark></p></blockquote><figcaption><a href="${paperHref(source.paper)}" data-paper="${source.paper}">${source.paper}</a></figcaption></figure>`

const sheet = (papers: Paper[], source: Quoted | undefined): Html | false => {
  const paper = source && papers.find((p) => p.name === source.paper)
  return !!paper && html`<div class="sheet" aria-hidden="true"><p class="sheet-name">${paper.name}</p><pre>${marked(paper.text, [source.quote])}</pre></div>`
}

const others = (jobs: Job[]): Html | false => jobs.length > 0 && html`<details class="more"><summary>${jobs.length === 1 ? 'One more job' : `${jobs.length} more jobs`} that day, ${jobs.every((j) => j.ok) ? (jobs.length === 1 ? 'held' : 'all held') : `${jobs.filter((j) => !j.ok).length} stuck`}</summary><ul class="also">${jobs.map((j) => html`<li><b>${j.ok ? 'Held' : 'Stuck'}:</b> ${j.title}</li>`)}</ul></details>`

const seen = (step: Step): Html => html`<p class="hush">${inWords(step.scene)}</p>`

function daySection(step: Step, story: Story, papers: Paper[]): Html {
  const [first, ...rest] = step.jobs
  return html`<section class="step day" id="${step.after ? 'then-' : ''}${step.id}" data-step="${step.id}${step.after && '-after'}">
${sheet(papers, first?.source)}
<div class="card">
<h2>Day ${step.day} of ${story.days}</h2>
<p class="date">${dayDate(story, step.day!)}, simulated</p>
${first ? html`<p class="job">${first.title}</p>
<p class="said"><b class="status">${first.ok ? 'Held' : 'Stuck'}:</b> ${first.said}</p>
${quoteOf(first.source)}` : html`<p class="job">Nothing comes up. The house looks after itself.</p>`}
${others(rest)}
${seen(step)}
</div>
</section>`
}

function stopSection(step: Step, story: Story): Html {
  const [first] = step.jobs
  const same = story.questions[0]
  const with_ = step.jobs.filter((j) => j.id !== first?.id && same?.jobs.includes(j.id))
  const later = step.jobs.filter((j) => j.id !== first?.id && !with_.includes(j))
  return html`<section class="step stop" id="stop" data-step="stop">
<div class="card">
<h2 class="score">${story.daysCoped} of ${story.days} days</h2>
<p class="job">The house stops here.</p>
<ul class="also">
${first && html`<li><b>Went out:</b> ${first.title} ${first.said}</li>`}
${with_.map((j) => html`<li><b>Went out with it:</b> ${j.title} It waits for the same thing, on day ${j.day}.</li>`)}
${later.length > 0 && html`<li><b>It looked at the other days all the same.</b> Trouble on ${later.map((j) => `day ${j.day}, ${j.lamp ? LAMP_NAMES[j.lamp].toLowerCase() : j.title}`).join('; ')}.</li>`}
</ul>
${seen(step)}
</div>
</section>`
}

/** What the sample owner would say, as in the papers of data/answered-house: the drill words its questions a little differently each night. */
export function sampleAnswer({ what, kind }: Pick<Question, 'what' | 'kind'>): string | undefined {
  if (kind === 'missing' && /phone number for Ines\b/.test(what)) return 'Ines is on 555-0147.'
  if (kind === 'missing' && /\bdose\b/i.test(what)) return 'From Monday 11 January Pickle has one 5 mg tablet each morning, crushed into the food.'
  if (kind === 'owner_phone') return 'I have a paper permit instead, PV-210, valid until 28 February. It is in the kitchen drawer.'
  if (kind === 'expired' && /boiler/i.test(what)) return 'I renewed the boiler cover. The new plan is HS-K902, valid until 31 December 2027.'
  return undefined
}

/** What the other answers would buy, counted from the same drill. */
export function othersBuy(story: Story): string {
  const [, ...others] = story.questions
  if (others.length === 0) return ''
  const most = Math.max(...others.map((q) => q.copes))
  if (most <= story.daysCoped) return ' No other single answer buys any.'
  return ` The next best answer would get it to ${most}.`
}

function questionSection(step: Step, story: Story, given: string): Html {
  const q = story.questions[0]!
  const line = sampleAnswer(q)
  return html`<section class="step ask" id="question" data-step="question">
<div class="card">
<p class="date">One question a night, and this is tonight's</p>
<h2 class="question">${q.ask}</h2>
<p class="job">${q.copes > story.daysCoped ? `Simulated: this answer takes the house from ${story.daysCoped} days to ${q.copes}.${othersBuy(story)}` : 'More than one thing stops the house that day, so no single answer buys a day yet. This is the first of them.'}</p>
<form action="/" method="get" data-answer>
<label for="answer">Your answer${line && html`. You are playing the owner, so say: “${line}”`}</label>
<textarea id="answer" name="answer" rows="2" maxlength="300" autocomplete="off" required>${given}</textarea>
<p class="wrong" role="alert" hidden></p>
<p class="small voice-note" hidden>Your recording goes to Deepgram to be written down. Nothing you say or type here is kept.</p>
<div class="row"><button class="main" type="submit">File it and let go</button>
${line && html`<button type="button" data-fill="${line}">Use the owner's answer</button>`}
<button type="button" class="voice" data-voice hidden>Hold and say it</button></div>
</form>
${seen(step)}
</div>
</section>`
}

function filedSection(step: Step, story: Story): Html {
  const q = story.questions[0]!
  return html`<section class="step filed" id="filed" data-step="filed">
<div class="card">
<h2>The paper holds it now. You can let go.</h2>
<p class="job">Counted from the drill: ${q.copes} of ${story.days} days, up from ${story.daysCoped}.</p>
<ul class="also">${step.jobs.map((j) => html`<li><b>Held now:</b> ${j.title}</li>`)}</ul>
<p class="small">In a home of your own the answer is filed in your Box folder, beside the other papers, and the whole drill runs again that night.</p>
${seen(step)}
</div>
</section>`
}

function endSection(story: Story): Html {
  const next = story.questions.filter((q) => !story.questions[0]!.jobs.includes(q.jobs[0]!)).sort((a, b) => Math.min(...a.jobs.map((id) => story.jobs.find((j) => j.id === id)!.day)) - Math.min(...b.jobs.map((id) => story.jobs.find((j) => j.id === id)!.day)))[0]
  return html`<section class="step end" id="next" data-step="end">
<div class="card">
<h2>${story.questions[0]?.copes ?? story.daysCoped} of ${story.days} days</h2>
${next && html`<p class="job">So the next night it asks: ${next.ask}</p>`}
<p class="small">One question a night, always the one that buys the most days, until you could be away for all ${story.days} and nobody would notice.</p>
</div>
</section>`
}

export function home(data: PublicData, options: { today: string; answer?: string; answered: boolean }): { body: Html; head: Html; story: Story } {
  const saved = data.nights[0] as SavedDrill
  const story = storyOf(saved, data.papers)
  const steps = stepsOf(story)
  const before = steps.filter((s) => !s.after)
  const after = steps.filter((s) => s.after)
  const section = (s: Step): Html => {
    switch (s.kind) {
      case 'opening': return html`<section class="step opening" id="start" data-step="start">
<div class="title"><h1>Could your home cope if you were away for ${story.days} days?</h1>
<p class="what">Every night, an AI stand-in tries to run your home using only the papers you left.</p></div>
<div class="card">
<p class="date">Sample house, invented. ${whenRun(story.ranOn, options.today)}.</p>
<p class="job">It managed ${story.daysCoped} of ${story.days} days.</p>
<div class="row"><a class="main" href="#accident" data-play>Watch it happen</a><a class="button" href="/report">Report</a></div>
${seen(s)}
</div>
</section>`
      case 'accident': return html`<section class="step accident" id="accident" data-step="accident">
<div class="card">
<h2>${story.ranAt}. You are struck by a reindeer.</h2>
<p class="job">Sore leg. Home on day ${story.days + 1}.</p>
<p class="said">A stand-in who has never met you is given your folder of ${story.papers} papers, and nothing else.</p>
${seen(s)}
</div>
</section>`
      case 'stop': return stopSection(s, story)
      case 'question': return questionSection(s, story, options.answer ?? '')
      case 'filed': return filedSection(s, story)
      default: return daySection(s, story, data.papers)
    }
  }
  const used = [...new Set(steps.flatMap((s) => s.scene.hangs.flatMap((h) => (h.paper ? [h.paper] : []))))]
  const body = html`<div class="drill" data-days="${story.days}">
<div class="stage" aria-hidden="true">
<div class="area"></div>
<div class="frame"><picture><source type="image/avif" srcset="/pictures/lit-small.avif 900w, /pictures/lit-large.avif 1400w" sizes="(min-width: 1024px) 60vw, 100vw"><img src="/pictures/lit-small.webp" srcset="/pictures/lit-small.webp 900w, /pictures/lit-large.webp 1400w" sizes="(min-width: 1024px) 60vw, 100vw" width="900" height="1064" alt="" fetchpriority="high"></picture><canvas class="lights" hidden></canvas><svg class="cords" viewBox="0 0 110 130"></svg></div>
</div>
<div class="steps">
${before.map(section)}
<div class="after" id="after"${!options.answered && html` hidden`}>
${after.map(section)}
${after.length > 0 && endSection(story)}
</div>
</div>
<nav class="controls" aria-label="Days" hidden>
<button type="button" data-go="back">Back</button><button type="button" data-go="play">Play</button><button type="button" data-go="next">Next</button><button type="button" data-go="all" aria-expanded="false" aria-controls="all-days">All days</button>
<ol id="all-days" hidden></ol>
</nav>
<p class="hush" role="status" data-status></p>
</div>
<section class="onward" id="onward">
<h2>Try it on something that matters less than your home</h2>
<ul class="doors">
<li><a href="/take-a-page-out">Take a page out</a><p>Remove any paper from the sample house and see which day falls over.</p></li>
<li><a href="/run-me-over">Run me over</a><p>Hand over one page of your own. A machine with no way out tries to run your home on it, and is then reset.</p></li>
<li><a href="/the-test-of-the-test">The test of the test</a><p>Facts were hidden in invented houses on purpose. See how many the drill finds, and where it was wrong.</p></li>
</ul>
<p>Blitzened is for the person who runs the home and knows where everything is. It keeps no secrets and is not a vault: the papers stay in your own Box folder, as plain files that anybody you trust can open. <a href="/how-it-works">How it works</a></p>
</section>
${jsonScript('story', { steps: steps.map(({ id, kind, day, scene, after: later }) => ({ id: kind === 'day' && later ? `${id}-after` : id, kind, day, scene, after: later })), papers: data.papers.filter((p) => used.includes(p.name)), question: story.questions[0] && { what: story.questions[0].what, kind: story.questions[0].kind }, days: story.days })}
${data.papers.map((p) => html`<dialog class="paper" id="paper-${p.name}" aria-label="${p.name}"><form method="dialog"><button>Close</button></form><p class="sheet-name">${p.name}</p><pre>${p.text}</pre></dialog>`)}`
  return { body, story, head: html`<link rel="preload" as="image" type="image/avif" href="/pictures/lit-small.avif" imagesrcset="/pictures/lit-small.avif 900w, /pictures/lit-large.avif 1400w" imagesizes="(min-width: 1024px) 60vw, 100vw">` }
}
