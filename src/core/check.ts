/**
 * What counts. The model proposes problems and steps; the functions here decide, from the papers alone.
 * No model, network or clock in this file.
 */
import { expiryOf, linePassed } from './dates'
import { blocksOf, findQuote, hasWord, linesOf, normalise, paperNamed, phoneNumbers, sectionWith, sentencesOf } from './text'
import type { Need, Paper, Problem, Step, Stuck, StuckKind, Verdict } from './types'

export { findQuote } from './text'
export { expiryOf } from './dates'

const GONE = /\b(?:sold|gave away|given away|got rid of|scrapped|rehomed|no longer (?:have|own))\b/i
const SALE_PAPER = /\b(?:receipt of sale|bill of sale|sold)\b/i

export type ProblemCheck = { ok: true } | { ok: false; reason: string }

/** Keeps a problem only if the papers show the home has the thing it is about. */
export function checkProblem(problem: Problem, papers: Paper[]): ProblemCheck {
  const paper = paperNamed(papers, problem.proof.paper)
  if (!paper || !findQuote(papers, problem.proof)) return { ok: false, reason: 'its proof is not in the papers word for word' }
  const lines = linesOf(paper, problem.proof.quote)
  if (!lines.some((l) => hasWord(l, problem.thing))) return { ok: false, reason: `its proof does not mention "${problem.thing}"` }
  const title = paper.text.split('\n').map(normalise).find(Boolean) ?? ''
  const mentions = papers.flatMap((p) => p.text.split('\n').map(normalise).filter((l) => hasWord(l, problem.thing)))
  if (SALE_PAPER.test(title) || mentions.some((l) => GONE.test(l))) return { ok: false, reason: `the papers say the ${problem.thing} is gone` }
  const word = normalise(problem.thing).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const theirs = new RegExp(`\\b(?:next door|neighbou?rs?)(?:'s|s'|')\\s+(?:[\\w-]+\\s+)?${word}\\b`, 'i')
  if (lines.some((l) => theirs.test(l))) return { ok: false, reason: `the papers say the ${problem.thing} is a neighbour's` }
  return { ok: true }
}

const CODE_SENT = /\b(?:send|sends|sent|text|texts|texted)\b[^.\n]{0,60}\b(?:code|passcode|pin)\b[^.\n]{0,60}\b(?:your|my|owner's|the account holder's)\s+(?:own\s+)?(?:mobile|phone|cell)|\b(?:code|passcode|pin)\b[^.\n]{0,60}\b(?:sent|texted|send)\b[^.\n]{0,60}\b(?:your|my|owner's|the account holder's)\s+(?:own\s+)?(?:mobile|phone|cell)/i
const ONLINE = /\b(?:online|website|web page|log ?in|sign ?in|the app|the site|six-digit|code)\b|\w\.\w{2,}\/\w/i

/** The line saying a code goes to the owner's phone, if this step takes that route. */
export function needsOwnerPhone(step: Step, papers: Paper[]): string | null {
  const paper = paperNamed(papers, step.source.paper)
  if (!paper) return null
  const section = sectionWith(paper, step.source.quote)
  const line = section.split('\n').map(normalise).find((l) => CODE_SENT.test(l))
  if (!line) return null
  const byPhoneOrInPerson = ['call', 'message', 'visit'].includes(step.action) || phoneNumbers(step.text).length > 0
  return ONLINE.test(step.text) || !byPhoneOrInPerson ? line : null
}

const NOUN = '(?:number|reference|ref|pin|code|password|id)'
const DEMAND = new RegExp(`\\b(?:quot(?:e|ing)|giv(?:e|ing)|enter(?:ing)?|provid(?:e|ing)|stat(?:e|ing)|needs?|requires?|without|with)\\s+(?:your|our|the|my|their|his|her|its|a|an)\\s+((?:[\\w'-]+\\s+){1,2}?${NOUN})\\b`, 'gi')

/** The numbers and codes a passage says you must have, such as "account number". */
export function demandsIn(text: string): string[] {
  return [...new Set([...normalise(text).matchAll(DEMAND)].map((m) => m[1]!.toLowerCase()))]
}

