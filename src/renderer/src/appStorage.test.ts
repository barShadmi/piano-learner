// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appStorage } from './appStorage'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('appStorage', () => {
  it('is the browser storage when it can be reached', () => {
    expect(appStorage()).toBe(window.localStorage)
  })

  it('remembers nothing, and does not throw, when the browser storage cannot be reached', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked')
    })
    const storage = appStorage()
    expect(() => storage.setItem('k', 'v')).not.toThrow()
    expect(storage.getItem('k')).toBeNull()
  })
})
