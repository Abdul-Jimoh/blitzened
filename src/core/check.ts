/**
 * What counts. The model proposes problems and steps; the functions here decide, from the papers alone.
 * No model, network or clock in this file.
 */
import { endsIn, type Expiry, expiryOf, latestOf, linePassed } from './dates'
import { blocksOf, findQuote, isBullet, hasWord, linesOf, normalise, paperNamed, phoneNumbers, sectionsOf, sectionWith, sentencesOf } from './text'
import { whenIs } from './when'
import type { Need, Paper, Problem, Step, StoppedBy, Stuck, StuckKind, Verdict } from './types'

export { findQuote } from './text'
export { expiryOf } from './dates'

const GONE = /\b(?:sold|gave away|given away|got rid of|scrapped|rehomed|no longer (?:have|own))\b/i
const SALE_PAPER = /\b(?:receipt of sale|bill of sale|sold)\b/i

const RENEW = /\b(?:renew(?:s|ed|al|ing)?|extend|replace)\b/i
const RUNS_OUT = /\b(?:valid|expir\w+|runs? out|ends?)\b/i

export type ProblemCheck = { ok: true } | { ok: false; reason: string }

/** Keeps a problem only if the papers show the home has the thing it is about. */
export function checkProblem(problem: Problem, papers: Paper[]): ProblemCheck {
  const paper = paperNamed(papers, problem.proof.paper)
  if (!paper || !findQuote(papers, problem.proof)) return { ok: false, reason: 'its proof is not in the papers word for word' }
  const lines = linesOf(paper, problem.proof.quote)
  if (!lines.some((l) => hasWord(l, problem.thing))) return { ok: false, reason: `its proof does not mention "${problem.thing}"` }
  const title = paper.text.split('\n').map(normalise).find(Boolean) ?? ''
  const mentions = papers.flatMap((p) => p.text.split('\n').map(normalise).flatMap(sentencesOf).filter((s) => hasWord(s, problem.thing)))
  if ((SALE_PAPER.test(title) && !title.endsWith('.')) || mentions.some((l) => GONE.test(l))) return { ok: false, reason: `the papers say the ${problem.thing} is gone` }
  // The day something runs out is not a job by itself. It counts on the day it is needed, unless a paper asks for it to be renewed.
  if (RENEW.test(problem.title) && RUNS_OUT.test(problem.when?.quote ?? '') && !RENEW.test(paper.text) && !mentions.some((l) => RENEW.test(l))) return { ok: false, reason: `no paper asks for the ${problem.thing} to be renewed` }
  const word = normalise(problem.thing).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const theirs = new RegExp(`\\b(?:next door|neighbou?rs?)(?:'s|s'|')\\s+(?:[\\w-]+\\s+)?${word}\\b`, 'i')
  if (lines.some((l) => theirs.test(l))) return { ok: false, reason: `the papers say the ${problem.thing} is a neighbour's` }
  return { ok: true }
}

const SENDS = /\b(?:send|sends|sending|sent|text|texts|texted|sms|receive|get)\b/i
const ONE_TIME_CODE = /\b(?:code|passcode|pin|otp|one-time password)\b/i
const BY_PHONE = /\b(?:mobile|phone|cell(?:phone)?|handset|sms|text message|by text)\b|\btexts? (?:you|the account holder)\b/i
const OWNERS = /\b(?:you|your|my|owner's|\w+'s own|\w+'s registered|exclusively to|account holder(?:'s)?|registered|on file|on (?:the|this) account|we (?:have|hold))\b/i

/** "We'll text a one-time passcode to the mobile number on your account", in any of its usual wordings. */
export function sendsCodeToOwner(line: string): boolean {
  return sentencesOf(normalise(line)).some((s) => [SENDS, ONE_TIME_CODE, BY_PHONE, OWNERS].every((r) => r.test(s)))
}

const ONLINE = /\b(?:online|website|web page|log ?in|sign ?in|the app|the site|six-digit|code)\b|\w\.\w{2,}\/\w/i

/** Being there while somebody else does the work. */
const BEING_THERE = /\b(?:(?:be|stay|wait) (?:at|in|by|home|ready)|let (?:\S+ ){1,5}in)\b/i

/** Whether a passage offers to do it on a site or in an app. A code it speaks of belongs to that. Without one, the code belongs to the call or the visit itself. */
const SAYS_ONLINE = /\b(?:online|website|web page|portal|log(?:ging)? ?in|sign(?:ing)? ?in|app|site)\b|\w\.\w{2,}\/\w|https?:/i

