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
      'Which hand',
      'Other hand'
    ])
  })

  it('does not say "Hands" twice: the panel is named Hands and its first row is named Which hand', async () => {
    await open()
    const rowLabel = host.querySelector('#play-hands-label')
    expect(rowLabel?.textContent).toBe('Which hand')
    expect(panel()!.getAttribute('aria-label')).toBe('Hands')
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
    expect(labels()).toEqual(['Which hand'])
    await render('left')
    expect(labels()).toEqual(['Which hand', 'Other hand'])
  })

  it('says under the Other hand choice what Hear it does', async () => {
    await open()
    const lines = [...panel()!.querySelectorAll('p')].map((p) => p.textContent)
    expect(lines).toContain("Hear it: the app plays the other hand's notes while you practise.")
    const group = host.querySelectorAll('[role="radiogroup"]')[1]
    const hint = [...panel()!.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Hear it:'))!
    expect(group.getAttribute('aria-describedby')).toBe(hint.id)
    expect(host.querySelectorAll(`#${hint.id}`)).toHaveLength(1)
    expect(group.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('has no Hear it line when both hands are practised', async () => {
    await act(async () => {
      root.render(<HandsMenu hands={{ choice: 'both', other: 'hear' }} onChange={() => undefined} />)
    })
    await open()
    expect(panel()!.textContent).not.toContain('Hear it:')
  })

  it('disables a hand the song has no notes for, with a title that says why, and keeps the others on', async () => {
    await act(async () => {
      root.render(<HandsMenu hands={{ choice: 'right', other: 'hear' }} noNotesFor={['left']} onChange={() => undefined} />)
    })
    await open()
    const radio = (value: string): HTMLInputElement => host.querySelector(`input[value="${value}"]`) as HTMLInputElement
    expect(radio('left').disabled).toBe(true)
    expect(radio('left').closest('label')!.getAttribute('title')).toBe('This song has no left-hand notes')
    expect(radio('right').disabled).toBe(false)
    expect(radio('both').disabled).toBe(false)
  })

  it('names the right hand in the title when it has no notes', async () => {
    await act(async () => {
      root.render(<HandsMenu hands={{ choice: 'left', other: 'hear' }} noNotesFor={['right']} onChange={() => undefined} />)
    })
    await open()
    expect(host.querySelector('input[value="right"]')!.closest('label')!.getAttribute('title')).toBe('This song has no right-hand notes')
  })

  it('says in visible text under the choices why a hand cannot be picked, and the choices point to it', async () => {
    await act(async () => {
      root.render(<HandsMenu hands={{ choice: 'right', other: 'hear' }} noNotesFor={['left']} onChange={() => undefined} />)
    })
    await open()
    const reason = [...host.querySelectorAll('#play-hands-panel p')].find((p) => p.textContent === 'This song has no left-hand notes.')
    expect(reason).toBeDefined()
    const group = host.querySelector('[role="radiogroup"]')!
    expect(group.getAttribute('aria-describedby')).toBe(reason!.id)
    // It comes after the choices, in the same panel.
    expect(group.compareDocumentPosition(reason!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('has no reason text and no aria-describedby when every hand has notes', async () => {
    await open()
    expect(host.querySelector('[role="radiogroup"]')!.hasAttribute('aria-describedby')).toBe(false)
    expect(panel()!.textContent).not.toContain('no left-hand notes')
  })

  it('shows the left-hand hint in the panel when the song gives one, and not otherwise', async () => {
    await open()
    expect(panel()!.textContent).not.toContain('let go of each note')
    await act(async () => {
      root.render(<HandsMenu hands={{ choice: 'right', other: 'hear' }} handHints={['Left hand: let go of each note.', 'Right hand: cross over.']} onChange={() => undefined} />)
    })
    expect(panel()!.textContent).toContain('Left hand: let go of each note.')
    const lines = [...panel()!.querySelectorAll('p')].map((p) => p.textContent)
    expect(lines).toEqual(expect.arrayContaining(['Left hand: let go of each note.', 'Right hand: cross over.']))
  })
})
