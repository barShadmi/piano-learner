// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Shell from './Shell'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let animate: ReturnType<typeof vi.fn>
let reduced = false

beforeEach(() => {
  window.localStorage.clear()
  reduced = false
  animate = vi.fn()
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = { songs: { list: () => Promise.resolve([]) } }
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce'), addEventListener: () => undefined, removeEventListener: () => undefined }))
  window.matchMedia = globalThis.matchMedia
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
  // The content area starts 300 px from the left while the sidebar is open, 0 when it is closed.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const left = this.dataset.glide !== undefined && document.querySelector('aside') ? 300 : 0
    return { left, right: left + 100, top: 0, bottom: 0, width: 100, height: 0, x: left, y: 0, toJSON: () => ({}) }
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

async function show(enter?: string): Promise<void> {
  await act(async () => {
    root.render(
      <Shell active="all" enter={enter}>
        <main>
          <h1>Screen</h1>
        </main>
      </Shell>
    )
  })
}
const toggle = (): HTMLButtonElement => host.querySelector('header button[aria-label$="sidebar"]') as HTMLButtonElement
const click = (): Promise<void> => act(async () => toggle().click())

describe('Shell screen entrance', () => {
  it('does not mark the screen to animate on the first load (no enter key)', async () => {
    await show()
    expect(host.querySelector('[data-enter]')).toBeNull()
    expect(host.querySelector('main')).not.toBeNull()
  })

  it('marks only the content, never the toolbar or the sidebar, with the route key', async () => {
    await show('lessons')
    const marked = host.querySelector('[data-enter]') as HTMLElement
    expect(marked.dataset.enter).toBe('lessons')
    expect(marked.querySelector('main')).not.toBeNull()
    expect(marked.contains(host.querySelector('header'))).toBe(false)
    expect(marked.contains(host.querySelector('aside'))).toBe(false)
  })

  it('does not remount the screen when it redraws with the same key', async () => {
    await show('lessons')
    const main = host.querySelector('main')
    await show('lessons')
    expect(host.querySelector('main')).toBe(main)
  })
})

describe('Shell sidebar glide', () => {
  it('glides the content area from where it was when the sidebar closes', async () => {
    await show()
    await click()
    expect(host.querySelector('aside')).toBeNull()
    expect(animate).toHaveBeenCalledTimes(1)
    const [frames, options] = animate.mock.calls[0]
    expect(frames).toEqual([{ transform: 'translateX(300px)' }, { transform: 'translateX(0)' }])
    expect(options.duration).toBeGreaterThan(0)
    expect(options.duration).toBeLessThanOrEqual(200)
  })

  it('glides the content area when the sidebar opens again, and the sidebar is in the page at once', async () => {
    window.localStorage.setItem('pianoLearner.sidebar.v1', 'closed')
    await show()
    expect(animate).not.toHaveBeenCalled()
    await click()
    expect(host.querySelector('aside')).not.toBeNull()
    expect(animate.mock.calls[0][0]).toEqual([{ transform: 'translateX(-300px)' }, { transform: 'translateX(0)' }])
  })

  it('does not glide on the first load, nor when the person asks for reduced motion', async () => {
    await show()
    expect(animate).not.toHaveBeenCalled()
    reduced = true
    await click()
    expect(animate).not.toHaveBeenCalled()
  })

  it('still toggles in a browser without animate', async () => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate
    await show()
    await click()
    expect(host.querySelector('aside')).toBeNull()
  })
})
