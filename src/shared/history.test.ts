import { describe, expect, it } from 'vitest'
import { STORAGE_KEY_PREFIXES, isStorageKey } from './history'

describe('isStorageKey', () => {
  it('lists every prefix the screens save under', () => {
    expect([...STORAGE_KEY_PREFIXES]).toEqual([
      'pianoLearner.',
      'meta.',
      'score:',
      'tempo:',
      'hands:',
      'loop:',
      'layout:',
      'fingers:'
    ])
  })

  it('accepts a key of each prefix', () => {
    for (const prefix of STORAGE_KEY_PREFIXES) expect(isStorageKey(`${prefix}x`)).toBe(true)
  })

  it('refuses other prefixes, non-text, empty, over 200 characters and NUL characters', () => {
    expect(isStorageKey('other.x')).toBe(false)
    expect(isStorageKey(5)).toBe(false)
    expect(isStorageKey(undefined)).toBe(false)
    expect(isStorageKey('')).toBe(false)
    expect(isStorageKey('loop:' + 'k'.repeat(195))).toBe(true)
    expect(isStorageKey('loop:' + 'k'.repeat(195) + 'k')).toBe(false)
    expect(isStorageKey('loop:a\u0000b')).toBe(false)
  })
})
