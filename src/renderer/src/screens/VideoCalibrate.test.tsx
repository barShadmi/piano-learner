// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VideoFrameReply, VideoProbeReply } from '../../../shared/video'
import VideoCalibrate from './VideoCalibrate'
import { forgetVideos, rememberVideo, videoSession } from './videoSession'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ID = '0a1b2c3d-0000-4000-8000-0123456789ab'
const INFO = { width: 2000, height: 1000, fps: 30, frameCount: 3000, durationS: 100 }

let root: Root
let host: HTMLElement
let frames: number[]
let frameReply: VideoFrameReply
let probes: string[]
let probeReply: VideoProbeReply
let clickColour: [number, number, number]
let clears: number
let lastRead: { x: number; y: number } | undefined
const originalGetContext = HTMLCanvasElement.prototype.getContext
const originalRect = HTMLElement.prototype.getBoundingClientRect

beforeEach(() => {
  frames = []
  probes = []
  frameReply = { ok: true, data: new Uint8Array([1, 2, 3]), width: 1000, height: 500, scale: 0.5 }
  probeReply = { ok: true, ...INFO }
  clickColour = [10, 20, 30]
  clears = 0
  lastRead = undefined
  forgetVideos()
  rememberVideo(ID, { title: 'Canon', source: { fileName: 'canon.mp4' }, info: INFO })
  window.location.hash = `#/video/${ID}`
  ;(globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = () =>
    Promise.resolve({ width: 1000, height: 500, close: () => {} })
  // jsdom has no canvas: a fake drawing surface that takes every drawing call, and gives one colour back.
  HTMLCanvasElement.prototype.getContext = function () {
    return new Proxy(
      {},
      {
        get: (_target, name) => {
          if (name === 'getImageData') {
            return (x: number, y: number, w: number, h: number) => {
              lastRead = { x, y }
              const data = new Uint8ClampedArray(w * h * 4)
              for (let i = 0; i < data.length; i += 4) data.set([...clickColour, 255], i)
              return { data, width: w, height: h }
            }
          }
          if (name === 'clearRect') return () => clears++
          if (name === 'measureText') return () => ({ width: 10 })
          return () => {}
        },
        set: () => true
      }
    )
  } as unknown as typeof HTMLCanvasElement.prototype.getContext
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: 500, height: 250, right: 500, bottom: 250, x: 0, y: 0, toJSON: () => ({}) }
  }
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    video: {
      frame: (_id: string, timeS: number) => {
        frames.push(timeS)
        return Promise.resolve(frameReply)
      },
      probe: (id: string) => {
        probes.push(id)
        return Promise.resolve(probeReply)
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
  HTMLCanvasElement.prototype.getContext = originalGetContext
  HTMLElement.prototype.getBoundingClientRect = originalRect
  vi.useRealTimers()
})

// `settle` waits a moment of real time for the first picture (the screen loads it from a zero-length timer).
async function show(settle = true): Promise<void> {
  await act(async () => {
    root.render(<VideoCalibrate videoId={ID} />)
  })
  if (!settle) return
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

const text = (): string => host.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '') === name)
const slider = (name: string): HTMLElement => host.querySelector(`[role="slider"][aria-label="${name}"]`) as HTMLElement
const input = (label: string): HTMLInputElement =>
  [...host.querySelectorAll('input')].find((i) => i.labels?.[0]?.textContent === label) as HTMLInputElement
const status = (): string => host.querySelector('[role="status"]')?.textContent ?? ''

async function setValue(el: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function key(el: HTMLElement, name: string, shiftKey = false): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }))
  })
}

async function clickPicture(x: number, y: number): Promise<void> {
  const overlay = host.querySelector('canvas[aria-hidden="true"]') as HTMLCanvasElement
  await act(async () => {
    overlay.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }))
  })
}

