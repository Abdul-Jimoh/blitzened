/**
 * Tidies the phone number in an answer, so that the drill can read it in the paper: dots, commas and slashes between the digits, and digits written as words.
 * Only answers go through here. How the drill reads a number in any other paper is `phoneNumbers` in src/core/text.ts, and it stays as it is.
 */
const DIGITS: Record<string, string> = { zero: '0', oh: '0', o: '0', nought: '0', naught: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' }
const WORD = `(?:(?:double|triple)\\s+)?(?:${Object.keys(DIGITS).join('|')})(?![\\p{L}\\d])`
const PIECE = `(?:\\d+(?![\\p{L}\\d])|${WORD})`
const BETWEEN = '(?:[\\s().,/\\u2010-\\u2015\\u2212-]|(?:dash|hyphen|dot|slash)(?!\\p{L})){1,8}'
const RUN = new RegExp(`(?<![\\p{L}\\d])(?:plus\\s+)?${PIECE}(?:${BETWEEN}${PIECE})*`, 'giu')
const PARTS = new RegExp(`(${PIECE})`, 'giu')
/** "Forty seven" isn't read. Next to one of these the rest would be a wrong number, so nothing is changed. */
const BIGGER = '(?:ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)'
const BIGGER_BEFORE = new RegExp(`\\b${BIGGER}[\\s,-]*$`, 'i')
const BIGGER_AFTER = new RegExp(`^[\\s,-]*${BIGGER}\\b`, 'i')

const LEAST = 7
const MOST = 15
const BREAK = /[.,/]|dot|slash/i
const isWord = (piece: string) => /\p{L}/u.test(piece)
const whole = (n: number) => n >= LEAST && n <= MOST

function digitsOf(piece: string): string {
  if (!isWord(piece)) return piece
  const [last, times] = piece.toLowerCase().split(/\s+/).reverse() as [string, string?]
  return DIGITS[last]!.repeat(times === 'triple' ? 3 : times ? 2 : 1)
}

/** Pieces with what stands between them. `between` comes before the piece. */
interface Part { between: string; piece: string }
const count = (parts: Part[]) => parts.reduce((n, p) => n + digitsOf(p.piece).length, 0)

function cut(parts: Part[], here: (part: Part, before: Part) => boolean): Part[][] {
  const groups: Part[][] = []
  parts.forEach((p, i) => { if (i === 0 || here(p, parts[i - 1]!)) groups.push([p]); else groups.at(-1)!.push(p) })
  return groups
}

const raw = (parts: Part[]) => parts.map((p, i) => (i ? p.between : '') + p.piece).join('')
/** 12.01.2027 and 9.30 are no part of a phone number. */
function isDateOrTime(text: string): boolean {
  const [, a, b, c] = text.match(/^(\d{1,4})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?$/) ?? []
  if (!a || !b) return false
  if (!c) return a.length <= 2 && Number(a) < 24 && b.length === 2 && Number(b) < 60
  return a.length === 4 ? Number(b) <= 12 && Number(c) <= 31 : a.length <= 2 && Math.min(Number(a), Number(b)) <= 12 && Math.max(Number(a), Number(b)) <= 31
}

function written(parts: Part[]): string {
  return parts.map((p, i) => {
    if (i === 0) return digitsOf(p.piece)
    const words = isWord(p.piece) && isWord(parts[i - 1]!.piece)
    const between = /dash|hyphen/i.test(p.between) ? '-' : BREAK.test(p.between) ? p.between.replace(/[.,/]|dot|slash/gi, ' ').replace(/\s+/g, ' ') : words ? '' : p.between
    return between + digitsOf(p.piece)
  }).join('')
}

/** Every stretch that is a number by itself. Two numbers, or a number and the hours after it, are never run together. */
function numbersIn(parts: Part[], abroad = false): Part[][] {
  // 555.0147/555.0199: a slash or a comma with a whole number on each side.
  for (const apart of ['/', ',']) {
    const sides = cut(parts, (p) => p.between.includes(apart))
    if (sides.length > 1 && sides.every((side) => count(side) >= LEAST)) return sides.flatMap((side, i) => numbersIn(side, abroad && i === 0))
  }
  // First only what stands close together, as in 020.7946.0958.
  const close = cut(parts, (p) => BREAK.test(p.between) && /\s/.test(p.between) || /dot|slash/i.test(p.between)).flatMap((group) => {
    const pieces = cut(group, (p) => BREAK.test(p.between))
    const alone = pieces.filter((p) => count(p) >= LEAST)
    // 030/1234567 is an area code and its number, but 555-0147/8 is two numbers.
    const areaFirst = pieces.length === 2 && alone[0] === pieces[1] && (abroad || /^0/.test(digitsOf(group[0]!.piece)))
    const joined = pieces.length === 1 || (count(group) <= MOST && (alone.length === 0 || (alone.length === 1 && (areaFirst || !group.some((p, i) => i > 0 && p.between.includes('/'))) && pieces.every((p) => count(p) >= 3))))
    return joined && !isDateOrTime(raw(group)) ? [group] : pieces
  }).flatMap((group) => {
    // Then figures beside words: "oh 555 0147" or "555 0147 one evening".
    const forms = cut(group, (p, before) => isWord(p.piece) !== isWord(before.piece))
    return forms.some((f) => count(f) >= LEAST) ? forms : [group]
  })
  const loose = close.some((g) => count(g) >= LEAST) || cut(parts, (p) => /\s/.test(p.between)).some((g) => isDateOrTime(raw(g)))
  return !loose && whole(count(parts)) ? [parts] : close
}

export function tidyPhone(text: string): string {
  return text.replace(RUN, (run: string, at: number) => {
    const plus = run.match(/^plus\s+/i)?.[0] ?? ''
    const found = run.slice(plus.length).split(PARTS)
    const parts: Part[] = []
    for (let i = 1; i < found.length; i += 2) parts.push({ between: found[i - 1]!, piece: found[i]! })
    if (/[£$€]\s?$/.test(text.slice(0, at))) return run
    if (parts.some((p) => isWord(p.piece)) && (BIGGER_BEFORE.test(text.slice(0, at)) || BIGGER_AFTER.test(text.slice(at + run.length)))) return run
    // "Oh, five five five": that one is no zero.
    const sigh = /^oh?$/i.test(parts[0]!.piece) && parts[1]?.between.includes(',') ? parts.splice(0, 1) : []
    const lead = sigh.length > 0 ? plus + raw(sigh) + parts[0]!.between : plus
    return numbersIn(parts, plus !== '' || text[at - 1] === '+').map((group, i) => {
      const before = i === 0 ? (lead === plus && plus && whole(count(group)) ? '+' : lead) : group[0]!.between
      return before + (whole(count(group)) ? written(group) : raw(group))
    }).join('')
  })
}

/** Whether somebody began to give a number, in figures or in words. One word alone, as in "ask one of them", is none. */
export const triedOne = (text: string): boolean => /\d/.test(text) || (text.match(RUN) ?? []).some((run) => run.split(PARTS).length > 3)
