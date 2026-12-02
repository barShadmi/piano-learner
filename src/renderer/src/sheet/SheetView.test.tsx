// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { songToMusicXml } from '../../../shared/song/toMusicXml'
import type { Song } from '../../../shared/song/types'
import { SongClock } from '../falling/clock'
import SheetView from './SheetView'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A fake OpenSheetMusicDisplay: it records what the view asks of it, in order.
const fake = vi.hoisted(() => ({
  log: [] as string[],
  loadError: undefined as Error | undefined,
  options: undefined as unknown,
  rules: undefined as unknown,
  cursorEl: undefined as unknown as HTMLElement,
  // What the fake drawing reports: the system heights (in OSMD units) and one SVG element per staff to fade.
  systemHeights: [14.5],
  // The song step the fake cursor is on, and the first step of the drawing. Like OSMD, a render() leaves the cursor where it was.
  cursorAt: 0,
  windowBase: 0,
  staffEls: [] as Element[],
  // Every fake OSMD that was made (the view may make a second one to draw the next window ahead), and whether a frame callback is running.
  instances: [] as Array<{ cursorAt: number; windowBase: number }>,
  inTick: false,
  // When true, render() throws (a drawing that fails half way).
  renderThrows: false,
  // When true, the next cursor step throws once, then the flag clears itself.
  nextThrowsOnce: false,
  // When a number, this many cursor steps go through, then the one after throws once, then the field clears itself.
  nextThrowsAfter: undefined as number | undefined,
  // When true, every cursor step throws, until the flag is cleared by the test.
  nextAlwaysThrows: false
}))

vi.mock('opensheetmusicdisplay', () => {
  class FakeCursor {
    cursorElement = fake.cursorEl
    constructor(private readonly owner: { cursorAt: number; windowBase: number }) {}
    show() {
      fake.log.push('show')
    }
    next() {
      fake.log.push('next')
      if (fake.nextAlwaysThrows) throw new Error('next failed')
      if (fake.nextThrowsOnce) {
        fake.nextThrowsOnce = false
        throw new Error('next failed')
      }
      if (fake.nextThrowsAfter !== undefined) {
        if (fake.nextThrowsAfter === 0) {
          fake.nextThrowsAfter = undefined
          throw new Error('next failed')
        }
        fake.nextThrowsAfter--
      }
      fake.cursorAt = ++this.owner.cursorAt
    }
    reset() {
      fake.log.push('reset')
      fake.cursorAt = this.owner.cursorAt = this.owner.windowBase
    }
    Dispose() {
      fake.log.push('dispose-cursor')
    }
  }
  class OpenSheetMusicDisplay {
    cursorAt = 0
    windowBase = 0
    cursor = new FakeCursor(this)
    EngravingRules = { PageTopMargin: 5, PageTopMarginNarrow: 5 }
    constructor(private readonly drawn: HTMLElement, options: unknown) {
      fake.options = options
      fake.rules = this.EngravingRules
      fake.log.push('new')
      fake.instances.push(this)
    }
    load(xml: string): Promise<void> {
      fake.log.push(`load:${xml.startsWith('<?xml') ? 'xml' : 'other'}`)
      return fake.loadError ? Promise.reject(fake.loadError) : Promise.resolve()
    }
    zoom = 1
    setOptions(o: { drawFromMeasureNumber?: number; drawUpToMeasureNumber?: number }) {
      fake.log.push(`options:${o.drawFromMeasureNumber}-${o.drawUpToMeasureNumber}`)
      // One onset per bar in the long test song.
      this.windowBase = fake.windowBase = (o.drawFromMeasureNumber ?? 1) - 1
    }
    get GraphicSheet() {
      const notes = (el: Element) => [{ getSVGGElement: () => el }]
      return {
        MusicPages: [{ MusicSystems: fake.systemHeights.map((height) => ({ PositionAndShape: { Size: { height } } })) }],
        MeasureList: [
          fake.staffEls.map((el) => ({ staffEntries: [{ graphicalVoiceEntries: [{ notes: notes(el) }] }] }))
        ]
      }
    }
    render() {
      fake.log.push(fake.inTick ? 'render-in-tick' : 'render')
      if (fake.renderThrows) throw new Error('render failed')
      // The real drawing puts its SVG into the host.
      for (const el of fake.staffEls) this.drawn.append(el)
    }
    clear() {
      fake.log.push('clear')
    }
  }
  return { OpenSheetMusicDisplay }
})

