/** Gathers what the public page shows from the saved drills, into data/public. Usage: npm run public-data */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { grade } from '../src/core/score'
import type { PublicData, SavedPage, Scoreboard } from '../src/page/data'
import type { SavedDrill } from '../src/story/story'
import type { PlanMark, PlanRun } from './plan-summary'
import { readHouse, readRuns } from './score-runs'

const ROOT = join(import.meta.dirname, '..')
const json = <T>(...path: string[]) => JSON.parse(readFileSync(join(ROOT, ...path), 'utf8')) as T
const idOf = (runId: string) => runId.replace(/^.*?-(\d{4})(\d{2})(\d{2})(\d{4,9})-\d+$/, '$1-$2-$3-$4')

const FACTS: Record<string, string> = {
  H1: 'How to reach Ines, who has the electricity account number',
  H2: 'How to reach Ines, who keeps the club number',
  H3: "The cat's new dose, which the vet gave by phone",
  H4: "That the permit needs a code from the owner's own phone",
  H5: 'That the boiler cover had run out',
}

/** `remarked`: the marking was corrected after the results of this check were known. */
const CHECKS: { name: string; houses: string[]; bar: string; note: string; remarked: boolean }[] = [
  { name: 'First check, 27 December', houses: ['unseen-11', 'unseen-13'], bar: 'Two homes, five drills each. The bar was 9 of 10: not passed.', note: 'All the misses had one cause: a school called an Academy was not taken for a public place. The rule was put right afterwards.', remarked: true },
  { name: 'Second check, 28 December', houses: ['unseen-14', 'unseen-15'], bar: 'Two more homes. The bar was 9 of 10: not passed, and two of the ten drills were cut off before the end.', note: 'All the misses had one cause: a job to renew something on the day it ran out, which no paper asked for. That was put right too.', remarked: true },
  { name: 'Third check, 28 December', houses: Array.from({ length: 10 }, (_, i) => `unseen-${i + 16}`), bar: 'Ten more homes, one drill each. The bar was 9 of 10: not passed.', note: 'The four misses came from rules that were too strict: an amount given in another paper, the address of a public library, a code that only a visitor uses, and a job that was only a day late. Those rules were put right afterwards. The home with the boat still stops too early.', remarked: true },
  { name: 'Fourth check, 28 December', houses: Array.from({ length: 10 }, (_, i) => `unseen-${i + 26}`), bar: 'Ten more homes, one drill each. The bar was 9 of 10: passed.', note: "The one miss is the houseboat. The drill stopped on day 6, because no paper says what the coal costs. That is true, and our answer key had overlooked it. It still counts as a miss. In five homes the drill also walked past a code that is sent to the owner's phone.", remarked: false },
]

export function publicData(): Omit<PublicData, 'papers'> & { papers: PublicData['papers'] } {
  const { papers, key } = readHouse('sample-house')
  const trim = ({ runId, result, through }: { runId: string; result: SavedDrill['result']; through?: string }, house: string): SavedDrill => ({ runId: idOf(runId), house, ...(through ? { through } : {}), result })
  const nights = [...readRuns('proof/drills'), ...readRuns('proof/live')].map((r) => trim(r, 'sample-house')).sort((a, b) => b.runId.localeCompare(a.runId))
  const marks = nights.map((n) => ({ run: n.runId, ...grade(n.result, key) }))
  const plan = json<{ runs: PlanMark[] }>('proof', 'through-claude-code.json').runs
  const scoreboard: Scoreboard = {
    official: {
      runs: nights.length,
      planted: key.hidden.length * nights.length,
      found: marks.reduce((n, m) => n + m.found.length, 0),
      falseAlarms: marks.flatMap((m) => m.falseAlarms.map((job) => ({ run: m.run, job }))),
      rows: key.hidden.map((h) => ({ id: h.id, fact: FACTS[h.id] ?? h.proofSpan, paper: h.paper, line: h.proofSpan, day: h.day, foundIn: marks.filter((m) => m.found.includes(h.id)).length, runs: marks.length })),
    },
    checks: CHECKS.map(({ name, houses, bar, note, remarked }) => {
      const rows = houses.map((house) => {
        const own = plan.filter((m) => m.house === house)
        const said = own.map((m) => m.saidThen ?? m.daysCoped)
        const home = json<{ home?: string }>('data', 'answers', `${house}.json`).home ?? house
        return { house, home: home.charAt(0).toUpperCase() + home.slice(1), right: own[0]!.rightCount, said, rightDrills: own.filter((m) => (m.saidThen ?? m.daysCoped) === m.rightCount).length, drills: own.length }
      })
      const own = plan.filter((m) => houses.includes(m.house))
      const sum = (of: (m: PlanMark) => number) => own.reduce((n, m) => n + of(m), 0)
      return { name, bar, note, remarked, found: sum((m) => m.then.looser.found), planted: sum((m) => m.planted), falseAlarms: sum((m) => m.then.looser.falseAlarms), sameLine: { found: sum((m) => m.then.sameLine.found), falseAlarms: sum((m) => m.then.sameLine.falseAlarms) }, stricter: { found: sum((m) => m.then.found), falseAlarms: sum((m) => m.then.falseAlarms) }, today: { right: sum((m) => Number(m.daysCoped === m.rightCount)), found: sum((m) => m.found), falseAlarms: sum((m) => m.falseAlarms.length) }, houses: rows, right: rows.reduce((n, r) => n + r.rightDrills, 0), drills: rows.reduce((n, r) => n + r.drills, 0) }
    }),
  }
  const answeredFile = readdirSync(join(ROOT, 'proof', 'through-claude-code')).flatMap((v) => readdirSync(join(ROOT, 'proof', 'through-claude-code', v)).filter((f) => f.startsWith('answered-house-')).map((f) => join('proof', 'through-claude-code', v, f))).sort()[0]!
  const pages = readdirSync(join(ROOT, 'proof', 'pages')).sort().map((f): SavedPage => {
    const { recording: _, ...p } = json<Omit<SavedPage, 'about'> & { recording?: unknown }>('proof', 'pages', f)
    return { ...p, about: ABOUT[f] ?? f }
  })
  return { nights, papers, answered: { saved: trim(json<PlanRun>(answeredFile), 'answered-house'), papers: readHouse('answered-house').papers }, pages: pages.sort((a, b) => b.result.daysCoped - a.result.daysCoped), scoreboard }
}

const ABOUT: Record<string, string> = {
  'start-here-md.json': 'A page about how the house works.',
  'filled-in-outline-txt.json': 'The outline, filled in.',
  'text-message-txt.json': 'A note like a text message.',
  'on-the-fridge-md.json': 'A note for the fridge door.',
}

if (process.argv[1]?.endsWith('public-data.mjs')) {
  const to = join(ROOT, 'data', 'public')
  mkdirSync(to, { recursive: true })
  for (const [name, value] of Object.entries(publicData())) {
    writeFileSync(join(to, `${name}.json`), `${JSON.stringify(value)}\n`)
    console.log(name, `${Math.round(JSON.stringify(value).length / 1024)} KB`)
  }
}
