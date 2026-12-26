import { type Retry, viaGateway } from '../platform/gateway'
import { type LogCall, withoutIds } from './calls'

export interface BoxItem { id: string; name: string; type: 'file' | 'folder' }

/** The household's folder in Box. The connector can read and write but can't delete, so nothing here tries to. */
export class Box {
  constructor(private readonly base: string, private readonly log: LogCall, private readonly retry: Retry = {}) {}

  private async call(method: string, path: string, init: RequestInit = {}): Promise<Response> {
    const res = await viaGateway(`${this.base}${path}`, { ...init, method }, { ...this.retry, safeToRepeat: method === 'GET' })
    this.log({ time: new Date().toISOString(), provider: 'box', method, path: withoutIds(path), status: res.status })
    if (!res.ok) throw new Error(`Box ${method} ${withoutIds(path)}: ${res.status}`)
    return res
  }

  async list(folderId: string): Promise<BoxItem[]> {
    const items: BoxItem[] = []
    for (;;) {
      const page = (await (await this.call('GET', `/2.0/folders/${folderId}/items?limit=1000&offset=${items.length}`)).json()) as { entries: BoxItem[]; total_count: number }
      items.push(...page.entries)
      if (page.entries.length === 0 || items.length >= page.total_count) return items
    }
  }

  /** The id of the folder at this path, made if it isn't there. */
  async folder(...path: string[]): Promise<string> {
    let id = '0'
    for (const name of path) {
      const existing = (await this.list(id)).find((i) => i.type === 'folder' && i.name === name)
      id = existing?.id ?? ((await (await this.call('POST', '/2.0/folders', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, parent: { id } }),
      })).json()) as BoxItem).id
    }
    return id
  }

  async download(fileId: string): Promise<string> {
    return (await this.call('GET', `/2.0/files/${fileId}/content`)).text()
  }

  /** Files the text under this name. If the name is taken, Box keeps the old text as an earlier version. */
  async upload(folderId: string, name: string, text: string): Promise<'new' | 'version'> {
    const existing = (await this.list(folderId)).find((i) => i.type === 'file' && i.name === name)
    const form = new FormData()
    form.set('attributes', JSON.stringify(existing ? { name } : { name, parent: { id: folderId } }))
    form.set('file', new Blob([text]), name)
    await this.call('POST', existing ? `/upload/files/${existing.id}/content` : '/upload/files/content', { body: form })
    return existing ? 'version' : 'new'
  }
}
