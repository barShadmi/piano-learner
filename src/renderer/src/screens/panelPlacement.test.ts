import { describe, expect, it } from 'vitest'
import { PANEL_MAX_WIDTH, panelPlacement } from './panelPlacement'

const base = { viewportW: 1280, viewportH: 800, buttonLeft: 600, buttonRight: 700, buttonBottom: 60, anchorBottom: 90, keyboardTop: 640 }

describe('panelPlacement', () => {
  it('opens just under the anchor and ends above the keyboard', () => {
    const p = panelPlacement(base)
    expect(p.top).toBe(94)
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(640)
    expect(p.maxHeight).toBe(640 - 4 - 94)
  })

  it('keeps the left edge under its button when there is room', () => {
    const p = panelPlacement(base)
    expect(p.left).toBe(600)
    expect(p.right).toBeUndefined()
  })

  it('right-aligns to its button when the panel would run out of the window', () => {
    const p = panelPlacement({ ...base, buttonLeft: 1100, buttonRight: 1200 })
    expect(p.left).toBeUndefined()
    expect(p.right).toBe(80)
  })

  it('never lets the panel touch the window edge', () => {
    const p = panelPlacement({ ...base, buttonLeft: 1200, buttonRight: 1280 })
    expect(p.right).toBe(24)
  })

  it('is never wider than the window', () => {
    expect(panelPlacement(base).maxWidth).toBe(PANEL_MAX_WIDTH)
    expect(panelPlacement({ ...base, viewportW: 300 }).maxWidth).toBe(300 - 48)
  })

  it('slides up over the lanes on a short window, but stays under the button and above the keyboard', () => {
    const p = panelPlacement({ ...base, viewportH: 400, anchorBottom: 90, keyboardTop: 200 })
    expect(p.top).toBeGreaterThanOrEqual(64)
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(196)
    expect(p.maxHeight).toBeGreaterThan(0)
  })

  it('uses the window bottom when there is no keyboard', () => {
    const p = panelPlacement({ ...base, keyboardTop: undefined })
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(800)
  })

  it('docks to the right edge of the stage when asked, whatever the button position', () => {
    const p = panelPlacement({ ...base, stageRight: 1180 })
    expect(p.left).toBeUndefined()
    expect(p.right).toBe(100)
    expect(p.top).toBe(94)
  })

  it('never docks beyond the window edge', () => {
    expect(panelPlacement({ ...base, stageRight: 1300 }).right).toBe(0)
  })
})
