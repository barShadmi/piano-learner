// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Menu from './Menu'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let picked: string[]

beforeEach(() => {
  picked = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function show(): Promise<void> {
  await act(async () => {
    root.render(
      <Menu
        label="More for Canon"
        icon="more"
        items={[
          { label: 'Remove', ariaLabel: 'Remove Canon', onSelect: () => picked.push('remove') },
          { label: 'Scan sheet music', href: '#/scan' },
          { label: 'Import file', onSelect: () => picked.push('import') }
        ]}
      />
    )
  })
}

const trigger = (): HTMLButtonElement => host.querySelector('button[aria-haspopup]') as HTMLButtonElement
const items = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const key = (el: Element, k: string): void => {
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
  })
}

describe('Menu', () => {
  it('is a button that names itself, says it opens a menu and starts closed', async () => {
    await show()
    expect(trigger().getAttribute('aria-label')).toBe('More for Canon')
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('[role="menu"]')).toBeNull()
  })

  it('opens on click with the first item focused, and shows links as links and actions as buttons', async () => {
    await show()
    await act(async () => trigger().click())
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(items().map((i) => i.getAttribute('aria-label') ?? i.textContent)).toEqual(['Remove Canon', 'Scan sheet music', 'Import file'])
    expect(items()[1].tagName).toBe('A')
    expect(items()[1].getAttribute('href')).toBe('#/scan')
    expect(items()[0].tagName).toBe('BUTTON')
    expect(document.activeElement).toBe(items()[0])
  })

  it('moves with the arrow keys, Home and End, and wraps round', async () => {
    await show()
    await act(async () => trigger().click())
    key(items()[0], 'ArrowDown')
    expect(document.activeElement).toBe(items()[1])
    key(items()[1], 'End')
    expect(document.activeElement).toBe(items()[2])
    key(items()[2], 'ArrowDown')
    expect(document.activeElement).toBe(items()[0])
    key(items()[0], 'ArrowUp')
    expect(document.activeElement).toBe(items()[2])
    key(items()[2], 'Home')
    expect(document.activeElement).toBe(items()[0])
  })

  it('opens with the arrow down key on the button', async () => {
    await show()
    key(trigger(), 'ArrowDown')
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(items()[0])
  })

  it('closes with Escape and gives the focus back to the button', async () => {
    await show()
    await act(async () => trigger().click())
    key(items()[0], 'Escape')
    expect(host.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('runs the choice and closes when an item is pressed', async () => {
    await show()
    await act(async () => trigger().click())
    await act(async () => items()[2].click())
    expect(picked).toEqual(['import'])
    expect(host.querySelector('[role="menu"]')).toBeNull()
  })

  it('closes when the next Tab leaves the menu, and when the pointer goes down outside', async () => {
    await show()
    await act(async () => trigger().click())
    key(items()[0], 'Tab')
    expect(host.querySelector('[role="menu"]')).toBeNull()
    await act(async () => trigger().click())
    act(() => {
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
    expect(host.querySelector('[role="menu"]')).toBeNull()
  })
})
