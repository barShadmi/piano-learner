// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import HandsMenu from './HandsMenu'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let outside: HTMLButtonElement

beforeEach(async () => {
  host = document.createElement('div')
  outside = document.createElement('button')
  document.body.append(host, outside)
  root = createRoot(host)
  await act(async () => {
    root.render(<HandsMenu hands={{ choice: 'right', other: 'hear' }} onChange={() => undefined} />)
  })
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  outside.remove()
})

const trigger = (): HTMLButtonElement => host.querySelector('button')!
const panel = (): HTMLElement | null => host.querySelector('#play-hands-panel')
const open = async (): Promise<void> => {
  await act(async () => trigger().click())
}
const blurTo = async (el: Element, to: Element | null): Promise<void> => {
  await act(async () => {
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }))
  })
}

describe('HandsMenu', () => {
  it('has no aria-controls while closed, and names its panel and radiogroups after their visible labels when open', async () => {
    expect(trigger().hasAttribute('aria-controls')).toBe(false)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    await open()
    expect(trigger().getAttribute('aria-controls')).toBe('play-hands-panel')
    expect(panel()!.getAttribute('role')).toBe('group')
    expect(panel()!.getAttribute('aria-label')).toBe('Hands')
    const groups = [...host.querySelectorAll('[role="radiogroup"]')]
    expect(groups.map((g) => document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual([
      'Practice',
      'Other hand in Listen'
    ])
  })

  it('can take focus itself, so a click on its text (no control) does not close it', async () => {
    await open()
    expect(panel()!.getAttribute('tabindex')).toBe('-1')
  })

  it('closes when focus moves out of the menu (Tab past the last choice)', async () => {
    await open()
    const last = [...host.querySelectorAll('input')].pop()!
    await blurTo(last, outside)
    expect(panel()).toBeNull()
  })

  it('stays open when focus moves between its own controls', async () => {
    await open()
    const inputs = [...host.querySelectorAll('input')]
    await blurTo(inputs[0], inputs[1])
    expect(panel()).not.toBeNull()
  })

  it('closes on Escape from inside the panel and puts focus back on the button', async () => {
    await open()
    const input = host.querySelector('input')!
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('shows the Other hand group with Left, and not with Both', async () => {
    const render = async (choice: 'both' | 'left'): Promise<void> => {
      await act(async () => {
        root.render(<HandsMenu hands={{ choice, other: 'hear' }} onChange={() => undefined} />)
      })
    }
    const labels = (): (string | null | undefined)[] =>
      [...host.querySelectorAll('[role="radiogroup"]')].map((g) =>
        document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent
      )
    await render('both')
    await open()
    expect(labels()).toEqual(['Practice'])
    await render('left')
    expect(labels()).toEqual(['Practice', 'Other hand in Listen'])
  })
})
