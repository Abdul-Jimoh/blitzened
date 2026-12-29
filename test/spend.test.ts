import { execFile } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { type Answer, Ledger, MONEY } from '../src/keeper/ledger'

const at = (day: string, time = '12:00:00') => new Date(`${day}T${time}Z`)
const DAY = '2027-01-05'
const cost = (usd: number, backupUsd = 0) => ({ spent: { usd, backupUsd }, good: true })
const why = (a: Answer) => (a.ok ? 'started' : a.why)
/** Starts a run that must be allowed, and ends it at this price. */
function run(ledger: Ledger, kind: 'night' | 'visitor' | 'voice', who: string, now: Date, usd: number, backupUsd = 0): void {
  const answer = ledger.start(kind, who, now)
  if (!answer.ok) throw new Error(`refused: ${answer.why}`)
  ledger.end(answer.id, cost(usd, backupUsd), now)
}
/** The same sum every time, so that a failure can be looked into. */
function dice(seed: number): () => number {
  let n = seed
  return () => {
    n = (n * 1_103_515_245 + 12_345) % 2_147_483_648
    return n / 2_147_483_648
  }
}

describe('what visitors may do', () => {
  it('is two tries a day each, one run at a time', () => {
    const ledger = new Ledger(':memory:')
    const first = ledger.start('visitor', 'ann', at(DAY))
    expect(why(first)).toBe('started')
    expect(why(ledger.start('visitor', 'bob', at(DAY)))).toBe('busy')
    if (first.ok) ledger.end(first.id, cost(0.005), at(DAY))
    run(ledger, 'visitor', 'ann', at(DAY), 0.005)
    expect(why(ledger.start('visitor', 'ann', at(DAY)))).toBe('tries')
    expect(why(ledger.start('visitor', 'bob', at(DAY)))).toBe('started')
    expect(why(new Ledger(':memory:').start('visitor', 'ann', at('2027-01-06')))).toBe('started')
  })
  it('never eats into the night’s share, however late in the day the drill comes', () => {
    const ledger = new Ledger(':memory:')
    let runs = 0
    while (ledger.start('visitor', `v${runs}`, at(DAY)).ok) ledger.end(++runs, cost(MONEY.visitor), at(DAY))
    expect(runs).toBe(6)
    expect(why(ledger.start('visitor', 'late', at(DAY)))).toBe('day')
    expect(ledger.start('night', 'house', at(DAY, '23:50:00'))).toMatchObject({ ok: true, limits: { usd: MONEY.night } })
  })
  it('gets what the night left over, once the drill is done', () => {
    const ledger = new Ledger(':memory:')
    run(ledger, 'night', 'house', at(DAY, '02:14:00'), 0.03)
    let runs = 0
    while (ledger.start('visitor', `v${runs}`, at(DAY)).ok) ledger.end(++runs + 1, cost(MONEY.visitor), at(DAY))
    expect(runs).toBe(9)
    expect(ledger.standing(at(DAY)).today).toBeLessThanOrEqual(MONEY.day)
  })
  it('stops for good while there is still enough for every night until February', () => {
    const ledger = new Ledger(':memory:')
    let day = Date.parse('2026-12-28')
    for (let n = 0; day < Date.parse(MONEY.lastNight); day += 86_400_000) {
      const today = new Date(day).toISOString().slice(0, 10)
      run(ledger, 'night', 'house', at(today, '02:14:00'), MONEY.usualNight)
      while (ledger.start('visitor', `v${n++}`, at(today)).ok) ledger.end(rows(ledger), cost(MONEY.visitor), at(today))
    }
    expect(ledger.standing(at('2027-01-31')).total).toBeLessThanOrEqual(MONEY.total)
  })
  it('stops a dollar short until the judges look, and has that dollar from then on', () => {
    const spend = (from: string, to: string, ledger = new Ledger(':memory:')) => {
      let n = 0
      for (let day = Date.parse(from); day < Date.parse(to); day += 86_400_000) {
        const today = new Date(day).toISOString().slice(0, 10)
        run(ledger, 'night', 'house', at(today, '02:14:00'), 0.02)
        while (ledger.start('visitor', `v${from}${n++}`, at(today)).ok) ledger.end(rows(ledger), cost(MONEY.visitor), at(today))
      }
      return ledger
    }
    const ledger = spend('2026-12-28', '2027-01-04')
    const eve = at('2027-01-03', '23:59:00')
    const before = ledger.standing(eve)
    expect(ledger.refusal('visitor', 'new', eve)).toBe('total')
    expect(before.total + before.nightsKept * MONEY.usualNight).toBeLessThanOrEqual(MONEY.total - MONEY.judges)
    expect(ledger.refusal('visitor', 'new', at('2027-01-04', '00:01:00'))).toBeNull()
    spend('2027-01-04', '2027-01-08', ledger)
    expect(ledger.standing(at('2027-01-07')).total - before.total).toBeGreaterThan(0.9)
  })
  it('counts listening towards the day and towards the limit in all', () => {
    const ledger = new Ledger(':memory:')
    run(ledger, 'voice', 'ann', at(DAY), 0.004)
    expect(ledger.standing(at(DAY))).toMatchObject({ today: 0.004, total: 0.004 })
    for (let d = 0; d < 60; d++) for (let i = 0; i < 60; i++) { const now = new Date(Date.parse('2027-01-05T12:00:00Z') + d * 864e5); const a = ledger.start('voice', `v${i}`, now); if (a.ok) ledger.end(a.id, { spent: { usd: a.limits.usd, backupUsd: 0 }, good: true }, now) }
    expect(ledger.standing(at('2027-03-10')).total).toBeLessThanOrEqual(MONEY.total + 1e-9)
  })
})

