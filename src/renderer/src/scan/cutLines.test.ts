import { describe, expect, it } from 'vitest'
import {
  EDGE_STEP,
  MIN_LINE_HEIGHT,
  addBox,
  boxesFit,
  cropGray,
  moveEdge,
  removeBox,
  sameCut
} from './cutLines'
import { MAX_LINES_PER_PAGE } from '../../../shared/scans'
import type { Gray, Rect } from './cleanup'

// The new boxes after a move, or null when nothing moved.
const moved = (...args: Parameters<typeof moveEdge>): Rect[] | null => moveEdge(...args).boxes

const box = (y: number, height: number, width = 100): Rect => ({ x: 0, y, width, height })

describe('cropGray', () => {
  it('cuts out the rectangle, row by row', () => {
    const gray: Gray = { width: 4, height: 3, data: Uint8ClampedArray.from([0, 1, 2, 3, 10, 11, 12, 13, 20, 21, 22, 23]) }
    const out = cropGray(gray, { x: 1, y: 1, width: 2, height: 2 })
    expect([out.width, out.height]).toEqual([2, 2])
    expect(Array.from(out.data)).toEqual([11, 12, 21, 22])
  })

  it('keeps the cut inside the picture', () => {
    const gray: Gray = { width: 2, height: 2, data: Uint8ClampedArray.from([1, 2, 3, 4]) }
    const out = cropGray(gray, { x: 1, y: 1, width: 5, height: 5 })
    expect([out.width, out.height]).toEqual([1, 1])
    expect(Array.from(out.data)).toEqual([4])
  })
})

describe('moveEdge', () => {
  const boxes = [box(100, 200), box(400, 200)]

  it('moves the bottom edge of the first box down by one step', () => {
    const out = moved(boxes, 0, 'bottom', 1, 1000)
    expect(out?.[0]).toEqual(box(100, 200 + EDGE_STEP))
    expect(out?.[1]).toEqual(boxes[1])
  })

  it('moves the top edge up and down', () => {
    expect(moved(boxes, 0, 'top', -1, 1000)?.[0]).toEqual(box(100 - EDGE_STEP, 200 + EDGE_STEP))
    expect(moved(boxes, 0, 'top', 1, 1000)?.[0]).toEqual(box(100 + EDGE_STEP, 200 - EDGE_STEP))
  })

  it('stops at the picture edge, moving as far as it can', () => {
    expect(moved([box(3, 50)], 0, 'top', -1, 1000)?.[0]).toEqual(box(0, 53))
    expect(moved([box(940, 56)], 0, 'bottom', 1, 1000)?.[0]).toEqual(box(940, 60))
  })

  it('stops at the neighbour so boxes never overlap', () => {
    const close = [box(0, 296), box(300, 100)]
    expect(moved(close, 0, 'bottom', 1, 1000)?.[0]).toEqual(box(0, 300))
    expect(moved(close, 1, 'top', -1, 1000)?.[1]).toEqual(box(296, 104))
  })

  it('keeps a box at least MIN_LINE_HEIGHT tall', () => {
    const thin = [box(100, MIN_LINE_HEIGHT + 2)]
    expect(moved(thin, 0, 'bottom', -1, 1000)?.[0].height).toBe(MIN_LINE_HEIGHT)
    expect(moved(thin, 0, 'top', 1, 1000)?.[0].height).toBe(MIN_LINE_HEIGHT)
  })

  it('gives null when there is no room to move', () => {
    expect(moved([box(0, 50)], 0, 'top', -1, 1000)).toBeNull()
    expect(moved([box(0, MIN_LINE_HEIGHT)], 0, 'bottom', -1, 1000)).toBeNull()
  })

  it('moves a shared edge for both boxes together', () => {
    const touching = [box(0, 300), box(300, 300)]
    const down = moveEdge(touching, 0, 'bottom', 1, 1000)
    expect(down.boxes).toEqual([box(0, 300 + EDGE_STEP), box(300 + EDGE_STEP, 300 - EDGE_STEP)])
    expect(down.shared).toBe(true)
    const up = moveEdge(touching, 1, 'top', -1, 1000)
    expect(up.boxes).toEqual([box(0, 300 - EDGE_STEP), box(300 - EDGE_STEP, 300 + EDGE_STEP)])
    expect(up.shared).toBe(true)
  })

  it('does not call an edge shared when there is a gap', () => {
    expect(moveEdge([box(0, 100), box(120, 100)], 0, 'bottom', 1, 1000).shared).toBe(false)
  })

  it('refuses a shared move that would make a line too small, and says which line', () => {
    const touching = [box(0, 300), box(300, MIN_LINE_HEIGHT + 2)]
    const down = moveEdge(touching, 0, 'bottom', 1, 1000)
    expect(down.boxes?.[1].height).toBe(MIN_LINE_HEIGHT)
    const stuck = moveEdge([box(0, 300), box(300, MIN_LINE_HEIGHT)], 0, 'bottom', 1, 1000)
    expect(stuck.boxes).toBeNull()
    expect(stuck.tooSmall).toBe(1)
    expect(moveEdge([box(0, MIN_LINE_HEIGHT), box(MIN_LINE_HEIGHT, 300)], 1, 'top', -1, 1000).tooSmall).toBe(0)
  })
})

