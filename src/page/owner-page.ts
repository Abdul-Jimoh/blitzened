import type { FiledAnswer } from '../keeper/state'
import { hintFor, type How, type Question } from '../story/question'
import { inWords, stepsOf } from '../story/scene'
import { dateLine, type SavedDrill, storyOf } from '../story/story'
import { type Html, html, jsonScript } from './html'

export interface OwnerView {
  /** Newest first. */
  nights: SavedDrill[]
  answers: FiledAnswer[]
  /** Which of the questions is shown: 0 is the one that buys the most days. */
  at?: number
  /** What was typed, when it could not be filed, and why not. */
  given?: string
  how?: How
  wrong?: string
  /** What a drill that is under way has said so far. */
  running?: string[]
  /** How the last drill asked for from here ended, if it did not run. */
  notRun?: string
  canRun: boolean
}

const BEGAN = { scheduled: 'on schedule', 'made up': 'made up for a missed night', 'by hand': 'started by hand' }

const again = (canRun: boolean, label: string): Html | false => canRun && html`<form action="/again" method="post"><button type="submit">${label}</button></form>`

const history = (nights: SavedDrill[], answers: FiledAnswer[]): Html | false => nights.length > 0 && html`<h2>Nights so far</h2><ol class="nights">${nights.map((n) => {
  const s = storyOf(n, n.papers ?? [])
  const answer = answers.find((a) => a.runId === n.runId)
  return html`<li><b>${s.daysCoped} of ${s.days} days.</b> ${dateLine(s.ranOn, false)}, ${s.ranAt} UTC${n.began && `, ${BEGAN[n.began]}`}, on ${s.papers} papers.${s.questions[0] && ` It asked: ${answer?.ask ?? s.questions[0].ask}`}${answer && ` You said: “${answer.said}”`}</li>`
})}</ol>`

/** The question on show, and how many there are to choose from. */
export function questionAt({ nights, answers, at = 0 }: Pick<OwnerView, 'nights' | 'answers' | 'at'>): { question?: Question; of: number; at: number; answered?: FiledAnswer } {
  const last = nights[0]
  if (!last) return { of: 0, at: 0 }
  const before = answers.filter((a) => a.runId !== last.runId).map((a) => a.ask)
  const every = storyOf(last, last.papers ?? []).questions
  // What was answered on an earlier night isn't asked again, unless nothing else is left.
  const fresh = every.filter((q) => !before.includes(q.ask))
  const all = fresh.length > 0 ? fresh : every
  const answered = answers.find((a) => a.runId === last.runId)
  const i = answered ? Math.max(0, all.findIndex((q) => q.ask === answered.ask)) : all.length ? Math.abs(at) % all.length : 0
  return { of: all.length, at: i, ...(all[i] ? { question: all[i] } : {}), ...(answered ? { answered } : {}) }
}