const rows = (ledger: Ledger): number => (ledger as unknown as { db: { prepare: (sql: string) => { get: () => { n: number } } } }).db.prepare('SELECT max(id) AS n FROM runs').get().n

describe('a run that goes wrong', () => {
  it('keeps its whole share spent when nobody knows what it cost, and lets others on after ten minutes', () => {
    const ledger = new Ledger(':memory:')
    expect(ledger.start('visitor', 'ann', at(DAY, '12:00:00')).ok).toBe(true)
    expect(why(ledger.start('visitor', 'bob', at(DAY, '12:09:00')))).toBe('busy')
    expect(why(ledger.start('visitor', 'bob', at(DAY, '12:11:00')))).toBe('started')
    expect(ledger.standing(at(DAY)).today).toBeCloseTo(2 * MONEY.visitor, 9)
  })
  it('counts in full towards both limits when it ended and nobody knows which credit paid', () => {
    const ledger = new Ledger(':memory:')
    const answer = ledger.start('visitor', 'ann', at(DAY))
    if (!answer.ok) throw new Error('refused')
    ledger.end(answer.id, { note: 'the line went dead' }, at(DAY))
    const { today, total, backup } = ledger.standing(at(DAY))
    expect([today, total, backup]).toEqual([MONEY.visitor, MONEY.visitor, MONEY.visitor])
  })
  it('never lowers the total, whatever share of it the backup is said to have paid', () => {
    const ledger = new Ledger(':memory:')
    run(ledger, 'night', 'house', at(DAY), 0.02)
    run(ledger, 'visitor', 'ann', at(DAY), 0.01, 0.03)
    expect(ledger.standing(at(DAY)).total).toBeCloseTo(0.02, 9)
  })
  it('is counted right in a ledger that was begun before this was kept, by two programs at once', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'money.db')
    const old = new DatabaseSync(file)
    old.exec(`CREATE TABLE runs (id INTEGER PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, started TEXT NOT NULL,
      usd REAL NOT NULL, backup REAL NOT NULL, ended TEXT, good INTEGER NOT NULL DEFAULT 0, note TEXT) STRICT;
      INSERT INTO runs (day, kind, who, started, usd, backup, ended, good) VALUES ('2027-01-05', 'night', 'house', 'x', 0.02, 0, 'y', 1)`)
    old.close()
    const [one, two] = [new Ledger(file), new Ledger(file)]
    const answer = one.start('visitor', 'ann', at(DAY))
    if (!answer.ok) throw new Error('refused')
    two.end(answer.id, {}, at(DAY))
    expect(one.standing(at(DAY)).total).toBeCloseTo(0.02 + MONEY.visitor, 9)
  })
  it('can’t be ended twice at a lower price', () => {
    const ledger = new Ledger(':memory:')
    const answer = ledger.start('visitor', 'ann', at(DAY))
    if (!answer.ok) throw new Error('refused')
    ledger.end(answer.id, cost(0.02), at(DAY))
    ledger.end(answer.id, cost(0), at(DAY))
    expect(ledger.standing(at(DAY)).today).toBeCloseTo(0.02, 9)
  })
  it('leaves the night the rest of its own share for another try', () => {
    const ledger = new Ledger(':memory:')
    const answer = ledger.start('night', 'house', at(DAY))
    if (!answer.ok) throw new Error('refused')
    ledger.end(answer.id, { spent: { usd: 0.04, backupUsd: 0 } }, at(DAY))
    const again = ledger.start('night', 'house', at(DAY))
    expect(again.ok && again.limits.usd).toBeCloseTo(MONEY.night - 0.04, 9)
  })
})

