// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useRouteEnter } from './routeEnter'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let seen: (string | undefined)[]

function Probe({ screen }: { screen: string }) {
  seen.push(useRouteEnter(screen))
  return null
}

beforeEach(() => {
  seen = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const show = (screen: string): void => act(() => root.render(<Probe screen={screen} />))

describe('useRouteEnter', () => {
  it('gives no key on the first load, so the first screen does not animate', () => {
    show('sound')
    expect(seen).toEqual([undefined])
  })

  it('gives no key when the same screen redraws (new data, same route)', () => {
    show('sound')
    show('sound')
    show('sound')
    expect(new Set(seen)).toEqual(new Set([undefined]))
  })

  it('gives the new screen as the key when the route changes, and keeps it across redraws', () => {
    show('sound')
    show('lessons')
    expect(seen[seen.length - 1]).toBe('lessons')
    show('lessons')
    expect(seen[seen.length - 1]).toBe('lessons')
    show('progress')
    expect(seen[seen.length - 1]).toBe('progress')
  })

  it('gives the key on the same render the screen changes, so the new screen is never drawn without it', () => {
    show('sound')
    seen = []
    show('lessons')
    expect(seen[0]).toBe('lessons')
  })
})
