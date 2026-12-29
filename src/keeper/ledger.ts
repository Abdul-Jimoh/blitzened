/**
 * Every run that costs money asks here first. The most it can cost is set aside before it starts, and what it didn't
 * use is given back when it ends. SQLite does the locking, so two programs asking at once can't both get the last cent.
 */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Limits, Spent } from '../model/live'

export const MONEY = {
  /** For everything in one day, UTC. */
  day: 0.3,
  /** For everything, ever, listening included. Only the backup has its own. */
  total: 2.8,
  /** Of the OpenRouter credit, ever. It is only the backup. */
  backup: 0.15,
  /** The most a night's drill may cost, tries that failed included. It is kept free all day until that drill is done. */
  night: 0.1,
  /** What a night usually costs. This much is kept for every night until `lastNight`, so visitors can't use up the drills. */
  usualNight: 0.035,
  lastNight: '2027-02-01',
  /** The most one visitor's run may cost. */
  visitor: 0.03,
  visitorTries: 2,
  voiceTries: 8,
  /** Of the visitors' money, this much waits for the judges, who look from this day on. */
  judges: 1,
  judgesFrom: '2027-01-04',
  /** The most half a minute of listening may cost. A longer recording is refused before it is sent. */
  voice: 0.005,
}

/** A run that has not ended after this long has died. Its money stays spent, but it no longer keeps others waiting. `RUN_MS` ends every live one well before. */
export const LOST_AFTER_MS = 10 * 60_000

export type Kind = 'night' | 'visitor' | 'voice'
export type Refusal = 'day' | 'total' | 'tries' | 'busy'
export type Answer = { ok: true; id: number; limits: Limits } | { ok: false; why: Refusal }

interface Sums { day: number; total: number; backup: number; nightToday: number; nightDone: number }

const daysBetween = (from: string, to: string): number => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000))
// Sums of small fractions leave dust, which must not refuse the last run that fits.
const fits = (sum: number, limit: number): boolean => sum <= limit + 1e-9

export class Ledger {
  private readonly db: DatabaseSync
  private readonly money: typeof MONEY