describe('removeBox', () => {
  it('takes one box out and keeps the order', () => {
    expect(removeBox([box(0, 10), box(20, 10), box(40, 10)], 1)).toEqual([box(0, 10), box(40, 10)])
  })
})

describe('addBox', () => {
  it('puts a full-width box in the biggest empty stretch, in order', () => {
    const out = addBox([box(0, 100, 500), box(700, 100, 500)], 600, 1000)
    expect(out).not.toBeNull()
    expect(out).toHaveLength(3)
    const added = out![1]
    expect(added.x).toBe(0)
    expect(added.width).toBe(600)
    expect(added.y).toBeGreaterThanOrEqual(100)
    expect(added.y + added.height).toBeLessThanOrEqual(700)
  })

  it('uses the stretch below the last box when that is the biggest', () => {
    const out = addBox([box(0, 100)], 600, 1000)
    expect(out![1].y).toBeGreaterThanOrEqual(100)
    expect(out![1].y + out![1].height).toBeLessThanOrEqual(1000)
  })

  it('adds a box to an empty page', () => {
    const out = addBox([], 600, 1000)
    expect(out).toHaveLength(1)
    expect(out![0].width).toBe(600)
  })

  it('never overlaps and refuses past the maximum or when there is no room', () => {
    const full = Array.from({ length: MAX_LINES_PER_PAGE }, (_, i) => box(i * 80, 40))
    expect(addBox(full, 600, 1000)).toBeNull()
    expect(addBox([box(0, 1000)], 600, 1000)).toBeNull()
  })
})

describe('boxesFit', () => {
  it('is true for boxes inside the picture, in order, without overlap', () => {
    expect(boxesFit([box(0, 10), box(10, 10)], 100, 100)).toBe(true)
  })

  it('is false for a box outside the picture or overlapping', () => {
    expect(boxesFit([box(95, 10)], 100, 100)).toBe(false)
    expect(boxesFit([{ x: 50, y: 0, width: 60, height: 10 }], 100, 100)).toBe(false)
    expect(boxesFit([box(0, 20), box(10, 20)], 100, 100)).toBe(false)
  })
})

describe('sameCut', () => {
  const gray: Gray = { width: 4, height: 2, data: Uint8ClampedArray.from([0, 50, 100, 150, 200, 250, 10, 20]) }

  it('is true when the saved picture is this cut (give or take a grain)', () => {
    const saved = cropGray(gray, { x: 1, y: 0, width: 2, height: 2 })
    expect(sameCut(gray, { x: 1, y: 0, width: 2, height: 2 }, saved)).toBe(true)
    const grainy = { ...saved, data: saved.data.map((v) => v + 1) as unknown as Uint8ClampedArray }
    expect(sameCut(gray, { x: 1, y: 0, width: 2, height: 2 }, grainy)).toBe(true)
  })

  it('is false when the size or the pixels differ', () => {
    const saved = cropGray(gray, { x: 1, y: 0, width: 2, height: 2 })
    expect(sameCut(gray, { x: 0, y: 0, width: 2, height: 2 }, saved)).toBe(false)
    expect(sameCut(gray, { x: 1, y: 0, width: 3, height: 2 }, saved)).toBe(false)
  })

  it('is false when the box lies outside the picture', () => {
    const saved: Gray = { width: 2, height: 2, data: new Uint8ClampedArray(4) }
    expect(sameCut(gray, { x: 3, y: 1, width: 2, height: 2 }, saved)).toBe(false)
  })
})
