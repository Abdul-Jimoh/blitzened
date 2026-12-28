import { dateOfDay } from './dates'
import type { DrillResult, Problem, Verdict } from './types'

function longDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`))
    .replace(',', '')
}

const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

function finding(verdict: Verdict): string {
  const s = verdict.stuck!
  switch (s.kind) {
    case 'no_proof': return 'The stand-in found no paper that says how to do this.'
    case 'missing': return `The stand-in needed ${s.what}. No paper gives it.`
    case 'expired': return `The stand-in relied on ${s.paper}, which had already run out.`
    case 'owner_phone': return "The stand-in needed a code that is sent to the owner's own phone. The phone was with the owner."
  }
}

function entry(problem: Problem, verdict: Verdict): string[] {
  const lines = [`- **${sentence(problem.title)}** ${verdict.ok ? 'Dealt with.' : 'Not dealt with.'}`]
  for (const step of verdict.steps) lines.push(`  - Tried: ${sentence(step.text)} Relied on ${step.source.paper}: "${step.source.quote}"`)
  if (verdict.stuck) {
    lines.push(`  - Stopped: ${finding(verdict)}`)
    for (const e of verdict.stuck.evidence) lines.push(`  - ${verdict.stuck.paper} says: "${e}"`)
  }
  return lines
}

/** The accident report. Written by this template, never by the model, so it can only say what the drill recorded. */
export function report(result: DrillResult, ranOn: string, question?: { ask: string; copes: number }): string {
  const { startDate, days, daysCoped, problems, verdicts, cost } = result
  const first = verdicts.filter((v) => !v.ok).sort((a, b) => a.day - b.day)[0]
  const cause = first && problems.find((p) => p.id === first.problemId)
  const out = [
    '# Accident report',
    '',
    `**Nature of the accident:** the person who runs the home was run over by a reindeer. They are in hospital with a sore leg and will be home on day ${days + 1}.`,
    '',
    `**Period covered:** ${longDate(startDate)} to ${longDate(dateOfDay(startDate, days))}. These days are simulated.`,
    '',
    '**In charge meanwhile:** a stand-in who has never met them, with the household papers and nothing else.',
    '',
    `**Result:** the home coped for ${daysCoped} of ${days} days.`,
    ...(first && cause ? ['', `**Cause:** day ${first.day}. ${sentence(cause.title)} ${finding(first)}`] : []),
    ...(question ? ['', `**The one question:** ${question.ask}${question.copes > daysCoped ? ` Simulated: an answer takes the home from ${daysCoped} days to ${question.copes}.` : ''}`] : []),
    '',
    '## Day by day',
  ]
  for (let day = 1; day <= days; day++) {
    out.push('', `### Day ${day}, ${longDate(dateOfDay(startDate, day))}`, '')
    const today = problems.filter((p) => p.day === day)
    if (today.length === 0) out.push('Nothing to report.')
    for (const p of today) {
      const v = verdicts.find((x) => x.problemId === p.id)
      if (v) out.push(...entry(p, v))
    }
    if (day === daysCoped + 1) out.push('', '**The home stopped coping here.** The rest of the period was examined all the same, so that later trouble is known.')
  }
  out.push('', '---', '', `Drill run on ${longDate(ranOn)}. ${cost.calls} model calls, $${cost.usd.toFixed(4)}.`, '')
  return out.join('\n')
}
