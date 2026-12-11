// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Finger, Hand } from '../../../shared/song/types'
import type { NoteTiming } from '../../../shared/timedNotes'
import Hands, { placeTips, type TipInput, type TipPlace } from './Hands'
import { FINGER_HEIGHT, FINGER_TOP, FINGER_WIDTH } from './fingerFan'
import { boardOf } from './range'
import { isBlack, keyCentre } from './layout'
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
  window.matchMedia = ((query: string) =>
    ({
      matches: on && query.includes('reduce'),
      addEventListener() {},
      removeEventListener() {},
      media: query
    }) as unknown as MediaQueryList) as typeof window.matchMedia
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance']
  })
  setReducedMotion(false)
  now = 0
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.documentElement.removeAttribute('style')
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

  it('lifts a pressed fingertip clear of the letter of its key once the tokens are loaded', async () => {
    document.documentElement.style.setProperty('--space-4', '16px')
    document.documentElement.style.setProperty('--text-sm', '13px')
    now = 1.2
    await show()
    await frame()
    const pressed = finger('right', 1)
    const tip = pressed.querySelector('rect')!
    expect(Number(tip.getAttribute('width')) / UNIT).toBeCloseTo(FINGER_WIDTH, 5)
    const lift = Number(/,\s*(-?[\d.]+)px\)/.exec(pressed.style.transform)![1])
    expect(lift).toBeLessThan(0)
    const ringBottom = parseFloat(pressed.style.top) + FINGER_HEIGHT * UNIT + lift + RING_WIDTH_PX / 2
    expect(ringBottom + GAP_PX).toBeLessThanOrEqual(letterTopPx(UNIT) + 1e-6)
  })

  it('keeps the fingertip elements in finger order in the DOM, whether or not one is pressed', async () => {
    now = 1.2
    await show()
    await frame()
    const tips = [...hand('right')!.querySelectorAll<SVGElement>('[data-finger]')]
    expect(tips.map((t) => t.getAttribute('data-finger'))).toEqual(['1', '2', '3', '4', '5'])
    expect(tips[0].getAttribute('data-pressed')).toBe('true')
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

  it("works with a keyboard range: places the thumb from the range's first white key", async () => {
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

// The pure placement: where each fingertip goes (sideways, and how far it is lifted) at a given key size.
// Every number below is a documented piece of the real drawing, and each one is checked against the stylesheets further down.
const SIZES = [8, 12, 15, 20, 23, 30, 59] // px per white key: from a narrow window to a wide one
const MIN_WINDOW_UNIT = 18.46 // px per white key at the smallest window the app is built for
const BOARD_UNITS = 5.5 // the board is 5.5 white keys tall
const BLACK_KEY_HEIGHT = 0.62 // a black key is 62% of the board
const KEY_BORDER_PX = 1 // a white key's border (Keyboard.module.css .white: 1px solid)
const BLACK_LIT_BORDER_PX = 2 // a lit black key's border (Keyboard.module.css .black[data-state]: 2px)
const RING_WIDTH_PX = 4 // the pressed tip's outline, centred on the tip's edge: 2 px of it lies outside the tip (Hands.module.css)
const GAP_PX = 4 // --space-1: the least clear space kept between a pressed ring and the letter above it
const LETTER = { letterBottomPx: 16, letterTextPx: 13 } // --space-4 above the key's bottom, and --text-sm tall (the letter's text)
const tipAt = (pitch: number, pressed = false): TipInput => ({
  centre: keyCentre(pitch),
  pressed,
  black: isBlack(pitch)
})

// Where a lit white key's letter starts, measured from the top of the board in px.
const letterTopPx = (unit: number): number => BOARD_UNITS * unit - KEY_BORDER_PX - LETTER.letterBottomPx - LETTER.letterTextPx
// The drawn outline of a fingertip, in px from the top of the board (the outline reaches RING_WIDTH_PX / 2 past the tip on each side).
const ringTopPx = (place: TipPlace, unit: number): number => FINGER_TOP * unit - place.lift - RING_WIDTH_PX / 2
const ringBottomPx = (place: TipPlace, unit: number): number => (FINGER_TOP + FINGER_HEIGHT) * unit - place.lift + RING_WIDTH_PX / 2

describe('placeTips', () => {
  const crowds: Array<[string, TipInput[]]> = [
    ['a black key beside a white one', [tipAt(61), tipAt(62), tipAt(60)]],
    [
      'two fingers on one key',
      [
        { centre: 5.5, pressed: false, black: false },
        { centre: 5.5, pressed: false, black: false }
      ]
    ],
    [
      'five fingers bunched together',
      [3, 2.9, 2.8, 2.7, 2.6].map((centre) => ({
        centre,
        pressed: false,
        black: false
      }))
    ],
    ['a thumb under (G4, F#4, E4)', [tipAt(67), tipAt(66), tipAt(64)]]
  ]

  it.each(crowds)('no two fingertips are closer than their diameter less a small overlap: %s', (_name, tips) => {
    for (const unit of SIZES) {
      const xs = placeTips(tips, unit, GAP_PX, LETTER)
        .map((p) => p.x * unit)
        .sort((a, b) => a - b)
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1], `unit ${unit}, tip ${i}`).toBeGreaterThanOrEqual(FINGER_WIDTH * unit - 1)
    }
  })

  it.each(SIZES)("a pressed white key's outline stays a space-1 gap above the key's letter (key %i px)", (unit) => {
    const [place] = placeTips([tipAt(60, true)], unit, GAP_PX, LETTER)
    expect(ringBottomPx(place, unit) + GAP_PX).toBeLessThanOrEqual(letterTopPx(unit) + 1e-6)
  })

  it.each(SIZES)('a pressed white key is lifted only as far as the gap needs (key %i px)', (unit) => {
    const [place] = placeTips([tipAt(60, true)], unit, GAP_PX, LETTER)
    expect(place.lift).toBeGreaterThanOrEqual(0)
    if (place.lift > 0) expect(ringBottomPx(place, unit) + GAP_PX).toBeCloseTo(letterTopPx(unit), 6)
  })

  it.each(SIZES)('a pressed black key keeps its letter clear too (key %i px)', (unit) => {
    const [place] = placeTips([tipAt(61, true)], unit, GAP_PX, LETTER)
    // The black key's letter sits above its bottom edge (62% of the board, less its lit border and the letter's own offset).
    const blackLetterBottom = BLACK_KEY_HEIGHT * BOARD_UNITS * unit - BLACK_LIT_BORDER_PX - LETTER.letterBottomPx
    expect(place.lift).toBe(0)
    expect(ringTopPx(place, unit) - (blackLetterBottom + GAP_PX)).toBeGreaterThanOrEqual(0)
  })

  it.each(SIZES)('an unpressed fingertip is not lifted (key %i px)', (unit) => {
    for (const place of placeTips([tipAt(60), tipAt(64), tipAt(67)], unit, GAP_PX, LETTER)) expect(place.lift).toBe(0)
  })

  it(`no pressed outline is drawn above the board at the smallest window (${MIN_WINDOW_UNIT} px per key)`, () => {
    const [place] = placeTips([tipAt(60, true)], MIN_WINDOW_UNIT, GAP_PX, LETTER)
    expect(ringTopPx(place, MIN_WINDOW_UNIT)).toBeGreaterThanOrEqual(0)
  })

  it('documents the limit: below about 7.9 px per key a pressed outline is cut off by the top of the board', () => {
    const [ok] = placeTips([tipAt(60, true)], 8, GAP_PX, LETTER)
    expect(ringTopPx(ok, 8)).toBeGreaterThanOrEqual(0)
    const [cut] = placeTips([tipAt(60, true)], 6, GAP_PX, LETTER)
    expect(ringTopPx(cut, 6)).toBeLessThan(0)
  })

  it('keeps every fingertip over its own key when they are already apart', () => {
    const [a, b] = placeTips([tipAt(60), tipAt(64)], 20, GAP_PX, LETTER)
    expect(a.x).toBeCloseTo(keyCentre(60), 6)
    expect(b.x).toBeCloseTo(keyCentre(64), 6)
  })
})

// The sizes above are only right while the stylesheets say the same thing.
describe('the stylesheets match the sizes placeTips assumes', () => {
  const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8')
  it('a white key has a 1 px border and its letter sits --space-4 above the bottom in --text-sm', () => {
    const keys = read('./Keyboard.module.css')
    expect(keys).toMatch(/\.white\s*\{[^}]*border:\s*1px solid/)
    expect(keys).toMatch(/\.letter\s*\{[^}]*bottom:\s*var\(--space-4\)/)
    expect(keys).toMatch(/\.letter\s*\{[^}]*font-size:\s*var\(--text-sm\)/)
  })
  it('a lit black key has a 2 px border', () => {
    expect(read('./Keyboard.module.css')).toMatch(/\.black\[data-state='right'\], \.black\[data-state='left'\]\s*\{\s*border-width:\s*2px/)
  })
  it('the pressed fingertip outline is 4 px wide', () => {
    expect(read('./Hands.module.css')).toMatch(/\.finger\[data-pressed='true'\] \.edge\s*\{\s*stroke-width:\s*4px/)
  })
})
