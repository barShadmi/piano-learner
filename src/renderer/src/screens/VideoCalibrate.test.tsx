// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIDEO_TITLE, type VideoFrameReply, type VideoProbeReply } from '../../../shared/video'
import VideoCalibrate from './VideoCalibrate'
import { forgetVideos, rememberCalibration, rememberVideo, videoSession } from './videoSession'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ID = '0a1b2c3d-0000-4000-8000-0123456789ab'
const INFO = {
  width: 2000,
  height: 1000,
  fps: 30,
  frameCount: 3000,
  durationS: 100
}

let root: Root
let host: HTMLElement
let frames: number[]
let frameReply: VideoFrameReply
let probes: string[]
let probeReply: VideoProbeReply
let clickColour: [number, number, number]
const BACKGROUND: [number, number, number] = [120, 90, 60]
let frameGate: Promise<void> | undefined
let frameCalls: number
let clears: number
let lastRead: { x: number; y: number } | undefined
const originalGetContext = HTMLCanvasElement.prototype.getContext
const originalRect = HTMLElement.prototype.getBoundingClientRect

beforeEach(() => {
  frames = []
  probes = []
  frameReply = {
    ok: true,
    data: new Uint8Array([1, 2, 3]),
    width: 1000,
    height: 500,
    scale: 0.5
  }
  probeReply = { ok: true, ...INFO }
  clickColour = [200, 30, 30]
  frameGate = undefined
  frameCalls = 0
  clears = 0
  lastRead = undefined
  forgetVideos()
  rememberVideo(ID, {
    title: 'Canon',
    source: { fileName: 'canon.mp4' },
    info: INFO
  })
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
              if (w <= 5) lastRead = { x, y }
              const data = new Uint8ClampedArray(w * h * 4)
              // A small read is the square under a click; a big read is the whole picture.
              for (let i = 0; i < data.length; i += 4) data.set([...(w > 5 ? BACKGROUND : clickColour), 255], i)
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
    return {
      left: 0,
      top: 0,
      width: 500,
      height: 250,
      right: 500,
      bottom: 250,
      x: 0,
      y: 0,
      toJSON: () => ({})
    }
  }
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    video: {
      frame: (_id: string, timeS: number) => {
        frames.push(timeS)
        frameCalls++
        return frameGate ? frameGate.then(() => frameReply) : Promise.resolve(frameReply)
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
// The name of a label, without the On or Off word that sits beside a switch (it is hidden from screen readers).
const labelText = (label: HTMLLabelElement | undefined): string | undefined => {
  if (!label) return undefined
  const copy = label.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[data-switch-word]').forEach((word) => word.remove())
  return copy.textContent ?? undefined
}
const input = (label: string): HTMLInputElement =>
  [...host.querySelectorAll('input')].find((i) => labelText(i.labels?.[0]) === label) as HTMLInputElement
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
    expect(text()).toContain('0:20 of 1:40')
    expect(host.querySelector('canvas[role="img"]')?.getAttribute('aria-label')).toContain('picture from the video')
  })

  it('loads another frame when the slider moves', async () => {
    vi.useFakeTimers()
    await show(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    await setValue(input('Time in the video'), '500')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })
    expect(frames).toEqual([20, 50])
    expect(text()).toContain('0:50 of 1:40')
  })

  it('reads the video again when it was not looked at yet', async () => {
    forgetVideos()
    await show()
    expect(probes).toEqual([ID])
    expect(frames).toEqual([20])
  })

  it('gives the video the same default title as everywhere else when it is looked at again', async () => {
    forgetVideos()
    await show()
    expect(videoSession(ID)?.title).toBe(DEFAULT_VIDEO_TITLE)
  })

  it('has a back link saying Back to video, and a Choose a video again link', async () => {
    forgetVideos()
    probeReply = { ok: false, error: 'gone' }
    await show()
    const links = [...host.querySelectorAll('a[href="#/video"]')].map((a) => a.textContent)
    expect(links).toEqual(['Back to video', 'Choose a video again'])
    expect(text()).not.toContain('Back to Import video')
  })

  it('says in plain words when the video is gone, with a way back', async () => {
    forgetVideos()
    probeReply = {
      ok: false,
      error: 'That video is not available any more. Choose it again.'
    }
    await show()
    expect(status()).toBe('That video is not available any more. Choose it again.')
    expect(host.querySelector('a[href="#/video"]')).not.toBeNull()
    // The video was not chosen, so the step before this one is not shown as done.
    expect(host.querySelector('ol[aria-label="Steps"]')?.textContent).not.toContain('done')
  })

  it('says why a frame could not be read, and keeps the screen', async () => {
    frameReply = { ok: false, error: 'That time is not valid.' }
    await show()
    expect(status()).toBe('That time is not valid.')
    expect(button('Next: read the notes')?.getAttribute('aria-disabled')).toBe('true')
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

  it('spreads the top and bottom handles at 40% and 60% so both stay inside the zoom window and a short box keeps them apart', async () => {
    await show()
    expect(parseFloat(slider('Keyboard top edge').style.left)).toBeCloseTo(40, 1)
    expect(parseFloat(slider('Keyboard bottom edge').style.left)).toBeCloseTo(60, 1)
  })

  it('says each edge in words for a screen reader', async () => {
    await show()
    expect(slider('Keyboard left edge').getAttribute('aria-valuetext')).toBe('0 pixels from the left of the picture')
    expect(slider('Keyboard top edge').getAttribute('aria-valuetext')).toBe('400 pixels from the top of the picture')
  })

  it('jumps an edge to its smallest and largest place with Home and End', async () => {
    await show()
    const top = slider('Keyboard top edge')
    await key(top, 'Home')
    expect(top.getAttribute('aria-valuenow')).toBe('0')
    await key(top, 'End')
    // The bottom edge is at 500; the box keeps at least 8 pixels.
    expect(top.getAttribute('aria-valuenow')).toBe('492')
  })

  it('moves the nearest edge to a click on the picture, so no dragging is needed', async () => {
    await show()
    await clickPicture(250, 100)
    // The click is at 500, 200 in picture pixels: the top edge (400) is the nearest.
    expect(slider('Keyboard top edge').getAttribute('aria-valuenow')).toBe('200')
    // The move is told, naming the edge, so it is not silent.
    expect(status()).toContain('Top edge moved to where you clicked.')
  })
})

