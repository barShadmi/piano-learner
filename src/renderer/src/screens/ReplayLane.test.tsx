// @vitest-environment jsdom
// The lane's own markup: a region that is named, a picture that is hidden from screen readers, and a tab stop only when it can scroll.
// jsdom cannot draw a canvas, so these look at the elements; the e2e looks at the pixels.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReplayLane, { type ReplayTime } from './ReplayLane'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const observed: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observed.push(callback)
      }
      observe(): void {}
      disconnect(): void {}
    }
  )
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  observed.length = 0
})

const show = async (): Promise<void> => {
  const time = { current: { nowS: 0, listeners: new Set(), scrollers: new Set() } as ReplayTime }
  await act(async () => {
    root.render(<ReplayLane kind="song" notes={[]} span={{ low: 60, high: 71 }} time={time} label="The song: 0 notes" />)
  })
}

describe('ReplayLane markup', () => {
  it('is a named region that scrolls, with a canvas that screen readers skip', async () => {
    await show()
    const region = host.querySelector('[data-lane]')!
    expect(region.getAttribute('role')).toBe('region')
    expect(region.getAttribute('aria-label')).toBe('The song: 0 notes')
    expect(host.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('is not a tab stop while it has nothing to scroll', async () => {
    await show()
    expect(host.querySelector('[data-lane]')?.hasAttribute('tabindex')).toBe(false)
  })
})
