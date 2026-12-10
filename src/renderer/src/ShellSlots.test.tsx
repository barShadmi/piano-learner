// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Shell from './Shell'
import { ScreenTitle, ScreenTools } from './ShellSlots'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(() => {
  window.localStorage.clear()
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {}
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const screen = (
  <main>
    <ScreenTitle id="screen-title">Your progress</ScreenTitle>
    <ScreenTools>
      <a href="#/sound">Back to Sound</a>
    </ScreenTools>
    <p>Body</p>
  </main>
)

describe('ScreenTitle and ScreenTools', () => {
  it('draw in the page when there is no shell, so a screen still has its one h1', async () => {
    await act(async () => root.render(screen))
    expect(host.querySelector('main h1')?.textContent).toBe('Your progress')
    expect(host.querySelectorAll('h1')).toHaveLength(1)
    expect(host.querySelector('main a')?.textContent).toBe('Back to Sound')
  })

  it('put the h1 and the tools in the shell toolbar, from the first commit, and nothing duplicate in the page', async () => {
    await act(async () =>
      root.render(
        <Shell active="progress" titled>
          {screen}
        </Shell>
      )
    )
    const header = host.querySelector('header') as HTMLElement
    expect(header.querySelector('h1')?.textContent).toBe('Your progress')
    expect(header.querySelector('h1')?.id).toBe('screen-title')
    expect(header.querySelector('a[href="#/sound"]')?.textContent).toBe('Back to Sound')
    expect(host.querySelectorAll('h1')).toHaveLength(1)
    expect(host.querySelector('main h1')).toBeNull()
    expect(host.querySelector('main')?.textContent).toBe('Body')
  })

  it('give a titled shell a normal toolbar, not the compact one', async () => {
    await act(async () => root.render(<Shell active="progress" titled>{screen}</Shell>))
    expect((host.querySelector('header') as HTMLElement).className).not.toContain('compact')
  })
})
