import type { Paper } from '../core/types'
import { hangingAll, inWords, type Scene } from '../story/scene'
import { type Job, LAMP_NAMES, storyOf } from '../story/story'
import { takeOut } from '../story/take-out'
import type { PublicData } from './data'
import { type Html, html, jsonScript, marked } from './html'

export interface Without {
  without: string[]
  daysCoped: number
  days: number
  /** One sentence that says what happened. */
  says: string
  /** The same in a few words, to stand under the house on a phone. */
  short: string
  lost: { title: string; day: number; nobodyKnows: boolean }[]
  scene: Scene
  words: string
}

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

const MOST_COUNTED = 1000
const counted = new WeakMap<PublicData, Map<string, Without>>()

/** What the answered house does without some of its papers. The same papers always give the same answer, so each is counted once and a crowd doesn't wait for it. */
export function withoutPapers(data: PublicData, wanted: string[]): Without {
  const without = data.answered.papers.map((p) => p.name).filter((n) => wanted.includes(n))
  let known = counted.get(data)
  if (!known) counted.set(data, known = new Map())
  const key = JSON.stringify(without)
  let answer = known.get(key)
  if (!answer) {
    answer = count(data, without)
    if (known.size < MOST_COUNTED) known.set(key, answer)
  }
  return answer
}

function count({ answered: { saved, papers } }: PublicData, without: string[]): Without {
  const out = takeOut(saved.result, papers, without)
  const story = storyOf(saved, papers, out.verdicts)
  const lost = out.lost.map((id) => story.jobs.find((j) => j.id === id) as Job)
  const lamps = [...new Set(lost.flatMap((j) => (j.lamp ? [LAMP_NAMES[j.lamp].toLowerCase()] : [])))]
  const first = lost[0]
  const scene = hangingAll(story.jobs)
  const says = without.length === 0 ? `Every paper is in its place, and the house gets through all ${story.days} days.`
    : !first ? `Nothing changes. Nobody needed ${list(without)}.`
    : `Without ${list(without)} it stops on day ${first.day}: ${first.title}${out.unknown.includes(first.id) ? ' Nobody even knows it is due.' : ''}${lamps.length > 0 ? ` Lights out: ${list(lamps)}.` : ''}`
  const short = without.length === 0 ? 'Every paper is in its place.' : first ? `Day ${first.day}: ${first.title}` : 'Nothing changes.'
  return { short, without, daysCoped: out.daysCoped, days: story.days, says, lost: lost.map((j) => ({ title: j.title, day: j.day, nobodyKnows: out.unknown.includes(j.id) })), scene, words: inWords(scene) }
}

const address = (names: string[]) => (names.length === 0 ? '/take-a-page-out' : `/take-a-page-out?${names.map((n) => `without=${encodeURIComponent(n)}`).join('&')}`)

/** How many jobs fall when this paper alone is gone: counted the same way as when somebody takes it out, so the two can't disagree. */
const restingOn = (paper: Paper, data: PublicData): number => withoutPapers(data, [paper.name]).lost.length

export function takeOutPage(data: PublicData, wanted: string[]): { body: Html; title: string } {
  const { saved, papers } = data.answered
  const now = withoutPapers(data, wanted)
  // The papers that hold the most up come first: taking one of those shows the most.
  const inOrder = [...papers].sort((a, b) => restingOn(b, data) - restingOn(a, data) || a.name.localeCompare(b.name))
  // Every line that a plan used: the one that says what to do, and those that give the facts it needs.
  const used = saved.result.verdicts.flatMap((v) => v.steps.flatMap((s) => [s.source, ...s.needs.map((n) => n.source)]))
  const quotes = (p: Paper) => [...new Set(used.filter((s) => s?.paper === p.name).map((s) => s!.quote))]
  return {
    title: 'Take a page out',
    body: html`<div class="out">
<div class="stage" aria-hidden="true"><div class="area"></div><div class="frame"><picture><source type="image/avif" srcset="/pictures/lit-small.avif 900w, /pictures/lit-large.avif 1400w" sizes="(min-width: 1024px) 60vw, 100vw"><img src="/pictures/lit-small.webp" width="900" height="1064" alt=""></picture><canvas class="lights" hidden></canvas><svg class="cords" viewBox="0 0 110 130"></svg></div><div class="tally"><p data-score>${now.daysCoped} of ${now.days} days</p><p class="why" data-short>${now.short}</p></div></div>
<div class="pull">
<h1>Take a page out</h1>
<p class="lead">The sample house, with every question answered. Take a paper away and see what goes dark.</p>
<div class="result"><p class="big-score" data-score>${now.daysCoped} of ${now.days} days</p>
<p class="says" role="status" data-says>${now.says}</p>
<ul class="also" data-lost>${now.lost.map((l) => html`<li><b>Day ${l.day}:</b> ${l.title}${l.nobodyKnows && ' Nobody knows.'}</li>`)}</ul>
<p class="hush" data-words>${now.words}</p></div>
<ul class="papers">${inOrder.map((p) => {
      const out = now.without.includes(p.name)
      const jobs = restingOn(p, data)
      const next = out ? now.without.filter((n) => n !== p.name) : [...now.without, p.name]
      return html`<li${out && html` class="gone"`} data-name="${p.name}"><details><summary><span class="file">${p.name}</span> <span class="rests">${jobs === 0 ? 'Nothing rests on it' : jobs === 1 ? '1 job rests on it' : `${jobs} jobs rest on it`}</span></summary><pre>${marked(p.text, quotes(p))}</pre></details>
<a class="button" role="button" href="${address(next)}" data-toggle="${p.name}">${out ? 'Put it back' : 'Take it out'}<span class="hush">: ${p.name}</span></a></li>`
    })}</ul>
<details class="more"><summary>How this is worked out</summary><p class="small">No model is asked here. Code checks the drill's own plans again with that paper gone, so the answer is instant and always the same. It can't know whether the stand-in would have found another way. That drill ran on ${saved.through ? 'the builder’s computer through Claude Code' : 'the Sprites'}, with the same model and checks.</p></details>
</div>
${jsonScript('out', { scene: now.scene, papers })}
</div>`,
  }
}
