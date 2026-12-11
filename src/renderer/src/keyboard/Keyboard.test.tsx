// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Keyboard from './Keyboard'
import { keyboardLayout } from './layout'
import type { HandZones } from './zones'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Lit = ReadonlyMap<number, 'pressed' | 'right' | 'left' | 'look'>

let root: Root
let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function show(
  lit: Lit = new Map(),
  feedback?: ReadonlyMap<number, 'hit' | 'wrong'>,
  feedbackSeq?: ReadonlyMap<number, number>,
  fingers?: ReadonlyMap<number, 1 | 2 | 3 | 4 | 5>,
  zones?: HandZones,
  range?: readonly [number, number]
) {
  await act(async () => {
    root.render(<Keyboard lit={lit} feedback={feedback} feedbackSeq={feedbackSeq} fingers={fingers} zones={zones} range={range} />)
  })
}

const zone = (hand: 'right' | 'left') => host.querySelector<HTMLElement>(`[data-zone="${hand}"]`)
const layoutOf = (note: number) => keyboardLayout().find((k) => k.note === note)!
const pct = (v: number) => `${(v / 52) * 100}%`

const mark = (note: number) => host.querySelector<HTMLElement>(`[data-mark-note="${note}"]`)
const key = (note: number) => host.querySelector<HTMLElement>(`[data-note="${note}"]`)

