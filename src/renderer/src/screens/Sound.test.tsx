// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Sound from './Sound'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  // The card under test needs no answers from the bridge, so every call simply stays pending.
  const never = () => new Promise<never>(() => undefined)
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    midi: { status: never, reconnect: never, onEvents: () => () => undefined },
    audio: { state: never, listOutputs: never, testTone: never, setVolume: never },
    settings: { get: never, set: never },
    latency: { summary: never, clear: never, save: never, showFile: never }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('Sound & Delay appearance card', () => {
  it('has an Appearance card with the one-sentence note and the choice', async () => {
    await act(async () => root.render(<Sound />))
    const card = host.querySelector('section[aria-labelledby="appearance-title"]') as HTMLElement
    expect(card).not.toBeNull()
    expect(card.querySelector('h2')?.textContent).toBe('Appearance')
    expect(card.textContent).toContain('Auto follows your Windows setting.')
    expect(card.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Appearance')
  })

  it('choosing Light in the card sets the theme and stores it', async () => {
    await act(async () => root.render(<Sound />))
    const card = host.querySelector('section[aria-labelledby="appearance-title"]') as HTMLElement
    const light = [...card.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find((r) => r.closest('label')?.textContent === 'Light')
    await act(async () => light?.click())
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(window.localStorage.getItem('theme')).toBe('light')
  })
})
