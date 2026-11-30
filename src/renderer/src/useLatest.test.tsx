// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useLatest } from './useLatest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const seen: Array<{ current: number }> = []

function Probe({ value }: { value: number }): null {
  seen.push(useLatest(value))
  return null
}

beforeEach(() => {
  seen.length = 0
  host = document.createElement('div')
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
})

describe('useLatest', () => {
  it('holds the value of the newest render once the render has settled', () => {
    act(() => root.render(<Probe value={1} />))
    expect(seen[0].current).toBe(1)
    act(() => root.render(<Probe value={2} />))
    expect(seen[seen.length - 1].current).toBe(2)
  })

  it('gives the same ref object on every render', () => {
    act(() => root.render(<Probe value={1} />))
    act(() => root.render(<Probe value={2} />))
    expect(seen[0]).toBe(seen[seen.length - 1])
  })
})