describe('the backup’s credit', () => {
  it('has a limit of its own and is not taken off the Claude credit', () => {
    const ledger = new Ledger(':memory:')
    run(ledger, 'night', 'house', at('2027-01-05'), 0.08, 0.08)
    expect(ledger.standing(at(DAY))).toMatchObject({ total: 0, backup: 0.08 })
    const next = ledger.start('night', 'house', at('2027-01-06'))
    expect(next.ok && next.limits.backupUsd).toBeCloseTo(MONEY.backup - 0.08, 9)
  })
})

describe('the hard limits', () => {
  it.each([1, 2, 3, 4, 5])('hold through 60 days of random visitors, prices, crashes and backups (%i)', (seed) => {
    const roll = dice(seed)
    const ledger = new Ledger(':memory:')
    for (let d = 0; d < 60; d++) {
      const day = new Date(Date.parse('2026-12-28') + d * 86_400_000).toISOString().slice(0, 10)
      for (let i = 0; i < 80; i++) {
        const now = at(day, `${String(Math.floor(i * 0.29)).padStart(2, '0')}:${String(Math.floor(roll() * 60)).padStart(2, '0')}:00`)
        const kind = i === 8 ? 'night' : roll() < 0.8 ? 'visitor' : 'voice'
        const answer = ledger.start(kind, `v${Math.floor(roll() * 40)}`, now)
        if (answer.ok) {
          const usd = answer.limits.usd * roll()
          if (roll() < 0.05) ledger.end(answer.id, {}, now)
          else if (roll() > 0.1) ledger.end(answer.id, { spent: { usd, backupUsd: roll() < 0.1 ? Math.min(usd, answer.limits.backupUsd) : 0 }, good: true }, now)
        }
        const { today, total, backup } = ledger.standing(now)
        expect(today).toBeLessThanOrEqual(MONEY.day + 1e-9)
        expect(total).toBeLessThanOrEqual(MONEY.total + 1e-9)
        expect(backup).toBeLessThanOrEqual(MONEY.backup + 1e-9)
      }
    }
  }, 30_000)
  it('hold when several programs ask at the same moment', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'money.db')
    new Ledger(file).close()
    const program = `
      import { Ledger } from ${JSON.stringify(join(import.meta.dirname, '..', 'src', 'keeper', 'ledger.ts'))}
      const ledger = new Ledger(process.argv[1])
      let started = 0
      for (let i = 0; i < 100; i++) {
        const answer = ledger.start('voice', process.pid + '-' + i, new Date('2027-01-05T12:00:00Z'))
        if (answer.ok) started++
      }
      console.log(started)`
    const started = await Promise.all(Array.from({ length: 6 }, async () =>
      Number((await promisify(execFile)(process.execPath, ['--no-warnings', '--input-type=module', '-e', program, file])).stdout)))
    expect(started.reduce((a, b) => a + b, 0)).toBe(Math.round((MONEY.day - MONEY.night) / MONEY.voice))
    expect(new Ledger(file).standing(at(DAY)).today).toBeCloseTo(MONEY.day - MONEY.night, 9)
  })
})
