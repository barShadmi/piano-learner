// @vitest-environment jsdom
// The lane's own markup: a region that is named, a picture that is hidden from screen readers, and a tab stop only when it can scroll.
// jsdom cannot draw a canvas, so these look at the elements; the e2e looks at the pixels.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MARK_GLYPH } from '../../../shared/replay'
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

// A picture that jsdom can "draw": every method does nothing, and measureText has a width.
const fakeContext = new Proxy(
  {},
  {
    get: (_t, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => undefined),
    set: () => true
  }
)

describe('ReplayLane drawing', () => {
  const sizeReads = { count: 0 }
  const original = { w: Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!, h: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')! }
  beforeEach(() => {
    sizeReads.count = 0
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => (sizeReads.count++, 100) })
    Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => (sizeReads.count++, 300) })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fakeContext) as unknown as HTMLCanvasElement['getContext'])
  })
  afterEach(() => {
    Object.defineProperty(Element.prototype, 'clientWidth', original.w)
    Object.defineProperty(Element.prototype, 'clientHeight', original.h)
    vi.restoreAllMocks()
  })

  it('draws the round arrow of the legend for a note played again, even when its word has no room', async () => {
    const drawn: string[] = []
    const recording = new Proxy({}, {
      get: (_t, key) => (key === 'measureText' ? () => ({ width: 10 }) : key === 'fillText' ? (text: string) => drawn.push(text) : () => undefined),
      set: () => true
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => recording) as unknown as HTMLCanvasElement['getContext'])
    const time = { current: { nowS: 0.5, listeners: new Set(), scrollers: new Set() } as ReplayTime }
    const marks = [{ kind: 'again' as const, atS: 0.5, pitch: 62, words: 'You played D4 again.' }]
    await act(async () => {
      root.render(<ReplayLane kind="played" notes={[]} marks={marks} span={{ low: 60, high: 71 }} time={time} label="What you played" />)
    })
    for (const draw of time.current.listeners) draw()
    expect(drawn).toContain(MARK_GLYPH.again)
  })

  it('draws again at the same size without writing a style or an attribute, or reading the size of the page', async () => {
    const time = { current: { nowS: 0, listeners: new Set(), scrollers: new Set() } as ReplayTime }
    await act(async () => {
      root.render(<ReplayLane kind="song" notes={[]} span={{ low: 60, high: 71 }} time={time} label="The song: 0 notes" />)
    })
    const lane = host.querySelector('[data-lane]') as HTMLElement
    const canvas = host.querySelector('canvas') as HTMLCanvasElement
    // The first draw found that 100 px is too narrow for the keys: the lane scrolls and is a tab stop.
    expect(lane.getAttribute('tabindex')).toBe('0')
    expect(canvas.style.minWidth).toBe('112px')

    const writes: string[] = []
    const styleOf = canvas.style
    Object.defineProperty(canvas, 'style', {
      value: new Proxy(styleOf, {
        get: (target, key) => {
          const value = Reflect.get(target, key)
          return typeof value === 'function' ? value.bind(target) : value
        },
        set: (target, key, value) => (writes.push(`style.${String(key)}`), Reflect.set(target, key, value))
      })
    })
    for (const el of [lane, canvas]) {
      for (const name of ['setAttribute', 'removeAttribute'] as const) {
        const real = el[name].bind(el) as (...args: string[]) => void
        ;(el as unknown as Record<string, unknown>)[name] = (...args: string[]) => (writes.push(`${name} ${args[0]}`), real(...args))
      }
    }
    sizeReads.count = 0
    expect(time.current.listeners.size).toBe(1)
    time.current.nowS = 0.5
    for (const draw of time.current.listeners) draw()
    time.current.nowS = 1
    for (const draw of time.current.listeners) draw()
    expect(writes).toEqual([])
    expect(sizeReads.count).toBe(0)
  })

  it('works out the fit again when the lane is resized', async () => {
    const time = { current: { nowS: 0, listeners: new Set(), scrollers: new Set() } as ReplayTime }
    await act(async () => {
      root.render(<ReplayLane kind="song" notes={[]} span={{ low: 60, high: 71 }} time={time} label="The song: 0 notes" />)
    })
    const lane = host.querySelector('[data-lane]') as HTMLElement
    expect(lane.getAttribute('tabindex')).toBe('0')
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 400 })
    for (const callback of observed) callback()
    expect(lane.hasAttribute('tabindex')).toBe(false)
  })
})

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