describe('Keyboard', () => {
  describe('visible range', () => {
    it('draws only the keys in the range, snapped out to white keys', async () => {
      // 61 is C#4 (black), 66 is F#4 (black): the range grows to C4 .. G4.
      await show(new Map(), undefined, undefined, undefined, undefined, [61, 66])
      const notes = [...host.querySelectorAll('[data-note]')].map((k) => Number(k.getAttribute('data-note')))
      expect(Math.min(...notes)).toBe(60)
      expect(Math.max(...notes)).toBe(67)
      expect(host.querySelectorAll('[data-black="false"]').length).toBe(5)
    })

    it('spreads the visible white keys over the board: each is 1 / visible white keys wide', async () => {
      await show(new Map(), undefined, undefined, undefined, undefined, [60, 71])
      expect(key(60)!.style.left).toBe('0%')
      expect(parseFloat(key(60)!.style.width)).toBeCloseTo(100 / 7, 3)
      expect(parseFloat(key(62)!.style.left)).toBeCloseTo(100 / 7, 3)
      const board = host.querySelector<HTMLElement>('[role="img"]')!.parentElement!
      expect(board.style.getPropertyValue('--white-keys')).toBe('7')
    })

    it('labels the C keys in the range and still lights keys inside it', async () => {
      await show(new Map([[64, 'right' as const]]), undefined, undefined, undefined, undefined, [48, 71])
      const labels = [...host.querySelectorAll('span')].map((s) => s.textContent ?? '')
      expect(labels.some((t) => t.startsWith('C3'))).toBe(true)
      expect(labels.some((t) => t.startsWith('C4'))).toBe(true)
      expect(labels.some((t) => t.startsWith('C2'))).toBe(false)
      expect(key(64)!.getAttribute('data-state')).toBe('right')
    })

    it('draws all 88 keys with no range', async () => {
      await show()
      expect(host.querySelectorAll('[data-note]').length).toBe(88)
    })
  })

  it('renders 88 keys, 52 white and 36 black', async () => {
    await show()
    const keys = host.querySelectorAll('[data-note]')
    expect(keys.length).toBe(88)
    expect(host.querySelectorAll('[data-black="true"]').length).toBe(36)
    expect(host.querySelectorAll('[data-black="false"]').length).toBe(52)
  })

  it('is a labelled picture of a piano keyboard', async () => {
    await show()
    const board = host.querySelector('[role="img"]')
    expect(board?.getAttribute('aria-label')).toBe('Piano keyboard')
  })

  it('marks a pressed note and draws its dot', async () => {
    await show(new Map([[60, 'pressed']]))
    expect(key(60)?.getAttribute('data-state')).toBe('pressed')
    expect(key(60)?.querySelector('[data-dot]')).not.toBeNull()
    expect(key(64)?.getAttribute('data-state')).toBe('idle')
    expect(key(64)?.querySelector('[data-dot]')).toBeNull()
  })

  it('shows an R on a right-hand white key and an L on a left-hand white key', async () => {
    await show(
      new Map<number, 'pressed' | 'right' | 'left'>([
        [72, 'right'],
        [48, 'left']
      ])
    )
    expect(key(72)?.getAttribute('data-state')).toBe('right')
    expect(key(72)?.textContent).toContain('R')
    expect(key(48)?.getAttribute('data-state')).toBe('left')
    expect(key(48)?.textContent).toContain('L')
  })

  it('shows an R or L on a lit black key too, so the hand is not colour only', async () => {
    // 61 is C♯4 and 70 is A♯4: both black keys.
    await show(
      new Map<number, 'pressed' | 'right' | 'left'>([
        [61, 'right'],
        [70, 'left']
      ])
    )
    expect(key(61)?.getAttribute('data-black')).toBe('true')
    expect(key(61)?.getAttribute('data-state')).toBe('right')
    expect(key(61)?.textContent).toContain('R')
    expect(key(70)?.getAttribute('data-black')).toBe('true')
    expect(key(70)?.getAttribute('data-state')).toBe('left')
    expect(key(70)?.textContent).toContain('L')
  })

  it('draws a hand bar on every lit key, white and black', async () => {
    await show(
      new Map<number, 'pressed' | 'right' | 'left'>([
        [72, 'right'],
        [61, 'left']
      ])
    )
    expect(key(72)?.querySelector('[data-bar]')).not.toBeNull()
    expect(key(61)?.querySelector('[data-bar]')).not.toBeNull()
  })

  it('shows a look-only key with a neutral outline: no hand letter, no hand bar, no hand colour state', async () => {
    await show(new Map<number, 'pressed' | 'right' | 'left' | 'look'>([[60, 'look']]))
    expect(key(60)?.getAttribute('data-state')).toBe('look')
    expect(key(60)?.textContent).toBe('C')
    expect(key(60)?.querySelector('[data-bar]')).toBeNull()
    expect(key(60)?.querySelector('[data-look-dot]')).not.toBeNull()
  })

  it('shows a dot on every look-only key and the note name on white keys (black keys are too narrow), so the key shows in both themes', async () => {
    await show(new Map<number, 'pressed' | 'right' | 'left' | 'look'>([[61, 'look'], [62, 'look']]))
    expect(key(61)?.textContent).toBe('')
    expect(key(61)?.querySelector('[data-look-dot]')).not.toBeNull()
    expect(key(62)?.textContent).toBe('D')
    expect(key(62)?.querySelector('[data-look-dot]')).not.toBeNull()
  })

  it('shows no name and no dot on a key that is not a look-only key', async () => {
    await show(new Map<number, 'pressed' | 'right' | 'left' | 'look'>([[64, 'right']]))
    expect(key(65)?.querySelector('[data-look-dot]')).toBeNull()
    expect(key(65)?.textContent).toBe('')
  })

  it('draws no hand bar on an unlit key or on a pressed key', async () => {
    await show(new Map([[60, 'pressed']]))
    expect(key(60)?.querySelector('[data-bar]')).toBeNull()
    expect(key(64)?.querySelector('[data-bar]')).toBeNull()
  })

  it('shows a check on a key that was hit and a cross on a wrong key, as text and not colour alone', async () => {
    await show(
      new Map(),
      new Map<number, 'hit' | 'wrong'>([
        [60, 'hit'],
        [61, 'wrong']
      ])
    )
    expect(key(60)?.getAttribute('data-feedback')).toBe('hit')
    expect(mark(60)?.textContent).toBe('✓')
    expect(mark(60)?.getAttribute('data-mark')).toBe('hit')
    expect(key(61)?.getAttribute('data-black')).toBe('true')
    expect(mark(61)?.textContent).toBe('✗')
    expect(mark(61)?.getAttribute('data-mark')).toBe('wrong')
    expect(mark(62)).toBeNull()
    // The badges sit in their own layer above every key, so a black key can never cover them.
    expect(key(60)?.querySelector('[data-mark]')).toBeNull()
    expect(host.querySelector('[data-feedback-layer] [data-mark-note="61"]')).not.toBeNull()
  })

  it('draws a new badge element for a new press of the same key, so its fade starts again', async () => {
    const wrong = new Map<number, 'hit' | 'wrong'>([[61, 'wrong']])
    await show(new Map(), wrong, new Map([[61, 1]]))
    const first = mark(61)
    await show(new Map(), wrong, new Map([[61, 1]]))
    expect(mark(61)).toBe(first)
    await show(new Map(), wrong, new Map([[61, 2]]))
    expect(mark(61)).not.toBe(first)
    expect(mark(61)).not.toBeNull()
  })

  it('shows no feedback marks when there is none', async () => {
    await show()
    expect(host.querySelector('[data-mark]')).toBeNull()
  })

  it('labels every C and marks middle C', async () => {
    await show()
    const text = host.textContent ?? ''
    for (let octave = 1; octave <= 8; octave++) {
      expect(text).toContain(`C${octave}`)
    }
    expect(text).toContain('Middle C')
  })

  describe('alignment', () => {
    it('adds the start class to the keyboard when align is start', async () => {
      await act(async () => {
        root.render(<Keyboard lit={new Map()} align="start" />)
      })
      const outer = host.firstElementChild as HTMLElement
      expect(outer.className).toContain('alignStart')
    })

    it('has no start class by default, so the keyboard stays centred', async () => {
      await show()
      const outer = host.firstElementChild as HTMLElement
      expect(outer.className).not.toContain('alignStart')
    })
  })

  describe('hidden zone sentence', () => {
    it('is read as the description of the keyboard, from the zones', async () => {
      await show(new Map(), undefined, undefined, undefined, { right: { low: 60, high: 67 }, left: { low: 36, high: 42 } })
      const board = host.querySelector('[role="img"]')!
      const id = board.getAttribute('aria-describedby')
      expect(id).toBeTruthy()
      expect(document.getElementById(id!)?.textContent).toBe('Right hand plays from C4 to G4. Left hand plays from C2 to F sharp 2.')
    })

    it('is visually hidden, not removed, so a screen reader still has it', async () => {
      await show(new Map(), undefined, undefined, undefined, { right: { low: 60, high: 67 } })
      const sentence = document.getElementById(host.querySelector('[role="img"]')!.getAttribute('aria-describedby')!)!
      expect(sentence.textContent).toBe('Right hand plays from C4 to G4.')
      expect(sentence.className).toContain('visuallyHidden')
    })

    it('is left out when there are no zones', async () => {
      await show()
      expect(host.querySelector('[role="img"]')!.hasAttribute('aria-describedby')).toBe(false)
    })
  })

  describe('finger numbers', () => {
    it('shows the hand letter and the finger on a lit key', async () => {
      await show(
        new Map<number, 'pressed' | 'right' | 'left'>([
          [72, 'right'],
          [48, 'left']
        ]),
        undefined,
        undefined,
        new Map([
          [72, 2],
          [48, 5]
        ])
      )
      expect(key(72)?.querySelector('span:not([data-bar])')?.textContent).toBe('R2')
      expect(key(48)?.textContent).toBe('L5')
    })

    it('shows only the letter when the note has no finger', async () => {
      await show(new Map<number, 'pressed' | 'right' | 'left'>([[72, 'right']]), undefined, undefined, new Map())
      expect(key(72)?.textContent).toBe('R')
    })
  })

  describe('hand zones', () => {
    it('draws no zone when there are none', async () => {
      await show()
      expect(host.querySelector('[data-zone]')).toBeNull()
    })

    it('draws a labelled band from the left edge of the lowest key to the right edge of the highest', async () => {
      await show(new Map(), undefined, undefined, undefined, { right: { low: 60, high: 67 } })
      const band = zone('right')!
      expect(band.getAttribute('aria-hidden')).toBe('true')
      expect(band.textContent).toBe('R')
      const low = layoutOf(60)
      const high = layoutOf(67)
      expect(parseFloat(band.style.left)).toBeCloseTo(parseFloat(pct(low.x)), 3)
      expect(parseFloat(band.style.width)).toBeCloseTo(parseFloat(pct(high.x + high.width - low.x)), 3)
      expect(zone('left')).toBeNull()
    })

    it('draws the left band labelled L, inside the keyboard board, and keeps the keyboard name', async () => {
      await show(new Map(), undefined, undefined, undefined, { left: { low: 40, high: 52 } })
      expect(zone('left')?.textContent).toBe('L')
      expect(host.querySelector('[role="img"][aria-label="Piano keyboard"] [data-zone="left"]')).not.toBeNull()
    })

    it('stacks overlapping bands in two rows so neither hides the other', async () => {
      await show(new Map(), undefined, undefined, undefined, {
        right: { low: 48, high: 72 },
        left: { low: 40, high: 60 }
      })
      expect(zone('right')?.getAttribute('data-row')).toBe('0')
      expect(zone('left')?.getAttribute('data-row')).toBe('1')
    })

    it('puts a lone left band in the first row', async () => {
      await show(new Map(), undefined, undefined, undefined, { left: { low: 40, high: 52 } })
      expect(zone('left')?.getAttribute('data-row')).toBe('0')
    })
  })
})

