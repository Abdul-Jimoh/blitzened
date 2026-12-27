import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { report } from '../src/core/report'
import type { Paper } from '../src/core/types'
import type { House } from '../src/drill/problems'
import { runDrill } from '../src/drill/run'
import { RecordedModel, type Recording } from '../src/model/recorded'

const data = join(import.meta.dirname, '..', 'data', 'sample-house')
const house = JSON.parse(readFileSync(join(data, 'house.json'), 'utf8')) as House
const papers: Paper[] = readdirSync(join(data, 'papers')).map((name) => ({ name, text: readFileSync(join(data, 'papers', name), 'utf8') }))
const recording = JSON.parse(readFileSync(join(import.meta.dirname, 'handwritten', 'sample-house.json'), 'utf8')) as Recording

describe('the accident report', () => {
  it('matches the saved copy', async () => {
    const result = await runDrill({ house, papers, model: new RecordedModel(recording, { repeat: true }) })
    await expect(report(result, '2026-12-27')).toMatchFileSnapshot('saved/report.txt')
  })

  it('has every day, says the days are simulated, and keeps death out of it', async () => {
    const text = report(await runDrill({ house, papers, model: new RecordedModel(recording, { repeat: true }) }), '2026-12-27')
    expect(text.match(/^### Day \d+/gm)).toHaveLength(12)
    expect(text).toContain('These days are simulated.')
    expect(text).not.toMatch(/\b(?:die[sd]?|dead|death|funeral|passed away|run without you)\b/i)
  })

  it('reports a home that coped all the way without a cause', async () => {
    const text = report(await runDrill({ house, papers, model: new RecordedModel(recording, { repeat: true }), only: ['basic-water'] }), '2026-12-27')
    expect(text).toContain('coped for 12 of 12 days')
    expect(text).not.toMatch(/Cause|stopped coping/)
  })
})
