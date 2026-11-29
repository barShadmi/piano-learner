import { describe, expect, it } from 'vitest'
import type { SongSummary } from '../../../shared/songs'
import { groupSongs } from './groupSongs'

const FULL = '11111111-1111-4111-8111-111111111111'
const BASS = '22222222-2222-4222-8222-222222222222'
const MELODY = '33333333-3333-4333-8333-333333333333'
const SOLO = '44444444-4444-4444-8444-444444444444'

function summary(overrides: Partial<SongSummary> & Pick<SongSummary, 'id' | 'title'>): SongSummary {
  return {
    noteCount: 10,
    level: 'full',
    groupId: overrides.id,
    kind: 'midi',
    ...overrides
  }
}

describe('groupSongs', () => {
  it('makes one row for each song that has no family, sorted by title', () => {
    const rows = groupSongs([
      summary({ id: SOLO, title: 'Zebra tune' }),
      summary({ id: MELODY, title: 'Apple tune' })
    ])
    expect(rows.map((row) => row.title)).toEqual(['Apple tune', 'Zebra tune'])
    expect(rows[0].levels).toEqual([{ level: 'full', id: MELODY }])
  })

  it('puts the three versions of one family in one row, levels in order Melody, Melody and bass, Full', () => {
    const rows = groupSongs([
      summary({ id: FULL, title: 'Canon', level: 'full', groupId: FULL, noteCount: 40 }),
      summary({ id: MELODY, title: 'Canon melody', level: 'melody', groupId: FULL, noteCount: 12 }),
      summary({ id: BASS, title: 'Canon bass', level: 'melody-bass', groupId: FULL, noteCount: 24 })
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0].groupId).toBe(FULL)
    expect(rows[0].levels).toEqual([
      { level: 'melody', id: MELODY },
      { level: 'melody-bass', id: BASS },
      { level: 'full', id: FULL }
    ])
  })

  it('takes the title, composer, kind and note count from the full version', () => {
    const rows = groupSongs([
      summary({ id: MELODY, title: 'Simple', level: 'melody', groupId: FULL, noteCount: 5, kind: 'sheet' }),
      summary({
        id: FULL,
        title: 'Full title',
        composer: 'Pachelbel',
        level: 'full',
        groupId: FULL,
        noteCount: 40,
        kind: 'musicxml'
      })
    ])
    expect(rows[0]).toMatchObject({
      title: 'Full title',
      composer: 'Pachelbel',
      kind: 'musicxml',
      noteCount: 40
    })
  })

  it('takes the title from the first song of a family when the full version is missing', () => {
    const rows = groupSongs([
      summary({ id: MELODY, title: 'Only melody', level: 'melody', groupId: FULL, noteCount: 7, kind: 'sheet' }),
      summary({ id: BASS, title: 'Only bass', level: 'melody-bass', groupId: FULL, noteCount: 14 })
    ])
    expect(rows[0]).toMatchObject({ title: 'Only melody', kind: 'sheet', noteCount: 7 })
    expect(rows[0].composer).toBeUndefined()
    expect(rows[0].levels.map((entry) => entry.level)).toEqual(['melody', 'melody-bass'])
  })

  it('sorts the families by title, then keeps every song in its own row', () => {
    const rows = groupSongs([
      summary({ id: FULL, title: 'Canon', groupId: FULL, level: 'full' }),
      summary({ id: SOLO, title: 'Bach', groupId: SOLO, level: 'full' }),
      summary({ id: MELODY, title: 'Canon melody', groupId: FULL, level: 'melody' })
    ])
    expect(rows.map((row) => row.title)).toEqual(['Bach', 'Canon'])
  })

  it('returns no rows for an empty list', () => {
    expect(groupSongs([])).toEqual([])
  })
})

describe('groupSongs with a level it does not know', () => {
  it('treats an unknown level as full, so every row has at least one level', () => {
    const rows = groupSongs([
      { ...summary({ id: SOLO, title: 'Odd' }), level: 'bogus' as SongSummary['level'] }
    ])
    expect(rows[0].levels).toEqual([{ level: 'full', id: SOLO }])
  })
})
