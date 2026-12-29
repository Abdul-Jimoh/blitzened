/** What the picture shows at each step of the story. The page's words and both kinds of picture are made from the same list. */
import { type Job, type Lamp, LAMP_NAMES, LAMPS, type LampState, lampsOn, type Story } from './story'

/** What the end of a lamp's cord holds. */
export type End = 'key' | 'paper' | 'clip' | 'coil' | 'none' | 'loose'

export interface Hang { lamp: Lamp; end: End; paper?: string; quote?: string; /** From 0 to 1. */ level: number }

/** The whole house is always in view: with the key under it, or with the papers. */
export type Framing = 'opening' | 'papers'

export interface Scene {
  hangs: Hang[]
  key: boolean
  framing: Framing
  /** The lamp that this step is about. */
  about?: Lamp
}

export type StepKind = 'opening' | 'accident' | 'day' | 'stop' | 'question' | 'filed' | 'end'
export interface Step { id: string; kind: StepKind; day?: number; jobs: Job[]; scene: Scene; /** True for steps that only an answer brings. */ after?: true }

/** Whether a job is done at this step: by the papers, or by the answer once it is filed. */
export const fineAt = (step: Pick<Step, 'after'>, job: Job, story: Pick<Story, 'questions'>): boolean => job.ok || (step.after === true && (story.questions[0]?.jobs.includes(job.id) ?? false))

/** A lamp that isn't needed yet is on standby. */
export const STANDBY = 0.12
const LEVEL: Record<LampState, number> = { held: 1, idle: STANDBY, stuck: 0, off: 0 }
const END: Record<LampState, End> = { held: 'paper', idle: 'coil', stuck: 'clip', off: 'none' }

function hangs(story: Pick<Story, 'jobs' | 'days'>, states: Record<Lamp, LampState>, day: number, answer?: { paper: string; quote: string; jobs: string[] }): Hang[] {
  return LAMPS.map((lamp): Hang => {
    const state = states[lamp]
    const job = story.jobs.filter((j) => j.lamp === lamp && j.day <= day && (j.ok || answer?.jobs.includes(j.id))).at(-1)
      ?? story.jobs.find((j) => j.lamp === lamp && answer?.jobs.includes(j.id))
    const source = job && answer?.jobs.includes(job.id) ? answer : job?.source
    return { lamp, end: END[state], level: LEVEL[state], ...(state === 'held' && source ? { paper: source.paper, quote: source.quote } : {}) }
  })
}

const everything = (end: End, level: number): Hang[] => LAMPS.map((lamp) => ({ lamp, end, level }))

export const ANSWER_PAPER = 'your-answer.md'

/** The whole story: the opening, the accident, each day up to the stop, the question, and the days the answer buys. */
export function stepsOf(story: Story): Step[] {
  const steps: Step[] = [
    { id: 'start', kind: 'opening', jobs: [], scene: { hangs: everything('key', 1), key: true, framing: 'opening' } },
    { id: 'accident', kind: 'accident', jobs: [], scene: { hangs: everything('loose', 0), key: false, framing: 'opening' } },
  ]
  const dayStep = (day: number, settled: string[], answer?: Parameters<typeof hangs>[3]): Step => {
    const jobs = story.jobs.filter((j) => j.day === day)
    const about = jobs.find((j) => j.lamp)?.lamp ?? undefined
    return { id: `day-${day}`, kind: 'day', day, jobs, scene: { hangs: hangs(story, lampsOn(story, day, settled), day, answer), key: false, framing: 'papers', ...(about ? { about } : {}) }, ...(answer ? { after: true as const } : {}) }
  }
  const last = Math.min(story.days, story.daysCoped + 1)
  for (let day = 1; day <= last; day++) steps.push(dayStep(day, []))
  const stopped = steps.at(-1)!
  const asked = story.questions[0]
  if (story.daysCoped >= story.days || !asked) return steps
  steps.push({ id: 'stop', kind: 'stop', day: last, jobs: story.jobs.filter((j) => !j.ok), scene: stopped.scene })
  steps.push({ id: 'question', kind: 'question', jobs: story.jobs.filter((j) => asked.jobs.includes(j.id)), scene: stopped.scene })
  const answer = { paper: ANSWER_PAPER, quote: '', jobs: asked.jobs }
  if (asked.copes <= story.daysCoped) return steps
  steps.push({ id: 'filed', kind: 'filed', day: last, jobs: steps.at(-1)!.jobs, after: true, scene: { hangs: hangs(story, lampsOn(story, last, asked.jobs), last, answer), key: false, framing: 'papers', ...(stopped.scene.about ? { about: stopped.scene.about } : {}) } })
  const end = Math.min(story.days, asked.copes + 1)
  for (let day = last + 1; day <= end; day++) steps.push(dayStep(day, asked.jobs, answer))
  return steps
}

/** On the day a lamp has nothing to hang from, the strings of coloured lights go down, so that the empty clip is what is seen. */
export const isStuck = ({ hangs: all, about }: Pick<Scene, 'hangs' | 'about'>): boolean => all.some((h) => h.lamp === about && h.end === 'clip')

/** Every paper hanging, for "Take a page out". One lamp for each, by the last job that rests on it. */
export function hangingAll(jobs: Job[]): Scene {
  return {
    key: false,
    framing: 'papers',
    hangs: LAMPS.map((lamp): Hang => {
      const own = jobs.filter((j) => j.lamp === lamp)
      const failed = own.find((j) => !j.ok)
      const source = own.at(-1)?.source
      if (own.length === 0) return { lamp, end: 'coil', level: STANDBY }
      return failed ? { lamp, end: 'clip', level: 0 } : { lamp, end: 'paper', level: 1, ...(source ? { paper: source.paper, quote: source.quote } : {}) }
    }),
  }
}

const list = (lamps: Lamp[]) => lamps.map((l) => LAMP_NAMES[l].toLowerCase()).join(', ')

/** The same thing in a sentence, for anybody who doesn't see the picture. */
export function inWords({ hangs: all, key }: Scene): string {
  if (key) return 'In the picture: every lamp in the house is lit, and every cord hangs from one ring with your house key on it.'
  if (all.every((h) => h.end === 'loose')) return 'In the picture: the key is gone, the cords hang loose and the house is dark.'
  const by = (end: End) => all.filter((h) => h.end === end).map((h) => h.lamp)
  const parts = [
    by('paper').length ? `Lit, each covered by a paper: ${list(by('paper'))}.` : 'No lamp is lit.',
    by('clip').length ? `Out, with an empty clip: ${list(by('clip'))}.` : '',
    by('coil').length ? `Not needed yet: ${list(by('coil'))}.` : '',
    by('none').length ? `Not reached: ${list(by('none'))}.` : '',
  ]
  return `In the picture: ${parts.filter(Boolean).join(' ')}`
}
