import { isDay } from './daily'
import { MIN_COST, TEAM_BUDGET } from './simulation/cost'

/** A daily challenge won, carried by the shared link: which day, and what the winning team cost. */
export interface SharedScore {
  day: string
  points: number
}

/** Reads `?score=640&jour=2026-11-28`. A link edited by hand into a score no team can have gives nothing. */
export function readSharedScore(search: string): SharedScore | null {
  const query = new URLSearchParams(search)
  const points = Number(query.get('score') || Number.NaN)
  const day = query.get('jour') ?? ''
  if (!Number.isSafeInteger(points) || points < MIN_COST || points > TEAM_BUDGET || !isDay(day)) return null
  return { day, points }
}

export const sharedScoreSearch = ({ day, points }: SharedScore) =>
  `?${new URLSearchParams({ score: String(points), jour: day })}`
