import { highestPrice } from './anthropic'
import { type Model, ModelError, type ModelReply, type ModelRequest } from './model'

/** A sum of money that can't be overspent: what a call might cost is held before it is made. */
export class Purse {
  spent = 0
  private held = 0
  private waiting: (() => void)[] = []

  constructor(readonly limit: number) {}

  /** Money is tied up in calls that will most likely cost far less, so a call waits for those before it is turned down. */
  async hold(usd: number): Promise<void> {
    while (this.spent + this.held + usd > this.limit) {
      if (this.held === 0 || this.spent + usd > this.limit) throw new OutOfMoney(`the run may cost at most $${this.limit.toFixed(3)}`)
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    }
    this.held += usd
  }

  settle(held: number, spent: number): void {
    this.held = Math.max(0, this.held - held)
    this.spent += spent
    // Sums of small fractions leave dust, which would look like money still held.
    if (this.held < 1e-12) this.held = 0
    for (const resolve of this.waiting.splice(0)) resolve()
  }
}

export class OutOfMoney extends Error {
  override name = 'OutOfMoney'
}

const WAITS_MS = [2_000, 4_000, 8_000, 16_000]

/** Asks only when the most a call can cost fits every purse, and asks again after a passing fault. */
export class CappedModel implements Model {
  constructor(private readonly model: Model, private readonly purses: Purse[], private readonly waits: number[] = WAITS_MS) {}

  async ask(request: ModelRequest): Promise<ModelReply> {
    const most = highestPrice(request)
    for (let attempt = 0; ; attempt++) {
      await this.hold(most)
      let spent = most
      try {
        const reply = await this.model.ask(request)
        spent = reply.usd
        return reply
      } catch (e) {
        if (e instanceof ModelError && !e.maybeBilled) spent = 0
        const wait = this.waits[attempt]
        if (!(e instanceof ModelError) || !e.passing || wait === undefined) throw e
        // One lost reply may have been paid for. A second would be paying twice for nothing.
        if (e.maybeBilled && attempt > 0) throw e
        await new Promise((resolve) => setTimeout(resolve, wait))
      } finally {
        for (const purse of this.purses) purse.settle(most, spent)
      }
    }
  }

  private async hold(usd: number): Promise<void> {
    const holding: Purse[] = []
    try {
      for (const purse of this.purses) {
        await purse.hold(usd)
        holding.push(purse)
      }
    } catch (e) {
      for (const purse of holding) purse.settle(usd, 0)
      throw e
    }
  }
}

/** Goes over to the second model for good once the first one fails. Running out of money is no reason to: that is the limit doing its work. */
export class BackupModel implements Model {
  /** Why the first model was given up on. */
  gaveUp: string | undefined

  constructor(private readonly first: Model, private readonly backup: Model) {}

  async ask(request: ModelRequest): Promise<ModelReply> {
    if (this.gaveUp === undefined) {
      try {
        return await this.first.ask(request)
      } catch (e) {
        if (!(e instanceof ModelError)) throw e
        this.gaveUp ??= e.message
      }
    }
    return this.backup.ask(request)
  }
}
