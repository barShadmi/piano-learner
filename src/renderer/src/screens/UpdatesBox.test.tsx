// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus, UpdatesInfo } from '../../../shared/updates'
import UpdatesBox from './UpdatesBox'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let push: (status: UpdateStatus) => void
let check: ReturnType<typeof vi.fn>
let install: ReturnType<typeof vi.fn>
let stopped: boolean

function fakeBridge(info: UpdatesInfo) {
  check = vi.fn(() => Promise.resolve())
  install = vi.fn(() => Promise.resolve())
  stopped = false
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    updates: {
      status: () => Promise.resolve(info),
      check,
      install,
      onStatus: (cb: (s: UpdateStatus) => void) => {
        push = cb
        return () => {
          stopped = true
        }
      }
    }
  }
}

async function show() {
  await act(async () => {
    root.render(<UpdatesBox />)
  })
}

const text = () => host.textContent ?? ''
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name) as
    | HTMLButtonElement
    | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('UpdatesBox', () => {
  it('says updates are checked in the installed app when not packaged, with no buttons', async () => {
    fakeBridge({ status: { state: 'idle' }, packaged: false })
    await show()
    expect(text()).toContain('Updates are checked in the installed app.')
    expect(host.querySelectorAll('button')).toHaveLength(0)
  })

  it('says it has not checked yet, and checks on the button', async () => {
    fakeBridge({ status: { state: 'notChecked' }, packaged: true })
    await show()
    expect(text()).toContain('Not checked yet. The app looks for updates a few seconds after it starts.')
    await act(async () => button('Check for updates')!.click())
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('says the newest version is installed and checks on the button', async () => {
    fakeBridge({ status: { state: 'idle' }, packaged: true })
    await show()
    expect(text()).toContain('You have the newest version.')
    await act(async () => button('Check for updates')!.click())
    expect(check).toHaveBeenCalledTimes(1)
    expect(button('Restart and update')).toBeUndefined()
  })

  it('shows each state the app pushes', async () => {
    fakeBridge({ status: { state: 'idle' }, packaged: true })
    await show()
    act(() => push({ state: 'checking' }))
    expect(text()).toContain('Checking for updates…')
    expect(button('Check for updates')!.getAttribute('aria-disabled')).toBe(
      'true'
    )
    await act(async () => button('Check for updates')!.click())
    expect(check).not.toHaveBeenCalled()
    act(() => push({ state: 'downloading', version: '0.2.0' }))
    expect(text()).toContain('Downloading version 0.2.0…')
    act(() => push({ state: 'error' }))
    expect(text()).toContain('Could not check for updates. Check the internet connection, then press Check for updates.')
    expect(button('Check for updates')!.getAttribute('aria-disabled')).toBe(
      'false'
    )
  })

  it('offers Restart and update when a version is ready', async () => {
    fakeBridge({
      status: { state: 'ready', version: '0.2.0' },
      packaged: true
    })
    await show()
    expect(text()).toContain('Version 0.2.0 is ready. Restart to use it.')
    await act(async () => button('Restart and update')!.click())
    expect(install).toHaveBeenCalledTimes(1)
  })

  it('stops listening when it goes away', async () => {
    fakeBridge({ status: { state: 'idle' }, packaged: true })
    await show()
    act(() => root.render(<div />))
    expect(stopped).toBe(true)
  })

  it('shows the not-installed sentence when there is no bridge', async () => {
    ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {}
    await show()
    expect(text()).toContain('Updates are checked in the installed app.')
  })
})
