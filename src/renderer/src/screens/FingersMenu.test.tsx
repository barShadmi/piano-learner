// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Finger, Measure, Note } from '../../../shared/song'
import FingersMenu from './FingersMenu'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const TS: Measure['timeSignature'] = { beats: 4, beatUnit: 4 }
const measures: Measure[] = [
  { index: 0, start: 0, timeSignature: TS },
  { index: 1, start: 4, timeSignature: TS },
  { index: 2, start: 8, timeSignature: TS }
]
const note = (id: string, pitch: number, start: number, hand: 'left' | 'right', finger: Finger, source: Note['fingerSource'] = 'auto'): Note => ({
  id,
  pitch,
  start,
  duration: 1,
  hand,
  finger,
  fingerSource: source
})
// Bar 1: right D4 (1, printed) and left D3 (5). Bar 2: right E4 then F4 starting together with G4 (same hand, both finger 2).
const notes: Note[] = [
  note('r1', 62, 0, 'right', 1, 'printed'),
  note('l1', 50, 0, 'left', 5),
  note('r2', 64, 4, 'right', 2),
  note('r3', 65, 5, 'right', 3),
  note('r4', 67, 5, 'right', 3)
]

let root: Root
let host: HTMLElement
let outside: HTMLButtonElement
let changes: Array<[string, Finger]>
let resets: string[][]

const render = async (list: Note[] = notes): Promise<void> => {
  await act(async () => {
    root.render(
      <FingersMenu
        notes={list}
        measures={measures}
        onChange={(id, finger) => changes.push([id, finger])}
        onResetBar={(ids) => resets.push(ids)}
      />
    )
  })
}

beforeEach(async () => {
  changes = []
  resets = []
  host = document.createElement('div')
  outside = document.createElement('button')
  document.body.append(host, outside)
  root = createRoot(host)
  await render()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  outside.remove()
})

const trigger = (): HTMLButtonElement => host.querySelector('button')!
const panel = (): HTMLElement | null => host.querySelector('#play-fingers-panel')
const open = async (): Promise<void> => {
  await act(async () => trigger().click())
}
const button = (name: string): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').split(', bar ')[0] === name)!
const select = (name: string): HTMLSelectElement =>
  [...host.querySelectorAll('select')].find((s) => s.getAttribute('aria-label') === name)!
const press = async (name: string): Promise<void> => {
  await act(async () => button(name).click())
}

