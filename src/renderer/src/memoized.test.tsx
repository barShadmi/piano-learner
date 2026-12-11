// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import type { HandsSetting } from '../../shared/hands'
import HandsMenu from './screens/HandsMenu'
import LoopMenu from './screens/LoopMenu'
import FingersMenu from './screens/FingersMenu'
import PlayControls from './screens/PlayControls'
import SheetView from './sheet/SheetView'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Every render of a menu or of the controls reads its first class name: the reads count the renders.
const renders = vi.hoisted(() => ({ calls: 0 }))
vi.mock('./screens/Play.module.css', () => ({
  default: new Proxy({}, {
    get: (_target, key) => {
      if (key === 'handsMenu' || key === 'tools') renders.calls++
      return String(key)
    }
  })
}))

const isMemo = (c: unknown): boolean => (c as { $$typeof?: symbol }).$$typeof === Symbol.for('react.memo')

describe('screens that must not redraw when the parent redraws with the same props', () => {
  it('HandsMenu, LoopMenu, FingersMenu, PlayControls and SheetView are memoised', () => {
    expect(isMemo(PlayControls)).toBe(true)
    expect(isMemo(HandsMenu)).toBe(true)
    expect(isMemo(LoopMenu)).toBe(true)
    expect(isMemo(FingersMenu)).toBe(true)
    expect(isMemo(SheetView)).toBe(true)
  })

  it('HandsMenu does not render again for the same props', async () => {
    const hands: HandsSetting = { choice: 'both', other: 'hear' }
    const onChange = vi.fn()
    const host = document.createElement('div')
    const root = createRoot(host)
    renders.calls = 0
    await act(async () => root.render(<HandsMenu hands={hands} onChange={onChange} />))
    const first = renders.calls
    expect(first).toBeGreaterThan(0)
    await act(async () => root.render(<HandsMenu hands={hands} onChange={onChange} />))
    expect(renders.calls).toBe(first)
    act(() => root.unmount())
  })

  it('PlayControls does not render again for the same props, and does when the speed changes', async () => {
    const props = {
      tempo: { percent: 50, auto: true },
      onTempo: vi.fn(),
      onKeepTempo: vi.fn(),
      hands: { choice: 'both', other: 'hear' } as HandsSetting,
      onHands: vi.fn(),
      loop: { on: false, fromBar: 1, toBar: 1 },
      barCount: 4,
      onLoop: vi.fn(),
      fingeredNotes: [],
      measures: [],
      onFinger: vi.fn(),
      onResetBar: vi.fn(),
      settingsOpen: false,
      onSettingsOpen: vi.fn()
    }
    const host = document.createElement('div')
    const root = createRoot(host)
    renders.calls = 0
    await act(async () => root.render(<PlayControls {...props} />))
    const first = renders.calls
    expect(first).toBeGreaterThan(0)
    await act(async () => root.render(<PlayControls {...props} />))
    expect(renders.calls).toBe(first)
    await act(async () => root.render(<PlayControls {...props} tempo={{ percent: 60, auto: true }} />))
    expect(renders.calls).toBeGreaterThan(first)
    act(() => root.unmount())
  })
})
