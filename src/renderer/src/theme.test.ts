// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getInitialTheme, readPreference, resolveTheme, savePreference, setPreference } from './theme'

describe('getInitialTheme', () => {
  it('uses a stored dark theme over a light system preference', () => {
    expect(getInitialTheme('dark', false)).toBe('dark')
  })

  it('follows the system preference when nothing is stored', () => {
    expect(getInitialTheme(null, true)).toBe('dark')
    expect(getInitialTheme(null, false)).toBe('light')
  })

  it('falls back to the system preference when the stored value is invalid', () => {
    expect(getInitialTheme('purple', true)).toBe('dark')
    expect(getInitialTheme('purple', false)).toBe('light')
  })
})

describe('applyTheme', () => {
  it('marks the page as changing theme for a moment, so colours do not fade, then clears the mark', async () => {
    const { applyTheme } = await import('./theme')
    const frames: FrameRequestCallback[] = []
    const original = window.requestAnimationFrame
    window.requestAnimationFrame = (cb: FrameRequestCallback) => frames.push(cb)
    try {
      applyTheme('dark')
      expect(document.documentElement.dataset.theme).toBe('dark')
      expect(document.documentElement.hasAttribute('data-theme-changing')).toBe(true)
      // One frame to paint the new colours without transitions, then the mark goes.
      frames.shift()?.(0)
      frames.shift()?.(0)
      expect(document.documentElement.hasAttribute('data-theme-changing')).toBe(false)
    } finally {
      window.requestAnimationFrame = original
    }
  })
})

describe('readPreference', () => {
  beforeEach(() => window.localStorage.clear())

  it('is automatic when nothing is stored', () => {
    expect(readPreference()).toBe('auto')
  })

  it('reads a stored light or dark choice', () => {
    window.localStorage.setItem('theme', 'light')
    expect(readPreference()).toBe('light')
    window.localStorage.setItem('theme', 'dark')
    expect(readPreference()).toBe('dark')
  })

  it('is automatic when the stored value is invalid', () => {
    window.localStorage.setItem('theme', 'purple')
    expect(readPreference()).toBe('auto')
  })

  it('is automatic when storage cannot be read', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('blocked')
      }
    })
    try {
      expect(readPreference()).toBe('auto')
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original)
    }
  })
})

describe('savePreference', () => {
  beforeEach(() => window.localStorage.clear())

  it('stores light and dark under the theme key', () => {
    savePreference('dark')
    expect(window.localStorage.getItem('theme')).toBe('dark')
    savePreference('light')
    expect(window.localStorage.getItem('theme')).toBe('light')
  })

  it('removes the key for automatic, so the system preference is followed again', () => {
    window.localStorage.setItem('theme', 'dark')
    savePreference('auto')
    expect(window.localStorage.getItem('theme')).toBeNull()
  })

  it('does not throw when storage cannot be written', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('blocked')
      }
    })
    try {
      expect(() => savePreference('dark')).not.toThrow()
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original)
    }
  })
})

describe('resolveTheme', () => {
  it('follows the system preference for automatic', () => {
    expect(resolveTheme('auto', true)).toBe('dark')
    expect(resolveTheme('auto', false)).toBe('light')
  })

  it('ignores the system preference for light and dark', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

describe('setPreference', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })
  afterEach(() => {
    document.documentElement.removeAttribute('data-theme')
  })

  it('saves the choice and applies the theme it resolves to', () => {
    setPreference('dark')
    expect(window.localStorage.getItem('theme')).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
