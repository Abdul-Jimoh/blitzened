/** Connectors are reached through the Sprite's own gateway. The key is added there and never enters the Sprite. */
const GATEWAY = 'http://sprite.internal/v1/gateway'

export type ServiceName = 'box' | 'deepgram' | 'claude' | 'openrouter'

interface Connection {
  provider: string
  display_name?: string
  name?: string
  gateway_base_url: string
}

interface GatewayList {
  connections: Connection[]
  restricted: { provider: string; access_reason?: string }[]
}

export async function gatewayList(): Promise<GatewayList> {
  const res = await viaGateway(`${GATEWAY}/list`, {}, { safeToRepeat: true })
  if (!res.ok) throw new Error(`gateway list: ${res.status}`)
  return (await res.json()) as GatewayList
}

/** The two model services may be connected through the Custom API connector, so they are found by name when no provider matches. */
function matches(c: Connection, service: ServiceName): boolean {
  if (c.provider === service || (service === 'claude' && c.provider === 'anthropic')) return true
  const name = (c.display_name ?? c.name ?? '').toLowerCase()
  return c.provider === 'custom_api' && name.includes(service)
}

const known = new Map<ServiceName, Promise<string>>()

/** Looked up once per process: asking before every call made drills fail when the gateway was busy. */
export function serviceUrl(service: ServiceName): Promise<string> {
  let url = known.get(service)
  if (!url) {
    url = findService(service)
    known.set(service, url)
    url.catch(() => known.delete(service))
  }
  return url
}

async function findService(service: ServiceName): Promise<string> {
  const { connections } = await gatewayList()
  const found = connections.find((c) => matches(c, service))
  if (!found) throw new Error(`no ${service} connector is open to this Sprite`)
  return found.gateway_base_url.replace(/\/$/, '')
}

const WAITS_MS = [2_000, 4_000, 8_000, 16_000, 30_000]

export interface Retry {
  waits?: number[]
  /** Repeats any server error or rate limit, not only the gateway's own. Only for calls that change nothing. */
  safeToRepeat?: boolean
  timeoutMs?: number
}

/**
 * After about an hour idle, the first Box call can fail while the gateway renews its sign-in, then recover in seconds.
 * By default only the gateway's own errors are retried: the request never reached the service, so nothing happens twice.
 */
export async function viaGateway(url: string, init?: RequestInit, { waits = WAITS_MS, safeToRepeat = false, timeoutMs = 90_000 }: Retry = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const wait = waits[attempt]
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }).catch((e: Error) => {
      if (!safeToRepeat || wait === undefined) throw e
      return null
    })
    if (!res) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      continue
    }
    if (wait === undefined || (res.status < 500 && res.status !== 429)) return res
    if (!safeToRepeat && !(res.status >= 500 && (await res.clone().text()).includes('gateway error'))) return res
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}
