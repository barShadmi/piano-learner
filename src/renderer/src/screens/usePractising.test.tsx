// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePractising } from './usePractising'
import type { Activity } from './playState'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let practising: ReturnType<typeof vi.fn>

function Probe({ activity }: { activity: Activity }) {
  usePractising(activity)
  return null
}
const show = (activity: Activity) => act(() => root.render(<Probe activity={activity} />))

beforeEach(() => {
  practising = vi.fn(() => Promise.resolve())
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = { updates: { practising } }
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
})

describe('usePractising', () => {
  it('says a run is playing during Listen, Play along and Learn, and not otherwise', () => {
    show('idle')
    expect(practising).toHaveBeenLastCalledWith(false)
    for (const activity of ['listen', 'watch', 'learn'] as const) {
      show(activity)
      expect(practising).toHaveBeenLastCalledWith(true)
    }
    show('paused')
    expect(practising).toHaveBeenLastCalledWith(false)
    show('finished')
    expect(practising).toHaveBeenLastCalledWith(false)
  })

  it('says the run is over when the screen goes away', () => {
    show('learn')
    act(() => root.unmount())
    expect(practising).toHaveBeenLastCalledWith(false)
    root = createRoot(host)
  })

  it('works when the bridge has no updates part', () => {
    ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {}
    expect(() => show('learn')).not.toThrow()
  })
})
