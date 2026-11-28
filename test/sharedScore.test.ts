import { describe, expect, it } from 'vitest'
import { readSharedScore, sharedScoreSearch } from '../src/sharedScore'

describe('shared daily scores', () => {
  it('reads back the score a link carries', () => {
    const score = { day: '2026-11-28', points: 640 }
    expect(readSharedScore(sharedScoreSearch(score))).toEqual(score)
  })

  it('ignores a score no team can have', () => {
    expect(readSharedScore('?score=5&jour=2026-11-28')).toBeNull()
    expect(readSharedScore('?score=1200&jour=2026-11-28')).toBeNull()
    expect(readSharedScore('?score=640&jour=hier')).toBeNull()
    expect(readSharedScore('?score=6.5&jour=2026-11-28')).toBeNull()
    expect(readSharedScore('')).toBeNull()
  })
})