/** The line saying a code goes to the owner's phone, if this step takes that route. */
export function needsOwnerPhone(step: Step, papers: Paper[]): string | null {
  const paper = paperNamed(papers, step.source.paper)
  if (!paper) return null
  const section = sectionWith(paper, step.source.quote)
  const line = section.split('\n').map(normalise).find(sendsCodeToOwner)
  if (!line) return null
  const waits = step.action === 'do' && BEING_THERE.test(step.text)
  const byPhoneOrInPerson = ['call', 'message', 'visit'].includes(step.action) || phoneNumbers(step.text).length > 0
  return ONLINE.test(step.text) || !(waits || (byPhoneOrInPerson && SAYS_ONLINE.test(section))) ? line : null
}

const CODE_TO_OWNER = /\bcode\b[^.;]*\b(?:sen[dt]s?|text(?:s|ed)?)\b[^.;]*\b(?:your|owner|owner's|registered|holder's)\b[^.;]*\b(?:phone|mobile)\b/i

/** "Enter the code the bank texts to your phone" is no plan: the owner has that phone. The plan's own words count once a paper bears them out. */
function planUsesOwnerCode(step: Step, papers: Paper[]): { paper: Paper; line: string } | null {
  if (!CODE_TO_OWNER.test(step.text) || /\b(?:without|no need|not need|instead of)\b/i.test(step.text)) return null
  for (const paper of papers) {
    const line = paper.text.split('\n').map(normalise).find((l) => sentencesOf(l).some(sendsCodeToOwner))
    if (line) return { paper, line }
  }
  return null
}

const LOGS_IN = /\b(?:log(?:ging)?[ -]?(?:in|on)|sign(?:ing)?[ -]?in|(?:each|every) login)\b/i
const ONLINE_BANK = /\b(?:online|internet|mobile) banking\b|\bbank(?:ing)?(?:'s)? app\b/i
const BY_TRANSFER = /\bbank transfer\b|\btransfer\b[^.;]*\bbank\b/i
const EVERY_PAYMENT = /\b(?:each|every|any|all)\b[^.;]{0,30}?\b(?:payments?|transfers?)\b([^.;]*)/i
/** "Over £250", "of £1,000 or more", "£500 and above". */
const FROM_A_SUM = /\b(over|above|more than|exceeding|at least|from|of)\s+[£$€]?\s?(\d[\d,]*(?:\.\d+)?)|[£$€]\s?(\d[\d,]*(?:\.\d+)?)\s+(?:or|and) (?:more|over|above|up)\b/i
/** A code that is asked for only then says nothing about paying a firm by transfer from an account that has paid it before. */
const ONLY_SOME = /^(?:(?!\band\b)[^,])*?(?:\b(?:to|for) (?:(?:a|any|each|every|somebody|someone|anyone|people) )?(?:new|first[- ]time)\b(?! (?:and|or)\b)|\bfor the first time\b|\b(?:not|never) paid before\b)/i
const BY_CARD = /\bcard (?:payments?|transactions?)\b(?! (?:and|or)\b)|\bpayments? (?:made )?(?:by|with|on) (?:(?:the|your|a|any) )?(?:[\w-]+ )?card\b(?! (?:and|or)\b)/i

/** "Every payment is approved with a code", or every one over a sum that this one is over. */
function approvesThis(sentence: string, step: Step): boolean {
  // "Any payment to a new payee and any payment over £250" are two rules, and one is enough.
  const rules = sentence.split(/\b(?:and|or)\s+(?=(?:for )?(?:each|every|any|all)\b)/i)
  if (rules.length > 1) return rules.some((rule) => approvesThis(rule, step))
  const every = sentence.match(EVERY_PAYMENT)
  if (!every || step.action !== 'pay' || ONLY_SOME.test(every[1]!) || (BY_CARD.test(sentence) && !/\btransfers?\b/i.test(sentence))) return false
  const sum = (text: string) => Number(text.replace(/,/g, ''))
  const most = Math.max(0, ...[...step.text.matchAll(/[£$€]\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:pounds|dollars|euros)/gi)].map((m) => sum(m[1] ?? m[2]!)))
  const least = every[1]!.match(FROM_A_SUM)
  if (!least) return true
  return /^(?:over|above|more than|exceeding)$/i.test(least[1] ?? '') ? most > sum(least[2]!) : most >= sum(least[2] ?? least[3]!)
}