describe('Video calibration: undo a click-move of an edge', () => {
  const top = (): string | null => slider('Keyboard top edge').getAttribute('aria-valuenow')

  it('shows no Undo until an edge was moved by a click', async () => {
    await show()
    expect(button('Undo')).toBeUndefined()
    await key(slider('Keyboard top edge'), 'ArrowUp')
    expect(button('Undo')).toBeUndefined()
  })

  it('puts the box back and focuses the handle that moved, then hides itself', async () => {
    await show()
    await clickPicture(250, 100)
    expect(top()).toBe('200')
    expect(status()).toContain('Press Undo to put it back.')
    const undo = button('Undo')!
    expect(undo).toBeDefined()
    expect(undo.className).toContain('button-secondary')
    expect(host.querySelector('[role="status"]')?.parentElement?.contains(undo)).toBe(true)
    await act(async () => undo.click())
    expect(top()).toBe('400')
    expect(status()).toContain('Top edge put back.')
    expect(document.activeElement).toBe(slider('Keyboard top edge'))
    expect(button('Undo')).toBeUndefined()
  })

  it('goes back one move at a time, to the box before the last click', async () => {
    await show()
    await clickPicture(250, 100)
    await clickPicture(250, 120)
    expect(top()).toBe('240')
    await act(async () => button('Undo')!.click())
    expect(top()).toBe('200')
  })

  it('goes away when the edge is moved with the keys afterwards', async () => {
    await show()
    await clickPicture(250, 100)
    await key(slider('Keyboard top edge'), 'ArrowDown')
    expect(button('Undo')).toBeUndefined()
  })

  it('makes the Undo button at least 44 pixels to hit', async () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/screens/VideoCalibrate.module.css'), 'utf8')
    expect(css).toMatch(/\.undo \{[^}]*min-height:\s*44px/)
  })
})