export function ownerPage(view: OwnerView): { title: string; body: Html; head?: Html } {
  const { nights, answers, given = '', how = 'typed', wrong, running, notRun, canRun } = view
  const last = nights[0]
  const { question, of, at, answered } = questionAt(view)
  const story = last && storyOf(last, last.papers ?? [])
  const steps = story ? stepsOf({ ...story, questions: question ? [question] : [] }) : []
  const step = steps.find((s) => s.kind === (answered ? 'filed' : 'question')) ?? steps.at(-1)
  if (step && answered) for (const h of step.scene.hangs) if (h.paper === 'your-answer.md') { h.paper = answered.file; h.quote = answered.said }
  const papers = [...(last?.papers ?? []), ...(answered ? [{ name: answered.file, text: `Question: ${answered.ask}\n\n${answered.said}` }] : [])]
  const words = (): { title: string; body: Html } => {
    if (running) return { title: 'The drill is running', body: html`<h1>You've been hit by a reindeer.</h1><div class="result"><p class="says">A stand-in is running your home on your papers. It takes about two minutes, and you can leave this page.</p><ul class="also" role="log">${running.map((l) => html`<li>${l}</li>`)}</ul></div>` }
    if (!story || !last) return { title: 'No drill yet', body: html`<h1>No drill has been run yet.</h1><div class="result"><p class="says">The first one runs tonight, on whatever is in your Box folder.</p>${again(canRun, 'Run it now')}</div>` }
    const score = html`<p class="date">Your home, ${dateLine(story.ranOn, false)}</p><p class="big-score">${story.daysCoped} of ${story.days} days</p>`
    if (!question && story.daysCoped < story.days) return { title: 'Nothing to write down', body: html`<h1>This one is not for a paper.</h1><div class="result">${score}<p class="says">What stops your home is a password, a PIN or a bank login. Blitzened keeps answers as plain files, so it won't ask you to write that down. Tell somebody you trust where it is kept, and put their name and number in your papers.</p>${again(canRun, 'Run the drill again now')}</div>` }
    if (!question) return { title: 'Nothing left to ask', body: html`<h1>Nobody would notice.</h1><div class="result">${score}<p class="says">Your papers got the stand-in through all ${story.days} days. There is nothing to ask tonight.</p>${again(canRun, 'Run the drill again now')}</div>` }
    if (answered) return { title: 'You can let go', body: html`<h1>The paper holds it now. You can let go.</h1><div class="result">${score}
<p class="says">Counted from the drill: ${question.copes} of ${story.days} days with this answer. The whole drill runs again tonight.</p>
<p>Filed in your Box folder as ${answered.file}: “${answered.said}”</p>${again(canRun, 'Run the whole drill now')}</div>` }
    const hint = hintFor(question, 'own')
    return { title: question.ask, body: html`<h1>${question.ask}</h1><div class="result">${score}
<p class="says">${question.copes > story.daysCoped ? `Simulated: this answer takes your home from ${story.daysCoped} days to ${question.copes}.` : 'More than one thing stops your home that day, so no single answer buys a day yet. This is the first of them.'}</p>
<form action="/answer" method="post" data-owner data-what="${question.what}" data-kind="${question.kind}">
<input type="hidden" name="q" value="${at}"><input type="hidden" name="run" value="${last.runId}"><input type="hidden" name="how" value="${how}">
<label for="answer">Your answer</label>
<textarea id="answer" name="answer" rows="3" maxlength="600" autocomplete="off" required${hint && html` aria-describedby="answer-hint"`}>${given}</textarea>
${hint && html`<p class="hint" id="answer-hint">${hint}</p>`}
<p class="wrong" role="alert"${!wrong && html` hidden`}>${wrong}</p>
<p class="small voice-note" hidden>Your recording goes to Deepgram to be written down. Check the words before you file them: a wrong digit is worse than a gap.</p>
<div class="row"><button class="main" type="submit">File it and let go</button>
<button type="button" class="voice" data-voice hidden>Tap and say it</button>
${of > 1 && html`<a class="button" href="/?q=${(at + 1) % of}">Ask me something else</a>`}</div>
</form></div>` }
  }
  const { title, body } = words()
  return {
    title,
    ...(running ? { head: html`<meta http-equiv="refresh" content="4">` } : {}),
    body: html`<div class="${step ? 'out owner' : 'out owner bare'}">
${step && html`<div class="stage" aria-hidden="true"><div class="area"></div><div class="frame"><picture><source type="image/avif" srcset="/pictures/dark-small.avif"><img src="/pictures/dark-small.webp" width="900" height="1064" alt=""></picture><canvas class="lights" hidden></canvas><svg class="cords" viewBox="0 0 110 130"></svg></div></div>`}
<div class="pull">
${body}
${notRun && html`<p class="wrong" role="status">${notRun}</p>`}
${step && html`<p class="hush">${inWords(step.scene)}</p>`}
${history(nights, answers)}
</div>
${step && jsonScript('owner', { scene: step.scene, papers })}
</div>`,
  }
}