const song: Song = {
  formatVersion: 1,
  id: 's',
  title: 'Test',
  keyFifths: 0,
  measures: [{ index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } }],
  tempos: [{ start: 0, bpm: 60 }],
  notes: [0, 1, 2, 3].map((start) => ({
    id: `n${start}`,
    pitch: 60 + start,
    start,
    duration: 1,
    hand: 'right' as const
  })),
  source: { kind: 'midi', fileName: 'x.mid' }
} as Song

let root: Root
let host: HTMLElement
let frames: Array<() => void>
let idle: Array<() => void>
let now = 0
let clock: SongClock

// One animation frame: runs the callbacks that were waiting.
async function frame() {
  const due = frames
  frames = []
  await act(async () => {
    due.forEach((f) => {
      fake.inTick = true
      try {
        f()
      } finally {
        fake.inTick = false
      }
    })
  })
}

// The browser's idle time: runs what was handed to requestIdleCallback, and lets the second drawing finish.
async function idleTime() {
  const due = idle
  idle = []
  await act(async () => {
    due.forEach((f) => f())
    await new Promise((r) => setTimeout(r, 0))
  })
}

// Idle time until nothing more is waiting (each idle callback does one load or one drawing).
async function settle() {
  for (let i = 0; i < 12 && idle.length > 0; i++) await idleTime()
}

