// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimedNotes } from '../../../shared/timedNotes'
import FallingNotes from './FallingNotes'
import { SongClock } from './clock'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A fake Pixi: it only counts what the view makes and destroys.
const pixi = vi.hoisted(() => ({ apps: 0, destroyed: 0, containers: 0, containersDestroyed: 0, roundRects: 0 }))
vi.mock('pixi.js/unsafe-eval', () => ({}))
vi.mock('pixi.js', () => {
  class Node {
    children: unknown[] = []
    visible = true
    x = 0
    y = 0
    alpha = 1
    addChild(...c: unknown[]) {
      this.children.push(...c)
    }
    destroy() {}
  }
  class Container extends Node {
    constructor() {
      super()
      pixi.containers++
    }
    destroy() {
      pixi.containersDestroyed++
    }
  }
  class Graphics extends Node {
    clear() {
      return this
    }
    rect() {
      return this
    }
    roundRect() {
      // One rounded rectangle per note drawn: counts how often a note is drawn again.
      pixi.roundRects++
      return this
    }
    fill() {
      return this
    }
    stroke() {
      return this
    }
    moveTo() {
      return this
    }
    lineTo() {
      return this
    }
  }
  class BitmapText extends Node {
    width = 8
    text = ''
    tint = 0
    style = { fontSize: 0 }
    anchor = { set() {} }
  }
  class Application {
    canvas = document.createElement('canvas')
    stage = new Node()
    renderer = { resolution: 1, resize() {} }
    async init() {
      pixi.apps++
    }
    render() {}
    destroy() {
      pixi.destroyed++
    }
  }
  return { Application, BitmapFont: { install() {} }, BitmapText, Container, Graphics }
})

const timedOf = (starts: number[]): TimedNotes => ({
  notes: starts.map((s, i) => ({ id: `n${i}`, pitch: 60 + i, hand: 'right' as const, startS: s, endS: s + 1 })),
  maxDurationS: 1
})

let root: Root
let host: HTMLElement
let clock: SongClock
const onSounding = vi.fn()

async function show(timed: TimedNotes, c: SongClock = clock) {
  await act(async () => {
    root.render(<FallingNotes timed={timed} clock={c} onSounding={onSounding} endS={100} onEnd={() => {}} />)
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

beforeEach(() => {
  pixi.apps = 0
  pixi.destroyed = 0
  pixi.containers = 0
  pixi.containersDestroyed = 0
  pixi.roundRects = 0
  onSounding.mockClear()
  const s = document.documentElement.style
  for (const [k, v] of Object.entries({
    '--hand-right': '#ff0000',
    '--hand-left': '#0000ff',
    '--surface': '#ffffff',
    '--text': '#000000',
    '--border': '#cccccc',
    '--radius-1': '4px',
    '--font-sans': 'sans-serif',
    '--text-md': '16px',
    '--text-sm': '12px',
    '--space-1': '4px',
    '--space-2': '8px'
  })) {
    s.setProperty(k, v)
  }
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  clock = new SongClock()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('FallingNotes', () => {
  it('creates the Pixi app once and keeps it when the notes change', async () => {
    await show(timedOf([0, 1, 2]))
    expect(pixi.apps).toBe(1)
    await show(timedOf([0, 1, 2, 3, 4]))
    await show(timedOf([5]))
    expect(pixi.apps).toBe(1)
    expect(pixi.destroyed).toBe(0)
  })

  it('makes a fresh pool of note objects when the notes change, and frees the old one', async () => {
    await show(timedOf([0, 1, 2]))
    const made = pixi.containers
    expect(pixi.containersDestroyed).toBe(0)
    await show(timedOf([0, 1, 2, 3]))
    expect(pixi.containers).toBeGreaterThan(made)
    expect(pixi.containersDestroyed).toBeGreaterThan(0)
  })

  it('does not rebuild anything for the same notes', async () => {
    const timed = timedOf([0, 1, 2])
    await show(timed)
    const made = pixi.containers
    await show(timed)
    expect(pixi.containers).toBe(made)
  })

  it('destroys the app when it is closed, and makes a new one for a new clock', async () => {
    const timed = timedOf([0, 1])
    await show(timed)
    await show(timed, new SongClock())
    expect(pixi.apps).toBe(2)
    expect(pixi.destroyed).toBe(1)
    act(() => root.unmount())
    expect(pixi.destroyed).toBe(2)
    root = createRoot(host)
  })

  it('writes the longest gap between two frames of each 500 ms window as data-max-frame-ms, next to data-fps', async () => {
    const waiting: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => waiting.push(f))
    let t = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => t)
    await show(timedOf([0, 1, 2]))
    const wrap = host.querySelector('[data-frames]')!
    // Frames every 16 ms, except one stall of 120 ms, then enough frames to close the 500 ms window.
    const gaps = [16, 16, 120, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16]
    for (const gap of gaps) {
      t += gap
      const f = waiting.splice(0)
      f.forEach((cb) => cb())
    }
    expect(wrap.getAttribute('data-max-frame-ms')).toBe('120')
    // The next window starts again: with only steady frames it reads 16.
    for (let i = 0; i < 40; i++) {
      t += 16
      waiting.splice(0).forEach((cb) => cb())
    }
    expect(wrap.getAttribute('data-max-frame-ms')).toBe('16')
    vi.mocked(performance.now).mockRestore()
  })
  it('a resize makes every visible note draw again once, also while the clock is paused', async () => {
    const due: Array<() => void> = []
    let resized: (() => void) | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) {
        resized = cb
      }
      observe() {}
      disconnect() {}
    })
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => {
      due.push(f)
      return due.length
    })
    const runFrame = (): void => {
      due.splice(0).forEach((f) => f())
    }
    // The clock is paused at song time 0, so nothing moves between frames.
    await show(timedOf([0, 1, 2]))
    runFrame()
    const drawn = pixi.roundRects
    expect(drawn).toBe(3)
    runFrame()
    expect(pixi.roundRects).toBe(drawn)
    await act(async () => {
      resized!()
    })
    runFrame()
    expect(pixi.roundRects).toBe(drawn + 3)
    runFrame()
    expect(pixi.roundRects).toBe(drawn + 3)
  })
})