const DIGITS_EXPECTED = /\b(?:number|reference|ref|pin|code|dose|dosage|amount|phone)\b/i
const NOT_A_PHONE = /\b(?:account|club|plan|policy|permit|member(?:ship)?|customer|reference|pin|code|dose|dosage)\b/i
const UNWRITTEN = /\b(?:told me (?:on|over|by) the phone|told me in person|in my head|only i know|don't guess|ask me)\b/i
const HOLDS = (name: string) => new RegExp(`\\b${name}\\s+(?:has|keeps|knows|holds|looks after)\\b`, 'i')
const PLACE = /\b(?:street|road|lane|row|avenue|close|drive|square|court|way|next door|address)\b/i
const MONEY = /(?:[£$€]\s?\d)|\b\d+(?:[.,]\d{2})?\s?(?:pounds|dollars|euros|gbp|usd|eur)\b/i
const PAY_ROUTE = /\b(?:cash|card|direct debit|bank transfer|cheque|check|online|sort code)\b/i

/** Names in the step that the papers describe as holding something, such as "Ines has the account number". */
function holdersIn(step: Step, papers: Paper[]): string[] {
  const names = [...new Set(step.text.match(/\b[A-Z][a-z]{2,}\b/g) ?? [])]
  return names.filter((n) => papers.some((p) => HOLDS(n).test(normalise(p.text))))
}

/** Whether the papers give this number as that person's, not merely near their name. */
function numberBelongsTo(number: string, name: string, papers: Paper[]): boolean {
  if (number === ASSUMED_VALUE) return papers.some((p) => p.name === ASSUMED_PAPER && hasWord(p.text, name))
  return papers.some((p) => p.text.split('\n').map(normalise).some((line) => {
    const sentences = sentencesOf(line)
    const at = sentences.findIndex((s) => s.includes(number))
    if (at < 0) return false
    if (hasWord(sentences[at]!, name)) return true
    return /\b(?:him|her|them|his|their)\b/i.test(sentences[at]!) && sentences.slice(0, at).some((s) => hasWord(s, name))
  }))
}

interface Plan { steps: Step[]; papers: Paper[]; date: string; assumed?: string }

export const ASSUMED_PAPER = 'assumed-answer.md'
export const ASSUMED_VALUE = 'KNOWN'

/** The paper that stands in for an answer the owner hasn't given yet, so a drill can be run as if they had. */
export function assumedPaper(question: string): Paper {
  return { name: ASSUMED_PAPER, text: `The owner has already answered this question: "${question}"\nThe answer is ${ASSUMED_VALUE}.` }
}

const EMPTY_WORDS = new Set(['number', 'phone', 'code', 'address', 'what', 'whats', 'which', 'where', 'who', 'whose', 'when', 'how', 'the', 'and', 'for', 'does', 'did', 'has', 'have', 'you', 'your', 'our', 'can', 'are', 'from', 'with'])

function meaningfulWords(text: string): string[] {
  return normalise(text).toLowerCase().replace(/'s\b/g, '').split(/[^\p{L}\d]+/u).filter((w) => w.length > 2 && !EMPTY_WORDS.has(w))
}

/** An assumed answer only covers the thing that was asked: Ines's phone number is not Ines's account number. */
function assumedCovers(need: Need, { assumed, papers }: Plan): boolean {
  if (!assumed || need.value !== ASSUMED_VALUE || need.source.paper !== ASSUMED_PAPER || !findQuote(papers, need.source)) return false
  const asked = meaningfulWords(assumed)
  const specific = need.what.match(new RegExp(NOT_A_PHONE.source, 'gi')) ?? []
  return meaningfulWords(need.what).some((w) => asked.includes(w)) && specific.every((w) => hasWord(assumed, w))
}

function writtenDown(need: Need, { papers, date, assumed }: Plan): boolean {
  if (assumedCovers(need, { steps: [], papers, date, assumed })) return true
  const value = normalise(need.value ?? '')
  if (need.source.paper === ASSUMED_PAPER) return false
  const paper = paperNamed(papers, need.source.paper)
  if (!value || !paper || !findQuote(papers, need.source) || !normalise(need.source.quote).includes(value)) return false
  if (hasWord(need.what, value)) return false
  if (DIGITS_EXPECTED.test(need.what) && !/\d/.test(value)) return false
  if (NOT_A_PHONE.test(need.what) && phoneNumbers(value).length > 0) return false
  return !linesOf(paper, need.source.quote).every((l) => linePassed(l, date))
}

/** The numbers a step can ring: ones it cites properly, or ones in the passage it quotes. */
function numbersFor(step: Step, plan: Plan): string[] {
  const cited = step.needs.filter((n) => writtenDown(n, plan)).flatMap((n) =>
    n.value === ASSUMED_VALUE && !NOT_A_PHONE.test(n.what) ? [ASSUMED_VALUE] : phoneNumbers(n.value ?? ''))
  if (cited.length > 0) return cited
  const paper = paperNamed(plan.papers, step.source.paper)
  if (!paper) return []
  const text = normalise(paper.text)
  const inText = phoneNumbers(step.text).filter((n) => text.includes(n))
  if (inText.length > 0) return inText
  const quoted = phoneNumbers(step.source.quote)
  if (quoted.length > 0) return quoted
  const wanted = normalise(step.source.quote)
  return blocksOf(paper.text).filter((b) => b.includes(wanted)).flatMap(phoneNumbers)
}

function reaches(step: Step, name: string, plan: Plan): boolean {
  return ['call', 'message'].includes(step.action) && hasWord(step.text, name) && numbersFor(step, plan).some((n) => numberBelongsTo(n, name, plan.papers))
}

/** Someone the papers say knows it, whom an earlier step has really reached. */
function askable(need: Need, index: number, plan: Plan): boolean {
  const name = need.askedFrom?.trim()
  if (!name || !findQuote(plan.papers, need.source) || !hasWord(need.source.quote, name)) return false
  const thing = need.what.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 2 && !['the', 'number', 'code'].includes(w))
  if (thing.length > 0 && !thing.some((w) => hasWord(need.source.quote, w))) return false
  return plan.steps.slice(0, index).some((s) => reaches(s, name, plan))
}

function met(need: Need, index: number, plan: Plan): boolean {
  return writtenDown(need, plan) || askable(need, index, plan)
}

function stuck(kind: StuckKind, what: string, paper: string, evidence: string[]): Stuck {
  return { kind, what, paper, evidence: [...new Set(evidence.map(normalise))] }
}

function linesAbout(paper: Paper, phrase: string): string[] {
  return paper.text.split('\n').map(normalise).filter((l) => hasWord(l, phrase))
}

/** "account number" is covered by a need called "Harrow Vale account number", but not by "phone number". */
function covers(need: Need, demand: string): boolean {
  return demand.split(' ').every((w) => hasWord(need.what, w))
}

function demandMet(demand: string, index: number, paper: Paper, plan: Plan): boolean {
  const printed = new RegExp(`\\b${demand}\\s*(?:is|:|=|#)?\\s*([a-z0-9][a-z0-9-]*\\d[a-z0-9-]*|\\d+)\\b`, 'i')
  if (printed.test(normalise(paper.text))) return true
  const key = demand.split(' ')[0]!
  return plan.steps.slice(0, index + 1).some((s, i) => s.needs.some((n) => {
    if (!covers(n, demand)) return false
    if (askable(n, i, plan) || assumedCovers(n, plan)) return true
    const from = paperNamed(plan.papers, n.source.paper)
    return writtenDown(n, plan) && from !== undefined && linesOf(from, n.source.quote).some((l) => hasWord(l, key))
  }))
}

function checkStep(step: Step, index: number, plan: Plan): Stuck | null {
  const { papers, date } = plan
  const paper = paperNamed(papers, step.source.paper)
  if (!paper || !findQuote(papers, step.source)) return stuck('no_proof', 'a paper that says how to do this', step.source.paper, [])

  for (const source of [step.source, ...step.needs.map((n) => n.source)]) {
    const from = paperNamed(papers, source.paper)
    const end = from && findQuote(papers, source) ? expiryOf(from) : null
    if (from && end && end.date < date) return stuck('expired', `something still valid: ${from.name} ran out on ${end.date}`, from.name, [end.line])
  }

  const codeLine = needsOwnerPhone(step, papers)
  if (codeLine) return stuck('owner_phone', "a code that is sent to the owner's own phone", paper.name, [codeLine])

  const section = sectionWith(paper, step.source.quote)
  const numbers = numbersFor(step, plan)

  if (step.action === 'call' || step.action === 'message') {
    const unreachable = holdersIn(step, papers).find((n) => !numbers.some((x) => numberBelongsTo(x, n, papers)))
    if (unreachable && hasWord(step.text.split(/\b(?:about|for|to ask|and ask)\b/i)[0]!, unreachable)) {
      return stuck('missing', `a phone number for ${unreachable}`, paper.name, linesAbout(paper, unreachable))
    }
    if (numbers.length === 0) return stuck('missing', 'a phone number', paper.name, linesOf(paper, step.source.quote))
  }

  const wanted = normalise(step.source.quote)
  // Ringing whoever holds a detail is how you get it, so that step can't be asked to have it already.
  const askingHolder = holdersIn(step, papers).some((n) => reaches(step, n, plan))
  const blocks = askingHolder ? [] : step.action === 'pay' || step.action === 'book'
    ? blocksOf(section)
    : blocksOf(section).filter((b) => b.includes(wanted) || numbers.some((n) => b.includes(n) && step.action !== 'do'))
  for (const demand of blocks.flatMap(demandsIn)) {
    if (!demandMet(demand, index, paper, plan)) return stuck('missing', `the ${demand}`, paper.name, linesAbout(paper, demand))
  }

  for (const need of step.needs) {
    if (met(need, index, plan)) continue
    const from = paperNamed(papers, need.source.paper)
    const lines = from && findQuote(papers, need.source) ? linesOf(from, need.source.quote) : linesOf(paper, step.source.quote)
    return stuck('missing', need.what, (from ?? paper).name, lines)
  }

  const has = (about: RegExp) => step.needs.some((n) => about.test(n.what) && met(n, index, plan))
  if (step.action === 'pay') {
    if (!MONEY.test(section) && !has(/amount|how much|price|cost/i)) return stuck('missing', 'the amount to pay', paper.name, linesOf(paper, step.source.quote))
    if (numbers.length === 0 && !PAY_ROUTE.test(section) && !has(/payee|who|how to pay|account/i)) return stuck('missing', 'who to pay and how', paper.name, linesOf(paper, step.source.quote))
  }
  if (step.action === 'book' && numbers.length === 0 && phoneNumbers(section).length === 0 && !/\w\.\w{2,}\/\w/.test(section)) {
    return stuck('missing', 'a way to book', paper.name, linesOf(paper, step.source.quote))
  }
  if (step.action === 'visit' && !PLACE.test(section) && !has(/address|where|place|location/i)) {
    return stuck('missing', 'the address', paper.name, linesOf(paper, step.source.quote))
  }
  return null
}

/** Facts the papers admit they leave out ("the vet told me on the phone") have to turn up somewhere else. */
function unwritten(problem: Problem, plan: Plan): Stuck | null {
  const quotes = [problem.proof, ...plan.steps.map((s) => s.source)]
  for (const quote of quotes) {
    const paper = paperNamed(plan.papers, quote.paper)
    const line = paper && linesOf(paper, quote.quote).find((l) => UNWRITTEN.test(l))
    if (!paper || !line) continue
    const needs = plan.steps.flatMap((s, i) => s.needs.map((n) => ({ n, i })))
    const answered = needs.some(({ n, i }) => {
      const from = paperNamed(plan.papers, n.source.paper)
      const elsewhere = from !== undefined && !linesOf(from, n.source.quote).includes(line)
      return assumedCovers(n, plan) || (elsewhere && /\d/.test(n.value ?? '') && writtenDown(n, plan) && phoneNumbers(n.value ?? '').length === 0) || askable(n, i, plan)
    })
    if (!answered) {
      const named = needs.find(({ n, i }) => !met(n, i, plan))?.n.what
      return stuck('missing', named ?? `what the papers leave out: "${sentencesOf(line).find((s) => !UNWRITTEN.test(s)) ?? line}"`, paper.name, [line])
    }
  }
  return null
}

/** Decides whether a plan really gets through the problem using only the papers. `date` is the day it happens, as an ISO day. */
export function checkPlan(problem: Problem, steps: Step[], papers: Paper[], date: string, assumed?: string): Verdict {
  const plan: Plan = { steps, papers, date, assumed }
  const verdict = (s: Stuck | null): Verdict => ({ problemId: problem.id, day: problem.day, ok: s === null, steps, ...(s ? { stuck: s } : {}) })
  if (steps.length === 0) return verdict(stuck('no_proof', 'any paper that says what to do', problem.proof.paper, problem.basic ? [] : [problem.proof.quote]))
  for (const [i, step] of steps.entries()) {
    const s = checkStep(step, i, plan)
    if (s) return verdict(s)
  }
  return verdict(unwritten(problem, plan))
}
