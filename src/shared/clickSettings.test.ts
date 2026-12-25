import { describe, expect, it } from 'vitest'
import type { SettingStorage } from './localSetting'
import { isStorageKey } from './history'
import { DEFAULT_CLICK_SETTINGS, loadClickSettings, saveClickSettings } from './clickSettings'

function memory(start: Record<string, string> = {}): SettingStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(start))
  return {
    data,
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value)
    }
  }
}

const broken: SettingStorage = {
  getItem: () => {
    throw new Error('no storage')
  },
  setItem: () => {
    throw new Error('no storage')
  }
}

describe('loadClickSettings', () => {
  it('gives count-in on and metronome off when nothing is saved', () => {
    expect(loadClickSettings(memory())).toEqual({ countIn: true, metronome: false })
  })

  it('has the documented defaults', () => {
    expect(DEFAULT_CLICK_SETTINGS).toEqual({ countIn: true, metronome: false })
  })

  it('gives a fresh object, so changing it does not change the defaults', () => {
    const value = loadClickSettings(memory())
    value.countIn = false
    expect(loadClickSettings(memory())).toEqual({ countIn: true, metronome: false })
  })

  it('gives the saved values', () => {
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': '{"countIn":false,"metronome":true}' }))).toEqual({
      countIn: false,
      metronome: true
    })
  })

  it('gives the defaults for damaged JSON', () => {
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': '{not json' }))).toEqual({ countIn: true, metronome: false })
  })

  it('gives the defaults when the saved value is not an object', () => {
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': 'true' }))).toEqual({ countIn: true, metronome: false })
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': 'null' }))).toEqual({ countIn: true, metronome: false })
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': '[1,2]' }))).toEqual({ countIn: true, metronome: false })
  })

  it('checks each field on its own: a bad field gets its default, the good one is kept', () => {
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': '{"countIn":"yes","metronome":true}' }))).toEqual({
      countIn: true,
      metronome: true
    })
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': '{"countIn":false,"metronome":1}' }))).toEqual({
      countIn: false,
      metronome: false
    })
  })

  it('gives the default for a field that is missing', () => {
    expect(loadClickSettings(memory({ 'pianoLearner.clickSettings': '{"metronome":true}' }))).toEqual({
      countIn: true,
      metronome: true
    })
  })

  it('gives the defaults when the storage cannot be read', () => {
    expect(loadClickSettings(broken)).toEqual({ countIn: true, metronome: false })
  })
})

describe('saveClickSettings', () => {
  it('saves the two switches as JSON under the pianoLearner.clickSettings key', () => {
    const storage = memory()
    saveClickSettings(storage, { countIn: false, metronome: true })
    expect(storage.data.get('pianoLearner.clickSettings')).toBe('{"countIn":false,"metronome":true}')
  })

  it('loads back what was saved', () => {
    const storage = memory()
    saveClickSettings(storage, { countIn: false, metronome: true })
    expect(loadClickSettings(storage)).toEqual({ countIn: false, metronome: true })
  })

  it('does not throw when the storage cannot be written', () => {
    expect(() => saveClickSettings(broken, { countIn: true, metronome: false })).not.toThrow()
  })
})

describe('click settings key', () => {
  it('is a key the database accepts', () => {
    const saved = memory()
    saveClickSettings(saved, { countIn: true, metronome: true })
    expect([...saved.data.keys()].every((key) => isStorageKey(key))).toBe(true)
    expect(saved.data.size).toBe(1)
  })
})