  constructor(file: string, money = MONEY) {
    this.money = money
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.db = new DatabaseSync(file, { timeout: 10_000 })
    this.db.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS runs (
        id INTEGER PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, started TEXT NOT NULL,
        usd REAL NOT NULL, backup REAL NOT NULL, ended TEXT, good INTEGER NOT NULL DEFAULT 0, note TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS runs_day ON runs (day)`)
    this.addUnknown()
  }

  /** A ledger from before this column was kept is given it. Two programs can open the same one at once, so only one of them may look and add. */
  private addUnknown(): void {
    this.db.exec('BEGIN IMMEDIATE')
    const has = this.db.prepare("SELECT 1 FROM pragma_table_info('runs') WHERE name = 'unknown'").get()
    if (!has) this.db.exec('ALTER TABLE runs ADD COLUMN unknown INTEGER NOT NULL DEFAULT 0')
    this.db.exec('COMMIT')
  }

  /** `usd` and `backup` are the most a run can cost while it is under way, and what it did cost once it has ended. When nobody could say, all of it may have come from either credit, so it counts in full towards both. */
  private sums(day: string): Sums {
    return this.db.prepare(`SELECT
      coalesce(sum(CASE WHEN day = :day THEN usd END), 0) AS day,
      coalesce(sum(CASE WHEN ended IS NULL OR unknown THEN usd ELSE usd - backup END), 0) AS total,
      coalesce(sum(backup), 0) AS backup,
      coalesce(sum(CASE WHEN day = :day AND kind = 'night' THEN usd END), 0) AS nightToday,
      coalesce(max(CASE WHEN day = :day AND kind = 'night' THEN good END), 0) AS nightDone
      FROM runs`).get({ day }) as unknown as Sums
  }

  private nightsAhead(day: string, sums: Sums): number {
    return Math.max(0, daysBetween(day, this.money.lastNight) - (sums.nightDone || sums.nightToday > 0 ? 1 : 0))
  }

  private decide(kind: Kind, who: string, now: Date): { why: Refusal } | Limits {
    const { money } = this
    const day = now.toISOString().slice(0, 10)
    const sums = this.sums(day)
    const backupUsd = (most: number) => Math.max(0, Math.min(most, money.backup - sums.backup))
    if (kind !== 'voice') {
      const since = new Date(now.getTime() - LOST_AFTER_MS).toISOString()
      if (this.db.prepare("SELECT 1 FROM runs WHERE ended IS NULL AND kind != 'voice' AND started > ? LIMIT 1").get(since)) return { why: 'busy' }
    }
    if (kind === 'night') {
      const usd = Math.min(money.night - sums.nightToday, money.day - sums.day, money.total - sums.total)
      if (usd < money.usualNight) return { why: fits(sums.total + money.usualNight, money.total) ? 'day' : 'total' }
      return { usd, backupUsd: backupUsd(usd) }
    }
    const { tries } = this.db.prepare('SELECT count(*) AS tries FROM runs WHERE day = ? AND kind = ? AND who = ?').get(day, kind, who) as { tries: number }
    if (tries >= (kind === 'voice' ? money.voiceTries : money.visitorTries)) return { why: 'tries' }
    const most = money[kind]
    const kept = this.nightsAhead(day, sums) * money.usualNight + (day < money.judgesFrom ? money.judges : 0)
    if (!fits(sums.total + kept + most, money.total)) return { why: 'total' }
    const tonight = sums.nightDone ? 0 : Math.max(0, money.night - sums.nightToday)
    if (!fits(sums.day + tonight + most, money.day)) return { why: 'day' }
    return { usd: most, backupUsd: kind === 'voice' ? 0 : backupUsd(most) }
  }

  /** Whether a run may start. If it may, the most it can cost is already set aside when this returns. */
  start(kind: Kind, who: string, now = new Date()): Answer {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const answer = this.decide(kind, who, now)
      if ('why' in answer) {
        this.db.exec('ROLLBACK')
        return { ok: false, why: answer.why }
      }
      const { lastInsertRowid } = this.db.prepare('INSERT INTO runs (day, kind, who, started, usd, backup) VALUES (?, ?, ?, ?, ?, ?)')
        .run(now.toISOString().slice(0, 10), kind, who, now.toISOString(), answer.usd, answer.backupUsd)
      this.db.exec('COMMIT')
      return { ok: true, id: Number(lastInsertRowid), limits: answer }
    } catch (e) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** Without `spent` nobody knows what the run cost, so all that was set aside for it stays spent. */
  end(id: number, { spent, good = false, note = '' }: { spent?: Spent; good?: boolean; note?: string }, now = new Date()): void {
    this.db.prepare(`UPDATE runs SET ended = :now, good = :good, note = :note, unknown = :unknown,
      usd = coalesce(:usd, usd), backup = coalesce(:backup, backup) WHERE id = :id AND ended IS NULL`)
      .run({ id, now: now.toISOString(), good: good ? 1 : 0, note, unknown: spent ? 0 : 1, usd: spent ? Math.max(spent.usd, spent.backupUsd) : null, backup: spent?.backupUsd ?? null })
  }

  /** Why a run of this kind would be turned down right now, without starting one. */
  refusal(kind: Kind, who: string, now = new Date()): Refusal | null {
    const answer = this.decide(kind, who, now)
    return 'why' in answer ? answer.why : null
  }

  /** For the page and the log. */
  standing(now = new Date()): { today: number; total: number; backup: number; nightsKept: number; judgesKept: number } {
    const day = now.toISOString().slice(0, 10)
    const sums = this.sums(day)
    return { today: sums.day, total: sums.total, backup: sums.backup, nightsKept: this.nightsAhead(day, sums), judgesKept: day < this.money.judgesFrom ? this.money.judges : 0 }
  }

  close(): void {
    this.db.close()
  }
}
