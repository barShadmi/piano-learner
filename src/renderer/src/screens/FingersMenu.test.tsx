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
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!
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

  it('opens at Bar 1 and lists that bar in time order with the finger of each note selected', async () => {
    await open()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(trigger().getAttribute('aria-controls')).toBe('play-fingers-panel')
    expect(host.textContent).toContain('Bar 1')
    const names = [...host.querySelectorAll('select')].map((s) => s.getAttribute('aria-label'))
    // Same start: right hand first.
    expect(names).toEqual(['Finger for Right hand D4', 'Finger for Left hand D3'])
    expect(select('Finger for Right hand D4').value).toBe('1')
    expect(select('Finger for Left hand D3').value).toBe('5')
    expect(host.textContent).toContain('Right hand D4')
    expect(host.textContent).toContain('Left hand D3')
  })

  it('offers 1 to 5 and says "(printed)" only for a finger read from the sheet', async () => {
    await open()
    const printed = [...select('Finger for Right hand D4').options].map((o) => o.textContent)
    expect(printed).toEqual(['1 (printed)', '2', '3', '4', '5'])
    const auto = [...select('Finger for Left hand D3').options].map((o) => o.textContent)
    expect(auto).toEqual(['1', '2', '3', '4', '5'])
  })

  it('moves between bars with previous and next, and the first bar cannot go back', async () => {
    await open()
    await press('Previous bar')
    expect(host.textContent).toContain('Bar 1')
    await press('Next bar')
    expect(host.textContent).toContain('Bar 2')
    expect(select('Finger for Right hand E4').value).toBe('2')
    expect(host.querySelector('select[aria-label="Finger for Right hand D4"]')).toBeNull()
    await press('Next bar')
    await press('Next bar')
    expect(host.textContent).toContain('Bar 3')
  })

  it('calls onChange with the note id and the new finger', async () => {
    await open()
    const s = select('Finger for Left hand D3')
    await act(async () => {
      s.value = '2'
      s.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(changes).toEqual([['l1', 2]])
  })

  it('"Suggested fingers for this bar" resets the notes of the shown bar only', async () => {
    await open()
    await press('Next bar')
    await press('Suggested fingers for this bar')
    expect(resets).toEqual([['r2', 'r3', 'r4']])
  })

  it('shows "Same finger twice" for two notes of one hand that start together and share a finger', async () => {
    await open()
    expect(host.textContent).not.toContain('Same finger twice')
    await press('Next bar')
    expect(host.textContent).toContain('Same finger twice')
    expect(host.textContent?.match(/Same finger twice/g)).toHaveLength(2)
  })

  it('does not flag two different fingers, or the same finger in two hands', async () => {
    const calm = [
      note('a', 60, 0, 'right', 1),
      note('b', 64, 0, 'right', 3),
      note('c', 48, 0, 'left', 1)
    ]
    await render(calm)
    await open()
    expect(host.textContent).not.toContain('Same finger twice')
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
})