describe('Video calibration: zoom in on the keys', () => {
  const zoomBox = (): HTMLInputElement => input('Zoom in on the keys')
  const stageZoomed = (): string | null => host.querySelector('[data-stage]')?.getAttribute('data-zoomed') ?? null

  it('is the shared switch in a row that is the label, with the word On or Off beside it', async () => {
    await show()
    const row = zoomBox().closest('label') as HTMLElement
    expect(row).not.toBeNull()
    expect(zoomBox().className).toContain('switch')
    const word = row.querySelector('[data-switch-word]') as HTMLElement
    expect(word.textContent).toBe('Off')
    expect(word.getAttribute('aria-hidden')).toBe('true')
    await act(async () => zoomBox().click())
    expect(row.querySelector('[data-switch-word]')?.textContent).toBe('On')
  })

  it('has an unchecked toggle that magnifies the stage and back, from the keyboard', async () => {
    await show()
    expect(zoomBox().type).toBe('checkbox')
    expect(zoomBox().checked).toBe(false)
    expect(stageZoomed()).toBe('false')
    await act(async () => zoomBox().click())
    expect(stageZoomed()).toBe('true')
    // The magnified picture scrolls inside a window that can take the keyboard focus.
    const window_ = host.querySelector('[data-zoom-window]') as HTMLElement
    expect(window_.tabIndex).toBe(0)
    expect(window_.getAttribute('aria-label')).toBe('The keys, magnified. Scroll to move around.')
    await act(async () => zoomBox().click())
    expect(stageZoomed()).toBe('false')
  })

  it('keeps the edge handles and the picking working while zoomed', async () => {
    await show()
    await act(async () => zoomBox().click())
    await key(slider('Keyboard top edge'), 'ArrowUp')
    expect(slider('Keyboard top edge').getAttribute('aria-valuenow')).toBe('399')
  })

  it('leaves room at the sides of the zoom window and scrolls both ways', async () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/screens/VideoCalibrate.module.css'), 'utf8')
    const rule = /\.zoomWindow \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toContain('padding-inline: var(--space-5)')
    expect(rule).toContain('scroll-padding')
    expect(rule).toContain('overflow-x: auto')
    expect(rule).toContain('overflow-y: auto')
    expect(rule).not.toContain('overflow-y: hidden')
  })

  it('brings the box to the middle again when the window is resized', async () => {
    const callbacks: Array<() => void> = []
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      constructor(cb: () => void) {
        callbacks.push(cb)
      }
      observe(): void {}
      disconnect(): void {}
    }
    const sizes = { w: 400, h: 300 }
    const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
    const ch = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('data-stage') ? 3000 : sizes.w
      }
    })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('data-stage') ? 1500 : sizes.h
      }
    })
    try {
      await show()
      await act(async () => input('Zoom in on the keys').click())
      const view = host.querySelector('[data-zoom-window]') as HTMLElement
      const first = { left: view.scrollLeft, top: view.scrollTop }
      sizes.w = 800
      sizes.h = 150
      await act(async () => callbacks.forEach((cb) => cb()))
      expect(view.scrollLeft).not.toBe(first.left)
      expect(first.top).toBeGreaterThan(0)
    } finally {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
      if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw)
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
      if (ch) Object.defineProperty(HTMLElement.prototype, 'clientHeight', ch)
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
    }
  })

  it('uses tokens only and 44 pixels to hit', async () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/screens/VideoCalibrate.module.css'), 'utf8')
    expect(css).toMatch(/\.zoomToggle \{[^}]*min-height:\s*44px/)
  })
})

