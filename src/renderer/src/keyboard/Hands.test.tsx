// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Finger, Hand } from '../../../shared/song/types'
import type { NoteTiming } from '../../../shared/timedNotes'
import Hands from './Hands'
import { keyCentre } from './layout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let now: number
const clock = { nowSeconds: () => now }

let id = 0
const note = (hand: Hand, pitch: number, finger: Finger, startS: number, endS: number): NoteTiming => ({ id: `n${id++}`, hand, pitch, finger, startS, endS })

// There is no layout in jsdom, so a white key is the fallback 20 px wide.
const UNIT = 20
const NOTES = [note('right', 60, 1, 1, 2), note('right', 67, 3, 3, 4), note('left', 48, 5, 1, 2)]

function setReducedMotion(on: boolean): void {
  window.matchMedia = ((query: string) => ({ matches: on && query.includes('reduce'), addEventListener() {}, removeEventListener() {}, media: query }) as unknown as MediaQueryList) as typeof window.matchMedia
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  setReducedMotion(false)
  now = 0
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const show = async (notes = NOTES, active = true, fadedHand?: Hand): Promise<void> => {
  await act(async () => {
    root.render(<Hands notes={notes} clock={clock} active={active} fadedHand={fadedHand} />)
  })
}
// A frame passes.
const frame = async (): Promise<void> => {
  await act(async () => {
    vi.advanceTimersByTime(20)
  })
}
const hand = (name: 'right' | 'left'): HTMLElement | null => host.querySelector(`[data-hand="${name}"]`)
const finger = (name: 'right' | 'left', n: number): HTMLElement => hand(name)!.querySelector(`[data-finger="${n}"]`) as HTMLElement

describe('Hands', () => {
  it('is hidden from a screen reader', async () => {
    await show()
    expect(host.querySelector('[data-hands]')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('draws no hand before any note is near', async () => {
    await show()
    await frame()
    expect(hand('right')).toBeNull()
    expect(hand('left')).toBeNull()
  })

  it('puts each hand over its notes, the thumb of the right hand on C4', async () => {
    now = 1
    await show()
    await frame()
    expect(hand('right')!.getAttribute('data-anchor')).toBe('60')
    expect(finger('right', 1).style.transform).toContain(`translate(${keyCentre(60) * UNIT}px`)
    expect(finger('right', 5).getAttribute('data-pitch')).toBe('67')
    expect(finger('left', 5).getAttribute('data-pitch')).toBe('48')
  })

  it('prints the finger number on each fingertip', async () => {
    now = 1
    await show()
    await frame()
    expect([1, 2, 3, 4, 5].map((n) => finger('right', n).querySelector('text')!.textContent)).toEqual(['1', '2', '3', '4', '5'])
  })

  it('follows the clock: the hand moves when the next note comes near', async () => {
    now = 1
    await show()
    await frame()
    const before = finger('right', 3).style.transform
    now = 2.2
    await frame()
    expect(hand('right')!.getAttribute('data-anchor')).toBe('60')
    now = 3
    await frame()
    // Finger 3 is now on G4 (67): the hand has moved to the note that starts at 3 s.
    expect(finger('right', 3).getAttribute('data-pitch')).toBe('67')
    expect(finger('right', 3).style.transform).not.toBe(before)
  })

  it('marks the finger whose note is sounding, with a shape change as well as a flag', async () => {
    now = 1.2
    await show()
    await frame()
    expect(finger('right', 1).getAttribute('data-pressed')).toBe('true')
    expect(finger('right', 2).getAttribute('data-pressed')).toBe('false')
    // The pressed finger is drawn lower than a finger that is up.
    const y = (el: HTMLElement): number => Number(/,\s*([-\d.]+)px/.exec(el.style.transform)?.[1] ?? 0)
    expect(y(finger('right', 1))).toBeGreaterThan(y(finger('right', 2)))
  })

  it('dims a hand that rests and labels it R or L', async () => {
    now = 1.5
    await show()
    await frame()
    expect(hand('right')!.getAttribute('data-resting')).toBe('false')
    now = 2.2
    await frame()
    expect(hand('right')!.getAttribute('data-resting')).toBe('true')
    expect(hand('right')!.querySelector('[data-label]')!.textContent).toBe('R')
    expect(hand('left')!.querySelector('[data-label]')!.textContent).toBe('L')
    expect(finger('right', 1).getAttribute('data-pressed')).toBe('false')
  })

  it('draws the hand that is not practised faded, and the other at full strength', async () => {
    now = 1.5
    await show(NOTES, true, 'left')
    await frame()
    expect(hand('left')!.getAttribute('data-faded')).toBe('true')
    expect(hand('right')!.getAttribute('data-faded')).toBe('false')
  })

  it('fills the strip over the 88 keys: the viewBox is the keyboard board, 52 by 5.5 white keys', async () => {
    now = 1
    await show()
    await frame()
    const box = host.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number)
    expect(box[2] / box[3]).toBeCloseTo(52 / 5.5, 3)
  })

  it('keeps every fingertip and palm below the black keys, inside the board', async () => {
    now = 1
    await show()
    await frame()
    const unit = 20
    for (const f of host.querySelectorAll<SVGGElement>('[data-finger]')) {
      const tip = f.querySelector('rect')!
      const top = Number(tip.getAttribute('y')) / unit
      const bottom = top + Number(tip.getAttribute('height')) / unit
      expect(top).toBeGreaterThanOrEqual(5.5 * 0.62)
      expect(bottom + 0.3).toBeLessThanOrEqual(5.5)
    }
  })

  it('glides between positions normally', async () => {
    now = 1
    await show()
    await frame()
    expect(host.querySelector('[data-hands]')!.getAttribute('data-glide')).toBe('true')
  })

  it('jumps (no transition class) when the person asked for less motion', async () => {
    setReducedMotion(true)
    now = 1
    await show()
    await frame()
    expect(host.querySelector('[data-hands]')!.getAttribute('data-glide')).toBe('false')
  })

  it('draws no hand while it is not active, and starts fresh when it is active again', async () => {
    now = 1.5
    await show(NOTES, false)
    await frame()
    expect(host.querySelector('[data-hands]')).not.toBeNull()
    expect(hand('right')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    await show(NOTES, true)
    await frame()
    expect(hand('right')).not.toBeNull()
    // Inactive again, then active at a time with no note near: nothing is left over from before.
    await show(NOTES, false)
    now = 9
    await show(NOTES, true)
    await frame()
    expect(hand('right')).toBeNull()
  })

  it('stops its frame loop when it goes away', async () => {
    now = 1
    await show()
    await act(async () => root.unmount())
    expect(vi.getTimerCount()).toBe(0)
    root = createRoot(host)
  })
})
