// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Shell from '../Shell'
import NotFound from './NotFound'
import Scan from './Scan'
import Video from './Video'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(() => {
  window.localStorage.clear()
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = { video: { onProgress: () => () => undefined } }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

// The flow screens draw their one h1 into the shell toolbar (as Lessons and Progress do), so the app can focus it.
describe('the flow screens in the shell', () => {
  for (const [name, screen, title] of [
    ['Scan', <Scan key="s" />, 'Scan sheet music'],
    ['Video', <Video key="v" />, 'Import video'],
    ['NotFound', <NotFound key="n" />, 'Screen not found']
  ] as const) {
    it(`${name} puts its h1 in the toolbar, with nothing duplicated in the page`, async () => {
      await act(async () =>
        root.render(
          <Shell active={null} titled>
            {screen}
          </Shell>
        )
      )
      expect(host.querySelectorAll('h1')).toHaveLength(1)
      expect(host.querySelector('header h1')?.textContent).toBe(title)
      expect(host.querySelector('main h1')).toBeNull()
    })
  }

  it('Scan keeps its status line and its Choose a file button in the page', async () => {
    await act(async () => root.render(<Scan />))
    expect(host.querySelector('main [role="status"]')).not.toBeNull()
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toContain('Choose a file')
    expect(host.querySelector('ol[aria-label="Steps"] [aria-current="step"]')?.textContent).toContain('Pages')
  })
})
