import { dateLine } from '../story/story'
import type { PublicData } from './data'
import { type Html, html, marked } from './html'

export function paperPage(data: PublicData, name: string, quote?: string): { body: Html; title: string } | null {
  const paper = [...data.papers, ...data.answered.papers].find((p) => p.name === name)
  if (!paper) return null
  return { title: name, body: html`<article class="one"><p><a href="/report">The report</a></p><h1 class="file-title">${name}</h1><p>A paper of the sample house, which is invented.</p><pre class="whole">${marked(paper.text, quote ? [quote] : [])}</pre></article>` }
}

/** All the checks on unseen homes together: how many gaps were found, and on which side of the right day the wrong drills fell. */
export function overall(checks: PublicData['scoreboard']['checks']): { found: number; planted: number; drills: number; right: number; early: number; late: number } {
  const each = checks.flatMap((c) => c.houses.flatMap((h) => h.said.map((said) => said - h.right)))
  const add = (of: 'found' | 'planted') => checks.reduce((n, c) => n + c[of], 0)
  return { found: add('found'), planted: add('planted'), drills: each.length, right: each.filter((d) => d === 0).length, early: each.filter((d) => d < 0).length, late: each.filter((d) => d > 0).length }
}

type Check = PublicData['scoreboard']['checks'][number]
const checkTable = (c: Check): Html => html`<table><thead><tr><th scope="col">Home</th><th scope="col">Right answer</th><th scope="col">What ${c.houses.every((h) => h.drills === 1) ? 'the drill' : 'each drill'} said</th></tr></thead><tbody>${c.houses.map((h) => html`<tr${h.rightDrills < h.drills && html` class="miss"`}><td data-head="Home">${h.home}</td><td data-head="Right answer">${h.right} ${h.right === 1 ? 'day' : 'days'}</td><td data-head="What each drill said">${h.said.join(', ')}${h.rightDrills < h.drills && html` <b>${h.drills === 1 ? 'Wrong' : `Wrong in ${h.drills - h.rightDrills} of ${h.drills}`}</b>`}</td></tr>`)}</tbody></table>`

/** Which way the wrong drills were wrong. */
function verdictOn({ early, late }: { early: number; late: number }): string {
  if (early + late === 0) return 'No drill stopped on the wrong day.'
  if (late === 0) return early === 1 ? 'The one miss was too early, not too late.' : `Every miss was too early, never too late: all ${early} wrong drills stopped before the right day.`
  if (early === 0) return late === 1 ? 'The one miss was too late.' : `All ${late} misses were too late.`
  return `Of the wrong drills, ${early} stopped too early and ${late} too late.`
}

/** The counts shown are the ones from when the drills ran. What changed afterwards is said beside them, with what it would make of the same answers. */
const corrected = (c: Check): Html => html`${c.remarked && c.sameLine.found !== c.found && html`<p>We corrected the marking after seeing these results. At first a gap counted only if the drill quoted the same line as our answer, which gave ${c.sameLine.found} of ${c.planted}. Since then it also counts if the drill says that the same fact is missing.</p>`}
${(c.stricter.found !== c.found || c.stricter.falseAlarms !== c.falseAlarms) && html`<p>On 30 December we made the marking stricter: a gap counts only on its own day, and a paper that had run out only if the drill says that it had. Marked that way, these drills found ${c.stricter.found} of ${c.planted} gaps, with ${c.stricter.falseAlarms} false alarms.</p>`}
<p>The drill's rules have changed since this check too. On the same saved answers, today's rules and marking give ${c.today.right} of ${c.drills} right, ${c.today.found} of ${c.planted} gaps and ${c.today.falseAlarms} false alarms. We had seen the answers by then, so that proves nothing about new homes.</p>`

