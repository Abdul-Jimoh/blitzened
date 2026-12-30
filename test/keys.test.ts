import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { keysIn, keysUnder } from '../src/keys'

// Made up here, so that nothing in this repo looks like a key.
const hex = (n: number) => '0123456789abcdef'.repeat(4).slice(0, n)
const home = mkdtempSync(join(tmpdir(), 'blitzened-keys-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

describe('the search for keys on a machine', () => {
  it.each([
    ['OpenRouter', `OPENROUTER_API_KEY=sk-or-v1-${hex(64)}`],
    ['Anthropic', `key: sk-ant-api03-${hex(40)}`],
    ['Fly, for an app', `FlyV1 fm2_${hex(60)}`],
    ['Fly, for an organisation', `FlyV1 fo1_u${hex(48)}`],
    ['Fly, for a deploy', `FlyV1 ft1_u${hex(48)}`],
    ['Box, on one line', `BOX_TOKEN=${hex(32)}`],
    ['Box, in a settings file', JSON.stringify({ box: { developerToken: hex(32) } }, null, 2)],
    ['Deepgram, in a settings file', JSON.stringify({ deepgram: { apiKey: hex(40) } }, null, 2)],
    ['Deepgram, by its short name', `DG_API_KEY=${hex(40)}`],
  ])('knows one of %s', (_, text) => expect(keysIn(text)).toBe(1))
  it('takes no other long word for one', () => {
    for (const text of [`git commit ${hex(40)}`, `sandbox ${hex(64)}`, 'https://box.com/folder/12345', `boxVL;drcorn;${'Counter'.repeat(5).slice(0, 32)};`, `deepgram request ${hex(36)}`, 'sk-or-v1-…']) expect(keysIn(text), text).toBe(0)
  })
  it('reads every file, past those it may not open, and says how many those were', () => {
    mkdirSync(join(home, 'deep', 'down'), { recursive: true })
    writeFileSync(join(home, 'deep', 'down', '.env'), `ANTHROPIC_API_KEY=sk-ant-api03-${hex(40)}`)
    writeFileSync(join(home, 'probe.mjs'), `sk-ant-${hex(40)}`)
    symlinkSync(join(home, 'deep'), join(home, 'again'))
    // One that lies across the place where a big file is cut in two.
    writeFileSync(join(home, 'big.log'), `${' '.repeat((4 << 20) - 20)}sk-ant-${hex(40)}${' '.repeat(600)}`)
    writeFileSync(join(home, 'locked'), 'x')
    chmodSync(join(home, 'locked'), 0)
    expect(keysUnder([home], ['probe.mjs'])).toEqual({ keys: 2, files: 2, unread: process.getuid?.() === 0 ? 0 : 1 })
  })
})