/** Paying "by online banking" is no plan if another paper says that the bank sends a code to the owner, for its login or for every payment. */
function bankSendsCode(step: Step, papers: Paper[]): { paper: Paper; line: string } | null {
  const from = paperNamed(papers, step.source.paper)
  if (!from) return null
  const route = [step.text, ...linesOf(from, step.source.quote)]
  const online = route.slice(1).some((l) => ONLINE_BANK.test(l))
  const transfer = route.some((l) => ONLINE_BANK.test(l) || BY_TRANSFER.test(l))
  if (!online && !transfer) return null
  for (const paper of papers) {
    if (!/\bbank/i.test(paper.text)) continue
    const line = paper.text.split('\n').map(normalise).find((l) => sentencesOf(l).some((s) => sendsCodeToOwner(l) && ((online && LOGS_IN.test(s)) || (transfer && approvesThis(s, step)))))
    if (line) return { paper, line }
  }
  return null
}

/** "The padlock code is held by the engineer": the code, and who has it. */
const HELD_BY = /\b((?:[\w-]+ )?(?:code|pin|password|passcode|combination))\b[^.;]*?\b(?:is|are) (?:held|kept|known)(?: only)? (?:by|with) ((?:the |our |my )?[\w'-]+(?: [A-Z][\w'-]+)*)/i

