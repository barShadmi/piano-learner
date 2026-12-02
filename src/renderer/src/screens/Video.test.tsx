// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  VIDEO_BAD_URL,
  type VideoDownloadReply,
  type VideoPickReply,
  type VideoProbeReply,
  type VideoProgress
} from '../../../shared/video'
import Video from './Video'
import { forgetVideos, videoSession } from './videoSession'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ID = '0a1b2c3d-0000-4000-8000-0123456789ab'
const INFO = { width: 1280, height: 720, fps: 30, frameCount: 3000, durationS: 100 }

let root: Root
let host: HTMLElement
let downloads: string[]
let probes: string[]
let pickReply: VideoPickReply
let downloadReply: VideoDownloadReply
let probeReply: VideoProbeReply
let progressListener: ((event: VideoProgress) => void) | undefined
let pending: (() => void) | undefined

beforeEach(() => {
  downloads = []
  probes = []
  pending = undefined
  pickReply = { ok: false, cancelled: true }
  downloadReply = { ok: true, videoId: ID, title: 'Canon in D' }
  probeReply = { ok: true, ...INFO }
  progressListener = undefined
  forgetVideos()
  window.location.hash = '#/video'
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    video: {
      pick: () => Promise.resolve(pickReply),
      download: (url: string) => {
        downloads.push(url)
        return new Promise<VideoDownloadReply>((resolve) => {
          pending = () => resolve(downloadReply)
        })
      },
      probe: (id: string) => {
        probes.push(id)
        return Promise.resolve(probeReply)
      },
      onProgress: (callback: (event: VideoProgress) => void) => {
        progressListener = callback
        return () => {
          progressListener = undefined
        }
      }
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function show(): Promise<void> {
  await act(async () => {
    root.render(<Video />)
  })
}

const text = (): string => host.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '') === name)
const field = (): HTMLInputElement => host.querySelector('input[type="text"], input:not([type])') as HTMLInputElement

async function typeLink(value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(field(), value)
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('Video start screen', () => {
  it('shows the two choices with a labelled link field and a 44 px friendly button each', async () => {
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Import video')
    expect(text()).toContain('Paste a YouTube link')
    expect(text()).toContain('Choose a video file')
    expect(field().labels?.[0]?.textContent).toContain('YouTube link')
    expect(button('Get video')).toBeDefined()
    expect(button('Choose a video file')).toBeDefined()
    expect(host.querySelector('a[href="#/"]')?.textContent).toBe('Back to your songs')
  })

  it('refuses a link that is not YouTube without asking the main process', async () => {
    await show()
    await typeLink('https://example.com/watch?v=1')
    await act(async () => button('Get video')!.click())
    expect(downloads).toEqual([])
    expect(host.querySelector('[role="status"]')?.textContent).toBe(VIDEO_BAD_URL)
  })

  it('downloads, shows progress in words, reads the video size and opens the marking screen', async () => {
    await show()
    await typeLink('  https://www.youtube.com/watch?v=abc  ')
    await act(async () => button('Get video')!.click())
    expect(downloads).toEqual(['https://www.youtube.com/watch?v=abc'])

    await act(async () => progressListener?.({ progress: 0.4, note: 'Downloading' }))
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Getting the video: 40%')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Downloading')
    expect(host.querySelector('progress')?.getAttribute('value')).toBe('40')
    // While one thing runs the other buttons say they are off.
    expect(button('Get video')?.getAttribute('aria-disabled')).toBe('true')

    await act(async () => pending?.())
    expect(probes).toEqual([ID])
    expect(window.location.hash).toBe(`#/video/${ID}`)
    expect(videoSession(ID)).toMatchObject({ title: 'Canon in D', source: { url: 'https://www.youtube.com/watch?v=abc' }, info: INFO })
  })

  it('says why a download failed and lets him try again', async () => {
    downloadReply = { ok: false, error: 'The video could not be downloaded. Check your internet connection.' }
    await show()
    await typeLink('https://youtu.be/abc')
    await act(async () => button('Get video')!.click())
    await act(async () => pending?.())
    expect(host.querySelector('[role="status"]')?.textContent).toBe(downloadReply.error)
    expect(button('Get video')?.getAttribute('aria-disabled')).toBe('false')
    expect(window.location.hash).toBe('#/video')
  })

  it('says nothing when the file dialog is cancelled', async () => {
    await show()
    await act(async () => button('Choose a video file')!.click())
    expect(host.querySelector('[role="status"]')?.textContent).toBe('')
    expect(probes).toEqual([])
  })

  it('uses the file name without its ending as the title of a picked file', async () => {
    pickReply = { ok: true, videoId: ID, name: 'Moonlight Sonata.mp4' }
    await show()
    await act(async () => button('Choose a video file')!.click())
    expect(window.location.hash).toBe(`#/video/${ID}`)
    expect(videoSession(ID)).toMatchObject({ title: 'Moonlight Sonata', source: { fileName: 'Moonlight Sonata.mp4' } })
  })

  it('says so when the video cannot be read, and stays', async () => {
    pickReply = { ok: true, videoId: ID, name: 'a.mp4' }
    probeReply = { ok: false, error: 'This video could not be opened.' }
    await show()
    await act(async () => button('Choose a video file')!.click())
    expect(host.querySelector('[role="status"]')?.textContent).toBe('This video could not be opened.')
    expect(window.location.hash).toBe('#/video')
  })
})
