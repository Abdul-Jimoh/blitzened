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
    expect((await viaGateway('http://x', undefined, { waits: [0, 0] })).status).toBe(200)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it("does not repeat a request the service itself failed, or refused", async () => {
    const failed = answers(reply(500, 'internal error'))
    expect((await viaGateway('http://x', undefined, { waits: [0] })).status).toBe(500)
    expect(failed).toHaveBeenCalledTimes(1)
    const refused = answers(reply(403, 'gateway error'))
    expect((await viaGateway('http://x', undefined, { waits: [0] })).status).toBe(403)
    expect(refused).toHaveBeenCalledTimes(1)
  })
  it('repeats any server error or rate limit when the call changes nothing', async () => {
    const fetch = answers(reply(502, 'Bad Gateway'), reply(429, 'slow down'), reply(200, 'ok'))
    expect((await viaGateway('http://x', undefined, { waits: [0, 0], safeToRepeat: true })).status).toBe(200)
    expect(fetch).toHaveBeenCalledTimes(3)
  })
  it('tries again after a dropped connection, but only when the call changes nothing', async () => {
    const drop = () => {
      let n = 0
      vi.stubGlobal('fetch', async () => {
        if (n++ === 0) throw new TypeError('fetch failed')
        return reply(200, 'ok')
      })
    }
    drop()
    expect((await viaGateway('http://x', undefined, { waits: [0], safeToRepeat: true })).status).toBe(200)
    drop()
    await expect(viaGateway('http://x', undefined, { waits: [0] })).rejects.toThrow('fetch failed')
  })
  it('gives up in the end and returns the error', async () => {
    const fetch = answers(reply(500, 'gateway error'), reply(500, 'gateway error'))
    expect((await viaGateway('http://x', undefined, { waits: [0] })).status).toBe(500)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
