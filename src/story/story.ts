/** Turns a saved drill into what the page shows. Everything here comes from the drill; nothing is made up for effect. */
import { dateOfDay } from '../core/dates'
import { hasWord } from '../core/text'
import type { DrillResult, Paper, Problem, StuckKind, Verdict } from '../core/types'
import { afterTrying, type Question, questions, type Tried } from './question'

export const LAMPS = ['way-in', 'pet', 'heating', 'power', 'regular-bills', 'internet', 'game', 'water', 'owner-phone', 'boiler'] as const
export type Lamp = (typeof LAMPS)[number]

/** What each lamp stands for, in words short enough for a label. */
export const LAMP_NAMES: Record<Lamp, string> = {
  'way-in': 'Front door', pet: 'Pet', heating: 'Heating', power: 'Power', 'regular-bills': 'Bills', internet: 'Internet', game: 'Weekly game', water: 'Water', 'owner-phone': 'Your phone', boiler: 'Boiler',
}

export interface Quoted { paper: string; quote: string }

export interface Job {
  id: string
  day: number
  title: string
  /** The lamp it keeps on, or null for a job that hangs from the rail of hooks. */
  lamp: Lamp | null
  ok: boolean
  /** What the stand-in did, or what stopped it. */
  said: string
  /** The line it relied on, or the line that shows what is missing. */
  source?: Quoted
  steps: { text: string; source: Quoted }[]
  stuck?: { kind: StuckKind; what: string; evidence: string[] }
}

export interface Story {
  runId: string
  /** ISO day the drill was run. */
  ranOn: string
  /** The clock time it started, UTC. */
  ranAt: string
  /** How the model was reached, for runs that weren't on the Sprites. */
  through?: string
  startDate: string
  days: number
  daysCoped: number
  papers: number
  jobs: Job[]
  questions: Question[]
  cost: { calls: number; usd: number }
  seconds: number
}

/** By the nightly schedule, by the check for a night the schedule missed, or by a person. */
export type Began = 'scheduled' | 'made up' | 'by hand'

/** A drill as it is kept for the page. */
export interface SavedDrill {
  runId: string
  through?: string
  house: string
  /** What set it going. Drills from before there was a schedule don't say. */
  began?: Began
  result: DrillResult
  /** What happened when the best questions were tried as if they had been answered. */
  tried?: Tried[]
  /** The papers it was given. Missing when they are the ones that ship with the page. */
  papers?: Paper[]
  /** Connector calls, without ids. */
  calls?: { time: string; provider: string; method: string; path: string; status: number }[]
}

const ANIMAL = /\b(?:cat|kitten|dog|puppy|greyhound|lurcher|rabbit|hamster|guinea pigs?|tortoise|parrot|budgie|hens?|goldfish|fish|donkey|pony)\b/i
const GAME = /\b(?:ball|court|match|basketball|football|netball|tennis|badminton|five-a-side|pitch)\b/i

/** Which lamp a job belongs to, by what its own title and paper are about. */
export function lampOf(problem: Problem, verdict: Verdict, papers: Paper[]): Lamp | null {
  if (problem.basic) return LAMPS.find((l) => problem.id === `basic-${l}`) ?? null
  if (verdict.stuck?.kind === 'owner_phone') return 'owner-phone'
  const text = `${problem.title} ${problem.thing}`
  if (hasWord(text, 'boiler')) return 'boiler'
  if (/\b(?:wi-?fi|internet|router|broadband)\b/i.test(text)) return 'internet'
  if (GAME.test(text)) return 'game'
  if (/\bbills?\b/i.test(text) || (/\bpay\b/i.test(text) && /\bbill\b/i.test(problem.proof.paper))) return 'regular-bills'
  const paper = papers.find((p) => p.name === problem.proof.paper)
  if (ANIMAL.test(text) || (paper && ANIMAL.test(paper.text.slice(0, 200)))) return 'pet'
  return null
}

const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

/** What every home needs, as the page tells it. On the page "you" is always the owner, and the one in the house is the stand-in. */
const TITLES: Record<string, string> = {
  'basic-way-in': 'The stand-in arrives and the door is locked.',
  'basic-heating': 'The home is cold and the heating is off.',
  'basic-power': 'The lights go out.',
  'basic-internet': 'The stand-in needs to get online.',
  'basic-water': 'A pipe is leaking and the water has to go off.',
  'basic-regular-bills': 'The regular bills have to be paid.',
}

/** A job is written as an order, which reads as one to the visitor. A bill is said as what happens that day. What the day needs is said right under it. */
const titleOf = (title: string): string => {
  const bill = title.match(/^Pay (?:the |your |its )?((?:[a-z-]+ ){1,3}?bill)\b/i)?.[1]
  return sentence(bill ? `The ${bill} is due` : title).replace(/\b(\d[\d,]*(?:\.\d+)?) pounds\b/g, '£$1')
}

