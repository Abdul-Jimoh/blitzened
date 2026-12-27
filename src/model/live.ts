import type { LogCall } from '../keeper/calls'
import { AnthropicModel } from './anthropic'
import { BackupModel, CappedModel, Purse } from './capped'
import { GatewayModel } from './gateway'
import type { Model } from './model'

/** The most one run may cost in all, and how much of that may come from the backup's credit. */
export interface Limits { usd: number; backupUsd: number }

export interface Spent {
  usd: number
  /** The part of it that came from the backup's credit. */
  backupUsd: number
  /** Why the backup had to step in. */
  gaveUp?: string
}

export interface PaidModel { model: Model; spent: () => Spent }

/** The live product's model: Anthropic's own API, with OpenRouter behind it, both inside the run's limits. */
export function liveModel(limits: Limits, log: LogCall): PaidModel {
  const run = new Purse(limits.usd)
  const backup = new Purse(limits.backupUsd)
  const logAs = (provider: string, path: string) => (status: number) => log({ time: new Date().toISOString(), provider, method: 'POST', path, status })
  const model = new BackupModel(
    new CappedModel(new AnthropicModel(logAs('claude', '/v1/messages')), [run]),
    new CappedModel(new GatewayModel(logAs('openrouter', '/v1/chat/completions')), [run, backup]),
  )
  return { model, spent: () => ({ usd: run.spent, backupUsd: backup.spent, ...(model.gaveUp ? { gaveUp: model.gaveUp } : {}) }) }
}
