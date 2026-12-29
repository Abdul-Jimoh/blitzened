import { dateLine, dayDate, type Job, type Story, storyOf } from '../story/story'
import type { PublicData } from './data'
import { paperHref } from './home'
import { type Html, html } from './html'

const line = (j: Job): Html | false => j.source !== undefined && html`<p class="line"><a href="${paperHref(j.source.paper)}?day=${j.day}&job=${j.id}">${j.source.paper}</a><q>${j.source.quote}</q></p>`

const status = (j: Job, story: Story): string => (j.ok ? 'Covered' : 'Stuck') + (j.day > story.daysCoped + 1 ? ', looked at after the house had stopped' : '')

function entry(j: Job, story: Story): Html {
  return html`<li><h4>${j.title}</h4><p class="state">${status(j, story)}</p>${j.stuck && html`<p>${j.said}</p>`}
${j.steps.length > 0 && html`<ol class="tried">${j.steps.map((s) => html`<li>${s.text}</li>`)}</ol>`}${line(j)}</li>`
}

/** One day. In the whole report each day is a line that opens, and only the day it stopped on is open already. */
function dayEntry(day: number, story: Story, folded = false): Html {
  const jobs = story.jobs.filter((j) => j.day === day)
  const stop = day === story.daysCoped + 1
  const state = stop ? 'stopped' : day > story.daysCoped ? 'beyond' : 'coped'
  const date = html`<p class="date">${dayDate(story, day)}, simulated. ${stop ? 'The house stops here.' : state === 'beyond' ? 'Not reached.' : 'Covered.'}</p>`
  const all = jobs.length > 0 ? html`<ul class="jobs">${jobs.map((j) => entry(j, story))}</ul>` : html`<p>Nothing to report.</p>`
  if (!folded) return html`<li class="entry ${state}" id="day-${day}"><h2>Day ${day}</h2>${date}${all}</li>`
  return html`<li class="entry ${state}" id="day-${day}"><details${stop && html` open`}><summary><h3>Day ${day}</h3>${date}</summary>${all}<p class="line"><a href="/report/day-${day}">Day ${day} on its own page</a></p></details></li>`
}

const cost = (usd: number) => `${(usd * 100).toFixed(2)} cents`

export function reportPage(data: PublicData, only?: number): { body: Html; title: string; story: Story } {
  const story = storyOf(data.nights[0]!, data.papers)
  const best = story.questions[0]
  const others = story.questions.slice(1)
  const scores = data.nights.map((n) => n.result.daysCoped)
  const night = html`<picture class="night"><source type="image/avif" srcset="/pictures/night-small.avif"><img src="/pictures/night-small.webp" width="900" height="1064" alt="The model house as the drill left it: ${story.daysCoped} days in, its lamps out where the papers ran out."></picture>`
  const top = html`<header class="report-head">
<div class="result-line"><h1>Accident report</h1>
<p class="big-score">${story.daysCoped} of ${story.days} days</p>
<p>The days are simulated. The drill was real, and so is every line quoted here.</p></div>
${night}
<dl class="form">
<div><dt>Date of drill</dt><dd>${dateLine(story.ranOn)}, ${story.ranAt} UTC</dd></div>
<div><dt>Person</dt><dd>You, the owner of a made-up sample house</dd></div>
<div><dt>Cause</dt><dd>Reindeer</dd></div>
<div><dt>Injury</dt><dd>Leg, sore. Home on day ${story.days + 1}</dd></div>
<div><dt>In charge meanwhile</dt><dd>A stand-in, using ${story.papers} papers and nothing else</dd></div>
<div><dt>Stopped</dt><dd>${story.daysCoped < story.days ? `Day ${story.daysCoped + 1}` : 'It did not stop'}</dd></div>
</dl>
</header>`
  if (only !== undefined) {
    return {
      title: `Day ${only} of the accident report`,
      story,
      body: html`<article class="report one"><p><a href="/report">The whole report</a></p><h1>Accident report, day ${only}</h1><ol class="days">${dayEntry(only, story)}</ol>
<nav class="row" aria-label="Days">${only > 1 && html`<a class="button" href="/report/day-${only - 1}">Day ${only - 1}</a>`}${only < story.days && html`<a class="button" href="/report/day-${only + 1}">Day ${only + 1}</a>`}</nav></article>`,
    }
  }
  return {
    title: `Accident report: ${story.daysCoped} of ${story.days} days`,
    story,
    body: html`<article class="report">
${top}
<h2>Day by day</h2>
<ol class="days">${Array.from({ length: story.days }, (_, i) => dayEntry(i + 1, story, true))}</ol>
${best && html`<h2>The question it led to</h2>
<p class="question">${best.ask}</p>
<p>Answering it takes the house from ${story.daysCoped} days to ${best.copes}. That is counted over this drill: strike out the ${best.jobs.length === 1 ? 'job that waits' : `${best.jobs.length} jobs that wait`} for the answer, and see which stuck job comes next.${best.tried && best.tried.failed.length === 0 && ' The drill was then run again on those jobs as if the answer were known, and they were done.'}</p>
${others.length > 0 && html`<h3>What the other questions would have bought</h3><ul class="plain">${others.map((q) => html`<li>${q.ask} ${q.copes - story.daysCoped === 0 ? 'No days by itself: the house has already stopped.' : `${q.copes - story.daysCoped} days.`}</li>`)}</ul>`}`}
<h2>Every official drill so far</h2>
<p class="spread">${scores.join(', ')} of ${story.days}</p>
<p>${scores.length} drills on the same papers, newest first, none left out.</p>
<p class="row next"><a class="main" href="/run-me-over">Try a page of your own</a><a class="button" href="/take-a-page-out">Take a page out of the sample house</a></p>
<p class="small">This drill made ${story.cost.calls} model calls in ${Math.round(story.seconds)} seconds and cost ${cost(story.cost.usd)}. Where the stand-in wrote "you" to itself in its steps, this page says "it".</p>
</article>`,
  }
}
