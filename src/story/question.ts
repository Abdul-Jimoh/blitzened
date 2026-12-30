import { score } from '../core/score'
import { normalise, phoneNumbers } from '../core/text'
import type { DrillResult, Paper, Problem, Stuck, StuckKind, Verdict } from '../core/types'
import { tidyPhone, triedOne } from './phone'

export interface Question {
  /** What the owner is asked. */
  ask: string
  /** What is missing, such as "a phone number for Ines". */
  what: string
  kind: StuckKind
  /** Every job that is stuck on it, in the order of their days. */
  jobs: string[]
  /** How long the home would cope if this were answered and nothing else. */
  copes: number
  /** Whether a second drill, run as if it had been answered, got those jobs done. Missing if it wasn't tried. */
  tried?: Omit<Tried, 'question'>
}

export interface Tried { question: string; worked: string[]; failed: string[] }

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1).replace(/[.!?]$/, '')

export function questionFor(problem: Problem, stuck: Stuck): string {
  switch (stuck.kind) {
    case 'missing': {
      const person = stuck.what.match(/^a phone number for (.+)$/)
      if (person) return `What is ${person[1]}'s phone number?`
      if (/^(?:where|who|when|how|which|what)\b/i.test(stuck.what)) return `Can you say ${stuck.what.replace(/[?.]$/, '')}?`
      return `What is ${stuck.what.replace(/^an? /, 'the ')}?`
    }
    case 'expired': return `${stuck.paper} has run out. What takes its place?`
    case 'owner_phone': return `How can somebody do this without your phone: ${lower(problem.title)}?`
    case 'no_proof': return `How does somebody do this: ${lower(problem.title)}?`
  }
}

/** Two jobs are stuck on the same thing if the same fact is missing, or the same paper has run out. */
const sameThing = (s: Stuck): string => (s.kind === 'missing' ? s.what.toLowerCase() : s.kind === 'expired' ? `expired ${s.paper}` : `${s.kind} ${s.paper} ${s.evidence.join()}`)

/** The answer is kept as a plain file, so nobody is ever asked to write one of these down. */
const SECRET = new RegExp([
  String.raw`pass[ -]?(?:word|code|phrase|key)s?|pins?|log-?(?:in|on)s?|log(?:ging)? in|logging on|log on (?:details?|names?|codes?|id)|sign-?in|one[ -]time|otps?|cvv2?|cvc2?|csc`,
  // A code that comes by text, from the bank or from its card reader works once. The code that a landlord sent opens a door.
  String.raw`codes? (?:[\w'-]+ ){0,4}?(?:sent|sends|text(?:s|ed)?) (?:[\w'-]+ ){0,4}?(?:phone|mobile|text|sms)|(?:sms|text(?: message)?) codes?`,
  String.raw`codes? (?:that )?(?:(?:the|your|my|our) )?(?:[\w-]+ )?bank (?:sends?|sent|text(?:s|ed)?)|(?<!sort )codes? (?:from|for|of|(?:[\w'-]+ ){0,3}?(?:sent|texted|given|issued) (?:by|from)) (?:(?:the|your|my|our) )?(?!food )(?:[\w-]+ )?bank|codes? (?:[\w'-]+ ){1,4}?bank(?:ing)? app`,
  String.raw`card reader codes?|codes? (?:[\w'-]+ ){1,4}?card reader|credentials|log on (?:for|to)`,
  String.raw`(?:security|secret) (?:code|number|question|answer|word|phrase)|memorable (?:word|name|place|date|information|number)`,
  String.raw`(?:online|telephone|phone|mobile|internet) banking|bank(?:ing)?(?: app)?(?:'s)? (?:[\w-]+ ){0,2}?(?:details|codes?|log-?in|card)`,
  String.raw`(?:approval|authori[sz]ation|authentication|authenticator|verification|confirmation|recovery|backup|two-factor|2fa) codes?`,
  String.raw`card(?:'s)? (?:number|details|code)|(?:number|code|digits) (?:of|for|on) the (?:[\w-]+ )*card`,
].map((part) => `\\b(?:${part})\\b`).join('|'), 'i')
export const isSecret = ({ what, kind }: Pick<Question, 'what' | 'kind'>): boolean => kind === 'missing' && SECRET.test(normalise(what))

/** The most days first, then the answer that settles more jobs. Equal ones stay in the order of their days. */
const best = (a: Question, b: Question): number => b.copes - a.copes || b.jobs.length - a.jobs.length

/**
 * Every question the drill leaves open, best first. A password, a PIN or a bank login is never one of them. The days are counted over the drill's own verdicts: strike out the jobs that
 * the answer would settle, and see which stuck job comes next.
 */
export function questions({ problems, verdicts, days }: Pick<DrillResult, 'problems' | 'verdicts' | 'days'>): Question[] {
  const stuck = verdicts.filter((v): v is Verdict & { stuck: Stuck } => v.stuck !== undefined).sort((a, b) => a.day - b.day)
  const groups = new Map<string, (Verdict & { stuck: Stuck })[]>()
  for (const v of stuck) {
    const problem = problems.find((p) => p.id === v.problemId)
    // A job with no paper at all is its own question: nothing says that two of them share an answer.
    const key = v.stuck.kind === 'no_proof' ? `none ${problem?.id}` : sameThing(v.stuck)
    groups.set(key, [...(groups.get(key) ?? []), v])
  }
  return [...groups.values()].map((group): Question => {
    const first = group[0]!
    const jobs = group.map((v) => v.problemId)
    return {
      ask: questionFor(problems.find((p) => p.id === first.problemId)!, first.stuck),
      what: first.stuck.what,
      kind: first.stuck.kind,
      jobs,
      copes: score(verdicts.filter((v) => !jobs.includes(v.problemId)), days),
    }
  }).filter((q) => !isSecret(q)).sort(best)
}