describe('Video calibration: the key range', () => {
  it('starts at 88 keys and fills the note names', async () => {
    await show()
    expect((input('88 keys') as HTMLInputElement).checked).toBe(true)
    expect(input('Lowest key').value).toBe('A0')
    expect(input('Highest key').value).toBe('C8')
  })

  it('changes both names when another size is chosen', async () => {
    await show()
    await act(async () => input('49 keys').click())
    expect(input('Lowest key').value).toBe('C2')
    expect(input('Highest key').value).toBe('C6')
    expect(input('49 keys').checked).toBe(true)
  })

  it('accepts typed notes and un-ticks the sizes', async () => {
    await show()
    await setValue(input('Lowest key'), 'F1')
    expect(input('88 keys').checked).toBe(false)
    expect(text()).not.toContain('lowest key must')
  })

  it('says what is wrong with a name that is not a note, and keeps Next: read the notes off', async () => {
    await show()
    await setValue(input('Highest key'), 'Z9')
    expect(text()).toContain('Type the lowest and highest key like A0 and C8')
    expect(button('Next: read the notes')?.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('Video calibration: the hand colours', () => {
  it('shows each colour with its word after a click on a note', async () => {
    await show()
    expect(text()).toContain('Right hand: not picked yet.')
    await act(async () => button('Pick the right hand colour')!.click())
    expect(button('Pick the right hand colour')?.getAttribute('aria-pressed')).toBe('true')
    await clickPicture(100, 100)
    const swatch = host.querySelector('[data-hand="right"]') as HTMLElement
    expect(swatch.textContent).toBe('Right hand. This is the colour in the video.')
    expect(text()).toContain(
      'Press a button, then click a falling note of that hand. The hands need two different colours. (In the app, right is always blue and left orange.)'
    )
    expect(swatch.querySelector('span[style]')?.getAttribute('style')).toContain('rgb(200, 30, 30)')
    expect(button('Pick the right hand colour')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('ignores a click on the picture when no hand button was pressed', async () => {
    await show()
    await clickPicture(100, 100)
    expect(text()).toContain('Right hand: not picked yet')
    expect(text()).toContain('Left hand: not picked yet')
  })
})

describe('Video calibration: Next: read the notes', () => {
  it('stays off until both colours are picked', async () => {
    await show()
    await act(async () => button('Next: read the notes')!.click())
    expect(window.location.hash).toBe(`#/video/${ID}`)
    expect(status()).toContain('Pick the colour of a right hand note and a left hand note first')
  })

  it('keeps the marks in video pixels and goes to the reading screen', async () => {
    await show()
    await act(async () => button('Pick the right hand colour')!.click())
    clickColour = [200, 30, 30]
    await clickPicture(100, 100)
    await act(async () => button('Pick the left hand colour')!.click())
    clickColour = [30, 30, 200]
    await clickPicture(200, 100)
    await key(slider('Keyboard left edge'), 'ArrowRight', true)

    await act(async () => button('Next: read the notes')!.click())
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
  it('says how many keys the choice is, and no longer talks about C names', async () => {
    await show()
    expect(text()).toContain('That is 88 keys.')
    expect(text()).not.toContain('C names')
    await act(async () => input('49 keys').click())
    expect(text()).toContain('That is 49 keys.')
    expect(text()).not.toContain('That is 88 keys.')
  })

  it('says in plain words when the video is small', async () => {
    rememberVideo(ID, {
      title: 'Canon',
      source: { fileName: 'canon.mp4' },
      info: { ...INFO, height: 480 }
    })
    await show()
    expect(text()).toContain('This video is small (480 pixels high), so the keys and notes may be hard to read.')
  })

  it('says nothing about size for a video of 720 pixels or more', async () => {
    rememberVideo(ID, {
      title: 'Canon',
      source: { fileName: 'canon.mp4' },
      info: { ...INFO, height: 720 }
    })
    await show()
    expect(text()).not.toContain('This video is small')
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
    await act(async () => button('Pick the right hand colour')!.click())
    expect(cross()).not.toBeNull()
    expect(document.activeElement).toBe(cross())
    expect(text()).toContain(
      'Right hand: click a falling note in the picture, or move the cross onto one with the arrow keys and press Enter.'
    )
    expect(cross()?.getAttribute('aria-label')).toContain('press Enter')
  })

  it('moves with the arrow keys, ten pixels with Shift, and Enter picks the colour under it', async () => {
    await show()
    await act(async () => button('Pick the left hand colour')!.click())
    const start = Number(cross()!.getAttribute('data-x'))
    await key(cross()!, 'ArrowRight')
    expect(Number(cross()!.getAttribute('data-x'))).toBe(start + 1)
    await key(cross()!, 'ArrowRight', true)
    expect(Number(cross()!.getAttribute('data-x'))).toBe(start + 11)
    const y = Number(cross()!.getAttribute('data-y'))
    await key(cross()!, 'ArrowUp', true)
    expect(Number(cross()!.getAttribute('data-y'))).toBe(y - 10)
    clickColour = [30, 60, 190]
    await key(cross()!, 'Enter')
    // The 5 by 5 square is read around the cross.
    expect(lastRead).toEqual({ x: start + 11 - 2, y: y - 10 - 2 })
    const swatch = host.querySelector('[data-hand="left"]') as HTMLElement
    expect(swatch.textContent).toContain('Left hand')
    expect(swatch.querySelector('span[style]')?.getAttribute('style')).toContain('rgb(30, 60, 190)')
    expect(cross()).toBeNull()
    expect(document.activeElement).toBe(button('Pick the left hand colour'))
  })

  it('stays inside the picture', async () => {
    await show()
    await act(async () => button('Pick the right hand colour')!.click())
    for (let i = 0; i < 120; i++) await key(cross()!, 'ArrowLeft', true)
    expect(Number(cross()!.getAttribute('data-x'))).toBe(0)
  })

  it('stops with Escape and picks nothing', async () => {
    await show()
    await act(async () => button('Pick the right hand colour')!.click())
    await key(cross()!, 'Escape')
    expect(cross()).toBeNull()
    expect(text()).toContain('Right hand: not picked yet')
    expect(document.activeElement).toBe(button('Pick the right hand colour'))
  })
})

describe('Video calibration: asking for pictures', () => {
  it('keeps one request in flight and asks only for the latest moment afterwards', async () => {
    vi.useFakeTimers()
    let open!: () => void
    frameGate = new Promise<void>((resolve) => (open = resolve))
    await show(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(frames).toEqual([20])
    // Three moves of the slider while the first picture is still coming.
    for (const value of ['300', '400', '700']) {
      await setValue(input('Time in the video'), value)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400)
      })
    }
    expect(frameCalls).toBe(1)
    frameGate = undefined
    await act(async () => {
      open()
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(frames).toEqual([20, 70])
  })
})

describe('Video calibration: coming back from the scan', () => {
  it('starts from the saved marks, the key range and the hand colours', async () => {
    rememberCalibration(ID, {
      keyboard: { left: 20, right: 1800, top: 700, bottom: 1000 },
      firstPitch: 36,
      lastPitch: 96,
      hands: { right: [200, 30, 30], left: [30, 30, 200] }
    })
    await show()
    // The picture is half the video size.
    expect(slider('Keyboard left edge').getAttribute('aria-valuenow')).toBe('10')
    expect(slider('Keyboard right edge').getAttribute('aria-valuenow')).toBe('900')
    expect(slider('Keyboard top edge').getAttribute('aria-valuenow')).toBe('350')
    expect(slider('Keyboard bottom edge').getAttribute('aria-valuenow')).toBe('500')
    expect(input('61 keys').checked).toBe(true)
    expect(input('Lowest key').value).toBe('C2')
    expect(input('Highest key').value).toBe('C7')
    expect(host.querySelector('[data-hand="right"] span[style]')?.getAttribute('style')).toContain('rgb(200, 30, 30)')
    expect(host.querySelector('[data-hand="left"] span[style]')?.getAttribute('style')).toContain('rgb(30, 30, 200)')
    expect(button('Next: read the notes')?.getAttribute('aria-disabled')).toBe('false')
  })
})

describe('Video calibration: a hand colour that cannot work', () => {
  const pick = async (hand: 'right' | 'left', colour: [number, number, number], x = 100, y = 100): Promise<void> => {
    await act(async () => button(`Pick the ${hand} hand colour`)!.click())
    clickColour = colour
    await clickPicture(x, y)
  }

  it('refuses the colour of the picture background and says so', async () => {
    await show()
    await pick('right', [122, 92, 62])
    expect(text()).toContain('Right hand: not picked yet')
    expect(status()).toContain('That spot is the empty background behind the notes, not a note.')
    expect(status()).toContain('ring')
  })

  it('refuses white and black', async () => {
    await show()
    await pick('right', [250, 250, 250])
    expect(status()).toContain('white')
    expect(text()).toContain('Right hand: not picked yet')
    await pick('right', [4, 4, 4])
    expect(status()).toContain('black')
    expect(text()).toContain('Right hand: not picked yet')
  })

  it('refuses a colour too close to the other hand and asks for two different colours', async () => {
    await show()
    await pick('right', [200, 30, 30])
    await pick('left', [195, 35, 35])
    expect(status()).toContain('same colour as the right hand')
    expect(text()).toContain('Left hand: not picked yet')
    expect(text()).toContain('two different colours')
  })

  it('keeps the old colour when a new pick is refused, and accepts a good pick after', async () => {
    await show()
    await pick('right', [200, 30, 30])
    await pick('right', [250, 250, 250])
    expect(host.querySelector('[data-hand="right"] span[style]')?.getAttribute('style')).toContain('rgb(200, 30, 30)')
    await pick('right', [30, 160, 60])
    expect(host.querySelector('[data-hand="right"] span[style]')?.getAttribute('style')).toContain('rgb(30, 160, 60)')
  })

  it('says the app colours are fixed and the squares are the video colours', async () => {
    await show()
    expect(text()).not.toContain('The app will show it')
    await pick2()
    expect(text()).toContain('Right hand. This is the colour in the video.')
    expect(text()).toContain('Left hand. This is the colour in the video.')
  })
})

describe('Video calibration: the help and the words', () => {
  it('names the four blocks without numbers (the step is "Step 2 of 4"), and calls the screen Mark the keys', async () => {
    await show()
    const headings = [...host.querySelectorAll('h2')].map((h) => h.textContent)
    expect(headings).toEqual(['Put the box on the keys', 'Say which keys it shows', 'Pick the hand colours', 'Read the notes'])
    expect(text()).toContain('Step 2 of 4: Mark the keys')
    expect(host.querySelector('[id="calibrate-title"]')?.textContent ?? text()).toContain('Mark the keys')
    expect(text()).not.toContain('Mark the keyboard')
    expect(text()).not.toContain('Count the keys')
  })

  it('draws the 88, 76, 61 and 49 key choice as the shared segmented control, still real radio buttons', async () => {
    await show()
    const radios = [...host.querySelectorAll<HTMLInputElement>('fieldset input[type="radio"]')]
    const group = radios[0].closest('[class*="segmented"]') as HTMLElement
    expect(group).not.toBeNull()
    expect(group.querySelectorAll('input[type="radio"]')).toHaveLength(4)
    expect(radios.map((r) => r.labels?.[0]?.textContent)).toEqual(['88 keys', '76 keys', '61 keys', '49 keys'])
    expect(radios.map((r) => r.checked)).toEqual([true, false, false, false])
    // The chosen segment carries the ink class, the others do not.
    const on = (r: HTMLInputElement): boolean => (r.labels?.[0] as HTMLElement).className.includes('segmentOn')
    expect(radios.map(on)).toEqual([true, false, false, false])
    await act(async () => radios[2].click())
    expect(radios.map(on)).toEqual([false, false, true, false])
  })

  it('shows the key question as a visible legend and only the key count after it', async () => {
    await show()
    const legend = host.querySelector('legend') as HTMLElement
    expect(legend.textContent).toBe('How many keys does the video show?')
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/screens/VideoCalibrate.module.css'), 'utf8')
    const rule = (name: string): string => new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''
    // The legend is on the screen, not clipped away; the closed box has a marker and an underline.
    expect(rule('legend')).not.toContain('clip-path')
    expect(rule('summary')).toContain('underline')
    expect(css).toMatch(/\.summary::before\s*\{[^}]*content:/)
    // The preset labels stay on one line, all four in one segmented control.
    expect(rule('choice')).toContain('white-space: nowrap')
    expect(text()).toContain(
      'Check: each C label should sit on the white key just left of a pair of black keys, and the thin lines should match the key edges. If they drift apart, choose another number of keys or move the box.'
    )
    expect(text().indexOf('Check: each C label')).toBeLessThan(text().indexOf('That is 88 keys.'))
    // The two key fields are always on the screen, outside the closed help box.
    const details = host.querySelector('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(details.contains(input('Lowest key'))).toBe(false)
    expect(details.contains(input('Highest key'))).toBe(false)
    const summary = details.querySelector('summary') as HTMLElement
    expect(summary.textContent).toBe('How to choose the keys')
    expect(details.textContent).toContain(
      'Most videos show all 88 keys. If the keyboard is cut off, type the lowest and highest key you can see, like C2 and C7.'
    )
    expect(css).toMatch(/\.summary::before\s*\{[^}]*font-size:\s*var\(--text-/)
  })

  it('keeps the key fields and the help box as they are when a custom range is typed', async () => {
    await show()
    await setValue(input('Lowest key'), 'F1')
    const details = host.querySelector('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(details.contains(input('Lowest key'))).toBe(false)
    expect(input('Lowest key').value).toBe('F1')
  })

  it('does not interrupt typing with an alert for a bad range', async () => {
    await show()
    await setValue(input('Highest key'), 'Z9')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('says click, not focus, and where to move the moment slider', async () => {
    await show()
    expect(text()).not.toContain('focus one')
    expect(text()).toContain('click one')
    expect(text()).toContain('Move the slider until')
  })

  it('shows a bad range once, tied to both fields', async () => {
    await show()
    await setValue(input('Highest key'), 'Z9')
    const hits = host.textContent!.split('Type the lowest and highest key like A0 and C8').length - 1
    expect(hits).toBe(1)
    const problem = [...host.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Type the lowest and highest'))!
    expect(problem.id).not.toBe('')
    for (const label of ['Lowest key', 'Highest key']) {
      expect(input(label).getAttribute('aria-invalid')).toBe('true')
      expect(input(label).getAttribute('aria-describedby')).toBe(problem.id)
    }
    await act(async () => button('Next: read the notes')!.click())
    expect(host.textContent!.split('Type the lowest and highest key like A0 and C8').length - 1).toBe(1)
  })

  it('says under the button what is still missing', async () => {
    await show()
    expect(text()).toContain('Still to do: the right hand colour and the left hand colour')
    await pick2()
    expect(text()).not.toContain('Still to do')
  })

  it('gives the moment as a spoken value', async () => {
    await show()
    expect(input('Time in the video').getAttribute('aria-valuetext')).toBe('0:20 of 1:40')
  })
})

async function pick2(): Promise<void> {
  await act(async () => button('Pick the right hand colour')!.click())
  clickColour = [200, 30, 30]
  await clickPicture(100, 100)
  await act(async () => button('Pick the left hand colour')!.click())
  clickColour = [30, 30, 200]
  await clickPicture(200, 100)
}
