// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { getInitialTheme } from './theme'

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
