import type { Paper, Quote } from './types'

const MIN_QUOTE = 8

/** Evens out the differences that copying introduces (spacing, curly quotes, dashes) and nothing else. */
export function normalise(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

export function paperNamed(papers: Paper[], name: string): Paper | undefined {
  return papers.find((p) => p.name === name)
}

export function findQuote(papers: Paper[], quote: Quote): boolean {
  const wanted = normalise(quote.quote)
  const paper = paperNamed(papers, quote.paper)
  return wanted.length >= MIN_QUOTE && paper !== undefined && normalise(paper.text).includes(wanted)
}

/** The whole lines of the paper that a quote touches. */
export function linesOf(paper: Paper, quote: string): string[] {
  const wanted = normalise(quote)
  const lines = paper.text.split('\n').map(normalise).filter(Boolean)
  const joined = lines.join(' ')
  const start = joined.indexOf(wanted)
  if (start < 0) return []
  const end = start + wanted.length
  const touched: string[] = []
  let at = 0
  for (const line of lines) {
    if (at < end && at + line.length > start) touched.push(line)
    at += line.length + 1
  }
  return touched
}

/** Runs of lines with no blank line between them. Each bullet is a block of its own; numbered steps stay together. */
export function blocksOf(text: string): string[] {
  return text.split(/\n\s*\n|\n(?=\s*[-*\u2022] )/).map(normalise).filter(Boolean)
}

export const isBullet = (block: string): boolean => /^[-*\u2022] /.test(block)

/** The part of a paper under one heading, or one row of a table. A paper without headings is one section. */
export function sectionsOf(paper: Paper): string[] {
  if (/\.csv$/i.test(paper.name)) return paper.text.split('\n').filter((l) => l.trim())
  return paper.text.split(/\n(?=##+ )/)
}

export function sectionWith(paper: Paper, quote: string): string {
  const wanted = normalise(quote)
  return sectionsOf(paper).find((s) => normalise(s).includes(wanted)) ?? paper.text
}

export function sentencesOf(line: string): string[] {
  return line.split(/(?<=[.!?])\s+/).filter(Boolean)
}

export function phoneNumbers(text: string): string[] {
  return (normalise(text).match(/\+?\(?\d[\d ()-]{5,}\d/g) ?? []).filter((n) => {
    const digits = n.replace(/\D/g, '').length
    return digits >= 7 && digits <= 15 && !/^\d{4}-\d{2}-\d{2}/.test(n)
  })
}

export function hasWord(text: string, word: string): boolean {
  const escaped = normalise(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return escaped !== '' && new RegExp(`(?<![\\p{L}\\d])${escaped}(?:s|es)?(?![\\p{L}\\d])`, 'iu').test(normalise(text))
}
