import { describe, expect, it } from 'vitest'
import {
  KEY_PRESETS,
  boxFromCalibration,
  checkHandPick,
  cLabels,
  formatTime,
  guessKeys,
  meanColour,
  moveEdge,
  mostCommonColour,
  nearestEdge,
  parseNoteName
} from './videoCalibration'

describe('parseNoteName', () => {
  it('reads plain, sharp and flat names', () => {
    expect(parseNoteName('A0')).toBe(21)
    expect(parseNoteName('c4')).toBe(60)
    expect(parseNoteName('C#4')).toBe(61)
    expect(parseNoteName('C♯4')).toBe(61)
    expect(parseNoteName(' Db3 ')).toBe(49)
    expect(parseNoteName('C8')).toBe(108)
  })
  it('gives nothing for text that is not a note', () => {
    expect(parseNoteName('')).toBeUndefined()
    expect(parseNoteName('H4')).toBeUndefined()
    expect(parseNoteName('C')).toBeUndefined()
    expect(parseNoteName('C4x')).toBeUndefined()
  })
})

describe('KEY_PRESETS', () => {
  it('lists the four keyboard sizes', () => {
    expect(KEY_PRESETS.map((p) => [p.keys, p.first, p.last])).toEqual([
      [88, 21, 108],
      [76, 28, 103],
      [61, 36, 96],
      [49, 36, 84]
    ])
  })
})

describe('guessKeys', () => {
  const box = { left: 0, right: 520, top: 0, bottom: 100 }
  it('gives equal white keys across the box and all keys of the range', () => {
    // C4 to C5 is 8 white keys and 5 black keys.
    const keys = guessKeys(box, 60, 72)
    expect(keys.filter((k) => !k.black)).toHaveLength(8)
    expect(keys.filter((k) => k.black)).toHaveLength(5)
    const whites = keys.filter((k) => !k.black)
    expect(whites[0].left).toBe(0)
    expect(whites[7].right).toBeCloseTo(520)
    expect(whites[0].right - whites[0].left).toBeCloseTo(65)
  })
  it('puts a black key across the boundary of its two white keys, 0.6 of a white key wide', () => {
    const keys = guessKeys(box, 60, 72)
    const csharp = keys.find((k) => k.pitch === 61)!
    expect(csharp.right - csharp.left).toBeCloseTo(39)
    const middle = (csharp.left + csharp.right) / 2
    expect(Math.abs(middle - 65)).toBeLessThan(10)
  })
  it('works when the range starts or ends on a black key', () => {
    const keys = guessKeys(box, 61, 70)
    expect(keys.find((k) => k.pitch === 61)).toBeDefined()
    expect(keys.filter((k) => !k.black)).toHaveLength(5)
  })
})

describe('cLabels', () => {
  it('names every C of the range with its octave, at the middle of its key', () => {
    const labels = cLabels({ left: 0, right: 520, top: 0, bottom: 100 }, 60, 72)
    expect(labels.map((l) => l.text)).toEqual(['C4', 'C5'])
    expect(labels[0].x).toBeCloseTo(32.5)
  })
  it('gives C1 to C7 for an 88 key keyboard', () => {
    const labels = cLabels({ left: 0, right: 1000, top: 0, bottom: 100 }, 21, 108)
    expect(labels.map((l) => l.text)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8'])
  })
})

describe('meanColour', () => {
  it('averages a 5 by 5 square around the point', () => {
    const width = 10
    const data = new Uint8ClampedArray(width * 10 * 4)
    for (let i = 0; i < data.length; i += 4) data.set([10, 20, 30, 255], i)
    // One bright pixel inside the square lifts the mean a little.
    data.set([35, 20, 30, 255], (5 * width + 5) * 4)
    expect(meanColour(data, width, 5, 5)).toEqual([11, 20, 30])
  })
  it('keeps the square inside the picture at an edge', () => {
    const width = 4
    const data = new Uint8ClampedArray(width * 4 * 4)
    for (let i = 0; i < data.length; i += 4) data.set([200, 100, 50, 255], i)
    expect(meanColour(data, width, 0, 0)).toEqual([200, 100, 50])
  })
})

describe('moveEdge', () => {
  const box = { left: 100, right: 900, top: 400, bottom: 600 }
  const size = { width: 1000, height: 700 }
  it('moves one edge and keeps the others', () => {
    expect(moveEdge(box, 'left', 10, size)).toEqual({ ...box, left: 110 })
    expect(moveEdge(box, 'bottom', -10, size)).toEqual({ ...box, bottom: 590 })
  })
  it('stays inside the picture and keeps the box at least 8 pixels big', () => {
    expect(moveEdge(box, 'left', -500, size).left).toBe(0)
    expect(moveEdge(box, 'right', 500, size).right).toBe(1000)
    expect(moveEdge(box, 'left', 5000, size).left).toBe(892)
    expect(moveEdge(box, 'top', 5000, size).top).toBe(592)
  })
})

describe('formatTime', () => {
  it('writes minutes and seconds', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(20)).toBe('0:20')
    expect(formatTime(100)).toBe('1:40')
    expect(formatTime(3725.4)).toBe('62:05')
  })
})