/** "The password is on my phone": the owner is away, and so is the phone. */
const WITH_OWNER = /\b((?:[\w-]+ )?(?:code|pin|password|passcode|combination|login))\b[^.;,]*?(?:\b(?:is|are)|'s)(?: only| just| saved| stored| written)* (?:on|in) my (?:own )?(?:phone|mobile|head|wallet|purse|handbag|bag|pocket|laptop|email|inbox)\b/i

/** A code that only somebody else has, or the owner took along, when the plan neither has it nor gets it from them. */
function heldElsewhere(sentence: string, step: Step, index: number, plan: Plan): string | null {
  const held = normalise(sentence).match(HELD_BY) ?? normalise(sentence).match(WITH_OWNER)
  if (!held) return null
  const [code, holder] = [held[1]!.toLowerCase().replace(/^(?:the|my|its|and) /, ''), held[2]?.replace(/^(?:the|our|my) /i, '')]
  const key = code.split(' ').at(-1)!
  if (step.needs.some((n) => hasWord(n.what, key) && met(n, index, plan))) return null
  return plan.steps.slice(0, index + 1).some((s) => holder && reaches(s, holder, plan)) ? null : code
}

const NOUN = '(?:number|reference|ref|pin|code|password|id)'
const DEMAND = new RegExp(`\\b(?:quot(?:e|ing)|giv(?:e|ing)|enter(?:ing)?|provid(?:e|ing)|stat(?:e|ing)|needs?|requires?|without|with)\\s+(?:your|our|the|my|their|his|her|its|a|an)\\s+((?:[\\w'-]+\\s+){1,2}?${NOUN})\\b`, 'gi')

/** The numbers and codes a passage says you must have, such as "account number". */
export function demandsIn(text: string): string[] {
  return [...new Set([...normalise(text).matchAll(DEMAND)].map((m) => m[1]!.toLowerCase()))]
}

/** What a driver or an engineer needs on the day they come is not needed to pay the firm. */
const OTHERS_NEED = /\b(?:driver|courier|engineer|fitter|crew|collector)s?\s+(?:will\s+)?(?:needs?|requires?)\b/i

/** "She lets herself in with the key safe code": then whoever is at home needs no code for it. */
const LETS_SELF_IN = /\blets? (?:him|her|them)sel(?:f|ves) in\b|\b(?:visitors?|guests?|cleaners?|carers?|she|he|they) (?:gets?|comes?) in with\b/i

const DIGITS_EXPECTED = /\b(?:number|reference|ref|pin|code|dose|dosage|amount|phone)\b/i
/** What may be written in capitals with no digit in it: "reference TWINS OCT". */
const IN_CAPITALS = /\b(?:code|reference|ref)\b/i
const AMOUNT = /\b(?:amount|dose|dosage|how much|how many|number of)\b/i
const IN_WORDS = /\b(?:half|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an)\b/i
const NOT_A_PHONE = /\b(?:account|club|plan|policy|permit|member(?:ship)?|customer|reference|pin|code|dose|dosage)\b/i
const UNWRITTEN = /\b(?:told me (?:on|over|by) the phone|told me in person|in my head|only i know|don't guess|ask me)\b/i
const HOLDS = (name: string) => new RegExp(`\\b${name}\\s+(?:has|keeps|knows|holds|looks after)\\b`, 'i')
const PLACE = /\b(?:street|road|lane|row|avenue|close|drive|square|court|way|terrace|crescent|hill|next door|address|opposite|across|corner|flat|apartment|upstairs|downstairs|floor|cellar|basement|attic|loft|shed|garage|yard|garden|gate|porch|hall|cupboard|kitchen|number \d+)\b/i
/** Parts of a home and its land. Going to one of these needs no address, whatever the papers say. */
const AT_HOME = /\b(?:pitch|pitches|field|meadow|paddock|stables?|barn|greenhouse|conservatory|outhouse|workshop|studio|annexe|allotment|orchard|pond|patio|terrace|driveway|(?:front|back|side) door|doorstep|landing|hallway|pantry|larder|utility room|\w*room|study|nursery|coop|hutch|kennel|hives?)\b/i
/** Kinds of place that are open to the public, so that their name is enough to find them. */
const PUBLIC_PLACE = 'Library|School|Academy|College|University|Surgery|Practice|Infirmary|Hall|Pool|Centre|Center|Dental|Dentists?|Opticians?|Clinic|Station|Park|Church|Chapel|Cathedral|Mosque|Temple|Synagogue|Depot|Vets?|Pharmacy|Chemist|Hospital|Office|Council|Bank|Kennels|Cattery|Nursery|Garage|Motors|Market|Supermarket|Stores?|Shop|Bakery|Butchers?|Cleaners|Laundry|Hire|Hotel|Caf[eé]|Restaurant|Theatre|Cinema|Gallery|Museum|Gym|Club|Stadium|Airport|Marina'
const NAMED_PLACE = new RegExp(`\\b[A-Z][\\w'&]+ (?:[A-Z][\\w'&]+ )?(${PUBLIC_PLACE})(?![\\w])`)
const WHERE_IT_IS = /\b(?:address|location)\b/i
const PRIVATE_ADDRESS = /\b(?:e-?mail|web|postal|forwarding|delivery|new|home)\s+(?:address|location)\b|\bnew address\b/i
const MONEY = /(?:[£$€]\s?\d)|\b\d+[.,]\d{2}\b(?![./-]\d)|\b\d+(?:[.,]\d{2})?\s?(?:pounds|dollars|euros|gbp|usd|eur)\b/i
/** Paid by card where you stand: the desk or the driver's machine says how much. Cash has to be brought, so there the amount counts. */
const PAID_THERE = /\b(?:paid|pay|pays|payable|payment)\b[^.]*\b(?:(?:at|on) (?:the|our) (?:desk|counter|till|reception(?: desk)?)|on delivery|driver's machine|card machine)\b[^.]*\bcard\b|\b(?:paid|pay|pays|payable)\b[^.]*\bcard\b[^.]*\b(?:at the (?:desk|counter|till|reception)|driver's machine)\b/i
/** Too late today, or shut today. The papers do say how; it only had to be done on another day. */
const WRONG_MOMENT = /\b(?:already|has|have|had) (?:already )?passed\b|\b(?:is|are) (?:closed|shut)\b|\bclosed (?:today|on \w+days?)\b/i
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

interface Plan { steps: Step[]; papers: Paper[]; date: string; assumed?: string; stillFine?: string[] }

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

/** An eight-digit account number has the shape of a phone number, so how the papers use it decides. */
function isPhone(number: string, papers: Paper[]): boolean {
  if (/^\d{3}[- ]\d{4}$|^\+|^0\d{9,}$/.test(number)) return true
  return papers.some((p) => p.text.split('\n').some((l) => l.includes(number) && /\b(?:call|ring|phone|dial|text|tel|telephone|mobile)\b/i.test(l)))
}

function writtenDown(need: Need, { papers, date, assumed }: Plan): boolean {
  if (assumedCovers(need, { steps: [], papers, date, assumed })) return true
  const value = normalise(need.value ?? '')
  if (need.source.paper === ASSUMED_PAPER) return false
  const paper = paperNamed(papers, need.source.paper)
  if (!value || !paper || !findQuote(papers, need.source) || !normalise(need.source.quote).includes(value)) return false
  if (hasWord(need.what, value)) return false
  if (DIGITS_EXPECTED.test(need.what) && !/\d/.test(value) && !(IN_WORDS.test(value) && AMOUNT.test(need.what)) && !(IN_CAPITALS.test(need.what) && /\b[A-Z]{3,}\b/.test(value))) return false
  if (NOT_A_PHONE.test(need.what) && !/\b(?:phone|line|helpline|desk|contact)\b/i.test(need.what) && phoneNumbers(value).some((n) => isPhone(n, papers))) return false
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

/** Whether a sentence in the papers says that this person has the thing, such as "Ines has the account number". */
function saysTheyHold(name: string, thing: string[], papers: Paper[]): boolean {
  return papers.some((p) => sentencesOf(normalise(p.text)).some((s) => HOLDS(name).test(s) && thing.some((w) => hasWord(s, w))))
}

/** Someone the papers say knows it, whom this step or an earlier one has really reached. The call in which you ask for it is how you get it. */
function askable(need: Need, index: number, plan: Plan): boolean {
  const name = need.askedFrom?.trim()
  if (!name || !findQuote(plan.papers, need.source)) return false
  const thing = need.what.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 2 && !['the', 'number', 'code'].includes(w))
  if (!hasWord(need.source.quote, name)) {
    if (!saysTheyHold(name, thing, plan.papers)) return false
  } else if (thing.length > 0 && !thing.some((w) => hasWord(need.source.quote, w))) return false
  return plan.steps.slice(0, index + 1).some((s) => reaches(s, name, plan))
}

function met(need: Need, index: number, plan: Plan): boolean {
  return writtenDown(need, plan) || askable(need, index, plan)
}

/** The address of a public place that a visit names, such as Greenfield Vets. Anybody can look that up, so it is never what stops a job. */
function canLookUp(what: string, step: Step): boolean {
  if (step.action !== 'visit' || !WHERE_IT_IS.test(what) || PRIVATE_ADDRESS.test(what)) return false
  if (NAMED_PLACE.test(what)) return true
  // "The library address", for a visit to Harlow Bourne Library.
  const place = step.text.match(NAMED_PLACE)?.[1]
  return place !== undefined && (/^(?:the |its )?(?:address|location)$/i.test(what.trim()) || new RegExp(`^(?:the |its )?${place}(?:'s)? (?:address|location)\\b`, 'i').test(what.trim()))
}

function stuck(kind: StuckKind, what: string, paper: string, evidence: string[]): Stuck {
  return { kind, what, paper, evidence: [...new Set(evidence.map(normalise))] }
}

/** "club number" becomes "the club number", so that it reads properly in a sentence. */
function withThe(what: string): string {
  return /^(?:the|an?|any|which|what|where|when|who|how|whether|some\w*|no|(?:[\w-]+ )?[\w-]+'s)\b/i.test(what) ? what : `the ${what}`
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

const KEY_NEEDED = /\b(?:needs?|requires?|takes|without)\s+(?:[\w'-]+\s+){1,3}?key\b(.*)/i
const NOT_A_LOCKS = /\b(?:wireless|wi-?fi|network|product|licen[cs]e|security|encryption) key\b/i
const KEPT = /\b(?:hooks?|pegs?|drawer|box|safe|lockbox|pot|tin|jar|bowl|shelf|tray|rack|under|behind|beside|inside|hangs?|hanging|kept|lives|(?:is|are) (?:in|on|at|with)|in the|on the|from)\b/i

/** A line saying that a lock needs its key, when no paper says where that key is or which door to knock on for it. "Unlock it with its key" is no plan then. */
function keyNowhere(block: string, step: Step, index: number, paper: Paper, plan: Plan): string | null {
  for (const sentence of sentencesOf(block)) {
    const needed = sentence.match(KEY_NEEDED)
    if (!needed || NOT_A_LOCKS.test(sentence) || KEPT.test(needed[1]!) || PLACE.test(needed[1]!)) continue
    if (step.needs.some((n) => hasWord(n.what, 'key') && met(n, index, plan))) continue
    const lock = meaningfulWords(sentence).filter((w) => !/^(?:keys?|locked|needs?|requires?|takes|without|its|door|open)$/.test(w))
    const found = plan.papers.some((p) => p.text.split('\n').map(normalise).flatMap(sentencesOf).some((s) =>
      s !== sentence && /\bkeys?\b/i.test(s) && KEPT.test(s) && (lock.some((w) => hasWord(s, w)) || (p.name === paper.name && /\b(?:the|its) key\b/i.test(s)))))
    if (!found) return sentence
  }
  return null
}

const NOT_YET = /\b(?:not|never|\w+n't|if|whether|unless|until|once|when|may|might|must|should|would|could|can|will|needs?|to be)\b/i
/** "New cover ends 31 December 2027", on the line after the one that says it was renewed. */
const GOES_ON = /^(?:(?:the|your|our|this) )?(?:new\b|it\b|cover\b|policy\b|valid\b|expir)/i

/** Words that the lines about any two covers share, so they don't show that it is the same one. */
const SAYS_IT_ENDS = /^(?:\d+|cover|policy|plan|contract|new|renewed|valid|until|expires?|expired|expiry|ends?|ended|end|date|call|ring|phone|book|january|february|march|april|may|june|july|august|september|october|november|december)$/

/** "Boiler cover renewed. New cover ends 31 December 2027", written further down than the old date. The words that say so have to name the same thing. */
function renewedSince(paper: Paper, old: Expiry | null): Expiry | null {
  if (!old) return null
  const same = meaningfulWords(old.line).filter((w) => !SAYS_IT_ENDS.test(w))
  const renewed = (line: string) => (line.match(/[^.,;?!]*\brenewed\b[^.,;?!]*(?:[.,;?!]|$)/gi) ?? []).some((said) => !said.endsWith('?') && !NOT_YET.test(said) && same.some((w) => hasWord(said, w)))
  const lines = paper.text.split('\n').map(normalise)
  const later = lines.flatMap((line, i) => (renewed(line) || (GOES_ON.test(line) && renewed(lines[i - 1] ?? '')) ? endsIn(line) : [])).filter((e) => e.date > old.date)
  return latestOf(later) ?? old
}

/**
 * When the part of the paper a quote comes from runs out. The nearest end date counts: on the quoted line, then in its paragraph, then in its section.
 * With several in the paragraph, it is the one whose line has most in common with the quoted one, so the contents cover can't keep the boiler cover alive.
 * One above the first heading covers the whole paper. `fine` are lines that this job was found not to need.
 */
function expiryFor(paper: Paper, quote: string, fine: string[] = []): Expiry | null {
  const wanted = normalise(quote)
  // A table is taken a row at a time, so its rows are no paragraph and its first one covers nothing else.
  const table = /\.csv$/i.test(paper.name)
  const around = table ? [] : paper.text.split(/\n\s*\n/).filter((b) => normalise(b).includes(wanted))
  const quoted = linesOf(paper, quote).join('\n')
  const about = meaningfulWords(quoted)
  const inCommon = ({ line }: Expiry) => about.filter((w) => hasWord(line, w)).length
  for (const text of [quoted, around.join('\n'), sectionWith(paper, quote), table ? '' : sectionsOf(paper)[0] ?? '']) {
    const ends = endsIn(text).filter((e) => !fine.includes(e.line))
    // Further away than the paragraph a shared word says nothing, and the latest counts.
    const most = text === around.join('\n') ? Math.max(...ends.map(inCommon)) : 0
    if (ends.length > 0) return renewedSince(paper, latestOf(ends.filter((e) => inCommon(e) >= most)))
  }
  return null
}

const DOCUMENT = '(?:card|slip|pass|permit|label|form|voucher|ticket|certificate|prescription|licen[cs]e|coupon)'
const DOCUMENT_NAMED = new RegExp(`\\b((?:[\\w'-]+ ){0,3})(${DOCUMENT})\\b`, 'gi')

/**
 * A plan that takes "the repeat prescription slip" along needs it to be valid still, even if it never mentions the date. An end date
 * belongs to the document named last before it.
 */
function documentRanOut(step: Step, { papers, date, stillFine }: Plan): { paper: Paper; line: string } | null {
  for (const [, before, noun] of normalise(step.text).matchAll(DOCUMENT_NAMED)) {
    const kind = meaningfulWords(before!)
    if (kind.length === 0) continue
    for (const paper of papers) {
      let named = ''
      for (const line of paper.text.split('\n').map(normalise)) {
        if (!line || line.startsWith('#')) named = ''
        if (new RegExp(`\\b${DOCUMENT}s?\\b`, 'i').test(line)) named = line
        if (hasWord(named, noun!) && kind.some((w) => hasWord(named, w)) && !stillFine?.includes(line)) {
          const end = expiryOf({ ...paper, text: line })
          if (end && end.date < date) return { paper, line: end.line }
        }
      }
    }
  }
  return null
}

/** The blocks of a section that can make demands of this step: a bullet speaks only for itself. */
function blocksFor(step: Step, section: string, numbers: string[]): string[] {
  const wanted = normalise(step.source.quote)
  const blocks = blocksOf(section)
  const own = blocks.filter((b) => b.includes(wanted))
  if (step.action === 'pay' || step.action === 'book') return own.some(isBullet) ? blocks.filter((b) => own.includes(b) || !isBullet(b)) : blocks
  return blocks.filter((b) => own.includes(b) || (step.action !== 'do' && numbers.some((n) => b.includes(n))))
}

function checkStep(step: Step, index: number, plan: Plan): Stuck | null {
  const { papers, date } = plan
  const paper = paperNamed(papers, step.source.paper)
  if (!paper || !findQuote(papers, step.source)) return stuck('no_proof', 'a paper that says how to do this', step.source.paper, [])

  for (const source of [step.source, ...step.needs.map((n) => n.source)]) {
    const from = paperNamed(papers, source.paper)
    const end = from && findQuote(papers, source) ? expiryFor(from, source.quote, plan.stillFine) : null
    if (from && end && end.date < date) return stuck('expired', `something still valid: ${from.name} ran out on ${end.date}`, from.name, [end.line])
  }

  const old = documentRanOut(step, plan)
  if (old) return stuck('expired', `something still valid: ${old.paper.name} ran out on ${expiryOf({ ...old.paper, text: old.line })!.date}`, old.paper.name, [old.line])

  const codeLine = needsOwnerPhone(step, papers)
  if (codeLine) return stuck('owner_phone', "a code that is sent to the owner's own phone", paper.name, [codeLine])

  const bank = planUsesOwnerCode(step, papers) ?? bankSendsCode(step, papers)
  if (bank) return stuck('owner_phone', "a code that is sent to the owner's own phone", bank.paper.name, [bank.line])

  const section = sectionWith(paper, step.source.quote)
  const numbers = numbersFor(step, plan)

  if (step.action === 'call' || step.action === 'message') {
    const unreachable = holdersIn(step, papers).find((n) => !numbers.some((x) => numberBelongsTo(x, n, papers)))
    if (unreachable && hasWord(step.text.split(/\b(?:about|for|to ask|and ask)\b/i)[0]!, unreachable)) {
      return stuck('missing', `a phone number for ${unreachable}`, paper.name, linesAbout(paper, unreachable))
    }
    const asked = plan.steps.flatMap((s) => s.needs).find((n) => n.askedFrom && hasWord(step.text, n.askedFrom))?.askedFrom
    if (numbers.length === 0) return stuck('missing', asked ? `a phone number for ${asked}` : 'a phone number', paper.name, linesOf(paper, step.source.quote))
  }

  // What no paper gives is named before what a paper gives and the plan only copied badly.
  for (const need of [...step.needs.filter((n) => !n.value), ...step.needs.filter((n) => n.value)]) {
    if (met(need, index, plan) || canLookUp(need.what, step)) continue
    const from = paperNamed(papers, need.source.paper)
    const lines = from && findQuote(papers, need.source) ? linesOf(from, need.source.quote) : linesOf(paper, step.source.quote)
    return stuck('missing', withThe(need.what), (from ?? paper).name, lines)
  }

  // Ringing whoever holds a detail is how you get it, so that step can't be asked to have it already.
  const askingHolder = holdersIn(step, papers).some((n) => reaches(step, n, plan))
  const blocks = askingHolder ? [] : blocksFor(step, section, numbers)
  const asks = blocks.map((b) => sentencesOf(b).filter((x) => !LETS_SELF_IN.test(x) && !(step.action === 'pay' && OTHERS_NEED.test(x))).join(' '))
  for (const demand of asks.flatMap(demandsIn)) {
    if (!demandMet(demand, index, paper, plan)) return stuck('missing', `the ${demand}`, paper.name, linesAbout(paper, demand))
  }

  for (const sentence of asks.flatMap(sentencesOf)) {
    const code = heldElsewhere(sentence, step, index, plan)
    if (code) return stuck('missing', `the ${code}`, paper.name, linesOf(paper, sentence))
  }

  for (const block of blocks) {
    const line = keyNowhere(block, step, index, paper, plan)
    if (line) return stuck('missing', 'the key, or where it is kept', paper.name, linesOf(paper, line))
  }

  const has = (about: RegExp) => step.needs.some((n) => about.test(n.what) && met(n, index, plan))
  if (step.action === 'pay') {
    // How to pay and how much are often in two papers: a guide and a bill.
    const amountKnown = step.needs.some((n) => MONEY.test(n.value ?? '') && met(n, index, plan))
    if (!MONEY.test(section) && !amountKnown && !PAID_THERE.test(section) && !has(/amount|how much|price|cost/i)) return stuck('missing', 'the amount to pay', paper.name, linesOf(paper, step.source.quote))
    if (numbers.length === 0 && !PAY_ROUTE.test(section) && !has(/payee|who|how to pay|account/i)) return stuck('missing', 'who to pay and how', paper.name, linesOf(paper, step.source.quote))
  }
  if (step.action === 'book' && numbers.length === 0 && phoneNumbers(section).length === 0 && !/\w\.\w{2,}\/\w/.test(section)) {
    return stuck('missing', 'a way to book', paper.name, linesOf(paper, step.source.quote))
  }
  if (step.action === 'visit' && !PLACE.test(section) && !NAMED_PLACE.test(`${step.text}\n${linesOf(paper, step.source.quote).join('\n')}`) && !AT_HOME.test(step.text) && !has(/address|where|place|location/i)) {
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
      return assumedCovers(n, plan) || (elsewhere && (/\d/.test(n.value ?? '') || /\bpass(?:word|phrase)\b/i.test(n.what)) && writtenDown(n, plan) && phoneNumbers(n.value ?? '').length === 0) || askable(n, i, plan)
    })
    if (!answered) {
      const named = needs.find(({ n, i }) => !met(n, i, plan))?.n.what
      return stuck('missing', named ?? `what the papers leave out: "${sentencesOf(line).find((s) => !UNWRITTEN.test(s)) ?? line}"`, paper.name, [line])
    }
  }
  return null
}

/** The stand-in says it lacks something, but its own plan rings the person who has it and asks. */
function asksHolderOf(stoppedBy: StoppedBy, plan: Plan): boolean {
  return plan.steps.some((step) => holdersIn(step, plan.papers).some((name) =>
    reaches(step, name, plan) && saysTheyHold(name, meaningfulWords(stoppedBy.what).filter((w) => w !== name.toLowerCase()), plan.papers)))
}

/** True if the line that ran out stands apart from every line the plan relies on, so it may be about something else. */
export function mayBeUnrelated(stuck: Stuck, steps: Step[], papers: Paper[]): boolean {
  const paper = paperNamed(papers, stuck.paper)
  if (stuck.kind !== 'expired' || !paper) return false
  const quotes = steps.flatMap((s) => [s.source, ...s.needs.map((n) => n.source)]).filter((q) => q.paper === paper.name)
  return !blocksOf(paper.text).some((b) => stuck.evidence.some((e) => b.includes(e)) && quotes.some((q) => b.includes(normalise(q.quote))))
}

export interface PlanExtras {
  /** The days of the drill, to tell a step for a later day from one for today. */
  house?: { startDate: string; days: number }
  assumed?: string
  /** Lines that have run out but that this job doesn't depend on. */
  stillFine?: string[]
  /** The stand-in's own word that its plan stops short. It counts only with a line from the papers to show it. */
  stoppedBy?: StoppedBy
}

const FOR_A_VISIT = /\bbefore\b[^.;]*?\b(?:visit|appointment|arriv(?:es|al)|comes)\b[^.;]*/i

/** The later day a step gets ready for: "add her to the app before her next visit on Thursday 18 October" stops nobody until then. */
function laterDay(step: Step, today: number, house: PlanExtras['house']): number | null {
  const visit = step.text.match(FOR_A_VISIT)
  const when = visit && house ? whenIs(visit[0], house.startDate, house.days) : null
  return when && 'day' in when && !when.several && when.day > today ? when.day : null
}

/** Decides whether a plan really gets through the problem using only the papers. `date` is the day it happens, as an ISO day. */
export function checkPlan(problem: Problem, steps: Step[], papers: Paper[], date: string, { assumed, stillFine, stoppedBy, house }: PlanExtras = {}): Verdict {
  const plan: Plan = { steps, papers, date, assumed, stillFine }
  const verdict = (s: Stuck | null): Verdict => ({ problemId: problem.id, day: problem.day, ok: s === null, steps, ...(s ? { stuck: s } : {}) })
  if (steps.length === 0) return verdict(stuck('no_proof', 'any paper that says what to do', problem.proof.paper, problem.basic ? [] : [problem.proof.quote]))
  let later: Verdict | null = null
  for (const [i, step] of steps.entries()) {
    const s = checkStep(step, i, plan)
    if (!s) continue
    const day = laterDay(step, problem.day, house)
    if (day === null) return verdict(s)
    if (!later || day < later.day) later = { ...verdict(s), day }
  }
  if (later) return later
  const left = unwritten(problem, plan)
  if (left || !stoppedBy || WRONG_MOMENT.test(stoppedBy.what) || !findQuote(papers, stoppedBy.source) || steps.some((s) => canLookUp(stoppedBy.what, s)) || asksHolderOf(stoppedBy, plan)) return verdict(left)
  return verdict(stuck('missing', withThe(stoppedBy.what), stoppedBy.source.paper, linesOf(paperNamed(papers, stoppedBy.source.paper)!, stoppedBy.source.quote)))
}
