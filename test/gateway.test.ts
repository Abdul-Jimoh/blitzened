import { afterEach, describe, expect, it, vi } from 'vitest'
import { viaGateway } from '../src/platform/gateway'

const reply = (status: number, body: string) => new Response(body, { status })
const answers = (...replies: Response[]) => {
  const fetch = vi.fn(async () => replies.shift()!)
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

describe('calls through the gateway', () => {
  it('waits out a failed sign-in renewal', async () => {
    const fetch = answers(reply(500, '{"error":"gateway error: :oauth_unreachable"}'), reply(200, 'ok'))
    expect((await viaGateway('http://x', undefined, [0, 0])).status).toBe(200)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it("does not repeat a request the service itself failed, or refused", async () => {
    const failed = answers(reply(500, 'internal error'))
    expect((await viaGateway('http://x', undefined, [0])).status).toBe(500)
    expect(failed).toHaveBeenCalledTimes(1)
    const refused = answers(reply(403, 'gateway error'))
    expect((await viaGateway('http://x', undefined, [0])).status).toBe(403)
    expect(refused).toHaveBeenCalledTimes(1)
  })
  it('gives up in the end and returns the error', async () => {
    const fetch = answers(reply(500, 'gateway error'), reply(500, 'gateway error'))
    expect((await viaGateway('http://x', undefined, [0])).status).toBe(500)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
