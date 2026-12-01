// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { drawSlot, markHidden, markVisible, type Slot, type SlotEnv } from './sheetSlots'

const env = { onsets: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], barStarts: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] } as unknown as SlotEnv

const slotWith = (render: () => void): Slot =>
  ({
    host: document.createElement('div'),
    osmd: { setOptions: () => undefined, render, zoom: 1, GraphicSheet: undefined },
    base: 0
  }) as unknown as Slot

describe('drawSlot', () => {
  it('sets drawn and base once the render has succeeded', () => {
    const slot = slotWith(() => undefined)
    drawSlot(env, slot, { from: 4, to: 9 })
    expect(slot.drawn).toEqual({ from: 4, to: 9 })
    expect(slot.base).toBe(4)
  })

  it('leaves drawn and base as they were when the render throws', () => {
    const slot = slotWith(() => {
      throw new Error('render failed')
    })
    slot.drawn = { from: 0, to: 3 }
    expect(() => drawSlot(env, slot, { from: 4, to: 9 })).toThrow('render failed')
    expect(slot.drawn).toEqual({ from: 0, to: 3 })
    expect(slot.base).toBe(0)
  })
})

describe('markHidden and markVisible', () => {
  it('hide a host from the reading order and from focus, and undo it', () => {
    const el = document.createElement('div')
    markHidden(el)
    expect(el.getAttribute('aria-hidden')).toBe('true')
    expect(el.hasAttribute('inert')).toBe(true)
    markVisible(el)
    expect(el.hasAttribute('aria-hidden') || el.hasAttribute('inert') || el.hasAttribute('data-spare')).toBe(false)
  })
})
