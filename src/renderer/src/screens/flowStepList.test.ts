import { describe, expect, it } from 'vitest'
import { FLOWS, scanStepNumber } from './flowStepList'
import { LEVEL_LABEL } from '../library/levelLabel'

describe('the step lists (one place for the chips and the Library cards)', () => {
  it('has the five scan steps and the four video steps', () => {
    expect(FLOWS.scan.map((s) => s.id)).toEqual(['pages', 'clean', 'lines', 'read', 'review'])
    expect(FLOWS.video.map((s) => s.id)).toEqual(['video', 'mark', 'read', 'review'])
  })
  it('numbers the furthest step a saved scan reached with the same numbers as the chips', () => {
    expect(scanStepNumber('pages')).toBe(1)
    expect(scanStepNumber('lines')).toBe(3)
    expect(scanStepNumber('read')).toBe(4)
    expect(scanStepNumber('check')).toBe(5)
  })
})

describe('LEVEL_LABEL', () => {
  it('names the three levels once', () => {
    expect(LEVEL_LABEL).toEqual({ melody: 'Melody', 'melody-bass': 'Melody and bass', full: 'Full' })
  })
})