describe('FingersMenu', () => {
  it('has a Fingers button that starts closed and has no aria-controls', () => {
    expect(trigger().textContent?.startsWith('Fingers')).toBe(true)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(trigger().hasAttribute('aria-controls')).toBe(false)
    expect(panel()).toBeNull()
  })

  it('docks to the right edge of the stage, so it does not cover the lanes where the notes fall', async () => {
    const stage = document.createElement('div')
    stage.setAttribute('data-stage', '')
    stage.getBoundingClientRect = () => ({ top: 100, bottom: 700, left: 100, right: window.innerWidth - 40, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    document.body.append(stage)
    try {
      await open()
      expect(panel()!.style.right).toBe('40px')
      expect(panel()!.style.left).toBe('auto')
    } finally {
      stage.remove()
    }
  })

  it('says a sharp note as a word in the select name, and keeps the sign in the visible text', async () => {
    await render([note('s1', 66, 0, 'right', 2)])
    await open()
    expect(select('Right hand, bar 1, note 1, F sharp 4, finger')).toBeDefined()
    expect(host.querySelector('select')!.getAttribute('aria-label')).not.toContain('♯')
    expect(host.textContent).toContain('Note 1: F♯4')
  })

  it('opens at Bar 1 and lists that bar in time order with the finger of each note selected', async () => {
    await open()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(trigger().getAttribute('aria-controls')).toBe('play-fingers-panel')
    expect(host.textContent).toContain('Bar 1')
    const names = [...host.querySelectorAll('select')].map((s) => s.getAttribute('aria-label'))
    // Same start: right hand first.
    expect(names).toEqual(['Right hand, bar 1, note 1, D4, finger', 'Left hand, bar 1, note 1, D3, finger'])
    expect(select('Right hand, bar 1, note 1, D4, finger').value).toBe('1')
    expect(select('Left hand, bar 1, note 1, D3, finger').value).toBe('5')
    expect(host.textContent).toContain('Note 1: D4')
    expect(host.textContent).toContain('Note 1: D3')
  })

  it('lists the right hand under its heading first and the left hand under its own, numbering the notes of each hand from 1', async () => {
    await open()
    expect([...host.querySelectorAll('[data-heading]')].map((h) => h.textContent)).toEqual(['Right hand', 'Left hand'])
    expect([...host.querySelectorAll('li[data-row] [data-place]')].map((r) => r.textContent)).toEqual(['Note 1: D4', 'Note 1: D3'])
  })

  it('offers 1 to 5 and says "(from the music)" only for a finger read from the sheet', async () => {
    await open()
    const printed = [...select('Right hand, bar 1, note 1, D4, finger').options].map((o) => o.textContent)
    expect(printed).toEqual(['1 thumb (from the music)', '2 index', '3 middle', '4 ring', '5 little'])
    const auto = [...select('Left hand, bar 1, note 1, D3, finger').options].map((o) => o.textContent)
    expect(auto).toEqual(['1 thumb', '2 index', '3 middle', '4 ring', '5 little'])
  })

  it('shows a hint line that says what the numbers mean', async () => {
    await open()
    expect(host.textContent).toContain('Pick a finger for any note. The falling notes and the keyboard show your choice.')
  })

  it('shows a visible, disabled "No finger" choice when a note has no finger', async () => {
    const bare: Note[] = [{ id: 'n1', pitch: 60, start: 0, duration: 1, hand: 'right' }]
    await render(bare)
    await open()
    const s = select('Right hand, bar 1, note 1, C4, finger')
    expect(s.value).toBe('')
    const first = s.options[0]
    expect(first.textContent).toBe('No finger')
    expect(first.disabled).toBe(true)
    expect(first.hidden).toBe(false)
  })

  it('stays open when focus moves from a control to the panel itself, which a click on its text does', async () => {
    await open()
    // The panel itself can take focus, so a click on its hint or labels moves focus into the panel, not out of it.
    expect(panel()!.getAttribute('tabindex')).toBe('-1')
    const hint = host.querySelector('p')!
    await act(async () => {
      hint.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      select('Right hand, bar 1, note 1, D4, finger').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: panel() }))
    })
    expect(panel()).not.toBeNull()
  })

  it('moves between bars with previous and next, and the first bar cannot go back', async () => {
    await open()
    await press('Previous bar')
    expect(host.textContent).toContain('Bar 1')
    await press('Next bar')
    expect(host.textContent).toContain('Bar 2')
    expect(select('Right hand, bar 2, note 1, E4, finger').value).toBe('2')
    expect(host.querySelector('select[aria-label="Right hand, bar 1, note 1, D4, finger"]')).toBeNull()
    await press('Next bar')
    await press('Next bar')
    expect(host.textContent).toContain('Bar 3')
  })

  it('calls onChange with the note id and the new finger', async () => {
    await open()
    const s = select('Left hand, bar 1, note 1, D3, finger')
    await act(async () => {
      s.value = '2'
      s.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(changes).toEqual([['l1', 2]])
  })

  it('"Use suggested fingers for this bar" resets the notes of the shown bar only', async () => {
    await open()
    await press('Next bar')
    await press('Use suggested fingers for this bar')
    expect(resets).toEqual([['r2', 'r3', 'r4']])
  })

  it('shows "Same finger on two keys at once" for two notes of one hand that start together and share a finger', async () => {
    await open()
    expect(host.textContent).not.toContain('Same finger on two keys at once')
    await press('Next bar')
    expect(host.textContent).toContain('Same finger on two keys at once')
    expect(host.textContent?.match(/Same finger on two keys at once/g)).toHaveLength(2)
  })

  it('does not flag two different fingers, or the same finger in two hands', async () => {
    const calm = [
      note('a', 60, 0, 'right', 1),
      note('b', 64, 0, 'right', 3),
      note('c', 48, 0, 'left', 1)
    ]
    await render(calm)
    await open()
    expect(host.textContent).not.toContain('Same finger on two keys at once')
  })

  it('puts each hand under its own heading and labels each row "Note 2: A3", and the select keeps the full name', async () => {
    const twice = [note('x1', 57, 0, 'left', 3), note('x2', 57, 2, 'left', 2)]
    await render(twice)
    await open()
    const names = [...host.querySelectorAll('select')].map((s) => s.getAttribute('aria-label'))
    expect(names).toEqual(['Left hand, bar 1, note 1, A3, finger', 'Left hand, bar 1, note 2, A3, finger'])
    expect([...host.querySelectorAll('[data-heading]')].map((h) => h.textContent)).toEqual(['Left hand'])
    const rows = [...host.querySelectorAll('li[data-row]')]
    expect(rows.map((r) => r.querySelector('[data-place]')?.textContent)).toEqual(['Note 1: A3', 'Note 2: A3'])
  })

  it('closes on Escape from inside the panel and puts focus back on the button', async () => {
    await open()
    const s = host.querySelector('select')!
    await act(async () => {
      s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('can take focus itself, so a click on its text (no control) does not close it', async () => {
    await open()
    expect(panel()!.getAttribute('tabindex')).toBe('-1')
  })

  it('closes when focus moves out, and stays open when it moves between its own controls', async () => {
    await open()
    const selects = [...host.querySelectorAll('select')]
    await act(async () => {
      selects[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: selects[1] }))
    })
    expect(panel()).not.toBeNull()
    await act(async () => {
      selects[1].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }))
    })
    expect(panel()).toBeNull()
  })

  it('closes on a click outside', async () => {
    await open()
    await act(async () => {
      outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(panel()).toBeNull()
  })

  it('shows the hand hint inside the open panel only when one is given', async () => {
    const open = async (): Promise<void> => {
      await act(async () => {
        host.querySelector('button')!.click()
      })
    }
    await open()
    expect(host.textContent).not.toContain('let go of each note')
    await act(async () => {
      root.render(<FingersMenu notes={notes} measures={measures} onChange={() => undefined} onResetBar={() => undefined} handHints={['Left hand: let go of each note.', 'Right hand: cross over.']} />)
    })
    expect(host.textContent).toContain('Left hand: let go of each note.')
    const lines = [...host.querySelectorAll('p')].map((p) => p.textContent)
    expect(lines).toEqual(expect.arrayContaining(['Left hand: let go of each note.', 'Right hand: cross over.']))
  })

  it('adds a line under the intro that points to the tips at the bottom, only when there are hand hints', async () => {
    const pointer = 'Tips on how your hand moves are at the bottom.'
    await open()
    expect(host.textContent).not.toContain(pointer)
    await act(async () => {
      root.render(<FingersMenu notes={notes} measures={measures} onChange={() => undefined} onResetBar={() => undefined} handHints={['Left hand: let go of each note.']} />)
    })
    const intro = host.querySelector('p')!
    expect(intro.textContent).toMatch(/^Pick a finger/)
    const line = intro.nextElementSibling
    expect(line?.tagName).toBe('P')
    expect(line?.textContent).toBe(pointer)
    expect(line?.className).toBe(intro.className)
  })

  it('puts the hand hints below the note rows, so the stepper and the rows come first', async () => {
    await act(async () => {
      root.render(<FingersMenu notes={notes} measures={measures} onChange={() => undefined} onResetBar={() => undefined} handHints={['Left hand: let go of each note.']} />)
    })
    await act(async () => {
      host.querySelector('button')!.click()
    })
    const follows = (a: Element, b: Element): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    const hint = [...host.querySelectorAll('p')].find((p) => p.textContent === 'Left hand: let go of each note.')!
    expect(follows(host.querySelector('button[aria-label^="Next bar"]')!, hint)).toBe(true)
    expect(follows(host.querySelector('[data-row]')!, hint)).toBe(true)
    expect(host.querySelector('p')!.textContent).toMatch(/^Pick a finger/)
  })

  it('keys on the bar stepper: left and down go back, right and up go forward, Home and End jump, and the ends are respected', async () => {
    await open()
    const key = async (k: string): Promise<boolean> => {
      let allowed = true
      await act(async () => {
        const target = host.querySelector<HTMLButtonElement>('button[aria-label^="Next bar"]')!
        allowed = target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
      })
      return allowed
    }
    expect(await key('ArrowRight')).toBe(false)
    expect(host.textContent).toContain('Bar 2')
    await key('ArrowUp')
    expect(host.textContent).toContain('Bar 3')
    await key('ArrowRight')
    expect(host.textContent).toContain('Bar 3')
    await key('Home')
    expect(host.textContent).toContain('Bar 1')
    await key('ArrowLeft')
    expect(host.textContent).toContain('Bar 1')
    await key('End')
    expect(host.textContent).toContain('Bar 3')
    await key('ArrowDown')
    expect(host.textContent).toContain('Bar 2')
    await key('ArrowLeft')
    expect(host.textContent).toContain('Bar 1')
  })

  it('puts the current bar in the names of the bar buttons, and the bar value is not a live region', async () => {
    await open()
    expect(host.querySelector('button[aria-label="Previous bar, bar 1"]')).not.toBeNull()
    await press('Next bar')
    expect(host.querySelector('button[aria-label="Next bar, bar 2"]')).not.toBeNull()
    expect(host.querySelector('[role="status"]')).toBeNull()
  })

  it('reads the note in each row with "sharp" and keeps ♯ on screen', async () => {
    await render([note('s1', 66, 0, 'right', 2)])
    await open()
    const place = host.querySelector('li[data-row] [data-place]')!
    expect(place.textContent).toContain('Note 1: F♯4')
    const spoken = [...place.childNodes].map((node) => (node instanceof Element ? (node.getAttribute('aria-hidden') === 'true' ? '' : node.textContent) : node.textContent)).join('')
    expect(spoken).toBe('Note 1: F sharp 4')
  })
})