describe('Video calibration: the picture', () => {
  it('shows the frame at 20 percent of the video, with the moment in words', async () => {
    await show()
    expect(frames).toEqual([20])
    expect(text()).toContain('20 s of 100 s')
    expect(host.querySelector('canvas[role="img"]')?.getAttribute('aria-label')).toContain('picture from the video')
  })

  it('loads another frame when the slider moves', async () => {
    vi.useFakeTimers()
    await show(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    await setValue(input('Moment in the video'), '500')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })
    expect(frames).toEqual([20, 50])
    expect(text()).toContain('50 s of 100 s')
  })

  it('reads the video again when it was not looked at yet', async () => {
    forgetVideos()
    await show()
    expect(probes).toEqual([ID])
    expect(frames).toEqual([20])
  })

  it('says in plain words when the video is gone, with a way back', async () => {
    forgetVideos()
    probeReply = { ok: false, error: 'That video is not available any more. Pick it again.' }
    await show()
    expect(status()).toBe('That video is not available any more. Pick it again.')
    expect(host.querySelector('a[href="#/video"]')).not.toBeNull()
  })

  it('says why a frame could not be read, and keeps the screen', async () => {
    frameReply = { ok: false, error: 'That time is not valid.' }
    await show()
    expect(status()).toBe('That time is not valid.')
    expect(button('Read the notes')?.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('Video calibration: the keyboard box', () => {
  it('has four handles you can reach and move with the arrow keys', async () => {
    await show()
    const left = slider('Keyboard left edge')
    expect(left.tabIndex).toBe(0)
    expect(left.getAttribute('aria-valuenow')).toBe('0')
    await key(left, 'ArrowRight')
    expect(left.getAttribute('aria-valuenow')).toBe('1')
    await key(left, 'ArrowRight', true)
    expect(left.getAttribute('aria-valuenow')).toBe('11')
    await key(left, 'ArrowLeft')
    expect(left.getAttribute('aria-valuenow')).toBe('10')

    const top = slider('Keyboard top edge')
    expect(top.getAttribute('aria-valuenow')).toBe('400')
    await key(top, 'ArrowUp')
    expect(top.getAttribute('aria-valuenow')).toBe('399')
    await key(top, 'ArrowDown', true)
    expect(top.getAttribute('aria-valuenow')).toBe('409')
    expect(slider('Keyboard right edge')).not.toBeNull()
    expect(slider('Keyboard bottom edge')).not.toBeNull()
  })

  it('makes every handle at least 44 pixels to hit', async () => {
    await show()
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/screens/VideoCalibrate.module.css'), 'utf8')
    expect(css).toMatch(/\.handle \{[^}]*width:\s*44px/)
    expect(css).toMatch(/\.handle \{[^}]*height:\s*44px/)
  })
})

describe('Video calibration: the key range', () => {
  it('starts at 88 keys and fills the note names', async () => {
    await show()
    expect((input('88 keys') as HTMLInputElement).checked).toBe(true)
    expect(input('First note').value).toBe('A0')
    expect(input('Last note').value).toBe('C8')
  })

  it('changes both names when another size is chosen', async () => {
    await show()
    await act(async () => input('49 keys').click())
    expect(input('First note').value).toBe('C2')
    expect(input('Last note').value).toBe('C6')
    expect(input('49 keys').checked).toBe(true)
  })

  it('accepts typed notes and un-ticks the sizes', async () => {
    await show()
    await setValue(input('First note'), 'F1')
    expect(input('88 keys').checked).toBe(false)
    expect(text()).not.toContain('first note must')
  })

  it('says what is wrong with a name that is not a note, and keeps Read the notes off', async () => {
    await show()
    await setValue(input('Last note'), 'Z9')
    expect(text()).toContain('Type the first and last key like A0 and C8')
    expect(button('Read the notes')?.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('Video calibration: the hand colours', () => {
  it('shows each colour with its word after a click on a note', async () => {
    await show()
    expect(text()).toContain('Right: not picked yet')
    await act(async () => button('This is a right hand note')!.click())
    expect(button('This is a right hand note')?.getAttribute('aria-pressed')).toBe('true')
    await clickPicture(100, 100)
    const swatch = host.querySelector('[data-hand="right"]') as HTMLElement
    expect(swatch.textContent).toContain('Right')
    expect(swatch.querySelector('span[style]')?.getAttribute('style')).toContain('rgb(10, 20, 30)')
    expect(button('This is a right hand note')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('ignores a click on the picture when no hand button was pressed', async () => {
    await show()
    await clickPicture(100, 100)
    expect(text()).toContain('Right: not picked yet')
    expect(text()).toContain('Left: not picked yet')
  })
})

describe('Video calibration: Read the notes', () => {
  it('stays off until both colours are picked', async () => {
    await show()
    await act(async () => button('Read the notes')!.click())
    expect(window.location.hash).toBe(`#/video/${ID}`)
    expect(status()).toContain('Pick the colour of a right hand note and a left hand note first')
  })

  it('keeps the marks in video pixels and goes to the reading screen', async () => {
    await show()
    await act(async () => button('This is a right hand note')!.click())
    clickColour = [200, 30, 30]
    await clickPicture(100, 100)
    await act(async () => button('This is a left hand note')!.click())
    clickColour = [30, 30, 200]
    await clickPicture(200, 100)
    await key(slider('Keyboard left edge'), 'ArrowRight', true)

    await act(async () => button('Read the notes')!.click())
    expect(window.location.hash).toBe(`#/video/${ID}/scan`)
    expect(videoSession(ID)?.calibration).toEqual({
      // The picture is half the video size, so the marks are doubled.
      keyboard: { left: 20, right: 2000, top: 800, bottom: 1000 },
      firstPitch: 21,
      lastPitch: 108,
      hands: { right: [200, 30, 30], left: [30, 30, 200] }
    })
  })
})

describe('Video calibration: the words and the theme', () => {
  it('names the C keys that are really shown, first to last', async () => {
    await show()
    expect(text()).toContain('C names (C1 to C8)')
    await act(async () => input('49 keys').click())
    expect(text()).toContain('C names (C2 to C6)')
    expect(text()).not.toContain('C1 to C7')
  })

  it('draws the marks again when the theme changes', async () => {
    await show()
    const before = clears
    await act(async () => {
      document.documentElement.dataset.theme = 'dark'
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(clears).toBeGreaterThan(before)
    delete document.documentElement.dataset.theme
  })
})

describe('Video calibration: picking a colour with the keyboard', () => {
  const cross = (): HTMLElement | null => host.querySelector('[data-cross]')

  it('shows a cross and the words when a hand button is pressed, and puts the keys on it', async () => {
    await show()
    expect(cross()).toBeNull()
    await act(async () => button('This is a right hand note')!.click())
    expect(cross()).not.toBeNull()
    expect(document.activeElement).toBe(cross())
    expect(text()).toContain('Use the arrow keys to move the cross, then Enter.')
    expect(cross()?.getAttribute('aria-label')).toContain('Use the arrow keys to move the cross, then Enter')
  })

  it('moves with the arrow keys, ten pixels with Shift, and Enter picks the colour under it', async () => {
    await show()
    await act(async () => button('This is a left hand note')!.click())
    const start = Number(cross()!.getAttribute('data-x'))
    await key(cross()!, 'ArrowRight')
    expect(Number(cross()!.getAttribute('data-x'))).toBe(start + 1)
    await key(cross()!, 'ArrowRight', true)
    expect(Number(cross()!.getAttribute('data-x'))).toBe(start + 11)
    const y = Number(cross()!.getAttribute('data-y'))
    await key(cross()!, 'ArrowUp', true)
    expect(Number(cross()!.getAttribute('data-y'))).toBe(y - 10)
    clickColour = [5, 6, 7]
    await key(cross()!, 'Enter')
    // The 5 by 5 square is read around the cross.
    expect(lastRead).toEqual({ x: start + 11 - 2, y: y - 10 - 2 })
    const swatch = host.querySelector('[data-hand="left"]') as HTMLElement
    expect(swatch.textContent).toContain('Left')
    expect(swatch.querySelector('span[style]')?.getAttribute('style')).toContain('rgb(5, 6, 7)')
    expect(cross()).toBeNull()
    expect(document.activeElement).toBe(button('This is a left hand note'))
  })

  it('stays inside the picture', async () => {
    await show()
    await act(async () => button('This is a right hand note')!.click())
    for (let i = 0; i < 120; i++) await key(cross()!, 'ArrowLeft', true)
    expect(Number(cross()!.getAttribute('data-x'))).toBe(0)
  })

  it('stops with Escape and picks nothing', async () => {
    await show()
    await act(async () => button('This is a right hand note')!.click())
    await key(cross()!, 'Escape')
    expect(cross()).toBeNull()
    expect(text()).toContain('Right: not picked yet')
    expect(document.activeElement).toBe(button('This is a right hand note'))
  })
})
