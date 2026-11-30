// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import type { HandsSetting } from '../../shared/hands'
import HandsMenu from './screens/HandsMenu'
import LoopMenu from './screens/LoopMenu'
import FingersMenu from './screens/FingersMenu'
import SheetView from './sheet/SheetView'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const placement = vi.hoisted(() => ({ calls: 0 }))
vi.mock('./screens/usePanelPlacement', () => ({
  usePanelPlacement: () => {
    placement.calls++
    return undefined
  }
}))

const isMemo = (c: unknown): boolean => (c as { $$typeof?: symbol }).$$typeof === Symbol.for('react.memo')

describe('screens that must not redraw when the parent redraws with the same props', () => {
  it('HandsMenu, LoopMenu, FingersMenu and SheetView are memoised', () => {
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
    placement.calls = 0
    await act(async () => root.render(<HandsMenu hands={hands} onChange={onChange} belowId="x" />))
    const first = placement.calls
    await act(async () => root.render(<HandsMenu hands={hands} onChange={onChange} belowId="x" />))
    expect(placement.calls).toBe(first)
    act(() => root.unmount())
  })
})
