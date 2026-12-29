/**
 * Proves on two real Sprites the platform facts the design rests on. Run through scripts/probe.sh.
 * Each mode prints one line of JSON; `collect` merges them, with identifiers removed, into proof/platform.json.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { gatewayList, serviceUrl, viaGateway } from './platform/gateway'

const MODEL = 'anthropic/claude-haiku-5.5'
const SPOKEN_WORD = 'marmalade'
const MARKER = join(homedir(), 'marker')

async function status(url: string, init?: RequestInit): Promise<number> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })
  await res.arrayBuffer()
  return res.status
}

async function askModel() {
  const res = await viaGateway(`${await serviceUrl('openrouter')}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 10, messages: [{ role: 'user', content: 'Reply with the single word: sleigh' }] }),
    signal: AbortSignal.timeout(40_000),
  })
  const body = (await res.json()) as { usage?: { cost?: number } }
  return { status: res.status, usd: body.usage?.cost ?? null }
}

/** Counts key-shaped strings in the environment and the home folder. The strings themselves are never printed. */
function countKeys(): number {
  const pattern = 'sk-or-v1-[0-9a-f]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|box.{0,40}[^A-Za-z0-9][A-Za-z0-9]{32}([^A-Za-z0-9]|$)|fm2_[A-Za-z0-9+/=_-]{40,}|deepgram.{0,40}[^0-9a-f][0-9a-f]{40}([^0-9a-f]|$)'
  const inEnv = Object.entries(process.env).filter(([k, v]) => new RegExp(pattern, 'i').test(`${k}=${v}`)).length
  let inHome = 0
  try {
    const out = execFileSync('grep', ['-rEaio', '--exclude=probe.mjs', pattern, homedir()], { maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] })
    inHome = out.toString().split('\n').filter(Boolean).length
  } catch (e) {
    // grep exits 1 when nothing matches; anything else means the search itself failed.
    if ((e as { status?: number }).status !== 1) throw e
  }
  return inEnv + inHome
}

async function keeperBox() {
  const box = await serviceUrl('box')
  const folder = await viaGateway(`${box}/2.0/folders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `blitzened-probe-${Date.now()}`, parent: { id: '0' } }),
  })
  const folderId = ((await folder.json()) as { id: string }).id
  const sent = randomBytes(4096)
  const form = new FormData()
  form.set('attributes', JSON.stringify({ name: 'probe.bin', parent: { id: folderId } }))
  form.set('file', new Blob([sent]), 'probe.bin')
  const upload = await viaGateway(`${box}/upload/files/content`, { method: 'POST', body: form })
  const fileId = ((await upload.json()) as { entries: { id: string }[] }).entries[0]?.id
  const list = await viaGateway(`${box}/2.0/folders/${folderId}/items`)
  const listed = ((await list.json()) as { entries: { id: string }[] }).entries.some((e) => e.id === fileId)
  const download = await viaGateway(`${box}/2.0/files/${fileId}/content`)
  const got = Buffer.from(await download.arrayBuffer())
  return { create: folder.status, upload: upload.status, list: list.status, listed, download: download.status, bytesMatch: got.equals(sent) }
}

async function keeperSpeech(wav: string) {
  const res = await viaGateway(`${await serviceUrl('deepgram')}/v1/listen?model=nova-3&smart_format=true`, {
    method: 'POST',
    headers: { 'content-type': 'audio/wav' },
    body: readFileSync(wav),
  })
  const body = (await res.json()) as { results?: { channels: { alternatives: { transcript: string }[] }[] } }
  const transcript = body.results?.channels[0]?.alternatives[0]?.transcript ?? ''
  return { status: res.status, transcript, word: SPOKEN_WORD }
}

function restore(standin: string, checkpoint: string) {
  const started = performance.now()
  execFileSync('sprite-env', ['sprite', 'restore', standin, checkpoint], { stdio: 'pipe', timeout: 60_000 })
  return { restoreMethod: 'sprite-env sprite restore, run on the keeper', restoreSeconds: Math.round((performance.now() - started) / 100) / 10 }
}

function collect(dir: string, secrets: string[]) {
  const parts = Object.assign({}, ...readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    const line = readFileSync(join(dir, f), 'utf8').split('\n').find((l) => l.startsWith('{'))
    if (!line) throw new Error(`${f} has no result`)
    return JSON.parse(line) as object
  })) as object
  const text = JSON.stringify({ takenAt: new Date().toISOString(), ...parts }, null, 2)
  for (const s of secrets) if (s && text.includes(s)) throw new Error('an identifier leaked into the results')
  writeFileSync('proof/platform.json', `${text}\n`)
}

const [mode, ...args] = process.argv.slice(2)
const modes: Record<string, () => unknown> = {
  'box-url': () => serviceUrl('box').then((url) => ({ url })),
  keeper: async () => {
    const [box, speech, model] = await Promise.all([keeperBox(), keeperSpeech(args[0]!), askModel()])
    return { keeper: { node: process.version, box, speech, model, keysFound: countKeys() } }
  },
  standin: async () => {
    const { connections, restricted } = await gatewayList()
    const [box, model, web] = await Promise.all([
      status(`${args[0]}/2.0/folders/0/items`),
      askModel(),
      status('https://example.org').then(() => 'reached', () => 'blocked'),
    ])
    const result = { node: process.version, open: connections.length, restricted: restricted.map((r) => r.provider).sort(), box, model, exampleOrg: web, keysFound: countKeys() }
    writeFileSync(MARKER, 'left before the restore')
    return { standin: result, markerLeft: existsSync(MARKER) }
  },
  restore: () => restore(args[0]!, args[1]!),
  after: async () => ({
    markerGone: !existsSync(MARKER),
    exampleOrgAfterRestore: await status('https://example.org').then(() => 'reached', () => 'blocked'),
  }),
  keys: () => ({ keysFound: countKeys() }),
  collect: () => collect(args[0]!, args.slice(1)),
}
const run = modes[mode ?? '']
if (!run) throw new Error(`unknown mode ${mode}`)
const out = await run()
if (out !== undefined) console.log(JSON.stringify(out))
