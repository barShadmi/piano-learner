import { describe, expect, it } from 'vitest'
import { noteName } from './noteName'

describe('noteName', () => {
  it('names notes with sharps and the octave', () => {
    expect(noteName(60)).toBe('C4')
    expect(noteName(61)).toBe('C♯4')
    expect(noteName(21)).toBe('A0')
    expect(noteName(108)).toBe('C8')
  })

  it('writes every sharp with the sharp sign, never a hash', () => {
    for (let m = 21; m <= 108; m++) expect(noteName(m)).not.toContain('#')
    expect(noteName(66)).toBe('F♯4')
  })

  it('names black keys with flats when asked, and leaves white keys alone', () => {
    expect(noteName(61, true)).toBe('Db4')
    expect(noteName(70, true)).toBe('Bb4')
    expect(noteName(66, true)).toBe('Gb4')
    expect(noteName(60, true)).toBe('C4')
    expect(noteName(61, false)).toBe('C♯4')
  })
})