export function testPage(data: PublicData): { body: Html; title: string } {
  const { official, checks } = data.scoreboard
  // The latest check comes first, whatever it says. The sample house, which the drill was built on, comes last.
  const last = checks.at(-1)!
  const earlier = checks.slice(0, -1)
  const [sum, all] = [overall([last]), overall(checks)]
  return {
    title: 'Can you trust it?',
    body: html`<article class="report tested">
<h1>Can you trust it?</h1>
<p class="lead">We hid gaps in ${last.houses.length} made-up homes that the drill had never seen. Then we checked what it noticed.</p>
<div class="figures"><p><span class="big-score">${last.right} of ${last.drills}</span> homes right: the drill stopped on the right day</p>
<p><span class="big-score">${last.found} of ${last.planted}</span> hidden gaps found</p>
<p><span class="big-score">${last.falseAlarms}</span> false alarms: jobs it called stuck that weren't on our list</p></div>
<p class="says">${verdictOn(sum)}</p>
<p>${sum.early > 0 && 'Too early means it stopped before the first gap on our list. '}${sum.late > 0 && 'Too late means it walked past the first gap. '}It walked past ${last.planted - last.found} of the ${last.planted} gaps without noticing, so a good score is not a promise. We had asked for 9 of 10 right, and ${last.right >= 0.9 * last.drills ? 'it got there' : "it didn't get there"}. These are the results from when the drills ran.</p>
${corrected(last)}
<details class="check"><summary><h3>The ${last.houses.length} homes, one by one</h3></summary>${checkTable(last)}<p>${last.note}</p></details>
<details class="check"><summary><h3>How the check was done</h3></summary><p>A model wrote the homes from a short brief, with five planted gaps in all but one, which has none. We put right the mistakes we found in them, and locked in each home and its answers before the first drill on it. Then we compared the day the drill stopped with the right day. The days, gaps and false alarms are what each drill said when it ran. We had meant the third check to be the last, and ran this one after putting right what that one showed.</p></details>
${earlier.map((c) => html`<details class="check"><summary><h3>${c.name}: ${c.right} of ${c.drills} right</h3></summary><p>${c.bar} ${c.note}</p>
<p>These drills found ${c.found} of ${c.planted} planted gaps, and ${c.falseAlarms} of the jobs they called stuck were not on our list.</p>${corrected(c)}
${checkTable(c)}</details>`)}
<p class="small">All ${checks.length === 4 ? 'four' : checks.length} checks together: ${all.right} of ${all.drills} drills right, ${all.found} of ${all.planted} gaps found.${all.late === 0 && ' Every miss was too early.'}</p>
<h2>The sample house</h2>
<p>This is the house on the first page, and the drill was built on it. So these scores prove little by themselves.</p>
<div class="figures"><p><span class="big-score">${official.found} of ${official.planted}</span> hidden facts found in the sample house, over ${official.runs} drills</p>
<p><span class="big-score">${official.falseAlarms.length}</span> false alarms in those ${official.runs} drills</p></div>
<details class="check"><summary><h3>The five facts we hid in it</h3></summary><table><thead><tr><th scope="col">What was left out</th><th scope="col">Where</th><th scope="col">Day</th><th scope="col">Found</th></tr></thead>
<tbody>${official.rows.map((r) => html`<tr><td data-head="What was left out">${r.fact}</td><td data-head="Where"><a href="/papers/${encodeURIComponent(r.paper)}">${r.paper}</a><q>${r.line}</q></td><td data-head="Day">${r.day}</td><td data-head="Found">${r.foundIn} of ${r.runs}</td></tr>`)}</tbody></table></details>
${official.falseAlarms.length > 0 && html`<h3>The false alarms</h3><ul class="plain">${official.falseAlarms.map((f) => html`<li>${f.job}, in drill ${f.run}</li>`)}</ul>`}
<p class="row next"><a class="main" href="/run-me-over">Try a page of your own</a><a class="button" href="/take-a-page-out">Take a page out of the sample house</a></p>
<p class="small">The checks on new homes ran on the builder's computer through Claude Code, with the same model, instructions and checks as the live machines, to save the live site's credit.</p>
</article>`,
  }
}

export function howPage(data: PublicData): { body: Html; title: string } {
  const last = data.nights[0]!
  return {
    title: 'How it works',
    body: html`<article class="report how">
<h1>How it works</h1>
<p class="lead">In most homes one person knows which bill is paid by phone, where the water shuts off and how much the cat may have. Nobody finds out what is missing from the papers until that person is in hospital. So Blitzened finds out every night, while it doesn't matter.</p>
<ol class="how-steps">
<li><h2>Your papers stay in Box</h2><p>Bills, notes, emails and manuals, as plain files in one folder of your own. Blitzened reads them and files its answers and reports beside them. It can't delete anything.</p></li>
<li><h2>One machine remembers, one forgets</h2><p>The keeper is a Fly.io Sprite that holds the schedule and the history. The stand-in is a second Sprite that is put back to a clean state before every drill. Box refuses it, and it can reach its language model and nothing else. All it knows about you is the folder it is handed.</p></li>
<li><h2>The model tries, code decides</h2><p>The stand-in works through twelve simulated days: getting in, heat, power, internet, water, the bills, and every job it finds in your papers. For each it writes steps and must quote a line for every fact. Code checks the quote word for word, and catches papers that have run out and codes that would go to your phone. No line, no credit.</p></li>
<li><h2>One question a night</h2><p>Code counts which single answer would buy the most days, and you are asked only that. You say it or type it, the answer becomes a paper in your folder, and the next drill lasts longer.</p></li>
</ol>
<h2>What it doesn't do</h2>
<ul class="plain"><li>The days are simulated. Nobody rings anybody.</li><li>It takes each day by itself, so it misses a job that has to be started the day before.</li><li>It can be wrong. <a href="/can-you-trust-it">Can you trust it?</a> shows how often, misses included.</li></ul>
<p class="row next"><a class="main" href="/run-me-over">Try a page of your own</a><a class="button" href="/take-a-page-out">Take a page out of the sample house</a></p>
<p class="small">Last official drill: ${dateLine(last.runId.slice(0, 10))}.</p>
</article>`,
  }
}
