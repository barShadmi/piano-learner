// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { usePreference } from './useAppearance'
import type { ThemePreference } from './theme'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Listener = () => void
type Seen = { preference: ThemePreference; set: (p: ThemePreference) => void }

let listeners: Listener[]
let systemDark: boolean
let originalMatchMedia: typeof window.matchMedia | undefined
let root: Root
let host: HTMLElement
let seen: Record<string, Seen>

function report(name: string, next: Seen): void {
  seen[name] = next
}

// One named instance of the hook. Several can be mounted at once, as the sidebar and Sound & Delay do.
function Probe({ name }: { name: string }) {
  const [preference, set] = usePreference()
  useEffect(() => report(name, { preference, set }))
  return null
}

// A stand-in for the system setting: a media query that reports the current value and tells listeners when it changes.
function fakeMatchMedia(query: string): MediaQueryList {
  return {
    media: query,
    get matches() {
      return systemDark
    },
    addEventListener: (_type: string, listener: Listener) => listeners.push(listener),
    removeEventListener: (_type: string, listener: Listener) => {
      listeners = listeners.filter((l) => l !== listener)
    },
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false
  } as unknown as MediaQueryList
}

function changeSystem(dark: boolean): void {
  systemDark = dark
  act(() => listeners.slice().forEach((listener) => listener()))
}

async function mount(...names: string[]): Promise<void> {
  await act(async () => {
    root.render(
      <>
        {names.map((name) => (
          <Probe key={name} name={name} />
        ))}
      </>
    )
  })
}

beforeEach(() => {
  listeners = []
  systemDark = false
  seen = {}
  window.localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  delete (window as { pianoLearner?: unknown }).pianoLearner
  originalMatchMedia = window.matchMedia
  window.matchMedia = fakeMatchMedia
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.matchMedia = originalMatchMedia as typeof window.matchMedia
})

describe('usePreference', () => {
  it('returns the saved choice, automatic when nothing is saved', async () => {
    window.localStorage.setItem('theme', 'light')
    await mount('a')
    expect(seen.a?.preference).toBe('light')
  })

  it('returns automatic when nothing is saved', async () => {
    await mount('a')
    expect(seen.a?.preference).toBe('auto')
  })

  it('saves and applies a chosen theme when set is called', async () => {
    await mount('a')
    act(() => seen.a?.set('dark'))
    expect(seen.a?.preference).toBe('dark')
    expect(window.localStorage.getItem('theme')).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('follows the system when the system changes while automatic', async () => {
    await mount('a')
    expect(listeners.length).toBe(1)
    changeSystem(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    changeSystem(false)
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('ignores the system when a light or dark theme is chosen', async () => {
    window.localStorage.setItem('theme', 'light')
    await mount('a')
    changeSystem(true)
    expect(document.documentElement.dataset.theme).not.toBe('dark')
  })

  it('stops listening to the system when the component goes away', async () => {
    await mount('a')
    expect(listeners.length).toBe(1)
    act(() => root.unmount())
    expect(listeners.length).toBe(0)
    root = createRoot(host)
  })

  it('does not listen to the system when a screenshot theme is forced', async () => {
    ;(window as unknown as { pianoLearner: unknown }).pianoLearner = { forcedTheme: 'light' }
    await mount('a')
    expect(listeners.length).toBe(0)
  })

  it('shows a choice made in one instance in another instance mounted at the same time', async () => {
    await mount('sidebar', 'sound')
    act(() => seen.sidebar?.set('dark'))
    expect(seen.sound?.preference).toBe('dark')
  })

  it('keeps an explicit Dark when the system changes, even with two instances mounted', async () => {
    await mount('sidebar', 'sound')
    act(() => seen.sidebar?.set('dark'))
    changeSystem(false)
    changeSystem(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(seen.sound?.preference).toBe('dark')
  })

  it('re-applies the system theme after choosing Auto, when the system changes', async () => {
    await mount('sidebar', 'sound')
    act(() => seen.sidebar?.set('light'))
    act(() => seen.sound?.set('auto'))
    expect(window.localStorage.getItem('theme')).toBeNull()
    changeSystem(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
