import type { Paper } from '../core/types'
import type { SavedDrill } from '../story/story'

/** A run of somebody's single page, kept to show when a new one can't be made. */
export interface SavedPage extends SavedDrill {
  /** What the page is, for the list to choose from. */
  about: string
  paper: Paper
  handedOver?: string
  reset?: string
}

export interface TestRow { id: string; fact: string; paper: string; line: string; day: number; foundIn: number; runs: number }
export interface HouseRow { house: string; home: string; right: number; said: number[]; rightDrills: number; drills: number }
export interface Scoreboard {
  official: { runs: number; planted: number; found: number; falseAlarms: { run: string; job: string }[]; rows: TestRow[] }
  /** Homes that no rule was written for, with what each drill said and found when it was run. */
  checks: { name: string; bar: string; right: number; drills: number; note: string; /** The marking was corrected after this check's results were known. */ remarked: boolean; found: number; planted: number; falseAlarms: number; /** The same drills as they were marked at first: a gap counted only if the drill quoted our own line. */ sameLine: { found: number; falseAlarms: number }; /** And as they are marked since 30 December: a gap counts only on its own day. */ stricter: { found: number; falseAlarms: number }; /** The same saved answers under the drill's rules and the marking of today. */ today: { right: number; found: number; falseAlarms: number }; houses: HouseRow[] }[]
}

export interface PublicData {
  /** Newest first. The first is the one the page tells. */
  nights: SavedDrill[]
  papers: Paper[]
  answered: { saved: SavedDrill; papers: Paper[] }
  pages: SavedPage[]
  scoreboard: Scoreboard
}
