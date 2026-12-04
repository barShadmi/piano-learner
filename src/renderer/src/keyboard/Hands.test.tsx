// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Finger, Hand } from '../../../shared/song/types'
import type { NoteTiming } from '../../../shared/timedNotes'
import Hands from './Hands'
import { FINGER_WIDTH, LETTER_TOP } from './fingerFan'
import { boardOf } from './range'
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

  it('marks the finger whose note is sounding, with a flag the style turns into a thicker outline', async () => {
    now = 1.2
    await show()
    await frame()
    expect(finger('right', 1).getAttribute('data-pressed')).toBe('true')
    expect(finger('right', 2).getAttribute('data-pressed')).toBe('false')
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

  it('moves each hand part with a transform on its own svg element, not on a group inside a shared svg', async () => {
    now = 1
    await show()
    await frame()
    const parts = host.querySelectorAll<SVGElement>('[data-hands] [data-part]')
    expect(parts.length).toBeGreaterThanOrEqual(6)
    for (const part of parts) {
      expect(part.tagName.toLowerCase()).toBe('svg')
      expect(part.style.transform).toMatch(/^translate\(/)
    }
    expect(host.querySelector('[data-hands] g[style*="transform"]')).toBeNull()
  })

  it('never lets two fingertips overlap, even on a black key beside a white one', async () => {
    // The thumb on C#4: its neighbours are D4, F4, ... and C#4's centre is only 0.6 white keys from D4's.
    now = 1
    await show([note('right', 61, 1, 1, 2), note('right', 62, 2, 1, 2), note('left', 60, 1, 1, 2), note('left', 60, 2, 1, 2)])
    await frame()
    for (const name of ['right', 'left'] as const) {
      const spans = [...hand(name)!.querySelectorAll<SVGElement>('[data-finger]')].map((f) => {
        const left = Number(/translate\(([-\d.]+)px/.exec(f.style.transform)![1]) + parseFloat(f.style.left)
        return [left, left + Number(f.querySelector('rect')!.getAttribute('width'))] as const
      })
      spans.sort((a, b) => a[0] - b[0])
      for (let i = 1; i < spans.length; i++) expect(spans[i][0], `${name} ${i}`).toBeGreaterThanOrEqual(spans[i - 1][1] - 1e-6)
    }
  })

  it('leaves at least the space-1 gap (4 px) between neighbouring fingertips', async () => {
    now = 1
    await show([note('right', 61, 1, 1, 2), note('right', 62, 2, 1, 2), note('right', 64, 3, 1, 2)])
    await frame()
    const spans = [...hand('right')!.querySelectorAll<SVGElement>('[data-finger]')].map((f) => {
      const left = Number(/translate\(([-\d.]+)px/.exec(f.style.transform)![1]) + parseFloat(f.style.left)
      return [left, left + Number(f.querySelector('rect')!.getAttribute('width'))] as const
    })
    spans.sort((a, b) => a[0] - b[0])
    for (let i = 1; i < spans.length; i++) expect(spans[i][0] - spans[i - 1][1], `gap ${i}`).toBeGreaterThanOrEqual(4 - 1e-6)
  })

  it('keeps the pressed fingertip above the letter of the lit key', async () => {
    now = 1.2
    await show()
    await frame()
    const pressed = finger('right', 1)
    const tip = pressed.querySelector('rect')!
    const bottom = (parseFloat(pressed.style.top) + Number(tip.getAttribute('height'))) / UNIT
    const drop = Number(/,\s*([-\d.]+)px/.exec(pressed.style.transform)?.[1] ?? 0) / UNIT
    expect(bottom + drop).toBeLessThanOrEqual(LETTER_TOP)
    expect(Number(tip.getAttribute('width')) / UNIT).toBeCloseTo(FINGER_WIDTH, 5)
  })

  it('draws every tip and palm inside the board, below the black keys', async () => {
    now = 1
    await show()
    await frame()
    for (const f of host.querySelectorAll<SVGElement>('[data-finger]')) {
      const top = parseFloat(f.style.top) / UNIT
      expect(top).toBeGreaterThanOrEqual(5.5 * 0.62)
      expect(top + Number(f.querySelector('rect')!.getAttribute('height')) / UNIT).toBeLessThanOrEqual(5.5)
    }
  })

  it('works with a keyboard range: places the thumb from the range\'s first white key', async () => {
    now = 1
    const shown = boardOf([60, 71])
    await act(async () => {
      root.render(<Hands notes={[note('right', 60, 1, 1, 2)]} clock={clock} range={[60, 71]} />)
    })
    await frame()
    expect(shown.x0).toBe(23)
    expect(finger('right', 1).style.transform).toContain(`translate(${(keyCentre(60) - shown.x0) * UNIT}px`)
  })

  it('does no work for a second that did not change', async () => {
    const song = [note('right', 60, 1, 1, 2), note('left', 48, 5, 1, 2)]
    let reads = 0
    const watched = new Proxy(song, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++
        return Reflect.get(target, key, receiver)
      }
    })
    now = 1.5
    await show(watched)
    await frame()
    const calls = reads
    await frame()
    await frame()
    expect(reads).toBe(calls)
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
