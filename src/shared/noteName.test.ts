import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { noteName, PITCH_CLASS_NAMES, spokenNoteName } from './noteName'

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

describe('spokenNoteName', () => {
  it('spells a sharp out, so a screen reader does not read the sign wrongly', () => {
    expect(spokenNoteName(66)).toBe('F sharp 4')
    expect(spokenNoteName(61)).toBe('C sharp 4')
    expect(spokenNoteName(70)).toBe('A sharp 4')
  })

  it('leaves a white key as it is written, and never has a sharp sign', () => {
    expect(spokenNoteName(60)).toBe('C4')
    expect(spokenNoteName(50)).toBe('D3')
    for (let m = 21; m <= 108; m++) expect(spokenNoteName(m)).not.toMatch(/[♯#]/)
  })
})

describe('one table of note names', () => {
  it('has the twelve names, from C, with the sharp sign', () => {
    expect(PITCH_CLASS_NAMES).toEqual(['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'])
  })

  it('is the only place that lists them: the lessons, the keyboard layout and the sound text use noteName', () => {
    const files = ['./lessons.ts', '../renderer/src/keyboard/layout.ts', '../renderer/src/screens/soundText.ts']
    for (const file of files) {
      const text = readFileSync(new URL(file, import.meta.url), 'utf8')
      expect(text, file).not.toMatch(/'C♯',\s*'D'/)
    }
  })
})
