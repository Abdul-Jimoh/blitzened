import { answers, hintFor, type Question, refusal, tidyAnswer } from '../story/question'
import { saidAt } from '../story/narrator'
import { fineAt, inWords, type Step, stepsOf } from '../story/scene'
import { dayDate, type Job, type Quoted, type SavedDrill, type Story, storyOf } from '../story/story'
import type { PublicData } from './data'
import { bulb, door, warm } from './drawings'
import { type Html, html, jsonScript } from './html'

export const paperHref = (name: string): string => `/papers/${encodeURIComponent(name)}`

/** A slip with the very line from the paper. */
const quoteOf = (source: Quoted | undefined): Html | false => source !== undefined && html`<figure class="quote"><blockquote><p><mark><span class="hush">quoted line: </span>${source.quote}</mark></p></blockquote><figcaption><a href="${paperHref(source.paper)}" data-paper="${source.paper}">${source.paper}</a></figcaption></figure>`

const seen = (step: Step): Html => html`<p class="hush">${inWords(step.scene)}</p>`

function daySection(step: Step, story: Story): Html {
  const [first] = step.jobs
  const fine = (j: Job) => fineAt(step, j, story)
  const answered = first !== undefined && fine(first) && !first.ok
  return html`<section class="step day" id="${step.after ? 'then-' : ''}${step.id}" data-step="${step.id}${step.after && '-after'}">
<div class="card">
<div class="when"><p class="date">Day ${step.day} of ${story.days}, ${dayDate(story, step.day!)}</p>${first && html`<p class="status ${fine(first) ? 'held' : 'stuck'}">${fine(first) ? 'Covered' : 'Stuck'}</p>`}</div>
<h2>${first?.title ?? 'Nothing is due today.'}</h2>
${first && html`<p class="said">${answered ? 'The answer you just filed covers it.' : first.ok ? (first.source ? 'This line in the papers covers it:' : first.said) : neededFor(first)}</p>
${!answered && quoteOf(first.source)}`}
${seen(step)}
</div>
</section>`
}