describe('Keyboard overlay', () => {
  it('draws what it is given inside the board, over the keys, and keeps all 88 keys', async () => {
    await act(async () => {
      root.render(<Keyboard lit={new Map()} overlay={<span data-over />} />)
    })
    const board = host.querySelector('[role="img"]')!
    expect(board.querySelector('[data-over]')).not.toBeNull()
    expect(host.querySelectorAll('[data-note]')).toHaveLength(88)
  })
})

describe('key state is instant', () => {
  it('data-state changes in the same render, with no timer involved', async () => {
    const note = (): HTMLElement => host.querySelector<HTMLElement>('[data-note="60"]')!
    await show(new Map())
    expect(note().dataset.state).toBe('idle')
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame')
    await show(new Map([[60, 'pressed' as const]]))
    expect(note().dataset.state).toBe('pressed')
    await show(new Map([[60, 'right' as const]]))
    expect(note().dataset.state).toBe('right')
    await show(new Map())
    expect(note().dataset.state).toBe('idle')
    const keyTimers = timers.mock.calls.filter((c) => typeof c[1] === 'number' && c[1] > 0 && c[1] < 400)
    expect(keyTimers).toEqual([])
    expect(frames).not.toHaveBeenCalled()
    timers.mockRestore()
    frames.mockRestore()
  })
})
