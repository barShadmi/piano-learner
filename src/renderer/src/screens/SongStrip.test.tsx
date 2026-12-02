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
