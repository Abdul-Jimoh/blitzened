/** Which build is running. A deploy compares this with the file it sent, because a program that was never restarted answers its health check just as well. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

/** Read once, when the program starts: the file on disk may be replaced under it. */
export const BUILD = ((): string => {
  try {
    return createHash('sha256').update(readFileSync(process.argv[1]!)).digest('hex').slice(0, 12)
  } catch {
    return 'unknown'
  }
})()
