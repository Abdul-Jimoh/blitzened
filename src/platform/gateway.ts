/** Connectors are reached through the Sprite's own gateway. The key is added there and never enters the Sprite. */
const GATEWAY = 'http://sprite.internal/v1/gateway'

export type ServiceName = 'box' | 'deepgram' | 'openrouter'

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
  const res = await fetch(`${GATEWAY}/list`, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`gateway list: ${res.status}`)
  return (await res.json()) as GatewayList
}

/** OpenRouter is connected through the Custom API connector, so it is found by its name instead of its provider. */
function matches(c: Connection, service: ServiceName): boolean {
  if (c.provider === service) return true
  const name = (c.display_name ?? c.name ?? '').toLowerCase()
  return c.provider === 'custom_api' && name.includes(service)
}

export async function serviceUrl(service: ServiceName): Promise<string> {
  const { connections } = await gatewayList()
  const found = connections.find((c) => matches(c, service))
  if (!found) throw new Error(`no ${service} connector is open to this Sprite`)
  return found.gateway_base_url.replace(/\/$/, '')
}

const WAITS_MS = [2_000, 4_000, 8_000, 16_000, 30_000]

/**
 * After about an hour idle, the first Box call can fail while the gateway renews its sign-in, then recover in seconds.
 * Only the gateway's own errors are retried: the request never reached the service, so nothing can happen twice.
 */
export async function viaGateway(url: string, init?: RequestInit, waits: number[] = WAITS_MS): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init)
    const wait = waits[attempt]
    if (res.status < 500 || wait === undefined) return res
    const body = await res.clone().text()
    if (!body.includes('gateway error')) return res
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}
