// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LoopSetting } from '../../../shared/loop'
import LoopMenu from './LoopMenu'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let outside: HTMLButtonElement
let changes: LoopSetting[]

const render = async (loop: LoopSetting, barCount = 8): Promise<void> => {
  await act(async () => {
    root.render(<LoopMenu loop={loop} barCount={barCount} onChange={(next) => changes.push(next)} />)
  })
}

beforeEach(async () => {
  changes = []
  host = document.createElement('div')
  outside = document.createElement('button')
  document.body.append(host, outside)
  root = createRoot(host)
  await render({ on: false, fromBar: 1, toBar: 8 })
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  outside.remove()
})

const trigger = (): HTMLButtonElement => host.querySelector('button')!
const panel = (): HTMLElement | null => host.querySelector('#play-loop-panel')
const open = async (): Promise<void> => {
  await act(async () => trigger().click())
}
const button = (name: string): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? '').split(', bar ')[0] === name || b.textContent === name)!
const click = async (el: HTMLElement): Promise<void> => {
  await act(async () => el.click())
}

describe('LoopMenu', () => {
  it('reads Loop: off, then the bars when on, and has no aria-controls while closed', async () => {
    expect(trigger().textContent).toContain('Loop: off')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(trigger().hasAttribute('aria-controls')).toBe(false)
    await render({ on: true, fromBar: 5, toBar: 8 })
    expect(trigger().textContent).toContain('Loop: 5–8')
    expect(trigger().getAttribute('aria-label')).toBe('Loop: 5–8 (bars 5 to 8)')
  })

  it('opens a named panel with a switch, two steppers and a Whole song button', async () => {
    await open()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(trigger().getAttribute('aria-controls')).toBe('play-loop-panel')
    expect(panel()!.getAttribute('role')).toBe('group')
    expect(panel()!.getAttribute('aria-label')).toBe('Loop')
    const sw = host.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(sw.getAttribute('role')).toBe('switch')
    expect(sw.checked).toBe(false)
    expect(host.textContent).toContain('From bar')
    expect(host.textContent).toContain('To bar')
    expect(host.textContent).toContain('Bar 1')
    expect(host.textContent).toContain('Bar 8')
    expect(button('Whole song')).toBeDefined()
  })

  it('shows a hint line that says what a bar is on the sheet', async () => {
    await open()
    expect(host.textContent).toContain('Plays these bars again and again. A bar is the music between two upright lines on the sheet.')
  })

  it('names the switch with its visible text, with no aria-label override', async () => {
    await open()
    const sw = host.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(sw.hasAttribute('aria-label')).toBe(false)
    expect(sw.labels?.[0].textContent?.trim()).toBe('Loop these bars')
    await render({ on: true, fromBar: 1, toBar: 8 })
    expect((host.querySelector('input[type="checkbox"]') as HTMLInputElement).labels?.[0].textContent?.trim()).toBe('Loop these bars')
  })

  it('turns the loop on when the first bar is stepped while it is off', async () => {
    await open()
    await click(button('From bar: next'))
    expect(changes).toEqual([{ on: true, fromBar: 2, toBar: 8 }])
  })

  it('turns the loop on when the last bar is stepped while it is off', async () => {
    await open()
    await click(button('To bar: previous'))
    expect(changes).toEqual([{ on: true, fromBar: 1, toBar: 7 }])
  })

  it('turns the loop on with the switch', async () => {
    await open()
    await click(host.querySelector('input[type="checkbox"]') as HTMLElement)
    expect(changes).toEqual([{ on: true, fromBar: 1, toBar: 8 }])
  })

  it('steps the first bar up and the last bar down, and never past each other', async () => {
    await render({ on: true, fromBar: 3, toBar: 5 })
    await open()
    await click(button('From bar: next'))
    expect(changes.pop()).toEqual({ on: true, fromBar: 4, toBar: 5 })
    await click(button('From bar: previous'))
    expect(changes.pop()).toEqual({ on: true, fromBar: 2, toBar: 5 })
    await click(button('To bar: previous'))
    expect(changes.pop()).toEqual({ on: true, fromBar: 3, toBar: 4 })
    await click(button('To bar: next'))
    expect(changes.pop()).toEqual({ on: true, fromBar: 3, toBar: 6 })
  })

  it('pushes the other end along when the first bar passes the last, and the last bar the first', async () => {
    await render({ on: true, fromBar: 5, toBar: 5 })
    await open()
    await click(button('From bar: next'))
    expect(changes.pop()).toEqual({ on: true, fromBar: 6, toBar: 6 })
    await click(button('To bar: previous'))
    expect(changes.pop()).toEqual({ on: true, fromBar: 4, toBar: 4 })
  })

  it('does nothing at the ends of the song', async () => {
    await render({ on: true, fromBar: 1, toBar: 8 })
    await open()
    await click(button('From bar: previous'))
    await click(button('To bar: next'))
    expect(changes).toEqual([])
    expect(button('From bar: previous').getAttribute('aria-disabled')).toBe('true')
    expect(button('To bar: next').getAttribute('aria-disabled')).toBe('true')
  })

  it('Whole song resets the range and keeps the switch as it is', async () => {
    await render({ on: true, fromBar: 3, toBar: 4 })
    await open()
    await click(button('Whole song'))
    expect(changes).toEqual([{ on: true, fromBar: 1, toBar: 8 }])
  })

  it('closes on Escape from inside the panel and puts focus back on the button', async () => {
    await open()
    const sw = host.querySelector('input')!
    await act(async () => {
      sw.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('can take focus itself, so a click on its text (no control) does not close it', async () => {
    await open()
    expect(panel()!.getAttribute('tabindex')).toBe('-1')
  })

  it('closes when focus moves out, stays open when it moves inside', async () => {
    await open()
    const inputs = [...host.querySelectorAll('input, button')] as HTMLElement[]
    await act(async () => {
      inputs[1].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: inputs[2] }))
    })
    expect(panel()).not.toBeNull()
    await act(async () => {
      inputs[2].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }))
    })
    expect(panel()).toBeNull()
  })

  it('closes on a click outside', async () => {
    await open()
    await act(async () => {
      outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(panel()).toBeNull()
  })

  it('keys on a stepper: left and down go back, right and up go forward, Home and End jump, and the ends are respected', async () => {
    await render({ on: true, fromBar: 3, toBar: 6 })
    await open()
    const key = async (name: string, k: string): Promise<boolean> => {
      let allowed = true
      await act(async () => {
        allowed = button(name).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
      })
      return allowed
    }
    expect(await key('To bar: previous', 'ArrowLeft')).toBe(false)
    expect(changes.pop()).toEqual({ on: true, fromBar: 3, toBar: 5 })
    await key('To bar: previous', 'ArrowDown')
    expect(changes.pop()).toEqual({ on: true, fromBar: 3, toBar: 5 })
    await key('To bar: next', 'ArrowRight')
    expect(changes.pop()).toEqual({ on: true, fromBar: 3, toBar: 7 })
    await key('To bar: next', 'ArrowUp')
    expect(changes.pop()).toEqual({ on: true, fromBar: 3, toBar: 7 })
    await key('To bar: next', 'End')
    expect(changes.pop()).toEqual({ on: true, fromBar: 3, toBar: 8 })
    await key('From bar: next', 'Home')
    expect(changes.pop()).toEqual({ on: true, fromBar: 1, toBar: 6 })
    // At the ends the keys do nothing.
    await render({ on: true, fromBar: 1, toBar: 8 })
    await key('From bar: previous', 'ArrowLeft')
    await key('From bar: previous', 'Home')
    await key('To bar: next', 'ArrowRight')
    await key('To bar: next', 'End')
    expect(changes).toEqual([])
  })

  it('names each stepper row once: the row is named From bar or To bar and its visible label is hidden from the reader', async () => {
    await open()
    for (const label of ['From bar', 'To bar']) {
      const row = host.querySelector(`[role="group"][aria-label="${label}"]`)!
      expect(row).not.toBeNull()
      expect(row.querySelector('span')!.textContent).toBe(label)
      expect(row.querySelector('span')!.getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('puts the current bar in the names of the stepper buttons, and the bar value is not a live region', async () => {
    await render({ on: true, fromBar: 3, toBar: 6 })
    await open()
    const names = [...host.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))
    expect(names).toContain('From bar: previous, bar 3')
    expect(names).toContain('From bar: next, bar 3')
    expect(names).toContain('To bar: previous, bar 6')
    expect(names).toContain('To bar: next, bar 6')
    expect(host.querySelector('[role="status"]')).toBeNull()
  })
})
