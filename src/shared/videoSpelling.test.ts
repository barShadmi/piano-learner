import { describe, expect, it } from 'vitest'
import type { Note } from './song'
import { spellBlackKeys } from './videoSpelling'

let counter = 0
function line(pitches: number[], hand: 'left' | 'right' = 'right', first = 0): Note[] {
  return pitches.map((pitch, i) => ({
    id: `s${counter++}`,
    pitch,
    start: first + i,
    duration: 1,
    hand
  }))
}

describe('spellBlackKeys', () => {
  it('uses flats in a key with flats and sharps in a key with sharps, whatever the direction', () => {
    const up = line([69, 70, 71])
    expect(spellBlackKeys(up, -1)[up[1].id]).toBe('flat')
    const down = line([71, 70, 69])
    expect(spellBlackKeys(down, 2)[down[1].id]).toBe('sharp')
  })

  it('in a key with no sharps or flats, spells a rising black key as a sharp and a falling one as a flat', () => {
    const up = line([69, 70, 71])
    expect(spellBlackKeys(up, 0)[up[1].id]).toBe('sharp')
    const down = line([71, 70, 69])
    expect(spellBlackKeys(down, 0)[down[1].id]).toBe('flat')
  })

  it('also in a minor-ish line: G sharp going up to A, A flat coming down from A', () => {
    const up = line([67, 68, 69])
    expect(spellBlackKeys(up, 0)[up[1].id]).toBe('sharp')
    const down = line([69, 68, 67])
    expect(spellBlackKeys(down, 0)[down[1].id]).toBe('flat')
  })

  it('looks at the next note when there is no note before', () => {
    const rising = line([70, 72])
    expect(spellBlackKeys(rising, 0)[rising[0].id]).toBe('sharp')
    const falling = line([70, 69])
    expect(spellBlackKeys(falling, 0)[falling[0].id]).toBe('flat')
  })

  it('looks past a repeated key to the note that came before it', () => {
    const notes = line([71, 70, 70, 69])
    const got = spellBlackKeys(notes, 0)
    expect(got[notes[1].id]).toBe('flat')
    expect(got[notes[2].id]).toBe('flat')
  })

  it('follows the line of its own hand only', () => {
    const right = line([70, 72], 'right')
    const left = line([60, 50], 'left')
    const got = spellBlackKeys([...right, ...left], 0)
    expect(got[right[0].id]).toBe('sharp')
  })

  it('says nothing about white keys, and a lone black key with no line is a sharp', () => {
    const notes = line([60, 70])
    const lone = line([61])
    expect(spellBlackKeys(notes, 0)[notes[0].id]).toBeUndefined()
    expect(spellBlackKeys(lone, 0)[lone[0].id]).toBe('sharp')
  })
})
