// @vitest-environment jsdom
import { createRef } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import SongStrip from './SongStrip'
import type { PlayView } from './playState'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const view: PlayView = {
  status: '',
  listenPressed: false,
  watchPressed: false,
  learnPressed: false,
  pauseDisabled: true,
  listenClass: 'button',
  watchClass: 'button',
  learnClass: 'button',
  soundLink: false
}

let host: HTMLElement | undefined
afterEach(() => host?.remove())

describe('SongStrip mode button refs', () => {
  it('hands its Learn and Play along buttons to the refs it is given', async () => {
    host = document.createElement('div')
    document.body.append(host)
    const learn = createRef<HTMLButtonElement>()
    const playAlong = createRef<HTMLButtonElement>()
    const noop = (): void => undefined
    await act(async () => {
      createRoot(host!).render(
        <SongStrip view={view} onListen={noop} onWatch={noop} onLearn={noop} onPause={noop} onRestart={noop} learnButtonRef={learn} playAlongButtonRef={playAlong} />
      )
    })
    expect(learn.current?.textContent).toBe('Learn')
    expect(playAlong.current?.textContent).toBe('Play along')
  })
})

describe('SongStrip mode radios have one Tab stop', () => {
  const render = async (shown: PlayView): Promise<HTMLButtonElement[]> => {
    host = document.createElement('div')
    document.body.append(host)
    const noop = (): void => undefined
    await act(async () => {
      createRoot(host!).render(<SongStrip view={shown} onListen={noop} onWatch={noop} onLearn={noop} onPause={noop} onRestart={noop} />)
    })
    return [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
  }
  const stops = (radios: HTMLButtonElement[]): string[] => radios.filter((r) => r.tabIndex === 0).map((r) => r.textContent ?? '')

  it('is Listen when no mode is chosen', async () => {
    expect(stops(await render(view))).toEqual(['Listen'])
  })

  it('is the chosen mode', async () => {
    expect(stops(await render({ ...view, learnPressed: true }))).toEqual(['Learn'])
  })

  it('follows the focus when an arrow key moves it, and the key only moves the focus', async () => {
    let started = 0
    host = document.createElement('div')
    document.body.append(host)
    const noop = (): void => undefined
    await act(async () => {
      createRoot(host!).render(<SongStrip view={{ ...view, listenPressed: true }} onListen={noop} onWatch={() => started++} onLearn={noop} onPause={noop} onRestart={noop} />)
    })
    const radios = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    await act(async () => radios[0].focus())
    await act(async () => {
      radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    })
    expect(document.activeElement).toBe(radios[1])
    expect(stops(radios)).toEqual(['Play along'])
    expect(started).toBe(0)
  })
})