/** The stand-in writes its steps as orders to itself. Here "you" would read as the owner, so it becomes "it", except for the owner's own phone. */
export const asTheStandIn = (text: string): string => text
  .replace(/\byourself\b/gi, 'itself')
  .replace(/\byour\b(?! (?:own )?(?:mobile |cell ?)?phone)/gi, (w) => (w[0] === 'Y' ? 'Its' : 'its'))
  .replace(/\byou're\b/gi, "it's").replace(/\byou are\b/gi, 'it is').replace(/\byou have\b/gi, 'it has')
  .replace(/\byou\b/gi, (w) => (w[0] === 'Y' ? 'It' : 'it'))

function whatStopped(verdict: Verdict): string {
  const s = verdict.stuck!
  switch (s.kind) {
    case 'no_proof': return 'No paper says how to do this.'
    case 'missing': return `The stand-in needs ${s.what}. No paper gives it.`
    case 'expired': return `${s.paper} had already run out.`
    case 'owner_phone': return 'This needs a code. It goes to your phone, and you have your phone.'
  }
}

function jobOf(problem: Problem, verdict: Verdict, papers: Paper[]): Job {
  const steps = verdict.steps.map((s) => ({ text: asTheStandIn(sentence(s.text)), source: { paper: s.source.paper, quote: s.source.quote } }))
  const evidence = verdict.stuck?.evidence[0]
  const source = evidence ? { paper: verdict.stuck!.paper, quote: evidence } : steps[0]?.source
  return {
    id: problem.id,
    // A job that gets ready for a later visit fails on the day of that visit, so the drill's own day is the one that counts.
    day: verdict.day,
    title: TITLES[problem.id] ?? titleOf(problem.title),
    lamp: lampOf(problem, verdict, papers),
    ok: verdict.ok,
    said: verdict.stuck ? whatStopped(verdict) : (steps[0]?.text ?? ''),
    ...(source?.quote ? { source } : {}),
    steps,
    ...(verdict.stuck ? { stuck: { kind: verdict.stuck.kind, what: verdict.stuck.what, evidence: verdict.stuck.evidence } } : {}),
  }
}

/** Stuck jobs first, then those that keep a lamp on, then what every home has: the first one is the day's headline. */
const weight = (j: Job): number => (j.ok ? 4 : 0) + (j.lamp ? 0 : 2) + (j.id.startsWith('basic-') ? 0 : 1)

export function storyOf(saved: SavedDrill, papers: Paper[], verdicts = saved.result.verdicts): Story {
  const { result, runId, tried } = saved
  const [, date = '', h = '00', m = '00'] = runId.match(/(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})/) ?? []
  const jobs = result.problems.flatMap((p) => {
    const v = verdicts.find((x) => x.problemId === p.id)
    return v ? [jobOf(p, v, papers)] : []
  }).sort((a, b) => a.day - b.day || weight(a) - weight(b))
  const stuckDays = jobs.filter((j) => !j.ok).map((j) => j.day)
  const asked = questions({ problems: result.problems, verdicts, days: result.days })
  return {
    runId,
    ranOn: date,
    ranAt: `${h}:${m}`,
    ...(saved.through ? { through: saved.through } : {}),
    startDate: result.startDate,
    days: result.days,
    daysCoped: stuckDays.length === 0 ? result.days : Math.min(...stuckDays) - 1,
    papers: papers.length,
    jobs,
    questions: afterTrying(asked, tried ?? [], { verdicts, days: result.days }),
    cost: { calls: result.cost.calls, usd: result.cost.usd },
    seconds: result.seconds,
  }
}

export type LampState = 'idle' | 'held' | 'stuck' | 'off'

/**
 * What each lamp is doing at the end of a day. After the day the home stops, nothing further is reached. The jobs in `settled`
 * count as done, because their question was answered.
 */
export function lampsOn(story: Pick<Story, 'jobs' | 'days'>, day: number, settled: string[] = []): Record<Lamp, LampState> {
  const fine = (j: Job) => j.ok || settled.includes(j.id)
  const stop = Math.min(story.days + 1, ...story.jobs.filter((j) => !fine(j)).map((j) => j.day))
  const over = day >= stop
  // Jobs that wait for the very thing the home stopped on go out with it, whatever their day.
  const blocked = story.jobs.filter((j) => j.day === stop && !fine(j)).map((j) => j.stuck?.what)
  return Object.fromEntries(LAMPS.map((lamp): [Lamp, LampState] => {
    const own = story.jobs.filter((j) => j.lamp === lamp)
    const reached = own.filter((j) => j.day <= Math.min(day, stop))
    if (reached.some((j) => !fine(j)) || (over && own.some((j) => !fine(j) && j.stuck?.kind === 'missing' && blocked.includes(j.stuck.what)))) return [lamp, 'stuck']
    if (reached.length > 0) return [lamp, 'held']
    return [lamp, over ? 'off' : 'idle']
  })) as Record<Lamp, LampState>
}

export function dateLine(iso: string, withYear = true): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' as const } : {}), timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)).replace(',', '')
}

export const dayDate = (story: Pick<Story, 'startDate'>, day: number): string => dateLine(dateOfDay(story.startDate, day), false)
