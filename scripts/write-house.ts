/**
 * Asks a model to write a house for testing, with its answer key. Another company's model runs on the keeper, Claude on the builder's computer.
 * The brief below says what a drill is, and nothing about how the stand-in is prompted or how its plans are checked.
 * Usage: node write-house.mjs <model> <start date> <first gap day, or "none"> <a few words about the home>
 */
import { GatewayModel } from '../src/model/gateway'
import { PlanModel } from './plan-model'

const [model = '', startDate = '', firstGap = '', about = ''] = process.argv.slice(2)
const text = { type: 'string' }
const line = { type: 'object', additionalProperties: false, required: ['paper', 'line'], properties: { paper: text, line: text } }
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['papers', 'gaps', 'solvable', 'notOwned'],
  properties: {
    papers: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'text'], properties: { name: text, text } } },
    gaps: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['day', 'paper', 'line', 'kind', 'why'], properties: { day: { type: 'integer' }, paper: text, line: text, kind: { type: 'string', enum: ['missing', 'expired', 'owner_phone'] }, why: text } } },
    solvable: { type: 'array', items: line },
    notOwned: { type: 'array', items: text },
  },
}

const days = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.parse(startDate) + i * 86_400_000)
  return `Day ${i + 1}: ${new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)}`
}).join('\n')

const gapsWanted = firstGap === 'none'
  ? 'This home is well prepared: there are NO gaps. Every job can be finished from the papers alone. Leave "gaps" empty.'
  : `Plant exactly five gaps, on five different days. The earliest is on day ${firstGap}. Nothing before day ${firstGap} may be impossible. Vary them:
- "missing": the job needs a fact that no paper gives. The papers show that it is needed, and may say that a person has it (then give no way at all to reach that person), or that it was never written down.
- "expired": the job depends on something in the papers that ran out before that day.
- "owner_phone": the only way to do it sends a code to the owner's own phone.
Use "expired" once, "owner_phone" once and "missing" three times. A gap must stop the job completely, with no way round it in any paper.`

const brief = `Write the household papers of an invented home, for testing a fire drill.

The drill: the person who runs the home is suddenly away for 12 days and can't be reached. A capable adult who has never met them moves in, with these papers and nothing else, and tries to do every job that comes up. The drill measures on which day the papers first let them down.

The home: ${about}
The 12 days:
${days}

Write 9 to 12 papers, the way real people and real companies write: a mixture of the owner's own notes, letters, emails (.eml), bills, a table or two (.csv), instructions, a certificate or a membership. Different voices, some untidy, some with a remark added by hand. Give files short names ending in .txt, .md, .eml or .csv, and don't use the words notes, plan or todo in a file name. At most 25 KB in all.

Things that come up on fixed days in every home, so the papers must cover each of them unless you make it a gap: day 1 getting in, day 2 turning the heating on, day 3 the lights going out, day 5 getting online, day 7 shutting off the water, day 10 how the regular bills get paid.
Besides those, include at least eight ordinary dated jobs spread over the 12 days (visitors, deliveries, bins, animals, plants, payments, appointments, returns) that CAN be done completely from the papers. Give everything they need: numbers, amounts, places, codes, where things are kept.
Also mention one thing the home no longer has, and one thing that belongs to a neighbour, that somebody careless might worry about. List them in "notOwned", one word each.

${gapsWanted}

Rules:
- Every date must have the right weekday for the calendar above.
- Each job must have one clear day, or be weekly or daily. Nothing that depends on "if" or on the reader's opinion.
- Never say that something is a test, a gap, or hidden. No hints such as "nobody will know this".
- Phone numbers must look like 555-0123, always starting 555-01. Web addresses must end in .example. Invent all names.
- "line" must be copied from the paper exactly, from a single line. For a gap it is the line that shows what is missing, expired or sent to the phone, and "day" is the day the job has to be done.
- In "solvable", give at least eight lines that let the ordinary jobs be done.
Before you answer, go through every job day by day as the newcomer and make sure that only the gaps stop you.`

const SYSTEM = 'You write realistic test material and follow the brief exactly.'

/** A smaller model loses its way when it has to think up the days and write the papers at once, so it lists the days first. */
const outline = {
  name: 'outline',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['jobs'],
    properties: {
      jobs: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['day', 'job', 'facts', 'gap'], properties: { day: { type: 'integer' }, job: text, facts: text, gap: { type: 'string', enum: ['none', 'missing', 'expired', 'owner_phone'] } } },
      },
    },
  },
}

async function throughClaude(): Promise<{ text: string; usd: number }> {
  const writer = new PlanModel(undefined, model)
  const list = await writer.ask({ key: 'outline', system: SYSTEM, schema: outline, maxTokens: 30_000, user: `${brief}

Don't write the papers yet. First list the jobs of the 12 days, 14 to 20 of them, and nothing else. For each: the day; the job in a few words; the facts the papers will give for it (for a gap: what is missing, expired or sent to the phone, and why there is no way round it); and whether it is a gap.` })
  const written = await writer.ask({ key: 'house', system: SYSTEM, schema: { name: 'house', schema }, maxTokens: 40_000, user: `${brief}

These are the jobs you settled on. Write the papers from them and don't change the days, the facts or the gaps:
${(JSON.parse(list.text) as { jobs: { day: number; job: string; facts: string; gap: string }[] }).jobs.map((j) => `- Day ${j.day}: ${j.job}. ${j.gap === 'none' ? 'Can be done.' : `GAP (${j.gap}).`} ${j.facts}`).join('\n')}` })
  return written
}

// A bare Claude name goes through the builder's own plan, on the builder's computer.
const reply = model.startsWith('claude-') ? await throughClaude()
  : await new GatewayModel(undefined, model, 280_000).ask({ key: 'house', system: SYSTEM, user: brief, schema: { name: 'house', schema }, maxTokens: 30_000 })
console.log(`HOUSE${JSON.stringify({ model, startDate, firstGap, about, usd: reply.usd, ...JSON.parse(reply.text) })}`)
