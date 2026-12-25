// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClickEvent } from '../../../shared/audio'
import type { Song } from '../../../shared/song'
import { SongClock } from '../falling/clock'
import type { Activity } from './playState'
import { useClicks } from './useClicks'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Four bars of 4/4, two seconds each (a beat is 0.5 s). The first note is in bar 1 (at 2 s).
const SONG = {
  id: 'clicks-song',
  measures: [0, 1, 2, 3].map((i) => ({ index: i, start: i * 4, timeSignature: { beats: 4, beatUnit: 4 } }))
} as unknown as Song

interface Settings {
  measureStarts: number[]
  endS: number
  speed: number
  span: { startS: number; endS: number }
  looping: boolean
  matchNotes: Array<{ startS: number }>
  practiceStart: number
}
const BASE_SETTINGS: Settings = {
  measureStarts: [0, 2, 4, 6],
  endS: 8,
  speed: 1,
  span: { startS: 2, endS: 6 },
  looping: false,
  matchNotes: [{ startS: 2 }, { startS: 3 }],
  practiceStart: 0
}
interface Props {
  settings: Settings
  activity: Activity
  round: number
}

let root: Root
let host: HTMLElement
let clock: SongClock
let sent: ClickEvent[][]
let stops: number
let api: ReturnType<typeof useClicks>
let props: Props

function Harness(p: Props) {
  const clicks = useClicks({ clock, settings: p.settings as never, song: SONG, activity: p.activity, round: p.round })
  useEffect(() => {
    api = clicks
  })
  return null
}
const render = async (over: Partial<Props> = {}): Promise<void> => {
  props = { ...props, ...over }
  await act(async () => {
    root.render(<Harness {...props} />)
  })
}

