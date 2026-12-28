/**
 * What the narrator can say. Every line is short and says nothing about the wording of a particular night, so one set of
 * recordings fits whatever the next drill finds. The page's own words always say the same, for anybody who listens to nothing.
 */
import { fineAt, type Step } from './scene'
import { LAMPS, type Lamp, type Story } from './story'

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
export const DAYS = 12
const days = (n: number) => `${NUMBERS[n]!.toLowerCase()} ${n === 1 ? 'day' : 'days'}`

const HELD: Record<Lamp, string> = {
  'way-in': 'The stand-in arrives, and the door is locked. Luckily, a paper says how to get in.',
  pet: 'The cat needs looking after, and somebody wrote down how.',
  heating: "It's freezing. The papers know how the heating works.",
  power: 'Everything goes dark. A paper says how to get the lights back.',
  'regular-bills': 'The bills are due. The papers say how they get paid.',
  internet: "There's no internet. A paper says how to get online.",
  game: 'The weekly game needs booking, and a paper says how.',
  water: 'A pipe is leaking. Thankfully, a paper says how to shut the water off.',
  'owner-phone': 'This one needs your phone, and there is a way round it.',
  boiler: 'The boiler needs somebody to look at it, and the papers say who.',
}
const STUCK: Record<Lamp, string> = {
  'way-in': 'The stand-in arrives. The door is locked, and no paper says how to get in.',
  pet: 'The cat needs something, and only you know what.',
  heating: "It's freezing, and no paper says how the heating works.",
  power: 'Everything goes dark, and no paper says how to get the lights back.',
  'regular-bills': 'A bill is due. Only you know how to pay it.',
  internet: "There's no internet, and only you know how to get online.",
  game: 'The weekly game needs booking, and only you know how.',
  water: 'A pipe is leaking, and no paper says how to shut the water off.',
  'owner-phone': 'This needs a code. It goes to your phone, and you have your phone.',
  boiler: "The boiler needs somebody to look at it, and the papers can't arrange that.",
}

export const LINES: Record<string, string> = {
  start: 'Every home has one person who knows where everything is. What happens to your home when that person is away?',
  accident: "Oh dear. You've been hit by a reindeer. You'll be fine, but you won't be home for twelve days. So a stand-in has to run your home. It's a stranger here, and all it has is the papers you left.",
  held: 'Something else is due. The papers cover it.',
  stuck: "Something is due, and the papers don't say enough.",
  nothing: 'A quiet day. Nothing is due.',
  question: 'So Blitzened asks you one question. Just one, the one that helps the most. Go on. Answer it.',
  end: 'One question a night, until you could leave for all twelve days, and nobody would notice.',
  whole: 'Twelve days. Your papers can run the house without you.',
  ...Object.fromEntries(Array.from({ length: DAYS }, (_, i) => [`day-${i + 1}`, `Day ${NUMBERS[i + 1]!.toLowerCase()}.`])),
  ...Object.fromEntries(Array.from({ length: DAYS }, (_, i) => [`stop-${i}`, i === 0 ? "And that's where it stops. On the very first day." : `And that's where it stops. Your home lasted ${days(i)} without you.`])),
  ...Object.fromEntries(Array.from({ length: DAYS }, (_, i) => [`filed-${i + 1}`, `You can let go now. The paper is holding it. With that one answer, your home lasts ${days(i + 1)}.`])),
  ...Object.fromEntries(LAMPS.flatMap((l) => [[`held-${l}`, HELD[l]], [`stuck-${l}`, STUCK[l]]])),
}

/** What is said at one step of the story, as a list of recordings to play one after another. */
export function saidAt(step: Pick<Step, 'kind' | 'day' | 'jobs' | 'after'>, story: Pick<Story, 'days' | 'daysCoped' | 'questions'>): string[] {
  const first = step.jobs[0]
  switch (step.kind) {
    case 'opening': return ['start']
    case 'accident': return ['accident']
    case 'stop': return [`stop-${story.daysCoped}`]
    case 'question': return ['question']
    case 'filed': return [`filed-${story.questions[0]!.copes}`]
    case 'end': return ['end']
    default: {
      const how = !first ? 'nothing' : `${fineAt(step, first, story) ? 'held' : 'stuck'}${first.lamp ? `-${first.lamp}` : ''}`
      return [`day-${step.day}`, how, ...(step.day === story.days && story.daysCoped === story.days ? ['whole'] : [])]
    }
  }
}
