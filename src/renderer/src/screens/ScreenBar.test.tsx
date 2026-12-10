// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ScreenBar from './ScreenBar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('ScreenBar (the toolbar of the full-width screens)', () => {
  it('is a header with a back arrow named in words, the one h1, and the subtitle under it', async () => {
    await act(async () =>
      root.render(
        <ScreenBar back={{ href: '#/lessons', label: 'Back to lessons' }} title="Middle C" subtitle="Step 2 of 4">
          <a href="#/x">Do it</a>
        </ScreenBar>
      )
    )
    const header = host.querySelector('header') as HTMLElement
    const back = header.querySelector('a') as HTMLAnchorElement
    expect(back.getAttribute('href')).toBe('#/lessons')
    expect(back.textContent).toBe('Back to lessons')
    expect(back.getAttribute('title')).toBe('Back to lessons')
    expect(back.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(header.querySelectorAll('h1')).toHaveLength(1)
    expect(header.querySelector('h1')?.textContent).toBe('Middle C')
    expect(header.textContent).toContain('Step 2 of 4')
    expect([...header.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Back to lessons', 'Do it'])
  })

  it('has no subtitle line when it is not given one', async () => {
    await act(async () => root.render(<ScreenBar back={{ href: '#/', label: 'Back to your songs' }} title="Replay" />))
    expect(host.querySelector('[data-subtitle]')).toBeNull()
  })
})