beforeEach(() => {
  localStorage.clear()
  sent = []
  stops = 0
  clock = new SongClock({ now: () => 0 })
  clock.seek(0)
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    clicks: {
      play: (events: ClickEvent[]) => {
        sent.push(events)
        return Promise.resolve({ ok: true })
      },
      stop: () => {
        stops++
        return Promise.resolve({ ok: true })
      }
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  props = { settings: BASE_SETTINGS, activity: 'idle', round: 1 }
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete (window as unknown as { pianoLearner?: unknown }).pianoLearner
})

describe('useClicks: the count-in', () => {
  it('starts the clock 0.3 s before the first click and sends one 4/4 bar at 50% speed', async () => {
    await render({ settings: { ...BASE_SETTINGS, speed: 0.5 } })
    let second: number | undefined
    act(() => {
      second = api.startWithCountIn()
    })
    // The count-in is bar 0: clicks at 0, 0.5, 1, 1.5 song seconds. The run starts at -0.3.
    expect(second).toBeCloseTo(-0.3)
    expect(sent).toHaveLength(1)
    // From -0.3 at half speed: (0.3 / 0.5) s = 600 ms, then 1000 ms apart.
    expect(sent[0]).toEqual([
      { timeMs: 600, accent: true },
      { timeMs: 1600, accent: false },
      { timeMs: 2600, accent: false },
      { timeMs: 3600, accent: false }
    ])
  })

  it('keeps an earlier practice start', async () => {
    await render({ settings: { ...BASE_SETTINGS, practiceStart: -1 } })
    let second: number | undefined
    act(() => {
      second = api.startWithCountIn()
    })
    expect(second).toBe(-1)
    expect(sent[0][0]).toEqual({ timeMs: 1000, accent: true })
  })

  it('counts in before the loop section when the loop is on', async () => {
    await render({ settings: { ...BASE_SETTINGS, looping: true, span: { startS: 4, endS: 8 }, matchNotes: [{ startS: 4.5 }], practiceStart: 3 } })
    let second: number | undefined
    act(() => {
      second = api.startWithCountIn()
    })
    // Anchor bar 2 (starts at 4): clicks at 2, 2.5, 3, 3.5. Start at 1.7.
    expect(second).toBeCloseTo(1.7)
    expect(sent[0]).toHaveLength(4)
    expect(sent[0][0]).toEqual({ timeMs: 300, accent: true })
  })

  it('does nothing when the count-in is off, and the switch is remembered', async () => {
    await render()
    act(() => api.setCountIn(false))
    let second: number | undefined = 5
    act(() => {
      second = api.startWithCountIn()
    })
    expect(second).toBeUndefined()
    expect(sent).toHaveLength(0)
    expect(api.clickSettings.countIn).toBe(false)
    expect(JSON.parse(localStorage.getItem('pianoLearner.clickSettings') ?? '{}')).toEqual({ countIn: false, metronome: false })
  })

  it('does nothing when the engine has no clicks (an old engine)', async () => {
    ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {}
    await render()
    let second: number | undefined = 5
    act(() => {
      second = api.startWithCountIn()
    })
    expect(second).toBeUndefined()
  })

  it('does nothing when no note is to be practised', async () => {
    await render({ settings: { ...BASE_SETTINGS, matchNotes: [] } })
    let second: number | undefined = 5
    act(() => {
      second = api.startWithCountIn()
    })
    expect(second).toBeUndefined()
  })

  it('carries the metronome clicks after the count-in when asked, and the metronome effect does not send them again', async () => {
    await render()
    act(() => api.setMetronome(true))
    act(() => {
      api.startWithCountIn(true)
    })
    // Start at -0.3: the count-in beats (0..1.5), then every beat from bar 1 (2 s) to the end (8 s).
    expect(sent).toHaveLength(1)
    expect(sent[0].length).toBe(4 + 12)
    await render({ activity: 'watch' })
    expect(sent).toHaveLength(1)
  })

  it('a count-in for Learn carries no metronome even when the metronome is on', async () => {
    await render()
    act(() => api.setMetronome(true))
    act(() => {
      api.startWithCountIn()
    })
    expect(sent[0]).toHaveLength(4)
    await render({ activity: 'learn' })
    expect(sent).toHaveLength(1)
  })
})

describe('useClicks: the metronome', () => {
  it('sends a click on every beat from the clock to the end of the song when Play along runs', async () => {
    await render()
    act(() => api.setMetronome(true))
    clock.seek(4)
    await render({ activity: 'watch' })
    // Bars 2 and 3: 8 beats, the first of each bar accented, time 0 = now.
    expect(sent).toHaveLength(1)
    expect(sent[0]).toHaveLength(8)
    expect(sent[0][0]).toEqual({ timeMs: 0, accent: true })
    expect(sent[0][1]).toEqual({ timeMs: 500, accent: false })
  })

  it('sends nothing in Listen, Learn or idle', async () => {
    await render()
    act(() => api.setMetronome(true))
    for (const activity of ['listen', 'learn', 'idle', 'paused', 'finished'] as const) await render({ activity })
    expect(sent).toHaveLength(0)
  })

  it('sends nothing while the metronome is off', async () => {
    await render({ activity: 'watch' })
    expect(sent).toHaveLength(0)
  })

  it('sends again when the loop starts a new round, and when the speed changes', async () => {
    await render()
    act(() => api.setMetronome(true))
    await render({ activity: 'watch' })
    expect(sent).toHaveLength(1)
    await render({ round: 2 })
    expect(sent).toHaveLength(2)
    await render({ settings: { ...BASE_SETTINGS, speed: 0.5 } })
    expect(sent).toHaveLength(3)
    // 0.5 s of song is 1000 ms at half speed.
    expect(sent[2][1].timeMs - sent[2][0].timeMs).toBe(1000)
  })

  it('stops on pause, when the run finishes, and when the screen is left', async () => {
    await render()
    act(() => api.setMetronome(true))
    await render({ activity: 'watch' })
    await render({ activity: 'paused' })
    expect(stops).toBe(1)
    await render({ activity: 'watch' })
    await render({ activity: 'finished' })
    expect(stops).toBe(2)
    await render({ activity: 'watch' })
    act(() => root.unmount())
    expect(stops).toBe(3)
    root = createRoot(host)
  })

  it('stopClicks stops what was sent, and the count-in is not cut off by Learn starting', async () => {
    await render()
    act(() => {
      api.startWithCountIn()
    })
    await render({ activity: 'learn' })
    expect(stops).toBe(0)
    act(() => api.stopClicks())
    expect(stops).toBe(1)
  })

  it('turning the metronome on during the count-in sends nothing now, and the rest of the run is sent when the count-in ends', async () => {
    await render()
    act(() => {
      api.startWithCountIn(true)
    })
    expect(sent).toHaveLength(1)
    await render({ activity: 'watch' })
    clock.seek(-0.3)
    act(() => api.setMetronome(true))
    await render({ activity: 'watch' })
    expect(sent).toHaveLength(1)
    expect(stops).toBe(0)
    // The count-in ends at 2 s (the start of the anchor bar 1): the metronome is sent then, from the next effect run.
    clock.seek(2)
    await render({ activity: 'watch', round: 2 })
    expect(sent).toHaveLength(2)
    expect(stops).toBe(0)
  })

  it('turning the metronome off during the count-in stops nothing', async () => {
    await render()
    act(() => api.setMetronome(true))
    act(() => {
      api.startWithCountIn(true)
    })
    await render({ activity: 'watch' })
    clock.seek(-0.3)
    act(() => api.setMetronome(false))
    await render({ activity: 'watch' })
    expect(stops).toBe(0)
    clock.seek(2)
    await render({ activity: 'watch', round: 2 })
    expect(sent).toHaveLength(1)
  })

  it('swallows an engine that refuses', async () => {
    ;(window as unknown as { pianoLearner: { clicks: { play: () => Promise<never> } } }).pianoLearner.clicks.play = () => Promise.reject(new Error('no'))
    await render()
    act(() => api.setMetronome(true))
    await render({ activity: 'watch' })
    await act(async () => {
      await Promise.resolve()
    })
    expect(api.clickSettings.metronome).toBe(true)
  })
})