/** The questions again, with what trying them showed. One whose answer turned out not to be enough goes behind those that still buy days. */
export function afterTrying(found: Question[], tried: Tried[], { verdicts, days }: Pick<DrillResult, 'verdicts' | 'days'>): Question[] {
  return found.map((q) => {
    const trial = tried.find((t) => t.question === q.ask)
    if (!trial) return q
    const { worked, failed } = trial
    return { ...q, tried: { worked, failed }, copes: score(verdicts.filter((v) => !worked.includes(v.problemId)), days) }
  }).sort(best)
}

/** Said aloud and written down by Deepgram, or typed. It is in the paper because a misheard digit looks like any other. */
export type How = 'aloud' | 'typed'

export function answerPaper(ask: string, said: string, now: Date, how: How = 'typed'): string {
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(now)
  return `Question: ${ask}\nAnswered by the owner on ${day}, ${how === 'aloud' ? 'said aloud and checked by them' : 'typed'}.\n\n${said.trim()}\n`
}

/** "Phone number", and what else a plan calls one. The other names count only if they are what is asked for: "the padlock code, with no contact number given" asks for a code. */
const PHONE_NUMBER = /\b(?:tele)?phone number\b|^[^,;:(]*\b(?:mobile|cell|landline|contact) number\b/i

export const PRETEND_PAPER = 'answer-pretend.md'

/**
 * A made-up answer of the right kind, filed the way a real one would be. A second drill with it shows whether the answer is enough, or
 * whether something else is missing behind it. It is only ever handed to the machine that forgets.
 */
export function pretendAnswer({ ask, what, kind }: Pick<Question, 'ask' | 'what' | 'kind'>): Paper | null {
  // What replaces a paper that ran out, or a phone that is away, can be anything. A made-up one would prove nothing.
  if (kind !== 'missing') return null
  const person = what.match(/^a phone number for (.+)$/)?.[1] ?? what.match(/^(.+?)['’]s? (?:(?:mobile |contact )?(?:tele)?phone|mobile|cell|landline|contact) number$/i)?.[1]
  const thing = what.replace(/^(?:an?|the) /, '')
  const answer = person ? `${person}'s phone number is 555-0172. They pick up most evenings.`
    : PHONE_NUMBER.test(what) || /\bway to book\b/i.test(what) ? 'Ring 555-0172. They pick up most evenings.'
    : /\b(?:amount|sum) (?:to pay|due|owed)\b|\b(?:price|cost)\b/i.test(what) ? `${thing.charAt(0).toUpperCase()}${thing.slice(1)}: £24.50.`
    : `${thing.charAt(0).toUpperCase()}${thing.slice(1)}: ${/\b(?:dose|dosage|amount|how (?:much|many))\b/i.test(what) ? '2.5 mg, one tablet each morning with food' : '4471'}.`
  return { name: PRETEND_PAPER, text: `Question: ${ask}\nAnswered by the owner.\n\n${answer}\n` }
}

const NUMBER_WORDS = /\b(?:half|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|zero|oh)\b/i

type Asked = Pick<Question, 'what' | 'kind'>
const asksForPhone = ({ what, kind }: Asked): boolean => kind === 'missing' && PHONE_NUMBER.test(what)

/** What is checked, shown and filed: the owner's own words, with a phone number written so that the drill can read it. */
export const tidyAnswer = (question: Asked, said: string): string => (asksForPhone(question) ? tidyPhone(said.trim()) : said.trim())

/** Said beside the answer box before anybody tries. */
export const hintFor = (question: Asked, whose: 'sample' | 'own'): string | undefined => (asksForPhone(question) ? `Any ${whose === 'sample' ? 'made-up ' : ''}number works, with at least 7 digits.` : undefined)

/** Why an answer was not taken. */
export function refusal(question: Asked, said: string): string {
  const other = `That doesn't give the stand-in ${question.what}.`
  if (!asksForPhone(question)) return other
  if (tidyAnswer(question, said).replace(/\D/g, '').length > 15) return 'A phone number has at most 15 digits. Give just one.'
  return `${triedOne(said) ? '' : `${other} `}A phone number needs at least 7 digits.`
}

/** Whether what somebody said holds the kind of thing that was asked for. A wrong digit can't be seen from here, so they check it too. */
export function answers(question: Asked, said: string): boolean {
  const text = tidyAnswer(question, said)
  if (text.length < 2) return false
  if (question.kind !== 'missing') return text.split(/\s+/).length >= 3
  if (asksForPhone(question)) return phoneNumbers(text).length > 0
  if (/\b(?:number|code|pin|reference|dose|dosage|amount|how (?:much|many))\b/i.test(question.what)) return /\d/.test(text) || NUMBER_WORDS.test(text)
  return true
}