async function show(
  s: Song = song,
  extra: { fadedHand?: 'right' | 'left'; onSystemHeight?: (px: number) => void; loopFromBar?: number; loopToBar?: number; learnActive?: boolean } = {}
) {
  await act(async () => {
    root.render(<SheetView song={s} clock={clock} {...extra} />)
  })
  // Let the dynamic import and the load promise finish.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

beforeEach(() => {
  fake.log = []
  fake.loadError = undefined
  fake.systemHeights = [14.5]
  fake.cursorAt = 0
  fake.windowBase = 0
  fake.staffEls = []
  fake.instances = []
  fake.renderThrows = false
  fake.nextThrowsOnce = false
  fake.nextThrowsAfter = undefined
  fake.nextAlwaysThrows = false
  idle = []
  vi.stubGlobal('requestIdleCallback', (f: () => void) => idle.push(f))
  vi.stubGlobal('cancelIdleCallback', () => {
    idle = []
  })
  fake.cursorEl = document.createElement('img')
  frames = []
  now = 0
  clock = new SongClock({ now: () => now })
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = []
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const box = (top: number, bottom: number): DOMRect => ({ top, bottom, height: bottom - top }) as DOMRect

describe('SheetView', () => {
  it('says the music is being drawn, then loads the MusicXML, draws it and shows the cursor', async () => {
    act(() => root.render(<SheetView song={song} clock={clock} />))
    expect(host.textContent).toContain('Drawing the music...')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(fake.log).toEqual(['new', 'load:xml', 'render', 'show'])
    expect(host.textContent).not.toContain('Drawing the music...')
  })

  it('turns off the title, the automatic resize and the cursor scrolling that OSMD does itself', async () => {
    await show()
    expect(fake.options).toMatchObject({ drawTitle: false, autoResize: false, followCursor: false, backend: 'svg', autoBeam: true })
  })

  it('is a named region that the keyboard can reach, so a keyboard user can scroll the music', async () => {
    await show()
    const wrap = host.querySelector('[data-sheet]')!
    expect(wrap.getAttribute('tabindex')).toBe('0')
    expect(wrap.getAttribute('role')).toBe('region')
    expect(wrap.getAttribute('aria-label')).toBe('Sheet music')
  })

  it('draws the cursor band pale, so the note under it can still be seen', async () => {
    await show()
    const options = fake.options as { cursorsOptions: Array<{ alpha: number }> }
    expect(options.cursorsOptions[0].alpha).toBeLessThanOrEqual(0.2)
  })

  it('takes away the empty space OSMD leaves above the first line', async () => {
    await show()
    expect(fake.rules).toMatchObject({ PageTopMargin: 0, PageTopMarginNarrow: 0 })
  })

  it('moves the cursor one step at a time, in order, as the clock passes each onset', async () => {
    expect(songToMusicXml(song).onsets).toEqual([0, 1, 2, 3])
    await show()
    fake.log = []
    now = 0
    clock.seek(0)
    await frame()
    expect(fake.log).toEqual([])
    // 60 bpm: 2 s is beat 2, the third onset.
    clock.seek(2)
    await frame()
    expect(fake.log).toEqual(['next', 'next'])
    clock.seek(3.5)
    await frame()
    expect(fake.log).toEqual(['next', 'next', 'next'])
  })

  it('never goes past the last onset', async () => {
    await show()
    fake.log = []
    clock.seek(500)
    await frame()
    expect(fake.log).toEqual(['next', 'next', 'next'])
  })

  it('goes back to the start and steps forward again after a seek backward', async () => {
    await show()
    clock.seek(3)
    await frame()
    fake.log = []
    clock.seek(1)
    await frame()
    expect(fake.log).toEqual(['reset', 'next'])
  })

  it('stays on the first step in the lead-in before the song starts', async () => {
    await show()
    fake.log = []
    clock.seek(-2)
    await frame()
    expect(fake.log).toEqual([])
  })

  it('stops the loop and clears the drawing when it is closed', async () => {
    await show()
    fake.log = []
    act(() => root.unmount())
    // The cursor picture is removed from the page, then the drawing is cleared.
    expect(fake.log).toEqual(['dispose-cursor', 'clear'])
    expect(frames).toEqual([])
    // Make a new root so afterEach can unmount it.
    root = createRoot(host)
  })

  it('has no live region while the music is drawn, and the failure is an alert', async () => {
    act(() => root.render(<SheetView song={song} clock={clock} />))
    expect(host.querySelector('[role="status"]')).toBeNull()
    expect(host.querySelector('[data-sheet]')!.getAttribute('aria-busy')).toBe('true')
    fake.loadError = new Error('bad xml')
    await show({ ...song, id: 'bad' })
    expect(host.querySelector('[role="status"]')).toBeNull()
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('The music could not be drawn.')
  })

  it('says the music could not be drawn when the load fails, and never leaves a blank box', async () => {
    fake.loadError = new Error('bad xml')
    await show()
    expect(host.textContent).toContain('The music could not be drawn.')
    expect(host.textContent).not.toContain('Drawing the music...')
    expect(fake.log).not.toContain('show')
  })

  it('draws again when the song changes', async () => {
    await show()
    fake.log = []
    await show({ ...song, id: 'other', title: 'Other' })
    expect(fake.log.filter((l) => l === 'render')).toHaveLength(1)
    expect(fake.log.slice(0, 2)).toEqual(['dispose-cursor', 'clear'])
  })

  it('scrolls so the cursor stays in view, smoothly unless the person asked for less motion', async () => {
    const scrollTo = vi.fn()
    const wrapBox = () => host.querySelector('[data-sheet]') as HTMLElement
    for (const [reduced, behavior] of [
      [false, 'smooth'],
      [true, 'auto']
    ] as const) {
      scrollTo.mockClear()
      vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
      await show({ ...song, id: `scroll-${behavior}` })
      const wrap = wrapBox()
      wrap.scrollTo = scrollTo
      wrap.getBoundingClientRect = () => box(100, 500)
      // The cursor is below the bottom edge of the sheet area.
      fake.cursorEl.getBoundingClientRect = () => box(600, 700)
      clock.seek(1)
      await frame()
      expect(scrollTo).toHaveBeenCalledTimes(1)
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior }))
    }
  })

  it('does not scroll while the cursor is inside the sheet area', async () => {
    const scrollTo = vi.fn()
    await show()
    const wrap = host.querySelector('[data-sheet]') as HTMLElement
    wrap.scrollTo = scrollTo
    wrap.getBoundingClientRect = () => box(100, 500)
    fake.cursorEl.getBoundingClientRect = () => box(250, 300)
    clock.seek(1)
    await frame()
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('reads the sheet area rectangle once, not on every cursor step, and again after a scroll', async () => {
    await show()
    const wrap = host.querySelector('[data-sheet]') as HTMLElement
    const read = vi.fn(() => box(100, 500))
    wrap.getBoundingClientRect = read
    fake.cursorEl.getBoundingClientRect = () => box(250, 300)
    for (const s of [1, 2, 3]) {
      clock.seek(s)
      await frame()
    }
    expect(read).toHaveBeenCalledTimes(1)
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    clock.seek(0)
    await frame()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('tells how tall one system is, in pixels, once the music is drawn', async () => {
    fake.systemHeights = [13, 14.5]
    const heights: number[] = []
    await show(song, { onSystemHeight: (px) => heights.push(px) })
    expect(heights).toEqual([145])
  })

  it('fades the staff of the other hand, and moves the fade without drawing the music again', async () => {
    const right = document.createElement('div')
    const left = document.createElement('div')
    fake.staffEls = [right, left]
    await show(song, { fadedHand: 'left' })
    expect(left.hasAttribute('data-faded')).toBe(true)
    expect(right.hasAttribute('data-faded')).toBe(false)
    fake.log = []
    await show(song, { fadedHand: 'right' })
    expect(right.hasAttribute('data-faded')).toBe(true)
    expect(left.hasAttribute('data-faded')).toBe(false)
    expect(fake.log).not.toContain('render')
    await show(song, {})
    expect(right.hasAttribute('data-faded')).toBe(false)
  })
  it('takes the alert away on the next frame when a cursor step of a short song failed once', async () => {
    await show()
    fake.nextThrowsOnce = true
    clock.seek(1) // the cursor must step from 0 to 1: that step throws
    await frame()
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('The music could not be drawn.')
    // The next frame steps the cursor, and that works: the alert goes.
    await frame()
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(fake.cursorAt).toBe(1)
  })

  it('puts a short song cursor back on the first step after a failed step, so the next frame ends on the right step', async () => {
    await show()
    // Three steps are wanted (0 to 3). The first goes through, the second throws.
    fake.nextThrowsAfter = 1
    clock.seek(3)
    await frame()
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    // The next frame steps from the start again: the cursor ends on step 3, not past it.
    await frame()
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(fake.cursorAt).toBe(3)
  })

  it('walks a short song cursor at most twice for a target whose steps keep failing, not on every frame', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await show()
    fake.nextAlwaysThrows = true
    fake.log = []
    clock.seek(3)
    await frame()
    // The first walk failed at its first step. The next frame retries once, and that fails too.
    await frame()
    expect(fake.log.filter((l) => l === 'next')).toHaveLength(2)
    fake.log = []
    // Then the target is skipped: frames at the same target make no walk at all.
    for (let i = 0; i < 3; i++) await frame()
    expect(fake.log.filter((l) => l === 'next')).toHaveLength(0)
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    expect(logged).toHaveBeenCalledTimes(1)
    logged.mockRestore()
  })

  it('tries a short song cursor again when the target moves on, and clears the alert once a step works', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await show()
    fake.nextAlwaysThrows = true
    clock.seek(3)
    await frame()
    fake.log = []
    // A new target: the walk is tried again, and the step fails again.
    clock.seek(2)
    await frame()
    expect(fake.log.filter((l) => l === 'next')).toHaveLength(1)
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    // The steps work again: the next new target walks the cursor there and the alert goes.
    fake.nextAlwaysThrows = false
    clock.seek(3)
    await frame()
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(fake.cursorAt).toBe(3)
    logged.mockRestore()
  })

  describe('a long song', () => {
    // 40 bars of 4 beats at 60 bpm, one note per bar: bar b starts at second 4 * b and is cursor step b.
    const long: Song = {
      ...song,
      id: 'long',
      measures: Array.from({ length: 40 }, (_, i) => ({ index: i, start: i * 4, timeSignature: { beats: 4, beatUnit: 4 } })),
      notes: Array.from({ length: 40 }, (_, i) => ({ id: `l${i}`, pitch: 60, start: i * 4, duration: 4, hand: 'right' as const }))
    } as Song

    it('draws only the bars around the cursor, and loads the whole song once', async () => {
      await show(long)
      expect(fake.log).toEqual(['new', 'load:xml', 'options:1-16', 'render', 'reset', 'show'])
    })

    it('opens in the middle of a long song with the cursor on the clock position, not on the first step', async () => {
      clock.seek(4 * 20) // bar 20: the window is bars 12 to 31
      await show(long)
      expect(fake.log.slice(0, 5)).toEqual(['new', 'load:xml', 'options:13-32', 'render', 'reset'])
      await frame()
      expect(fake.cursorAt).toBe(20)
    })

    it('does not let OSMD put the cursor back where it was before a render', async () => {
      await show(long)
      expect((fake.rules as { RestoreCursorAfterRerender?: boolean }).RestoreCursorAfterRerender).toBe(false)
    })

    it('draws a short song whole, with no window asked for', async () => {
      await show()
      expect(fake.log.some((l) => l.startsWith('options:'))).toBe(false)
    })

    it('stays on the same drawing while the cursor moves inside the window', async () => {
      await show(long)
      fake.log = []
      clock.seek(4 * 7) // bar 7: the same window of 8 bars
      await frame()
      expect(fake.log).toEqual(Array(7).fill('next'))
    })

    it('draws the next window when the cursor leaves it, and puts the cursor on its step again', async () => {
      await show(long)
      fake.log = []
      clock.seek(4 * 20) // bar 20: the window is bars 12 to 31 (measures 13 to 32)
      await frame()
      // Step 12 is the first step of the new window, so the cursor goes on 8 steps.
      expect(fake.log).toEqual(['options:13-32', 'render-in-tick', 'reset', 'show', ...Array(8).fill('next')])
    })

    it('loads the second OSMD in idle time soon after the first drawing, so the load does not come near a boundary', async () => {
      await show(long)
      expect(fake.instances).toHaveLength(1)
      expect(idle).toHaveLength(1)
      await idleTime()
      expect(fake.instances).toHaveLength(2)
      expect(fake.log.filter((l) => l === 'load:xml')).toHaveLength(2)
      // The first idle callback only loads the song into the second OSMD; nothing is drawn yet.
      expect(fake.log.filter((l) => l.startsWith('render'))).toEqual(['render'])
    })

    it('does not make a second OSMD for a short song', async () => {
      await show()
      expect(idle).toHaveLength(0)
      expect(fake.instances).toHaveLength(1)
    })

    it('draws the next windows ahead in idle time while the clock is stopped, so the run never has to', async () => {
      await show(long)
      await settle()
      // Every window of the 40 bars that comes after the first (4 of them), all before the song runs.
      expect(fake.log).toContain('options:5-24')
      expect(fake.log).toContain('options:13-32')
      expect(fake.log).toContain('options:29-40')
      expect(fake.log.filter((l) => l === 'render')).toHaveLength(5)
      expect(fake.log).not.toContain('render-in-tick')
      expect(fake.instances).toHaveLength(5)
    })

    it('keeps at most 6 windows in memory however long the song is', async () => {
      const huge: Song = {
        ...long,
        id: 'huge',
        measures: Array.from({ length: 120 }, (_, i) => ({ index: i, start: i * 4, timeSignature: { beats: 4, beatUnit: 4 } })),
        notes: Array.from({ length: 120 }, (_, i) => ({ id: `h${i}`, pitch: 60, start: i * 4, duration: 4, hand: 'right' as const }))
      } as Song
      await show(huge)
      await settle()
      for (const bar of [9, 17, 25, 33, 41]) {
        clock.seek(4 * bar)
        await frame()
        await settle()
      }
      expect(fake.instances.length).toBeLessThanOrEqual(6)
      expect(host.querySelectorAll('[data-sheet] > div').length).toBeLessThanOrEqual(6)
    })

    it('does not draw a far window while the clock runs: only the next one, a few bars before the boundary', async () => {
      await show(long)
      clock.play()
      now += 50 // the clock has moved since the last frame: it is running, not stuck
      await frame()
      await settle()
      fake.log = []
      now += 3000 // bar 0, still running
      await frame()
      await settle()
      expect(fake.log.filter((l) => l.startsWith('render'))).toEqual([])
      now += 1000 // 4 s: bar 1; the boundary is at bar 8, drawing starts at bar 4
      await frame()
      await settle()
      expect(fake.log.filter((l) => l.startsWith('render'))).toEqual([])
      now += 12000 // bar 4
      await frame()
      await settle()
      expect(fake.log.filter((l) => l === 'render')).toHaveLength(1)
      expect(fake.log).toContain('options:5-24')
      expect(fake.log).not.toContain('render-in-tick')
    })

    it('swaps to the window drawn ahead at the boundary: the tick only steps the cursor', async () => {
      await show(long)
      await settle()
      fake.log = []
      clock.seek(4 * 8) // bar 8: the window changes
      await frame()
      // The new window starts at bar 4: the cursor goes on 4 steps. Nothing is drawn or cleared in the tick.
      expect(fake.log).toEqual(['reset', 'show', ...Array(4).fill('next')])
      expect(fake.cursorAt).toBe(8)
      // One host is visible, the others are hidden; the one that was visible is now a spare.
      const hosts = host.querySelectorAll('[data-sheet] > div')
      expect([...hosts].filter((h) => !h.hasAttribute('data-spare'))).toHaveLength(1)
      expect(hosts[0].hasAttribute('data-spare')).toBe(true)
    })

    it('draws into the visible host after a swap and a new drawing (theme, width or song change)', async () => {
      await show(long)
      await settle()
      clock.seek(4 * 8)
      await frame()
      const mark = document.createElement('div')
      fake.staffEls = [mark]
      await show({ ...long, id: 'long-again' })
      const hosts = [...host.querySelectorAll('[data-sheet] > div')]
      expect(hosts.filter((h) => h.hasAttribute('data-spare'))).toHaveLength(0)
      expect(mark.parentElement!.hasAttribute('data-spare')).toBe(false)
    })

    it('hides the swapped-out host from the accessibility tree and from focus', async () => {
      await show(long)
      await settle()
      clock.seek(4 * 8)
      await frame()
      const spareHost = host.querySelector('[data-sheet] > div[data-spare]')!
      expect(spareHost.getAttribute('aria-hidden')).toBe('true')
      expect(spareHost.hasAttribute('inert')).toBe(true)
    })

    it('draws on the spot when the cursor jumps to a window that was not drawn ahead', async () => {
      await show(long)
      fake.log = []
      clock.seek(4 * 20)
      await frame()
      expect(fake.log).toEqual(['options:13-32', 'render-in-tick', 'reset', 'show', ...Array(8).fill('next')])
      expect(fake.cursorAt).toBe(20)
    })

    it('draws the earlier window again after a seek back, without loading the song again', async () => {
      await show(long)
      clock.seek(4 * 30)
      await frame()
      fake.log = []
      clock.seek(4 * 2)
      await frame()
      expect(fake.log.filter((l) => l === 'load:xml')).toHaveLength(0)
      expect(fake.log.slice(0, 4)).toEqual(['options:1-16', 'render-in-tick', 'reset', 'show'])
      expect(fake.log.filter((l) => l === 'next')).toHaveLength(2)
    })

    it('restarts a loop of bars 2 to 30 with a swap: no drawing in the tick, however many windows the run passed', async () => {
      await show(long, { loopFromBar: 1, loopToBar: 29 })
      await settle()
      clock.play()
      for (let bar = 1; bar <= 29; bar++) {
        now += 4000
        await frame()
        await settle()
      }
      expect(fake.log).not.toContain('render-in-tick')
      // The loop jumps back to bar 2 (0-based bar 1).
      fake.log = []
      clock.seek(4 * 1)
      await frame()
      expect(fake.log).not.toContain('render-in-tick')
      expect(fake.log).not.toContain('render')
      expect(fake.cursorAt).toBe(1)
      expect(fake.instances.length).toBeLessThanOrEqual(6)
    })

    it('draws no window that starts past the loop end (loop bars 2 to 30 never reaches the window of bars 28 to 39)', async () => {
      await show(long, { loopFromBar: 1, loopToBar: 29 })
      await settle()
      clock.seek(4 * 24)
      await frame()
      await settle()
      // Measures are numbered from 1: bars 28 to 39 are measures 29 to 40.
      expect(fake.log).not.toContain('options:29-40')
    })

    it('draws the loop start window in idle time, ahead of the loop end, when a loop is turned on far from it', async () => {
      clock.seek(4 * 24)
      await show(long, { loopFromBar: 1, loopToBar: 39 })
      await settle()
      clock.play()
      fake.log = []
      for (let bar = 25; bar <= 39; bar++) {
        now += 4000
        await frame()
        await settle()
      }
      expect(fake.log).not.toContain('render-in-tick')
      fake.log = []
      clock.seek(4 * 1)
      await frame()
      expect(fake.log).not.toContain('render-in-tick')
    })

    it('draws on the spot, not from the half-drawn spare, when drawing ahead throws', async () => {
      await show(long)
      fake.renderThrows = true
      await settle()
      fake.renderThrows = false
      fake.log = []
      clock.seek(4 * 8)
      await frame()
      expect(fake.log).toEqual(['options:5-24', 'render-in-tick', 'reset', 'show', ...Array(4).fill('next')])
      expect(fake.cursorAt).toBe(8)
    })

    it('says the music could not be drawn when the swap or the drawing in a frame throws, keeps asking for frames, and leaves the cursor alone on that window', async () => {
      await show(long)
      fake.renderThrows = true
      clock.seek(4 * 20) // not drawn ahead: the frame draws on the spot, and that throws
      await frame()
      expect(host.querySelector('[role="alert"]')!.textContent).toContain('The music could not be drawn.')
      expect(frames).toHaveLength(1)
      // The window is not tried again, and the cursor does not move over the old drawing.
      fake.renderThrows = false
      fake.log = []
      await frame()
      expect(frames).toHaveLength(1)
      expect(fake.log).toEqual([])
      // Another window is drawn again and the cursor follows.
      clock.seek(4 * 32)
      await frame()
      expect(fake.cursorAt).toBe(32)
    })

    it('logs a window that could not be drawn once, with the window and the error', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
      await show(long)
      fake.renderThrows = true
      clock.seek(4 * 20)
      await frame()
      await frame()
      await frame()
      expect(logged).toHaveBeenCalledTimes(1)
      expect(logged.mock.calls[0][0]).toBe('Sheet window could not be drawn')
      expect(logged.mock.calls[0][1]).toBe('12-31')
      expect((logged.mock.calls[0][2] as Error).message).toBe('render failed')
      logged.mockRestore()
    })

    it('does not draw the same failing window or move the cursor again on every frame, and tries again when the cursor needs another window', async () => {
      await show(long)
      fake.renderThrows = true
      clock.seek(4 * 20)
      await frame()
      fake.log = []
      await frame()
      await frame()
      await frame()
      expect(fake.log.filter((entry) => entry === 'render-in-tick')).toHaveLength(0)
      expect(host.querySelector('[role="alert"]')).not.toBeNull()
      // Another window is needed: it is tried, and when it draws the alert goes.
      fake.renderThrows = false
      clock.seek(4 * 32)
      await frame()
      expect(host.querySelector('[role="alert"]')).toBeNull()
    })

    it('takes the alert away when the cursor goes back into the window that is still drawn', async () => {
      await show(long)
      fake.renderThrows = true
      clock.seek(4 * 20)
      await frame()
      expect(host.querySelector('[role="alert"]')).not.toBeNull()
      fake.renderThrows = false
      clock.seek(0)
      await frame()
      expect(host.querySelector('[role="alert"]')).toBeNull()
    })

    describe('a wait for a key (the clock is playing but not moving)', () => {
      let perf = 0
      beforeEach(() => {
        perf = 0
        vi.spyOn(performance, 'now').mockImplementation(() => perf)
      })
      afterEach(() => {
        vi.restoreAllMocks()
      })

      it('does not count as stopped for drawing until the clock has been stuck for 1.5 s', async () => {
        clock.play()
        await show(long)
        await frame() // the first frame: the clock has not moved since the view started
        perf = 1000
        await frame()
        await settle()
        expect(fake.log.filter((l) => l.startsWith('render'))).toEqual(['render'])
        perf = 1600
        await frame() // stuck for 1.6 s now: the next windows are drawn ahead
        await settle()
        expect(fake.log).toContain('options:5-24')
        expect(fake.log).toContain('options:13-32')
      })

      it('treats a paused clock as running while Learn is active, until it has stood still for 1.5 s', async () => {
        clock.play()
        await show(long, { learnActive: true })
        await frame()
        clock.pause() // Learn waiting for a key pauses the clock like this
        perf = 1000
        await frame()
        await settle()
        expect(fake.log.filter((l) => l.startsWith('render'))).toEqual(['render'])
        perf = 1600
        await frame()
        await settle()
        expect(fake.log).toContain('options:5-24')
      })

      it('treats a paused clock as stopped at once when Learn is not active', async () => {
        clock.play()
        await show(long)
        await frame()
        clock.pause()
        perf = 100
        await frame()
        await settle()
        expect(fake.log).toContain('options:5-24')
        expect(fake.log).toContain('options:13-32')
      })

      it('starts counting again when the clock moves', async () => {
        clock.play()
        await show(long)
        await frame()
        perf = 1000
        await frame()
        now += 50 // the clock moves: the 1 s of waiting is forgotten
        perf = 1600
        await frame()
        perf = 2400
        await frame()
        await settle()
        expect(fake.log.filter((l) => l.startsWith('render'))).toEqual(['render'])
      })
    })

    it('keeps the faded hand after the window is drawn again', async () => {
      const right = document.createElement('div')
      const left = document.createElement('div')
      fake.staffEls = [right, left]
      await show(long, { fadedHand: 'left' })
      left.removeAttribute('data-faded')
      clock.seek(4 * 20)
      await frame()
      expect(left.hasAttribute('data-faded')).toBe(true)
    })
  })
})
