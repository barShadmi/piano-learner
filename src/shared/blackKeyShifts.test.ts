import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { guessKeys } from '../renderer/src/screens/videoCalibration'

// The Python helper (helper/keys.py) has its own test against the same file.
describe('black key shifts shared with the Python helper', () => {
  it('place every black key the way src/shared/blackKeyShifts.json says', () => {
    const file = JSON.parse(readFileSync(join(__dirname, 'blackKeyShifts.json'), 'utf8')) as {
      shifts: Record<string, number>
    }
    // One octave C..B in a box 70 wide: a white key is 10 and the line after n white keys is 10 * n.
    const keys = guessKeys({ left: 0, right: 70, top: 0, bottom: 10 }, 60, 71)
    const lineAfter: Record<number, number> = { 1: 1, 3: 2, 6: 4, 8: 5, 10: 6 }
    for (const [pitchClass, shift] of Object.entries(file.shifts)) {
      const key = keys.find((k) => k.pitch === 60 + Number(pitchClass))!
      expect((key.left + key.right) / 2).toBeCloseTo(10 * lineAfter[Number(pitchClass)] + shift * 10, 6)
    }
    expect(Object.keys(file.shifts).sort()).toEqual(['1', '10', '3', '6', '8'])
  })
})