describe('nearestEdge', () => {
  const box = { left: 100, right: 900, top: 400, bottom: 600 }
  it('picks the edge closest to the click', () => {
    expect(nearestEdge(box, 110, 500)).toBe('left')
    expect(nearestEdge(box, 890, 500)).toBe('right')
    expect(nearestEdge(box, 500, 390)).toBe('top')
    expect(nearestEdge(box, 500, 610)).toBe('bottom')
  })
})

describe('boxFromCalibration', () => {
  it('turns video pixels into picture pixels', () => {
    expect(boxFromCalibration({ left: 20, right: 2000, top: 800, bottom: 1000 }, 0.5)).toEqual({
      left: 10,
      right: 1000,
      top: 400,
      bottom: 500
    })
  })
})

describe('mostCommonColour', () => {
  it('finds the colour that fills most of the picture', () => {
    const data = new Uint8ClampedArray(20 * 20 * 4)
    for (let i = 0; i < data.length; i += 4) data.set([20, 22, 30, 255], i)
    for (let i = 0; i < 40; i += 4) data.set([200, 30, 30, 255], i)
    const [r, g, b] = mostCommonColour(data)
    expect(Math.abs(r - 20)).toBeLessThan(10)
    expect(Math.abs(g - 22)).toBeLessThan(10)
    expect(Math.abs(b - 30)).toBeLessThan(10)
  })
})

describe('black key shifts', () => {
  it('match the Python helper: C# -0.08, D# 0.08, F# -0.10, A# 0.10, G# 0', () => {
    // One octave C..B in a box 70 wide: a white key is 10, the boundary after n white keys is 10 * n.
    const keys = guessKeys({ left: 0, right: 70, top: 0, bottom: 10 }, 60, 71)
    const middle = (pitch: number): number => {
      const key = keys.find((k) => k.pitch === pitch)!
      return (key.left + key.right) / 2
    }
    expect(middle(61)).toBeCloseTo(10 - 0.8, 6)
    expect(middle(63)).toBeCloseTo(20 + 0.8, 6)
    expect(middle(66)).toBeCloseTo(40 - 1, 6)
    expect(middle(68)).toBeCloseTo(50, 6)
    expect(middle(70)).toBeCloseTo(60 + 1, 6)
  })
})

describe('checkHandPick', () => {
  it('checks white and black before the background, so a white key on a white picture says white', () => {
    expect(checkHandPick([245, 245, 245], [240, 240, 240], undefined)).toBe('white')
    expect(checkHandPick([10, 10, 10], [12, 12, 12], undefined)).toBe('black')
  })
  const background: [number, number, number] = [20, 22, 30]
  it('accepts a bright colour that is not the background', () => {
    expect(checkHandPick([200, 30, 30], background, undefined)).toBeUndefined()
  })
  it('refuses the background, white, black and the other hand', () => {
    expect(checkHandPick([125, 62, 60], [120, 60, 60], undefined)).toBe('background')
    expect(checkHandPick([245, 245, 245], [120, 60, 60], undefined)).toBe('white')
    expect(checkHandPick([5, 5, 5], [120, 60, 60], undefined)).toBe('black')
    expect(checkHandPick([190, 40, 40], background, [200, 30, 30])).toBe('other')
  })
})