function stopSection(step: Step, story: Story): Html {
  const [first] = step.jobs
  const later = step.jobs.filter((j) => j.id !== first?.id)
  return html`<section class="step stop" id="stop" data-step="stop">
<div class="card">
<p class="date">The house stops here</p>
<h2 class="score">${story.daysCoped} of ${story.days} days</h2>
${first && html`<p class="said">${first.title} ${neededFor(first)}</p>`}
${later.length > 0 && html`<details class="more"><summary>${later.length === 1 ? 'One more thing' : `${later.length} more things`} only you know</summary><ul class="also">${later.map((j) => html`<li><b>Day ${j.day}:</b> ${j.title}</li>`)}</ul></details>`}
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

/** The sample house's own first gap, whose reason takes a sentence to tell. */
const forInes = (job: Job): boolean => /phone number for Ines\b/.test(job.stuck?.what ?? '') && (job.stuck?.evidence.some((e) => /Ines has the account number/.test(e)) ?? false)
/** What a stuck job is missing, for somebody who has never heard of the person in it. */
const neededFor = (job: Job): string => (forInes(job) ? 'It is paid by phone. Ines has the account number, and no paper says how to reach Ines.' : job.said)

/** Why this is asked, for somebody who has never heard of the person or the thing in the question. */
export function whyAsked(q: Question, story: Story): string {
  const job = story.jobs.find((j) => j.id === q.jobs[0])!
  if (forInes(job)) return 'Ines has the account number for the electricity bill, but no paper says how to reach Ines.'
  return `The stand-in needs it for this: ${job.title}`
}

function questionSection(step: Step, story: Story, given: string | undefined): Html {
  const q = story.questions[0]!
  const wrong = given !== undefined && !answers(q, given)
  const line = sampleAnswer(q)
  const hint = hintFor(q, 'sample')
  return html`<section class="step ask" id="question" data-step="question">
<div class="card">
<p class="date">One question a night. Tonight's:</p>
<h2 class="question">${q.ask}</h2>
<p class="said why">${whyAsked(q, story)}</p>
<p class="said">${q.copes > story.daysCoped ? `This answer takes the house from ${story.daysCoped} days to ${q.copes}.` : 'More than one thing stops the house that day. This is the first of them.'}</p>
<form action="/#question" method="get" data-answer>
<div class="ask-row"><label for="answer">Your answer</label>${line && html`<button type="button" class="link" data-fill="${line}">Use the sample answer</button>`}</div>
<textarea id="answer" name="answer" rows="2" maxlength="300" autocomplete="off" required${hint && html` aria-describedby="answer-hint"`}${wrong && html` aria-invalid="true"`}>${given === undefined ? '' : tidyAnswer(q, given)}</textarea>
${hint && html`<p class="hint" id="answer-hint">${hint}</p>`}
<p class="wrong" role="alert"${!wrong && html` hidden`}>${wrong && refusal(q, given)}</p>
<div class="row"><button class="main" type="submit">File it</button>
<button type="button" class="voice" data-voice hidden>Tap and say it</button></div>
<p class="small voice-note" hidden>Your voice goes to Deepgram to be written down. We keep nothing you say or type.</p>
</form>
${seen(step)}
</div>
</section>`
}

function filedSection(step: Step, story: Story): Html {
  const q = story.questions[0]!
  return html`<section class="step filed" id="filed" data-step="filed">
<div class="card">
<p class="date">The paper holds it now</p>
<h2>You can let go.</h2>
<p class="said">One answer, and the house lasts ${q.copes} of ${story.days} days instead of ${story.daysCoped}.${q.copes < story.days && ` Day ${q.copes + 1} still stops it, so there is a question for tomorrow night too.`}</p>
${seen(step)}
</div>
</section>`
}

function endSection(story: Story): Html {
  const dayOf = (q: Question) => Math.min(...q.jobs.map((id) => story.jobs.find((j) => j.id === id)!.day))
  const next = story.questions.filter((q) => !story.questions[0]!.jobs.includes(q.jobs[0]!)).sort((a, b) => dayOf(a) - dayOf(b))[0]
  return html`<section class="step end" id="next" data-step="end">
<div class="card">
<p class="date">And so on</p>
<h2>One question a night, until nobody would notice you're gone.</h2>
${next && html`<p class="said">Next, it asks: ${next.ask}</p>`}
</div>
</section>`
}

export function home(data: PublicData, given?: string): { body: Html; head: Html; story: Story } {
  const saved = data.nights[0] as SavedDrill
  const story = storyOf(saved, data.papers)
  // Checked here as in the browser: without JavaScript nothing else would notice an answer that doesn't give what was asked.
  const answered = given !== undefined && story.questions[0] !== undefined && answers(story.questions[0], given)
  const steps = stepsOf(story)
  const before = steps.filter((s) => !s.after)
  const after = steps.filter((s) => s.after)
  const section = (s: Step): Html => {
    switch (s.kind) {
      case 'opening': return html`<section class="step opening" id="start" data-step="start">
<div class="title"><h1>Could your home cope if you were away for ${story.days} days?</h1>
<p class="what">Every night, an AI stand-in tries to run your home using only the papers you left.</p></div>
<div class="card">
<p class="said">In its last drill, our sample house lasted <span class="kept">${story.daysCoped} of ${story.days} days</span>.</p>
<div class="row"><a class="main" href="#accident" data-play="sound">Start with sound</a><a class="button" href="#accident" data-play="quiet">Continue quietly</a></div>
${seen(s)}
</div>
</section>`
      case 'accident': return html`<section class="step accident" id="accident" data-step="accident">
<div class="card">
<p class="date">Then, one morning</p>
<h2>You're hit by a reindeer.</h2>
<p class="said">You'll be home in ${story.days} days. Until then a stand-in runs your home, with your ${story.papers} papers and nothing else.</p>
<p class="small">The house and the days are made up. The drill was real.</p>
${seen(s)}
</div>
</section>`
      case 'stop': return stopSection(s, story)
      case 'question': return questionSection(s, story, given)
      case 'filed': return filedSection(s, story)
      default: return daySection(s, story)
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
<div class="after" id="after"${!answered && html` hidden`}>
${after.map(section)}
${after.length > 0 && endSection(story)}
</div>
</div>
<nav class="garland" aria-label="Days" hidden><ol>${Array.from({ length: story.days }, (_, i) => html`<li><button type="button" data-day="${i + 1}">${bulb}<span class="hush">Day </span><b>${i + 1}</b><span class="hush" data-state></span></button></li>`)}</ol></nav>
<div class="controls" role="group" aria-label="The story" hidden><p class="spoken" aria-hidden="true"></p><button type="button" class="main" data-go="next">Next</button><a class="main" href="#onward" hidden>Your turn</a><button type="button" class="aside" data-go="play">Play all days</button><button type="button" class="aside" data-go="back">Back</button><svg class="hand" viewBox="0 0 32 38" aria-hidden="true" hidden><path d="M11 3.2c1.900 0 3.200 1.400 3.200 3.300v9.300l1.300.1c.5-1.200 1.500-1.700 2.700-1.600 1.300.1 2.200.9 2.500 2 .6-.6 1.500-.9 2.500-.7 1.200.2 2 1 2.200 2 .6-.4 1.300-.5 2-.3 1.500.4 2.200 1.600 2.200 3.200v5.600c0 5.800-3.700 9.700-9.300 9.700-4.500 0-7-1.700-9.400-5.400L4.200 21.900c-.9-1.500-.6-3.100.7-4 1.200-.8 2.600-.5 3.600.6V6.500c0-1.900.9-3.300 2.500-3.300z"/></svg></div>
<p class="hush" role="status" data-status></p>
</div>
<section class="onward field" id="onward">
${warm}
<h2>Your turn. Three doors to try.</h2>
<ul class="doors">
<li><a href="/run-me-over">${door('reindeer', '#1f7a52', '#0f4a31')}<span>Run me over</span></a><p>Give it one page of your own. See how long your home lasts.</p></li>
<li><a href="/take-a-page-out">${door('paper', '#c2322f', '#7a1719')}<span>Take a page out</span></a><p>Lose one paper from the sample house. See what goes dark.</p></li>
<li><a href="/can-you-trust-it">${door('magnifier', '#2f55a8', '#183068')}<span>Can you trust it?</span></a><p>We hid gaps on purpose. See how many it found.</p></li>
</ul>
<p class="foot">Blitzened is for the person who knows where everything is. Your papers stay in your own Box folder, as plain files. <a href="/how-it-works">How it works</a></p>
</section>
${jsonScript('story', { steps: steps.map(({ id, kind, day, scene, jobs, after: later }) => ({ id: kind === 'day' && later ? `${id}-after` : id, kind, day, scene, after: later, said: saidAt({ kind, ...(day === undefined ? {} : { day }), jobs, ...(later ? { after: later } : {}) }, story) })), end: saidAt({ kind: 'end', jobs: [] }, story), coped: story.daysCoped, copes: story.questions[0]?.copes, papers: data.papers.filter((p) => used.includes(p.name)), question: story.questions[0] && { what: story.questions[0].what, kind: story.questions[0].kind }, days: story.days })}
${data.papers.map((p) => html`<dialog class="paper" id="paper-${p.name}" aria-label="${p.name}"><form method="dialog"><button>Close</button></form><p class="sheet-name">${p.name}</p><pre>${p.text}</pre></dialog>`)}`
  return { body, story, head: html`<link rel="preload" as="image" type="image/avif" href="/pictures/lit-small.avif" imagesrcset="/pictures/lit-small.avif 900w, /pictures/lit-large.avif 1400w" imagesizes="(min-width: 1024px) 60vw, 100vw">` }
}
