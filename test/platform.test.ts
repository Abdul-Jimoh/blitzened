import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const text = readFileSync(join(import.meta.dirname, '..', 'proof', 'platform.json'), 'utf8')
const p = JSON.parse(text)

describe('what the two Sprites did when probed', () => {
  it('was taken during the event', () => {
    expect(Date.parse(p.takenAt)).toBeGreaterThan(Date.parse('2026-12-26T08:00:00Z'))
  })

  it('refuses the stand-in at Box', () => {
    expect(p.standin.box).toBe(403)
    expect(p.standin.restricted).toEqual(['box', 'deepgram'])
  })

  it('lets the stand-in reach its model with the internet blocked', () => {
    expect(p.standin.model.status).toBe(200)
    expect(p.standin.exampleOrg).toBe('blocked')
    expect(p.standin.open).toBe(1)
  })

  it('gives the keeper back the exact bytes it filed in Box', () => {
    expect(p.keeper.box).toEqual({ create: 201, upload: 201, list: 200, listed: true, download: 200, bytesMatch: true })
  })

  it('hears the chosen word', () => {
    expect(p.keeper.speech.status).toBe(200)
    expect(p.keeper.speech.transcript.toLowerCase()).toContain(p.keeper.speech.word)
  })

  it('wipes the stand-in and keeps it cut off', () => {
    expect(p.markerLeft).toBe(true)
    expect(p.markerGone).toBe(true)
    expect(p.exampleOrgAfterRestore).toBe('blocked')
    expect(p.restoreSeconds).toBeGreaterThan(0)
  })

  it('finds no key on either Sprite', () => {
    expect(p.keeper.keysFound).toBe(0)
    expect(p.standin.keysFound).toBe(0)
  })

  it('names no organisation or connection', () => {
    expect(text).not.toMatch(/gateway\/|sprites\.app|fly\.io\/dashboard/i)
    expect(text).not.toMatch(/: "[A-Za-z0-9_-]{22}"/)
  })
})
