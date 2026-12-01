import { describe, expect, it, vi } from 'vitest'
import type { NoteTiming } from '../../../shared/timedNotes'

// A fake Pixi that records what a note is drawn with.
vi.mock('pixi.js', () => {
  class Node {
    children: unknown[] = []
    visible = true
    x = 0
    y = 0
    alpha = 1
    addChild(...c: unknown[]) {
      this.children.push(...c)
    }
    destroy() {}
  }
  class Container extends Node {}
  class Graphics extends Node {
    calls: string[] = []
    clear() {
      this.calls.length = 0
      return this
    }
    rect() {
      this.calls.push('rect')
      return this
    }
    roundRect() {
      this.calls.push('roundRect')
      return this
    }
    fill() {
      this.calls.push('fill')
      return this
    }
    stroke() {
      this.calls.push('stroke')
      return this
    }
    moveTo() {
      this.calls.push('moveTo')
      return this
    }
    lineTo() {
      this.calls.push('lineTo')
      return this
    }
  }
  class BitmapText extends Node {
    width = 8
    text = ''
    tint = 0
    style = { fontSize: 0 }
    anchor = { set() {} }
  }
  return { BitmapText, Container, Graphics }
})

import { drawNote, makeSlot } from './drawNote'
import type { Theme } from './pixiSetup'

const theme: Theme = {
  right: 0xff0000,
  left: 0x0000ff,
  rightText: 0xffffff,
  leftText: 0x000000,
  edge: 0xeeeeee,
  line: 0x999999,
  radius: 4,
  font: 'sans-serif',
  markMin: 8,
  labels: { md: 16, sm: 12, inset: 4, textWidth: (text, size) => text.length * size * 0.6 }
}
const note = (over: Partial<NoteTiming> = {}): NoteTiming => ({ id: 'n', pitch: 60, hand: 'right', finger: 2, startS: 0, endS: 1, ...over })
const calls = (s: ReturnType<typeof makeSlot>): string[] => (s.g as unknown as { calls: string[] }).calls

describe('drawNote', () => {
  it('draws a roomy right-hand note with its hand and finger in text, in the label colour', () => {
    const s = makeSlot()
    drawNote(s, note(), 40, 120, undefined, false, theme, 3)
    expect(s.label.visible).toBe(true)
    expect(s.label.text).toBe('R2')
    expect(s.label.tint).toBe(theme.rightText)
    expect(s.box.alpha).toBe(1)
    expect(calls(s)).toContain('roundRect')
  })

  it('remembers what it drew, so the frame loop redraws only when something changed', () => {
    const s = makeSlot()
    drawNote(s, note(), 40, 120, 'hit', false, theme, 7)
    expect([s.w, s.h, s.version, s.mark, s.faded]).toEqual([40, 120, 7, 'hit', false])
  })

  it('a note too narrow for text gets an edge stripe instead of a label', () => {
    const s = makeSlot()
    drawNote(s, note(), 5, 120, undefined, false, theme, 0)
    expect(s.label.visible).toBe(false)
    expect(calls(s)).toContain('rect')
  })

  it('a short note with a finger keeps its stripe and shows the finger digit above the box, in the hand colour', () => {
    const s = makeSlot()
    drawNote(s, note(), 40, 10, undefined, false, theme, 0, Infinity)
    expect(calls(s)).toContain('rect')
    expect(s.label.visible).toBe(true)
    expect(s.label.text).toBe('2')
    expect(s.label.tint).toBe(theme.right)
    expect(s.label.y).toBe(-theme.labels.inset)
  })

  it('a note whose lane is too narrow for hand and finger shows the digit alone inside the box with the hand stripe', () => {
    const s = makeSlot()
    drawNote(s, note(), 14, 120, undefined, false, theme, 0)
    expect(s.label.visible).toBe(true)
    expect(s.label.text).toBe('2')
    expect(calls(s)).toContain('rect')
    // The right-hand stripe is on the right edge, so the digit sits left of the lane's middle, inside the box.
    expect(s.label.x).toBeLessThan(7)
    expect(s.label.y).toBe(120 - theme.labels.inset)
  })

  it('a note with a label keeps its hit mark clear of the label, and a box too short for both omits the mark', () => {
    const tall = makeSlot()
    drawNote(tall, note(), 14, 120, 'hit', false, theme, 0)
    expect(calls(tall).filter((c) => c === 'lineTo')).toHaveLength(2)
    // 12 px digit + 4 inset = 16 px reserved; a 20 px box has no room for a mark above it.
    const short = makeSlot()
    drawNote(short, note(), 14, 20, 'hit', false, theme, 0)
    expect(calls(short).filter((c) => c === 'lineTo')).toHaveLength(0)
  })

  it('a short note with the next note right above it keeps the stripe and no digit', () => {
    const s = makeSlot()
    drawNote(s, note(), 40, 10, undefined, false, theme, 0, 5)
    expect(calls(s)).toContain('rect')
    expect(s.label.visible).toBe(false)
  })

  it('a faded note is a plain dashed block: no label, no stripe, no mark', () => {
    const s = makeSlot()
    drawNote(s, note(), 40, 120, 'hit', true, theme, 0)
    expect(s.label.visible).toBe(false)
    expect(s.label.text).toBe('')
    expect(calls(s)).toContain('moveTo')
    expect(calls(s)).not.toContain('rect')
    expect(s.box.alpha).toBe(1)
  })

  it('a hit note draws a check (two line segments) and a missed note a cross, and a missed note is muted', () => {
    const hit = makeSlot()
    drawNote(hit, note(), 40, 120, 'hit', false, theme, 0)
    expect(calls(hit).filter((c) => c === 'lineTo')).toHaveLength(2)
    const missed = makeSlot()
    drawNote(missed, note(), 40, 120, 'missed', false, theme, 0)
    expect(calls(missed).filter((c) => c === 'lineTo')).toHaveLength(2)
    expect(calls(missed).filter((c) => c === 'moveTo')).toHaveLength(2)
    expect(missed.box.alpha).toBeLessThan(1)
  })
})
