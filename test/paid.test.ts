import { describe, expect, it } from 'vitest'
import { Ledger, MONEY } from '../src/keeper/ledger'
import { paid, Refused } from '../src/keeper/paid'
import { DrillFailed } from '../src/keeper/standin'

const later = () => new Promise((resolve) => setTimeout(resolve, 5))
const today = (ledger: Ledger) => ledger.standing().today

describe('paid work', () => {
  it('is counted at what it cost', async () => {
    const ledger = new Ledger(':memory:')
    await paid(ledger, 'visitor', 'ann', async () => ({ spent: { usd: 0.004, backupUsd: 0 } }))
    expect(today(ledger)).toBeCloseTo(0.004, 9)
  })
  it('is counted at what it had spent when a drill fails, and in full when nobody can say', async () => {
    const ledger = new Ledger(':memory:')
    await expect(paid(ledger, 'visitor', 'ann', async () => { throw new DrillFailed('no', { usd: 0.002, backupUsd: 0 }) })).rejects.toThrow('no')
    expect(today(ledger)).toBeCloseTo(0.002, 9)
    await expect(paid(ledger, 'visitor', 'bob', async () => { throw new Error('the line went dead') })).rejects.toThrow('dead')
    expect(today(ledger)).toBeCloseTo(0.002 + MONEY.visitor, 9)
  })
  it('lets one of a hundred visitors in at a time, and tells the others why not', async () => {
    const ledger = new Ledger(':memory:')
    let atOnce = 0
    let most = 0
    const results = await Promise.allSettled(Array.from({ length: 100 }, (_, i) => paid(ledger, 'visitor', `v${i}`, async (limits) => {
      most = Math.max(most, ++atOnce)
      await later()
      atOnce--
      return { spent: { usd: limits.usd, backupUsd: 0 } }
    })))
    expect(most).toBe(1)
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    for (const r of results) if (r.status === 'rejected') expect((r.reason as Refused).why).toBe('busy')
    expect(ledger.start('visitor', 'next').ok).toBe(true)
  })
  it('never starts work that the ledger refused', async () => {
    const ledger = new Ledger(':memory:', { ...MONEY, total: 0 })
    let started = false
    await expect(paid(ledger, 'night', 'house', async () => { started = true; return { spent: { usd: 0, backupUsd: 0 } } })).rejects.toThrow('used up')
    expect(started).toBe(false)
  })
})
