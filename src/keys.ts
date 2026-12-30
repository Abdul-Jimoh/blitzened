/** Looks for anything shaped like a service's key. It only ever counts: what it finds is never printed. */
import { closeSync, openSync, readdirSync, readSync } from 'node:fs'
import { join } from 'node:path'

/** A name and its secret may stand on different lines, as in a settings file, so everything between them may be anything. */
const SHAPES = [
  /sk-or-v1-[0-9a-f]{20,}/g,
  /sk-ant-[\w-]{20,}/g,
  /\bf(?:m[12]|o1|t1)_[\w+/=-]{30,}/g,
  // One with no digit at all is a word: the programs that come with a Sprite hold some.
  /box[^]{0,60}?(?<![A-Za-z0-9])(?=[A-Za-z]*[0-9])[A-Za-z0-9]{32}(?![A-Za-z0-9])/gi,
  /(?:deepgram|\bdg_)[^]{0,60}?(?<![A-Za-z0-9])[0-9a-f]{40}(?![A-Za-z0-9])/gi,
]
const PIECE = 4 << 20
/** Longer than any name with its secret, so that none is lost between two pieces. */
const OVERLAP = 512

/** How many are in a text. With `from`, one that ends before it was already counted. */
export const keysIn = (text: string, from = 0): number => SHAPES.reduce((n, shape) => n + [...text.matchAll(shape)].filter((m) => m.index + m[0].length > from).length, 0)

export interface Searched { keys: number; files: number; /** Files and folders that could not be opened, so nothing is known of them. */ unread: number }

/** Everything under these folders. Links are not followed. */
export function keysUnder(folders: string[], skip: string[] = []): Searched {
  const all: Searched = { keys: 0, files: 0, unread: 0 }
  const piece = Buffer.alloc(PIECE)
  const file = (path: string) => {
    const open = openSync(path, 'r')
    try {
      let before = ''
      for (let size: number; (size = readSync(open, piece)) > 0;) {
        const text = before + piece.toString('latin1', 0, size)
        all.keys += keysIn(text, before.length)
        before = text.slice(-OVERLAP)
      }
      all.files++
    } finally {
      closeSync(open)
    }
  }
  const walk = (folder: string) => {
    for (const e of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, e.name)
      if (skip.includes(e.name) || !(e.isDirectory() || e.isFile())) continue
      try {
        if (e.isDirectory()) walk(path)
        else file(path)
      } catch {
        all.unread++
      }
    }
  }
  for (const f of folders) walk(f)
  return all
}
