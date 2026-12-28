/** Servers that behave like the real ones, for tests. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const open: Server[] = []
export const closeAll = () => {
  for (const s of open.splice(0)) {
    s.closeAllConnections()
    s.close()
  }
}
export async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  open.push(server)
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

interface Stored { id: string; name: string; type: 'file' | 'folder'; parent: string; versions: string[] }

/** Behaves as the Box connector did when probed, including its one failed answer after a long sleep. */
export async function fakeBox(events: string[] = []) {
  const items: Stored[] = []
  let asleep = true
  const add = (type: Stored['type'], name: string, parent: string, text?: string) => {
    const item = { id: String(items.length + 1), name, type, parent, versions: text === undefined ? [] : [text] }
    items.push(item)
    return item
  }
  const base = await listen(createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (asleep) {
      asleep = false
      return json(500, { error: 'gateway error: :oauth_unreachable' })
    }
    const path = new URL(req.url!, 'http://box').pathname
    events.push(`${req.method} ${path}`)
    const list = path.match(/^\/2\.0\/folders\/(\d+)\/items$/)
    if (list) {
      const entries = items.filter((i) => i.parent === list[1])
      return json(200, { entries, total_count: entries.length })
    }
    if (path === '/2.0/folders') {
      const { name, parent } = JSON.parse(Buffer.concat(chunks).toString())
      return json(201, add('folder', name, parent.id))
    }
    const content = path.match(/^\/2\.0\/files\/(\d+)\/content$/)
    if (content) return res.writeHead(200).end(items.find((i) => i.id === content[1])!.versions.at(-1))
    const form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': req.headers['content-type']! } }).formData()
    const text = await (form.get('file') as File).text()
    const version = path.match(/^\/upload\/files\/(\d+)\/content$/)
    if (version) {
      items.find((i) => i.id === version[1])!.versions.push(text)
      return json(201, {})
    }
    const { name, parent } = JSON.parse(form.get('attributes') as string)
    if (items.some((i) => i.parent === parent.id && i.name === name)) return json(409, { code: 'item_name_in_use' })
    return json(201, { entries: [add('file', name, parent.id, text)] })
  }))
  return { base, items, reports: () => items.filter((i) => i.type === 'file' && /^\d{4}-/.test(i.name)) }
}
