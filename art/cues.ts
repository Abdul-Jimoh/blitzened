/** Cuts what is said into captions short enough to read at a glance, each with the second it begins. */
export interface Timing { characters: string[]; character_start_times_seconds: number[] }

const MOST = 72

export function cuesOf({ characters, character_start_times_seconds: at }: Timing): [number, string][] {
  const text = characters.join('')
  const cues: [number, string][] = []
  const add = (from: number, to: number) => {
    const words = text.slice(from, to)
    const lead = words.length - words.trimStart().length
    if (words.trim()) cues.push([Math.round((at[from + lead] ?? 0) * 100) / 100, words.trim()])
  }
  let from = 0
  // Whole sentences first, and a long one is cut at a comma.
  for (const { index, 0: end } of text.matchAll(/[.?!]+(?=\s|$)/g)) {
    const to = index + end.length
    while (to - from > MOST) {
      const comma = text.slice(from, from + MOST).lastIndexOf(', ')
      const cut = from + (comma > 15 ? comma + 1 : Math.max(20, text.slice(from, from + MOST).lastIndexOf(' ')))
      add(from, cut)
      from = cut
    }
    add(from, to)
    from = to
  }
  add(from, text.length)
  // Two short ones are shown together, so that nothing flashes by.
  return cues.reduce<[number, string][]>((out, cue) => {
    const last = out.at(-1)
    if (last && last[1].length + cue[1].length < 48) last[1] += ` ${cue[1]}`
    else out.push([...cue])
    return out
  }, [])
}
