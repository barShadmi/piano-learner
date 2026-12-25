// @vitest-environment jsdom
// The loop on the Play screen: the clock, the matcher, the waiter and the engine song work together.
// The falling notes are replaced by a stand-in (no WebGL here) that lets the test call their onEnd.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MidiEvent } from '../../../shared/audio'
import { noteName } from '../../../shared/noteName'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import type { Song } from '../../../shared/song'
import { songNotesInSeconds } from '../../../shared/songTime'
import { DEFAULT_VELOCITY, songEventsPlan } from '../falling/songEvents'
import { leftHandHint, rightHandHint } from '../keyboard/zones'
import Play from './Play'
import { ResultCard } from './ScoreBlock'
import { stepChange } from './usePlayRun'

// These tests step fake time through whole runs; a busy machine can make them finish late.
vi.setConfig({ testTimeout: 20_000 })

const falling = vi.hoisted(() => ({
  props: undefined as undefined | { onEnd: () => void; onSounding: (byPitch: ReadonlyMap<number, 'right' | 'left'>, fingers: ReadonlyMap<number, 1 | 2 | 3 | 4 | 5>) => void; timed: { notes: Array<{ startS: number }>; maxDurationS: number } }
}))
vi.mock('../falling/FallingNotes', () => ({
  default: (props: NonNullable<typeof falling.props>) => {
    falling.props = props
    return <div data-mock="falling" />
  }
}))
// The two hint functions keep working as they are; the spies only count how often Play asks for a hint.
vi.mock('../keyboard/zones', async (importOriginal) => {
  const real = await importOriginal<typeof import('../keyboard/zones')>()
  return { ...real, leftHandHint: vi.fn(real.leftHandHint), rightHandHint: vi.fn(real.rightHandHint) }
})
// The sheet needs a real browser to draw; a marker stands in for it.
const sheet = vi.hoisted(() => ({
  props: undefined as undefined | { fadedHand?: 'right' | 'left'; onSystemHeight?: (px: number) => void }
}))
vi.mock('../sheet/SheetView', () => ({
  default: (props: NonNullable<typeof sheet.props>) => {
    sheet.props = props
    return <div data-mock="sheet" />
  }
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SONG = 'canon-opening'
let root: Root
let host: HTMLElement
let midiListeners: Array<(events: MidiEvent[]) => void>
let playCalls: Array<[unknown, number, { startMs: number; endMs: number } | undefined]>
let stopCalls: number
let addRunCalls: Array<{ songId: string; mode: string; detail?: { notes: Array<{ id: string; s: string }>; wrong: Array<{ p: number; t: number }> } }>
let addRunReply: number | undefined
let listRunsCalls: number

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  midiListeners = []
  playCalls = []
  stopCalls = 0
  addRunCalls = []
  addRunReply = 7
  listRunsCalls = 0
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    history: {
      addRun: (run: (typeof addRunCalls)[number]) => {
        addRunCalls.push(run)
        return Promise.resolve(addRunReply)
      },
      listRuns: () => {
        listRunsCalls++
        return Promise.resolve([{ id: 99 }])
      }
    },
    midi: {
      status: () => Promise.resolve({ ok: true, status: { connected: true, portName: 'Yamaha P-121' } }),
      onEvents: (callback: (events: MidiEvent[]) => void) => {
        midiListeners.push(callback)
        return () => {
          midiListeners = midiListeners.filter((l) => l !== callback)
        }
      }
    },
    audio: { state: () => Promise.resolve({ phase: 'on' }) },
    clicks: { play: () => Promise.resolve({ ok: true }), stop: () => Promise.resolve({ ok: true }) },
    song: {
      play: (events: unknown, fromMs: number, loop?: { startMs: number; endMs: number }) => {
        playCalls.push([events, fromMs, loop])
        return Promise.resolve({ ok: true })
      },
      stop: () => {
        stopCalls++
        return Promise.resolve({ ok: true })
      },
      position: () => Promise.resolve({ ok: false, error: 'no' })
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

// Counts finished tests, so a test that timed out cannot keep driving the next test's screen.
let finishedTests = 0
afterEach(() => {
  finishedTests++
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const seed = (key: string, value: unknown): void => localStorage.setItem(`${key}:${SONG}`, JSON.stringify(value))
const showPlay = async (start?: { hands?: 'right' | 'left' | 'both'; mode?: 'learn' }): Promise<void> => {
  await act(async () => {
    root.render(<Play start={start} />)
  })
}
// The piano answers with this instead of "connected".
const pianoAnswers = (reply: unknown): void => {
  ;(window as unknown as { pianoLearner: { midi: { status: () => Promise<unknown> } } }).pianoLearner.midi.status = () => Promise.resolve(reply)
}
// Time moves in small steps, with a render after each, like the real screen.
const run = async (ms: number, step = 25): Promise<void> => {
  for (let left = ms; left > 0; left -= step) {
    await act(async () => {
      vi.advanceTimersByTime(Math.min(step, left))
    })
  }
}
const text = (): string => host.textContent ?? ''
// The label and value pairs of the result card (First-try notes / 44 of 48).
const statPairs = (): Array<[string, string]> => [...host.querySelectorAll('[data-stats] dt')].map((dt) => [dt.textContent ?? '', dt.nextElementSibling?.textContent ?? ''])
// The percent in the Speed stepper.
const speedValue = (): string => host.querySelector('[data-speed-value]')?.textContent ?? ''
const until = async (done: () => boolean, maxMs = 20_000): Promise<void> => {
  const started = finishedTests
  for (let t = 0; t < maxMs && !done(); t += 25) {
    // Stop at once if the test that called us has already ended (it timed out).
    if (finishedTests !== started) throw new Error('the test ended while waiting')
    await run(25)
  }
  expect(done(), text()).toBe(true)
}
const buttonNamed = (name: RegExp | string): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((b) => {
    const label = b.getAttribute('aria-label') ?? b.textContent ?? ''
    return typeof name === 'string' ? label === name : name.test(label)
  })!
const click = async (el: HTMLElement): Promise<void> => {
  await act(async () => el.click())
}
// A key goes down and comes up again, like a finger.
const press = async (...notes: number[]): Promise<void> => {
  for (const kind of ['on', 'off'] as const) {
    await act(async () => {
      for (const l of midiListeners) l(notes.map((note) => ({ kind, note, velocity: kind === 'on' ? 80 : 0, timeUs: 0 }) as MidiEvent))
    })
  }
}
const round = (): number | undefined => {
  const m = /Round (\d+) ·/.exec(text())
  return m ? Number(m[1]) : undefined
}
const loopSaved = (): unknown => JSON.parse(localStorage.getItem(`loop:${SONG}`) ?? 'null')

describe('Play with a loop: Watch', () => {
  it('jumps back once at the end of the section even when the frame loop and the timer both see the end', async () => {
    // These timings count from the practice start: no count-in bar before it.
    localStorage.setItem('pianoLearner.clickSettings', JSON.stringify({ countIn: false, metronome: false }))
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 60, auto: false })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    expect(round()).toBe(1)
    // The section is 2.4 s of song and the lead-in 1 s: 3.4 s at 60 percent is 5667 ms. The timer ticks every 25 ms.
    await run(5650)
    expect(round()).toBe(1)
    await run(20, 20)
    // The clock is past the end, the timer has not looked yet: the frame loop gets there first, twice.
    await act(async () => {
      falling.props!.onEnd()
      falling.props!.onEnd()
    })
    expect(round()).toBe(2)
    await run(200)
    expect(round()).toBe(2)
    // The next round ends once too.
    await until(() => round() === 3)
    await run(300)
    expect(round()).toBe(3)
  })

  it('starts each round with empty counts and no Finished line', async () => {
    seed('loop', { on: true, fromBar: 8, toBar: 8 })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await until(() => round() === 2)
    expect(text()).toContain('Round 2 · Right 0 · Missed 0 · Wrong keys 0')
    expect(text()).not.toContain('Finished')
    expect(text()).not.toContain('Song finished')
    // The end of the song itself is a round end, not the end of the run.
    await act(async () => falling.props!.onEnd())
    expect(text()).not.toContain('Song finished')
  })

  it('without a loop the end of the song still finishes the run, and a run with no key pressed shows no score', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('Song finished')
    expect(text()).not.toContain('Notes right')
    expect(round()).toBeUndefined()
    expect(text()).toContain('No keys were played. Try Learn: it waits for you. If you were playing, check Sound & Delay.')
  })

  it('Pause and Restart song work in a loop, and Restart song goes back to round 1 at the section start', async () => {
    seed('loop', { on: true, fromBar: 8, toBar: 8 })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await until(() => round() === 2)
    await click(buttonNamed('Pause'))
    expect(text()).toContain('Paused.')
    const before = round()
    await run(5000)
    expect(round()).toBe(before)
    await click(buttonNamed('Restart song'))
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('false')
    await click(buttonNamed(/Play along$/))
    expect(round()).toBe(1)
  })
})

describe('Play with a loop: Learn', () => {
  const right = { choice: 'right', other: 'hear' }

  it('waits only at steps of the section, ends the round when its last step is done, and starts the next round at its first step', async () => {
    seed('hands', right)
    seed('loop', { on: true, fromBar: 5, toBar: 6 })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you: F♯5 ('))
    expect(round()).toBe(1)
    await press(78)
    await until(() => text().includes('Waiting for you: E5 ('))
    await press(76)
    await until(() => text().includes('Waiting for you: D5 ('))
    await press(74)
    await until(() => text().includes('Waiting for you: C♯5 ('))
    expect(round()).toBe(1)
    expect(text()).toContain('Round 1 · Right first time 3 · Wrong keys 0')
    await press(73)
    // The last step of the section is done: the next round is there at once, waiting at the first step again.
    await until(() => round() === 2)
    expect(text()).not.toContain('Finished')
    await until(() => text().includes('Waiting for you: F♯5 ('))
    expect(text()).toContain('Round 2 · Right first time 0 · Wrong keys 0')
    expect(text()).not.toContain('Missed')
  })

  it('in the sheet layout the key Learn waits for is lit on the keyboard with its hand letter and finger', async () => {
    seed('hands', right)
    seed('loop', { on: true, fromBar: 5, toBar: 6 })
    localStorage.setItem(`layout:${SONG}`, 'sheet')
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you: F♯5 ('))
    const key = host.querySelector('[data-note="78"]')!
    expect(key.getAttribute('data-state')).toBe('right')
    expect(key.textContent).toMatch(/^R[1-5]$/)
    await press(78)
    await until(() => text().includes('Waiting for you: E5 ('))
    expect(host.querySelector('[data-note="78"]')!.getAttribute('data-state')).not.toBe('right')
    expect(host.querySelector('[data-note="76"]')!.getAttribute('data-state')).toBe('right')
  })

  it('says "A bit early" once when a right key is pressed before the note reaches the keys, and drops it when the note arrives', async () => {
    seed('hands', right)
    seed('loop', { on: true, fromBar: 5, toBar: 6 })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    expect(text()).not.toContain('Waiting for you')
    await press(78)
    expect(text()).toContain('A bit early: wait until the note reaches the keys.')
    await until(() => text().includes('Waiting for you: F♯5 ('))
    expect(text()).not.toContain('A bit early')
    // Another early tap later in the same run says nothing more.
    await press(78)
    await press(76)
    expect(text()).not.toContain('A bit early')
  })

  it('with both hands the first step of the section is the one at bar 5, not the song start', async () => {
    seed('loop', { on: true, fromBar: 5, toBar: 5 })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you:'))
    expect(text()).toContain('F♯5')
    await click(buttonNamed('Restart song'))
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you:'))
    expect(text()).toContain('F♯5')
  })

  it('two good rounds in a row step the tempo up for the next round', async () => {
    seed('hands', right)
    seed('loop', { on: true, fromBar: 5, toBar: 5 })
    seed('tempo', { percent: 70, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    for (const [name, key] of [['F♯5', 78], ['E5', 76]] as const) {
      await until(() => text().includes(`Waiting for you: ${name} (`))
      await press(key)
    }
    await until(() => round() === 2)
    // The first clean round only says to repeat it: two in a row step the tempo up.
    expect(text()).not.toContain('Two clean rounds')
    expect(text()).toContain('Clean round. One more clean round at 70% speed, then it goes faster.')
    expect(speedValue()).toBe('70%')
    for (const [name, key] of [['F♯5', 78], ['E5', 76]] as const) {
      await until(() => text().includes(`Waiting for you: ${name} (`))
      await press(key)
    }
    await until(() => round() === 3)
    expect(text()).toContain('Two clean rounds. Speed is now 80%.')
    expect(speedValue()).toBe('80%')
    expect(JSON.parse(localStorage.getItem(`tempo:${SONG}`)!)).toEqual({ percent: 80, auto: true })
  })

  it('a tempo changed by hand during a round keeps that round from stepping up, two clean rounds after it may', async () => {
    seed('hands', right)
    seed('loop', { on: true, fromBar: 5, toBar: 5 })
    seed('tempo', { percent: 70, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you: F♯5 ('))
    await click(buttonNamed(/^Slower/))
    await press(78)
    await until(() => text().includes('Waiting for you: E5 ('))
    await press(76)
    await until(() => round() === 2)
    expect(text()).not.toContain('Two clean rounds')
    expect(speedValue()).toBe('60%')
    // The next round is clean on its own, but one clean round is not enough.
    await until(() => text().includes('Waiting for you: F♯5 ('))
    await press(78)
    await until(() => text().includes('Waiting for you: E5 ('))
    await press(76)
    await until(() => round() === 3)
    expect(text()).not.toContain('Two clean rounds')
    // ... and a second good round in a row steps up.
    await until(() => text().includes('Waiting for you: F♯5 ('))
    await press(78)
    await until(() => text().includes('Waiting for you: E5 ('))
    await press(76)
    await until(() => round() === 4)
    expect(text()).toContain('Two clean rounds. Speed is now 70%.')
  })
})

describe('Play with a loop: Listen', () => {
  it('sends one engine song with a loop that matches the section, its lead-in and the speed (100%)', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(100)
    expect(playCalls).toHaveLength(1)
    // The clock starts one second before bar 2 (2.4 s), and the engine repeats from there to the end of the bar (4.8 s),
    // so the clock and the engine wrap to the same place.
    expect(playCalls[0][1]).toBe(1400)
    expect(playCalls[0][2]).toEqual({ startMs: 1400, endMs: 4800 })
    // Only the section is sent to the engine, so the next bar is never heard.
    const events = playCalls[0][0] as Array<{ timeMs: number }>
    expect(events.length).toBeGreaterThan(0)
    expect(Math.min(...events.map((e) => e.timeMs))).toBeGreaterThanOrEqual(2400)
    expect(Math.max(...events.map((e) => e.timeMs))).toBeLessThanOrEqual(4800)
  })

  it('stretches the loop bounds with the speed (50%)', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 50, auto: false })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(100)
    expect(playCalls).toHaveLength(1)
    expect(playCalls[0][1]).toBe(2800)
    expect(playCalls[0][2]).toEqual({ startMs: 2800, endMs: 9600 })
  })

  it('a section that starts with the song loops from the engine start (time 0), never from a negative time', async () => {
    seed('loop', { on: true, fromBar: 1, toBar: 1 })
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(buttonNamed('Listen'))
    // The lead-in: the engine starts when the clock reaches 0.
    await until(() => playCalls.length === 1, 5000)
    expect(playCalls[0][1]).toBe(0)
    expect(playCalls[0][2]?.startMs).toBe(0)
    expect(playCalls[0][2]?.endMs).toBe(2400)
  })

  it('at the end of a round Listen counts the round and sends no second engine song and no stop', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(100)
    expect(playCalls).toHaveLength(1)
    const stopsBefore = stopCalls
    await until(() => text().includes('Round 2'))
    await run(200)
    expect(playCalls).toHaveLength(1)
    expect(stopCalls).toBe(stopsBefore)
    expect(buttonNamed(/Listen$/).getAttribute('aria-checked')).toBe('true')
    expect(text()).toContain('Playing with sound.')
  })

  it('keeps counting rounds in step with an engine that wraps on its own', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 100, auto: true })
    // An engine that follows the real rule: it plays on from `fromMs` and wraps from the loop end to the loop start.
    // It runs 10 ms behind the clock (inside the 20 ms the clock tolerates).
    const LAG_MS = 10
    let begun = 0
    const song = (window as unknown as { pianoLearner: { song: { play: (...a: unknown[]) => Promise<unknown>; position: () => Promise<unknown> } } }).pianoLearner.song
    const basePlay = song.play
    song.play = (...args: unknown[]) => {
      begun = performance.now() + LAG_MS
      return basePlay(...args)
    }
    song.position = () => {
      const [, fromMs, loop] = playCalls[playCalls.length - 1]
      const raw = fromMs + (performance.now() - begun)
      const at = raw >= loop!.endMs ? loop!.startMs + ((raw - loop!.endMs) % (loop!.endMs - loop!.startMs)) : raw
      return Promise.resolve({ ok: true, positionMs: at })
    }
    const listenRound = (): number | undefined => {
      const m = /Round (\d+)/.exec(text())
      return m ? Number(m[1]) : undefined
    }
    await showPlay()
    await click(buttonNamed('Listen'))
    // Rounds last 3.4 s: round 2 starts at 3.4 s and round 3 at 6.8 s. A wrong jump at a wrap would count another round.
    await run(5000)
    expect(listenRound()).toBe(2)
    await run(2500)
    expect(listenRound()).toBe(3)
    await run(3000)
    expect(listenRound()).toBe(4)
    expect(playCalls).toHaveLength(1)
  })

  it('a tempo change in a Listen loop sends a new engine song with new bounds', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(300)
    expect(playCalls).toHaveLength(1)
    await click(buttonNamed(/^Slower/))
    await run(300)
    expect(speedValue()).toBe('90%')
    expect(playCalls).toHaveLength(2)
    const loop = playCalls[1][2]!
    expect(loop.startMs).toBe(Math.round(1400 / 0.9))
    expect(loop.endMs).toBe(Math.round(4800 / 0.9))
  })

  it('changing the hands in a Listen loop sends a new engine song that still loops the section', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(300)
    await click(buttonNamed(/^Hands: /))
    await click([...host.querySelectorAll<HTMLInputElement>('input[name="play-other-hand"]')].find((r) => r.parentElement?.textContent === 'Mute it')!)
    await run(300)
    expect(playCalls).toHaveLength(2)
    expect(playCalls[1][2]).toEqual({ startMs: 1400, endMs: 4800 })
  })

  it('turning the loop on while Listen runs sends the new section as a loop', async () => {
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    await click(buttonNamed('Listen'))
    await until(() => playCalls.length === 1, 5000)
    expect(playCalls[0][2]).toBeUndefined()
    await click(buttonNamed(/^Loop: /))
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    // The section starts with the song: the new round begins in the lead-in, and the engine starts at time 0.
    await until(() => playCalls.length === 2, 5000)
    expect(playCalls[1][2]).toBeDefined()
    expect(playCalls[1][2]!.endMs).toBeGreaterThan(playCalls[1][2]!.startMs)
  })

  it('with the loop off Listen sends no loop', async () => {
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(buttonNamed('Listen'))
    await until(() => playCalls.length === 1, 5000)
    expect(playCalls[0][2]).toBeUndefined()
  })
})

describe('Play with a loop: changing the loop', () => {
  const openMenu = async (): Promise<void> => click(buttonNamed(/^Loop: /))

  it('turning the loop off while running keeps the song going from where it is', async () => {
    seed('loop', { on: true, fromBar: 1, toBar: 1 })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(1000)
    await openMenu()
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    expect(loopSaved()).toEqual({ on: false, fromBar: 1, toBar: 1 })
    await run(5000)
    expect(round()).toBeUndefined()
    expect(text()).toContain('You play along. The song is silent.')
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('true')
  })

  it('turning the loop off while Learn waits keeps the place: the song does not jump back to its start', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    seed('loop', { on: true, fromBar: 5, toBar: 6 })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you: F♯5 ('))
    await press(78)
    await until(() => text().includes('Waiting for you: E5 ('))
    await openMenu()
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    expect(loopSaved()).toEqual({ on: false, fromBar: 5, toBar: 6 })
    await run(1000)
    expect(text()).toContain('Waiting for you: E5 (')
  })

  it('turning the loop off restarts the count of clean rounds: one clean round, loop off, one clean run gives no step-up', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    seed('loop', { on: true, fromBar: 5, toBar: 5 })
    seed('tempo', { percent: 70, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    for (const [name, key] of [['F♯5', 78], ['E5', 76]] as const) {
      await until(() => text().includes(`Waiting for you: ${name} (`))
      await press(key)
    }
    await until(() => round() === 2)
    expect(text()).toContain('Clean round. One more clean round at 70% speed, then it goes faster.')
    await openMenu()
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    // The old "once more" note is stale now: it is gone.
    expect(text()).not.toContain('One more clean')
    // Now one clean run through the rest of the song, every key right.
    const notes = falling.props!.timed.notes as unknown as Array<{ pitch: number }>
    const byName = new Map(notes.map((n) => [noteName(n.pitch), n.pitch]))
    for (let i = 0; i < 400; i++) {
      let waiting = false
      for (let t = 0; t < 4000 && !waiting; t += 25) {
        await run(25)
        waiting = text().includes('Waiting for you:')
      }
      if (!waiting) break
      const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())
      if (!m) break
      await press(...m[1].replace(/ \([^)]*\)/g, '').split(/, | and /).map((nm) => byName.get(nm)!))
    }
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('Song finished')
    expect(text()).not.toContain('Nice run')
    expect(speedValue()).toBe('70%')
    expect(JSON.parse(localStorage.getItem(`tempo:${SONG}`)!)).toEqual({ percent: 70, auto: true })
  })

  it('a new range restarts a running song at the section start, with round 1 and empty counts', async () => {
    seed('loop', { on: true, fromBar: 8, toBar: 8 })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await until(() => round() === 2)
    await openMenu()
    await click(buttonNamed(/^From bar: previous/))
    expect(loopSaved()).toEqual({ on: true, fromBar: 7, toBar: 8 })
    expect(round()).toBe(1)
    expect(text()).toContain('Round 1 · Right 0 · Missed 0 · Wrong keys 0')
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('true')
  })

  it('a new range while idle stays idle', async () => {
    seed('loop', { on: true, fromBar: 3, toBar: 4 })
    await showPlay()
    await openMenu()
    await click(buttonNamed(/^To bar: next/))
    expect(loopSaved()).toEqual({ on: true, fromBar: 3, toBar: 5 })
    await run(1000)
    expect(round()).toBeUndefined()
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('false')
    expect(buttonNamed('Pause').getAttribute('aria-disabled')).toBe('true')
  })

  it('shows what loops in the button and the legend, and nothing when off', async () => {
    seed('loop', { on: true, fromBar: 5, toBar: 8 })
    await showPlay()
    expect(text()).toContain('Loop: 5–8')
    expect(buttonNamed(/^Loop: /).getAttribute('aria-label')).toBe('Loop: 5–8 (bars 5 to 8)')
    expect(host.querySelector('#play-legend')!.textContent).toContain('Looping bars 5 to 8')
    seed('loop', { on: false, fromBar: 5, toBar: 8 })
    await act(async () => root.unmount())
    root = createRoot(host)
    await showPlay()
    expect(text()).toContain('Loop: off')
    expect(host.querySelector('#play-legend')!.textContent).not.toContain('Looping')
  })
})

describe('Play with a loop: edge cases', () => {
  it('Learn started after the last practised step of the section still ends the round at the section end', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    // These timings count from the practice start: no count-in bar before it.
    localStorage.setItem('pianoLearner.clickSettings', JSON.stringify({ countIn: false, metronome: false }))
    seed('loop', { on: true, fromBar: 5, toBar: 7 })
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    // The last right-hand note of bar 7 starts at 15.6 s; the section ends at 16.8 s. Watch begins at 8.6 s.
    await run(7500)
    expect(round()).toBe(1)
    await click(buttonNamed('Pause'))
    await click(buttonNamed(/^Learn/))
    await until(() => round() === 2, 5000)
  })

  it('turning the loop off in Listen starts the engine song again with the whole song, not the section', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(100)
    expect(playCalls).toHaveLength(1)
    const sectionOnly = (playCalls[0][0] as unknown[]).length
    await click(buttonNamed(/^Loop: /))
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    await run(100)
    expect(playCalls).toHaveLength(2)
    expect((playCalls[1][0] as unknown[]).length).toBeGreaterThan(sectionOnly)
    expect(playCalls[1][1]).toBeGreaterThan(1000)
    expect(playCalls[0][2]).toBeDefined()
    expect(playCalls[1][2]).toBeUndefined()
  })

  it('the falling notes get only the notes of the section while the loop is on, and all of them when it is off', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    await showPlay()
    const all = falling.props!.timed
    expect(all.notes.length).toBeGreaterThan(0)
    expect(all.notes.every((n) => n.startS >= 2.4 - 1e-6 && n.startS < 4.8)).toBe(true)
    expect(all.maxDurationS).toBeGreaterThan(0)
    await click(buttonNamed(/^Loop: /))
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    expect(falling.props!.timed.notes.length).toBeGreaterThan(all.notes.length)
  })
})

describe('Play with hand zones and finger numbers', () => {
  // The one zone sentence is the keyboard's description (aria-describedby on the keyboard picture).
  const zoneLine = (): string => {
    const id = host.querySelector('[role="img"][aria-label="Piano keyboard"]')?.getAttribute('aria-describedby')
    return id ? (document.getElementById(id)?.textContent ?? '') : ''
  }

  it('names the range of each hand under the keyboard and draws both bands', async () => {
    await showPlay()
    expect(zoneLine()).toMatch(/^Right hand plays from [A-G]( sharp)? ?\d+ to [A-G]( sharp)? ?\d+\. Left hand plays from [A-G]( sharp)? ?\d+ to [A-G]( sharp)? ?\d+\.$/)
    expect(host.querySelector('[data-zone="right"]')).not.toBeNull()
    expect(host.querySelector('[data-zone="left"]')).not.toBeNull()
  })

  it('has no zone for the hand Bar does not practise', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    expect(zoneLine()).toMatch(/^Right hand plays/)
    expect(zoneLine()).not.toContain('Left')
    expect(host.querySelector('[data-zone="left"]')).toBeNull()
  })

  it('shows the finger from the falling notes on the lit key', async () => {
    await showPlay()
    await act(async () => {
      falling.props!.onSounding(new Map([[72, 'right']]), new Map([[72, 3]]))
    })
    expect(host.querySelector('[data-note="72"]')?.textContent).toBe('R3')
  })
})

describe('Play: the score at the end of a run', () => {
  const storedBest = (mode: string, hands = 'both'): unknown =>
    JSON.parse(localStorage.getItem(`score:${SONG}:${mode}:${hands}`) ?? 'null')
  // One wrong key, then the end: a run with no key pressed is never scored, so every score test presses one.
  const endAfterWrongKey = async (): Promise<void> => {
    await press(100)
    await act(async () => falling.props!.onEnd())
  }
  beforeEach(() => {
    seed('tempo', { percent: 100, auto: true })
  })
  // A weaker best that still meets the bar (80% right, 60% of those on time): a stored best under the bar is not read.
  const worse = { mode: 'watch', total: 20, hit: 16, pitchPercent: 80, onTime: 10, early: 3, late: 3, timingPercent: 63, wrong: 3, tempoPercent: 100 }
  const perfect = { ...worse, hit: 20, pitchPercent: 100, onTime: 20, timingPercent: 100 }

  it('sends the replay detail (every note, every wrong key) with the finished run', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(addRunCalls).toHaveLength(1)
    const { detail } = addRunCalls[0]!
    expect(detail).toBeDefined()
    expect(detail!.notes.length).toBeGreaterThan(10)
    expect(detail!.notes.every((n) => n.s === 'missed')).toBe(true)
    expect(detail!.wrong.map((w) => w.p)).toEqual([100])
  })

  it('offers "Replay this run" as a link to the saved run once the history has it', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    const link = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Replay this run')
    expect(link?.getAttribute('href')).toBe('#/replay/7')
    // The id comes from the save itself, not from asking the history for the newest run.
    expect(listRunsCalls).toBe(0)
  })

  it('in the sheet layouts the replay link is in the result row (the toolbar keeps its height), not beside the title', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    const link = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Replay this run')
    expect(link?.getAttribute('href')).toBe('#/replay/7')
    expect(link?.closest('header')).toBeNull()
    expect(link?.parentElement?.parentElement?.querySelector('[data-result-row]')).not.toBeNull()
  })

  it('offers no replay link when the run was not saved', async () => {
    addRunReply = undefined
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(text()).not.toContain('Replay this run')
  })

  it('shows the Watch score, says there is no best yet under 80% right, and saves nothing', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(statPairs().find(([label]) => label === 'Notes right')?.[1]).toMatch(/^0 of \d+$/)
    expect(statPairs()).toContainEqual(['Wrong keys', '1'])
    expect(text()).toContain('On time: none played.')
    expect(text()).toContain('Best run: none yet (needs 80% notes right and 60% on time).')
    expect(text()).not.toContain('New best')
    expect(text()).not.toContain('Finished: hit')
    expect(storedBest('watch')).toBeNull()
  })

  it('shows the big percent, the counts, a next step, and lights the button that was used', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    const big = host.querySelector('[data-score-percent]')
    expect(big?.textContent).toBe('0%')
    expect(text()).toContain('Notes right: 0 of')
    expect(text()).toContain('Try one hand first.')
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('true')
    expect(buttonNamed('Listen').getAttribute('aria-checked')).toBe('false')
    expect(buttonNamed(/^Learn/).getAttribute('aria-checked')).toBe('false')
  })

  // Learn through the whole song: press every key it waits for. Names from the falling notes' pitches.
  const learnWholeSong = async (): Promise<void> => {
    const notes = falling.props!.timed.notes as unknown as Array<{ pitch: number }>
    const byName = new Map(notes.map((n) => [noteName(n.pitch), n.pitch]))
    // The Learn count line says "Right first time N", which wrong keys hold back, so count the notes pressed instead.
    let pressed = 0
    const allRight = (): boolean => pressed >= notes.length
    for (let i = 0; i < 400 && !allRight(); i++) {
      await until(() => text().includes('Waiting for you:') || allRight(), 60_000)
      const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())
      if (!m) break
      const names = m[1].replace(/ \([^)]*\)/g, '').split(/, | and /)
      await press(...names.map((nm) => byName.get(nm)!))
      pressed += names.length
    }
    // The stand-in falling notes end the song when asked, like the real ones at the last note.
    await act(async () => falling.props!.onEnd())
  }

  // A Learn run with two wrong keys at the first note: 71 of 72 notes are right first time, and bar 1 has two slips, so it is named.
  // (One slip alone names no bar: there is nothing to loop.)
  const learnWithTwoWrongKeys = async (): Promise<void> => {
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you:'))
    await press(100)
    await press(100)
    await learnWholeSong()
  }

  it('a wrong key in the lead-in, before the first note of the song, is not counted and spoils no note', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    // The clock is at the start of the lead-in: the first note is more than a second away.
    await press(100)
    await press(100)
    await learnWholeSong()
    const total = falling.props!.timed.notes.length
    expect(statPairs()).toEqual([['First-try notes', `${total} of ${total}`], ['Wrong keys', '0']])
    expect(host.querySelector('[data-score-percent]')?.textContent).toBe('100%')
    expect(text()).toContain('Clean run.')
  })

  it('a Learn run where no key was pressed ends with the no-keys line and no score', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('No keys were played. Try Learn: it waits for you. If you were playing, check Sound & Delay.')
    expect(host.querySelector('[data-result-card]')).toBeNull()
  })

  it('a Learn run with every note right is a new best and is saved', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    expect(text()).toContain('New best!')
    expect(storedBest('learn')).toMatchObject({ mode: 'learn', pitchPercent: 100 })
  })

  it('a Learn run with every note right says Clean run, keeps its count and offers no loop button', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    const total = falling.props!.timed.notes.length
    expect(statPairs()).toEqual([['First-try notes', `${total} of ${total}`], ['Wrong keys', '0']])
    expect(text()).toContain('Clean run.')
    expect(text()).not.toContain('Most slips')
    expect(buttonNamed(/^Loop bars? \d+/)).toBeUndefined()
  })

  it('a run with under 60% of the notes right names no slip bars and offers no loop button', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(text()).not.toContain('Most slips')
    expect(buttonNamed(/^Loop bars? \d+/)).toBeUndefined()
    expect(buttonNamed(/^Loop these bars/)).toBeUndefined()
  })

  it('names the bars with the most slips and a Loop these bars button sets the loop to them and starts again', async () => {
    await showPlay()
    await learnWithTwoWrongKeys()
    const slips = /Most slips in bars? (\d+)(?: and (\d+))?[. ]/.exec(text())
    expect(slips, text()).not.toBeNull()
    expect(text()).not.toContain('Clean run.')
    // One bar says which group of beats it is, as the song's time signature gives them.
    if (slips![2] === undefined) expect(text()).toMatch(/Most slips in bar \d+ \(the \d+(st|nd|rd|th) group of \d+ beats\)\./)
    const button = buttonNamed(/^Loop bars? \d+/)
    expect(button).toBeDefined()
    await click(button)
    const from = Number(slips![1])
    const to = Number(slips![2] ?? slips![1])
    expect(loopSaved()).toEqual({ on: true, fromBar: from, toBar: to })
    // A new Play along round starts in the loop: the result is gone and the round counter runs.
    expect(host.querySelector('[data-result-card]')).toBeNull()
    expect(buttonNamed(/Learn$/).getAttribute('aria-checked')).toBe('true')
    await until(() => round() === 1)
    expect(buttonNamed(/^Loop bars? \d+/)).toBeUndefined()
  })

  it('after Loop these bars the keyboard focus is on the Loop button in the header', async () => {
    await showPlay()
    await learnWithTwoWrongKeys()
    const button = buttonNamed(/^Loop bars? \d+/)
    button.focus()
    await click(button)
    const active = document.activeElement as HTMLElement
    expect(active.getAttribute('aria-label') ?? '').toMatch(/^Loop: \d/)
  })

  it('after a clean full-speed left-hand run with a saved right-hand best, the next step is both hands together', async () => {
    seed('hands', { choice: 'left', other: 'hear' })
    localStorage.setItem(
      `score:${SONG}:learn:right`,
      JSON.stringify({ mode: 'learn', total: 20, hit: 20, pitchPercent: 100, onTime: 20, early: 0, late: 0, wrong: 0, tempoPercent: 100 })
    )
    await showPlay()
    await click(buttonNamed(/^Learn/))
    const notes = falling.props!.timed.notes as unknown as Array<{ pitch: number }>
    const byName = new Map(notes.map((n) => [noteName(n.pitch), n.pitch]))
    for (let i = 0; i < 400; i++) {
      let waiting = false
      for (let t = 0; t < 4000 && !waiting; t += 25) {
        await run(25)
        waiting = text().includes('Waiting for you:')
      }
      if (!waiting) break
      const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())
      if (!m) break
      await press(...m[1].replace(/ \([^)]*\)/g, '').split(/, | and /).map((nm) => byName.get(nm)!))
    }
    await act(async () => falling.props!.onEnd())
    expect(statPairs()).toContainEqual(['Wrong keys', '0'])
    expect(text()).toContain('Now try both hands together.')
    expect(text()).not.toContain('Try the right hand.')
  })

  it('after Song finished in Learn no key stays lit on the keyboard', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await act(async () => {
      falling.props!.onSounding(new Map([[72, 'right']]), new Map([[72, 3]]))
    })
    expect(host.querySelector('[data-note="72"]')?.getAttribute('data-state')).not.toBe('idle')
    await endAfterWrongKey()
    expect(text()).toContain('Song finished')
    // The falling notes may still report a note as sounding at the end: the keyboard shows none of it.
    await act(async () => {
      falling.props!.onSounding(new Map([[72, 'right']]), new Map([[72, 3]]))
    })
    const lit = [...host.querySelectorAll('[data-note]')].filter((el) => el.getAttribute('data-state') !== 'idle')
    expect(lit).toHaveLength(0)
  })

  it('the sheet result row says the percent right first time and the wrong keys in one line, like Play along', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    const row = host.querySelector('[data-result-row]')!
    expect(row.querySelector('[data-row-line]')?.textContent).toBe('★ 100% right first time')
    expect(row.querySelector('[data-score-percent]')?.textContent).toBe('100%')
    expect(row.querySelector('[data-figure]')).toBeNull()
    expect(row.getAttribute('title')).toContain('New best')
    expect(row.textContent?.match(/100%/g)).toHaveLength(1)
  })

  it('a right-hand best saved at a slower tempo does not count as done: the next step is still the other hand', async () => {
    seed('hands', { choice: 'left', other: 'hear' })
    localStorage.setItem(
      `score:${SONG}:learn:right`,
      JSON.stringify({ mode: 'learn', total: 20, hit: 20, pitchPercent: 100, onTime: 20, early: 0, late: 0, wrong: 0, tempoPercent: 70 })
    )
    await showPlay()
    await click(buttonNamed(/^Learn/))
    const notes = falling.props!.timed.notes as unknown as Array<{ pitch: number }>
    const byName = new Map(notes.map((n) => [noteName(n.pitch), n.pitch]))
    for (let i = 0; i < 400; i++) {
      let waiting = false
      for (let t = 0; t < 4000 && !waiting; t += 25) {
        await run(25)
        waiting = text().includes('Waiting for you:')
      }
      if (!waiting) break
      const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())
      if (!m) break
      await press(...m[1].replace(/ \([^)]*\)/g, '').split(/, | and /).map((nm) => byName.get(nm)!))
    }
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('Try the right hand.')
    expect(text()).not.toContain('Now try both hands together.')
  })

  it('the next step is a button: it sets the other hand and 50% speed together and starts that mode', async () => {
    seed('hands', { choice: 'left', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    const notes = falling.props!.timed.notes as unknown as Array<{ pitch: number }>
    const byName = new Map(notes.map((n) => [noteName(n.pitch), n.pitch]))
    for (let i = 0; i < 400; i++) {
      let waiting = false
      for (let t = 0; t < 4000 && !waiting; t += 25) {
        await run(25)
        waiting = text().includes('Waiting for you:')
      }
      if (!waiting) break
      const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())
      if (!m) break
      await press(...m[1].replace(/ \([^)]*\)/g, '').split(/, | and /).map((nm) => byName.get(nm)!))
    }
    await act(async () => falling.props!.onEnd())
    // The sentence stays in the finish message; the visible line is the button.
    expect(text()).toContain('Try the right hand.')
    const button = buttonNamed('Try the right hand at 50% speed')
    expect(button).toBeDefined()
    button.focus()
    await click(button)
    // The hands changed: focus is on the Hands button in the header, not lost with the result.
    expect(document.activeElement?.tagName).toBe('BUTTON')
    expect(document.activeElement?.textContent).toContain('Hands: Right')
    expect(JSON.parse(localStorage.getItem(`tempo:${SONG}`)!)).toMatchObject({ percent: 50 })
    expect(JSON.parse(localStorage.getItem(`hands:${SONG}`)!)).toMatchObject({ choice: 'right' })
    expect(host.querySelector('[data-result-card]')).toBeNull()
    expect(buttonNamed(/Learn$/).getAttribute('aria-checked')).toBe('true')
  })

  it('after a clean Learn run with both hands at full speed the button starts Play along at 50% speed', async () => {
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    expect(host.querySelector('[data-result-card]')?.textContent).toContain('Now try Play along at 50% speed.')
    await click(buttonNamed('Play along at 50% speed'))
    expect(JSON.parse(localStorage.getItem(`tempo:${SONG}`)!)).toMatchObject({ percent: 50 })
    expect(host.querySelector('[data-result-card]')).toBeNull()
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('true')
    expect(buttonNamed(/Learn$/).getAttribute('aria-checked')).toBe('false')
  })

  it('after a next-step button changes only the speed, keyboard focus is on the Speed minus button', async () => {
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    const button = buttonNamed('Play along at 50% speed')
    button.focus()
    await click(button)
    expect(document.activeElement?.getAttribute('aria-label') ?? '').toMatch(/^Slower, speed now 50%/)
  })

  it('the next-step sentence stays visible above its button in the card and in the row', async () => {
    seed('tempo', { percent: 50, auto: false })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    const sentence = "Clean run. Try 60% speed when you're ready."
    const card = host.querySelector('[data-result-card]')!
    expect(card.textContent).toContain(sentence)
    expect(host.querySelector('[data-next-step]')).not.toBeNull()
    // The words are said once: "Clean run." is not added in front of a sentence that starts with it.
    expect(card.textContent?.match(/Clean run\./g)).toHaveLength(1)
    // The same in a sheet layout, in the row.
    await act(async () => root.unmount())
    root = createRoot(host)
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    const row = host.querySelector('[data-result-row]')!
    // The row shows the short line; the whole sentence is in its title (and in the card and the announcement).
    expect(row.textContent).toContain('Clean run. Try 60% speed.')
    expect(row.textContent).not.toContain('when you')
    expect(host.querySelector('[data-result-row]')?.getAttribute('title')).toContain(sentence)
    expect(row.textContent?.match(/Clean run\./g)).toHaveLength(1)
    expect(host.querySelector('[data-next-step]')).not.toBeNull()
  })

  it('the result buttons sit inside the card box under the text, and the overlay fades the card and the buttons together', async () => {
    seed('tempo', { percent: 50, auto: false })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    const overlay = host.querySelector('[data-result-overlay]')!
    const box = overlay.querySelector('[data-result-box]')!
    const button = host.querySelector('[data-next-step]')!
    expect(box.contains(button)).toBe(true)
    // The figures and the text column are the hidden pictures; the button is in neither, it shares the text column's
    // parent (so its left edge is the column's) and comes after the text.
    const hidden = [...box.querySelectorAll('[aria-hidden="true"]')]
    expect(hidden.length).toBeGreaterThanOrEqual(2)
    expect(hidden.some((el) => el.contains(button))).toBe(false)
    const text = box.querySelector('[data-score-col]')!
    expect(text.getAttribute('aria-hidden')).toBe('true')
    expect(text.parentElement).toBe(button.parentElement!.parentElement)
    expect(text.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(box.querySelector('[data-result-card]')?.getAttribute('aria-hidden')).toBeNull()
  })

  it('the sheet result row for Play along says the percent right and on time in one line, with the short next step', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    const row = host.querySelector('[data-result-row]')!
    const lines = [...row.querySelectorAll('[data-row-line]')].map((el) => el.textContent)
    expect(lines[0]).toBe('0% notes right · 0% on time')
    expect(row.querySelector('[data-score-percent]')?.textContent).toBe('0%')
    expect(lines).toHaveLength(2)
    expect(lines[1]!.length).toBeLessThanOrEqual(34)
    expect(row.querySelector('[data-figure]')).toBeNull()
  })

  it('a Play along card has two figures with captions, a Learn card has one', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    const figures = (): string[] => [...host.querySelectorAll('[data-result-card] [data-figure]')].map((el) => el.textContent ?? '')
    expect(figures()).toEqual(['0%notes right', '0%on time'])
    await act(async () => root.unmount())
    root = createRoot(host)
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    expect(figures()).toEqual(['100%right first time'])
  })

  it('the next-step button for a hand that starts earlier begins at that hand\'s first note', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    const all = falling.props!.timed.notes as unknown as Array<{ pitch: number; startS: number; hand: string }>
    const first = (hand: string): { pitch: number; startS: number } => all.filter((n) => n.hand === hand).sort((a, b) => a.startS - b.startS)[0]
    expect(first('left').startS).toBeLessThan(first('right').startS)
    const byName = new Map(all.map((n) => [noteName(n.pitch), n.pitch]))
    for (let i = 0; i < 400; i++) {
      let waiting = false
      for (let t = 0; t < 4000 && !waiting; t += 25) {
        await run(25)
        waiting = text().includes('Waiting for you:')
      }
      if (!waiting) break
      const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())
      if (!m) break
      await press(...m[1].replace(/ \([^)]*\)/g, '').split(/, | and /).map((nm) => byName.get(nm)!))
    }
    await act(async () => falling.props!.onEnd())
    await click(buttonNamed('Try the left hand at 50% speed'))
    let waiting = false
    for (let t = 0; t < 8000 && !waiting; t += 25) {
      await run(25)
      waiting = text().includes('Waiting for you:')
    }
    expect(waiting).toBe(true)
    expect(text()).toContain(`Waiting for you: ${noteName(first('left').pitch)}`)
  })

  it('Both hands and under 60% right: "Try one hand first" is a button that sets Hands to Right at 50% speed in Learn', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    const button = buttonNamed('Learn the right hand at 50% speed')
    expect(button).toBeDefined()
    await click(button)
    expect(JSON.parse(localStorage.getItem(`hands:${SONG}`)!).choice).toBe('right')
    expect(JSON.parse(localStorage.getItem(`tempo:${SONG}`)!)).toMatchObject({ percent: 50 })
    expect(host.querySelector('[data-result-card]')).toBeNull()
    expect(buttonNamed(/Learn$/).getAttribute('aria-checked')).toBe('true')
  })

  it('the Fingers panel tells the left hand to let go of each note when its zone spans more than an octave, and not for the right hand alone', async () => {
    await showPlay()
    await click(buttonNamed(/^Fingers/))
    expect(text()).toContain('you do not need to hold the notes. Let go of each one as you play the next. Move up through each group of four, then jump back down.')
  })

  it('the Hands panel shows the same left-hand hint under the choices, and the right hand alone has none', async () => {
    await showPlay()
    await click(buttonNamed(/^Hands/))
    const panel = (): string => host.querySelector('#play-hands-panel')?.textContent ?? ''
    expect(panel()).toContain('Left hand: you do not need to hold the notes.')
    await act(async () => root.unmount())
    root = createRoot(host)
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Hands/))
    expect(panel()).not.toContain('hold the notes')
  })

  it('the waiting status shows the notes with the sharp sign and holds a hidden spoken copy with the sign spelled out', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you:'))
    const status = [...host.querySelectorAll('[role="status"]')].find((el) => el.textContent?.startsWith('Waiting for you:'))!
    const [shown, spoken] = [...status.children]
    expect(shown.getAttribute('aria-hidden')).toBe('true')
    expect(shown.textContent).toMatch(/^Waiting for you: [A-G]/)
    expect(spoken.getAttribute('aria-hidden')).toBeNull()
    expect(spoken.textContent).toMatch(/^ ?Waiting for you: [A-G]/)
    expect(spoken.textContent).not.toMatch(/[♯#]/)
    // The spoken copy says the hand and finger in words.
    expect(spoken.textContent).toMatch(/hand, finger \d/)
  })

  it('the right hand alone gets no left-hand hint', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Fingers/))
    expect(text()).not.toContain('hold the notes')
  })

  it('a Learn run with wrong keys shows the percent as right first time, not 100%', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you:'))
    await press(100)
    await press(100)
    await press(100)
    await learnWholeSong()
    const total = falling.props!.timed.notes.length
    // The three wrong keys all came before the first note's right key, so that one note is not right first time.
    const expected = Math.round((100 * (total - 1)) / total)
    expect(host.querySelector('[data-score-percent]')?.textContent).toBe(`${expected}%`)
    expect(host.querySelector('[data-figure]')?.textContent).toContain('right first time')
    expect(statPairs()).toEqual([['First-try notes', `${total - 1} of ${total}`], ['Wrong keys', '3']])
    expect(text()).not.toContain('Clean run.')
  })

  it('a Learn run with every note right shows 100% right first time', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    expect(host.querySelector('[data-score-percent]')?.textContent).toBe('100%')
    expect(host.querySelector('[data-figure]')?.textContent).toContain('right first time')
  })

  it('the first clean Learn run below full speed asks for one more instead of stepping up', async () => {
    seed('tempo', { percent: 50, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    expect(text()).toContain('Clean run. One more clean run at 50% speed, then it goes faster.')
    expect(host.querySelector('[data-speed-value]')?.textContent).toBe('50%')
  })

  it('a clean run after a tempo change by hand does not promise a step-up', async () => {
    seed('tempo', { percent: 50, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await click(buttonNamed(/^Slower/))
    await learnWholeSong()
    expect(host.querySelector('[data-result-card]')).not.toBeNull()
    expect(text()).toContain("Clean run. Try 50% speed when you're ready.")
    expect(text()).not.toContain('then it goes faster')
  })

  for (const layout of ['both', 'falling']) {
    it(`no element outside the announcement says 'One more clean run' (${layout})`, async () => {
      localStorage.setItem(`layout:${SONG}`, layout)
      seed('tempo', { percent: 50, auto: true })
      await showPlay()
      await click(buttonNamed(/^Learn/))
      await learnWholeSong()
      const outside = [...host.querySelectorAll('*')].filter(
        (el) => el.children.length === 0 && (el.textContent ?? '').includes('One more clean run') && !el.closest('[role="status"]')
      )
      // The sheet layouts say it only in the announcement (and the row's title). The falling layout also draws it once, in the card's next-step line.
      expect(outside.map((el) => el.closest('[data-result-card]') !== null)).toEqual(layout === 'falling' ? [true] : [])
    })
  }

  it('in a sheet layout the once-more sentence shows once, in the result row', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    seed('tempo', { percent: 50, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await learnWholeSong()
    const sentence = 'Clean run. One more clean run at 50% speed, then it goes faster.'
    // The row shows the short line once; the whole sentence is in its title and not drawn a second time in the status row.
    const shown = [...host.querySelectorAll('*')].filter(
      (el) => el.children.length === 0 && (el.textContent ?? '').includes('Once more') && !(el.textContent ?? '').startsWith('Song finished')
    )
    expect(shown).toHaveLength(1)
    expect(host.querySelector('[data-result-row]')?.textContent).toContain('Clean run. Once more.')
    expect(host.querySelector('[data-result-row]')?.getAttribute('title')).toContain(sentence)
    // The one finish announcement still says it.
    const announced = [...host.querySelectorAll('[role="status"]')].find((el) => (el.textContent ?? '').startsWith('Song finished'))
    expect(announced?.textContent).toContain(sentence)
  })

  for (const layout of ['falling', 'both']) {
    it(`a finished run that stepped the speed up shows no step note in the status row (${layout})`, async () => {
      localStorage.setItem(`layout:${SONG}`, layout)
      seed('tempo', { percent: 50, auto: true })
      await showPlay()
      await click(buttonNamed(/^Learn/))
      await learnWholeSong()
      await click(buttonNamed(/Learn$/))
      await learnWholeSong()
      expect(speedValue()).toBe('60%')
      expect(text()).not.toContain('Nice run. Next time')
    })
  }

  it('clears the finished result when the tempo is changed, so the advice is never stale', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(host.querySelector('[data-result-card]')).not.toBeNull()
    await click(buttonNamed(/^Slower/))
    expect(host.querySelector('[data-result-card]')).toBeNull()
    expect(text()).not.toContain('Notes right: ')
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('false')
  })

  it('has one status message for the finish, and the card and the row are aria-hidden pictures of it', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    const card = host.querySelector('[data-result-card]')!
    expect(card.querySelector('[data-score-col]')?.getAttribute('aria-hidden')).toBe('true')
    expect(card.querySelector('[data-figure]')?.parentElement?.getAttribute('aria-hidden')).toBe('true')
    const statuses = [...host.querySelectorAll('[role="status"]')].filter((el) => /Notes right: /.test(el.textContent ?? ''))
    expect(statuses).toHaveLength(1)
    expect(statuses[0].textContent).toMatch(/^Song finished\. 0%\. Notes right: 0 of \d+\. Wrong keys: 1\./)
    expect(statuses[0].textContent).toContain('Try one hand first.')
  })

  it('shows no stale keys-down text after the run has finished', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await act(async () => {
      for (const l of midiListeners) l([{ kind: 'on', note: 61, velocity: 80, timeUs: 0 } as MidiEvent])
    })
    expect(text()).toContain('Keys down: ')
    await act(async () => falling.props!.onEnd())
    expect(text()).not.toContain('Keys down')
    expect(text()).not.toContain('No keys down')
  })

  it('shows the old best and keeps it when the run is not better', async () => {
    localStorage.setItem(`score:${SONG}:watch:both`, JSON.stringify(perfect))
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(text()).toContain('Best Play along run: 100% notes right, 100% on time, at 100% speed.')
    expect(text()).not.toContain('New best!')
    expect(storedBest('watch')).toEqual(perfect)
  })

  it('scores a run once even when the end is seen twice', async () => {
    localStorage.setItem(`score:${SONG}:watch:both`, JSON.stringify(worse))
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => {
      falling.props!.onEnd()
      falling.props!.onEnd()
    })
    // The run is under 80% right: the stored best stays and is shown, once.
    expect(text()).toContain('Best Play along run: 80% notes right, 63% on time, at 100% speed.')
    expect(text()).not.toContain('New best')
    expect(storedBest('watch')).toEqual(worse)
  })

  it('Learn shows only the right-notes score and says timing is not scored', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    // After the lead-in: a wrong key before the first note is not counted.
    await until(() => text().includes('Waiting for you:'))
    await endAfterWrongKey()
    expect(statPairs().find(([label]) => label === 'First-try notes')?.[1]).toMatch(/^0 of \d+$/)
    expect(statPairs()).toContainEqual(['Wrong keys', '1'])
    expect(text()).toContain('Learn waits for you, so timing is not scored.')
    expect(text()).toContain('Best run: none yet (needs 80% right first time).')
    expect(text()).toContain('0% right first time: 0 of ' + String(falling.props!.timed.notes.length) + ' notes, 1 wrong key.')
    expect(text()).not.toContain('On time')
    expect(storedBest('learn')).toBeNull()
  })

  it('keeps the best per hands choice: a right-hand run does not touch the best of both hands', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    localStorage.setItem(`score:${SONG}:watch:both`, JSON.stringify(perfect))
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    // A run under 80% right takes no best slot, in any hands choice.
    expect(text()).toContain('Best run: none yet (needs 80% notes right and 60% on time).')
    expect(storedBest('watch', 'right')).toBeNull()
    expect(storedBest('watch')).toEqual(perfect)
  })

  it('ignores a best saved under the old key without hands', async () => {
    localStorage.setItem(`score:${SONG}:watch`, JSON.stringify(perfect))
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(text()).toContain('Best run: none yet (needs 80% notes right and 60% on time).')
  })

  it('a slower run does not replace a faster best, even with more right notes', async () => {
    localStorage.setItem(`score:${SONG}:watch:both`, JSON.stringify({ ...worse, tempoPercent: 100 }))
    seed('tempo', { percent: 70, auto: false })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await endAfterWrongKey()
    expect(text()).toContain('Best Play along run: 80% notes right, 63% on time, at 100% speed.')
    expect(text()).not.toContain('New best!')
  })

  it('Listen shows and saves no score', async () => {
    await showPlay()
    await click(buttonNamed('Listen'))
    await act(async () => falling.props!.onEnd())
    expect(text()).not.toContain('Notes right')
    expect(text()).not.toContain('best')
    expect(storedBest('watch')).toBeNull()
    expect(storedBest('learn')).toBeNull()
  })

  it('a loop round shows and saves no score', async () => {
    seed('loop', { on: true, fromBar: 8, toBar: 8 })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await until(() => round() === 2)
    expect(text()).not.toContain('Notes right')
    expect(storedBest('watch')).toBeNull()
  })

  it('Restart song, a new run and turning the loop on clear the score lines', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('Best run: none yet')
    await click(buttonNamed('Restart song'))
    expect(text()).not.toContain('Notes right')
    expect(text()).not.toContain('Best run')
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('Best run: none yet')
    await click(buttonNamed(/^Loop: /))
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    expect(text()).not.toContain('Notes right')
    expect(text()).not.toContain('Best run')
    await click(buttonNamed(/^Learn/))
    expect(text()).not.toContain('Best Play along run')
  })
})

describe('Play: Restart song in the middle of a run', () => {
  const NOT_SAVED = 'This run was not finished, so it is not saved.'
  const statusText = (): string => [...host.querySelectorAll('[role="status"]')].map((el) => el.textContent).join(' | ')

  it('says in the status line that a run stopped part-way is not saved', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await click(buttonNamed('Restart song'))
    expect(statusText()).toContain(NOT_SAVED)
  })

  it('says it for Learn too, and clears when a new run starts', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await click(buttonNamed('Restart song'))
    expect(statusText()).toContain(NOT_SAVED)
    await click(buttonNamed(/Play along$/))
    expect(statusText()).not.toContain(NOT_SAVED)
  })

  it('says it after Pause too, because the run is still part-way', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await click(buttonNamed('Pause'))
    await click(buttonNamed('Restart song'))
    expect(statusText()).toContain(NOT_SAVED)
  })

  it('says nothing when no run was going: not started, Listen, or a run that already finished', async () => {
    await showPlay()
    await click(buttonNamed('Restart song'))
    expect(statusText()).not.toContain(NOT_SAVED)
    await click(buttonNamed('Listen'))
    await click(buttonNamed('Restart song'))
    expect(statusText()).not.toContain(NOT_SAVED)
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    await click(buttonNamed('Restart song'))
    expect(statusText()).not.toContain(NOT_SAVED)
  })
})

describe('Play: one status message at the end of a run (S5)', () => {
  // Whether a screen reader would announce this element: a live region (role status, or aria-live polite or assertive)
  // that it is inside, unless an element on the way up says aria-live off.
  const isAnnounced = (el: Element): boolean => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      const live = node.getAttribute('aria-live')
      if (live === 'off') return false
      if (node.getAttribute('role') === 'status' || live === 'polite' || live === 'assertive') return true
    }
    return false
  }
  const paragraphWith = (pattern: RegExp): HTMLElement | undefined =>
    [...host.querySelectorAll<HTMLElement>('p')].find((p) => pattern.test(p.textContent ?? ''))

  beforeEach(() => {
    seed('tempo', { percent: 100, auto: true })
  })

  it('the running counts line is plain text, not announced every time it changes', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(1000)
    const counts = paragraphWith(/^Right \d+ · Missed \d+ · Wrong keys \d+$/)
    expect(counts).toBeDefined()
    expect(isAnnounced(counts!)).toBe(false)
    // Not a nested aria-live off inside a status region: the counts are outside every live region.
    expect(counts!.closest('[role="status"]')).toBeNull()
    expect(counts!.closest('[aria-live]')).toBeNull()
  })

  it('the Listen round line is outside every status region too', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    await showPlay()
    await click(buttonNamed(/^Listen$/))
    await run(500)
    const line = paragraphWith(/^Round \d+$/)
    expect(line).toBeDefined()
    expect(line!.closest('[role="status"], [aria-live]')).toBeNull()
  })

  it('after a finished run the step-up note is not a second status, the one finish status says it', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    const live = [...host.querySelectorAll<HTMLElement>('[role="status"], [aria-live="polite"], [aria-live="assertive"]')]
    const sayingNext = live.filter((el) => /Try one hand first\./.test(el.textContent ?? ''))
    expect(sayingNext).toHaveLength(1)
    expect(host.querySelector('[aria-live="off"]')).toBeNull()
  })

  it('has at most 2 status regions on the Play screen: idle, running and finished', async () => {
    await showPlay()
    const statuses = (): number => host.querySelectorAll('[role="status"]').length
    expect(statuses()).toBeLessThanOrEqual(2)
    await click(buttonNamed(/Play along$/))
    await run(1000)
    expect(statuses()).toBeLessThanOrEqual(2)
    await press(100)
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('Song finished')
    expect(statuses()).toBeLessThanOrEqual(2)
  })

  it('the speed value and the speed buttons: the value is plain text and the buttons say the speed now', async () => {
    await showPlay()
    const value = host.querySelector('[data-speed-value]')!
    expect(value.closest('[role="status"]')).toBeNull()
    const was = Number(/(\d+)%/.exec(value.textContent!)![1])
    expect(buttonNamed(/^Slower/).getAttribute('aria-label')).toBe(`Slower, speed now ${was}%`)
    expect(buttonNamed(/^Faster/).getAttribute('aria-label')).toBe(`Faster, speed now ${was}%`)
    await click(buttonNamed(/^Slower/))
    const now = Number(/(\d+)%/.exec(value.textContent!)![1])
    expect(now).toBeLessThan(was)
    expect(buttonNamed(/^Slower/).getAttribute('aria-label')).toBe(`Slower, speed now ${now}%`)
  })

  it('a step note that appears during a run is in the main status text', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    seed('loop', { on: true, fromBar: 5, toBar: 5 })
    seed('tempo', { percent: 70, auto: true })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    for (const [name, key] of [['F♯5', 78], ['E5', 76]] as const) {
      await until(() => text().includes(`Waiting for you: ${name} (`))
      await press(key)
    }
    await until(() => round() === 2)
    const live = [...host.querySelectorAll<HTMLElement>('[role="status"]')].filter((el) => /One more clean round at 70% speed/.test(el.textContent ?? ''))
    expect(live).toHaveLength(1)
    expect(live[0].textContent).toContain('Learn: the song waits for you.')
  })

  it('the finish sentence, the score and the best are one status message', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    const finished = [...host.querySelectorAll<HTMLElement>('[role="status"]')].filter((el) =>
      /Song finished\./.test(el.textContent ?? '')
    )
    expect(finished).toHaveLength(1)
    const message = finished[0].textContent ?? ''
    expect(message).toContain('Song finished.')
    expect(message).toContain('Notes right: 0 of')
    expect(message).toContain('Best run: none yet (needs 80% notes right and 60% on time).')
  })
})

describe('Play: layouts', () => {
  const radios = (): HTMLInputElement[] => [...host.querySelectorAll<HTMLInputElement>('[role="radiogroup"][aria-label="Show"] input')]
  const choose = async (label: string): Promise<void> => {
    await click(radios().find((r) => r.parentElement?.textContent === label)!)
  }
  const count = (kind: string): number => host.querySelectorAll(`[data-mock="${kind}"]`).length
  const saved = (): string | null => localStorage.getItem(`layout:${SONG}`)
  const legend = (): string => host.querySelector('#play-legend')?.textContent ?? ''

  it('has at most 2 status regions in every layout, idle and running (the sheet view adds none of its own)', async () => {
    await showPlay()
    for (const layout of ['Falling notes', 'Sheet', 'Notes + sheet']) {
      await choose(layout)
      expect(host.querySelectorAll('[role="status"]').length).toBeLessThanOrEqual(2)
      await click(buttonNamed(/Play along$/))
      await run(500)
      expect(host.querySelectorAll('[role="status"]').length).toBeLessThanOrEqual(2)
    }
  })

  it('offers Falling notes, Sheet and Notes + sheet in that order, starting on the falling notes', async () => {
    await showPlay()
    expect(radios().map((r) => r.parentElement?.textContent)).toEqual(['Falling notes', 'Sheet', 'Notes + sheet'])
    expect(radios().map((r) => r.checked)).toEqual([true, false, false])
    expect([count('falling'), count('sheet')]).toEqual([1, 0])
  })

  it('starts on the saved layout and saves every change', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    expect(radios().map((r) => r.checked)).toEqual([false, false, true])
    await choose('Sheet')
    expect(saved()).toBe('sheet')
    await choose('Falling notes')
    expect(saved()).toBe('falling')
  })

  it('shows one canvas area and one sheet at a time when switching', async () => {
    await showPlay()
    await choose('Notes + sheet')
    expect([count('falling'), count('sheet')]).toEqual([1, 1])
    await choose('Sheet')
    expect([count('falling'), count('sheet')]).toEqual([0, 1])
    await choose('Notes + sheet')
    expect([count('falling'), count('sheet')]).toEqual([1, 1])
    await choose('Falling notes')
    expect([count('falling'), count('sheet')]).toEqual([1, 0])
  })

  it('puts the sheet above the falling notes in Both', async () => {
    await showPlay()
    await choose('Notes + sheet')
    const sheet = host.querySelector('[data-mock="sheet"]')!
    const fallingArea = host.querySelector('[data-mock="falling"]')!
    expect(sheet.compareDocumentPosition(fallingArea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('writes the legend for each layout', async () => {
    await showPlay()
    // The hands are named with a word and a shape (colour is not the only sign); the pedal has its own item beside them.
    expect(legend()).toContain('Right')
    expect(legend()).toContain('Left')
    expect(legend()).not.toContain('Top staff')
    await choose('Notes + sheet')
    expect(legend()).toContain('Right')
    expect(legend()).toContain('Top staff = right, bottom = left')
    await choose('Sheet')
    expect(legend()).toContain('Top staff = right, bottom = left')
    expect(legend()).not.toContain('Right')
  })

  it('keeps the faded hand and the loop in the Both legend', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    expect(legend()).toContain('Top staff = right, bottom = left · Faded = left hand (not practising)')
    expect(legend()).toContain('Loop')
  })

  it('keeps the lit keys and fingers in Both and clears them only for Sheet', async () => {
    await showPlay()
    await act(async () => {
      falling.props!.onSounding(new Map([[72, 'right']]), new Map([[72, 3]]))
    })
    await choose('Notes + sheet')
    expect(host.querySelector('[data-note="72"]')?.textContent).toBe('R3')
    await choose('Sheet')
    expect(host.querySelector('[data-note="72"]')?.textContent).not.toBe('R3')
  })

  it('in Both only the falling notes end the song', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(40_000)
    expect(text()).not.toContain('Song finished')
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('Song finished')
  })

  it('in Sheet the end timer still ends the song', async () => {
    localStorage.setItem(`layout:${SONG}`, 'sheet')
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await until(() => text().includes('Song finished'), 60_000)
  })
})

describe('Play header and hint (B1, B2)', () => {
  const before = (a: Element, b: Element): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  const settings = (): HTMLElement => host.querySelector<HTMLElement>('#play-settings-panel')!
  const settingsButton = (): HTMLButtonElement => buttonNamed('Settings')

  it('keeps Speed up, Show hands, Hands, Loop and Fingers in the Settings panel, closed until the Settings button is pressed', async () => {
    await showPlay()
    expect(settingsButton().getAttribute('aria-expanded')).toBe('false')
    expect(settings().hidden).toBe(true)
    await click(settingsButton())
    expect(settingsButton().getAttribute('aria-expanded')).toBe('true')
    expect(settings().hidden).toBe(false)
    expect(settingsButton().getAttribute('aria-controls')).toBe('play-settings-panel')
    expect(settings().textContent).toContain('Speed up after 2 clean runs')
    expect(settings().textContent).toContain('Show hands')
    for (const name of [/^Hands/, /^Loop/, /^Fingers/]) {
      expect([...settings().querySelectorAll('button')].some((b) => name.test(b.textContent ?? ''))).toBe(true)
    }
    // Speed stays in the toolbar, outside the panel.
    expect(settings().contains(host.querySelector('[role="group"][aria-label="Speed"]'))).toBe(false)
  })

  it('closes the Settings panel with Escape (focus goes back to the button) and with a press elsewhere', async () => {
    await showPlay()
    await click(settingsButton())
    await act(async () => {
      settings().querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(settings().hidden).toBe(true)
    expect(document.activeElement).toBe(settingsButton())
    await click(settingsButton())
    expect(settings().hidden).toBe(false)
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(settings().hidden).toBe(true)
  })

  it('closes the Settings panel when Tab leaves its last control, even with no next stop to take the focus', async () => {
    await showPlay()
    await click(settingsButton())
    const last = [...settings().querySelectorAll<HTMLElement>('button, input')].pop()!
    last.focus()
    await act(async () => {
      last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(settings().hidden).toBe(true)
  })

  it('Escape in an open Hands panel closes only that panel, the Settings panel stays', async () => {
    await showPlay()
    await click(settingsButton())
    await click(buttonNamed(/^Hands: /))
    expect(host.querySelector('#play-hands-panel')).not.toBeNull()
    await act(async () => {
      host.querySelector('#play-hands-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(host.querySelector('#play-hands-panel')).toBeNull()
    expect(settings().hidden).toBe(false)
  })

  it('the toolbar holds Back, the title with a subtitle, the three modes, Pause, Restart song, Speed, Show and Settings in that order', async () => {
    await showPlay()
    const bar = host.querySelector('header')!
    const order = [
      [...bar.querySelectorAll('a')].find((a) => a.textContent === 'Back to your songs')!,
      bar.querySelector('h1')!,
      bar.querySelector('[role="radiogroup"][aria-label="Mode"]')!,
      buttonNamed('Pause'),
      buttonNamed('Restart song'),
      bar.querySelector('[role="group"][aria-label="Speed"]')!,
      bar.querySelector('[role="radiogroup"][aria-label="Show"]')!,
      settingsButton()
    ]
    for (const el of order) expect(bar.contains(el)).toBe(true)
    for (let i = 1; i < order.length; i++) expect(before(order[i - 1], order[i]), String(i)).toBe(true)
  })

  it('shows the whole title with no cut-off tooltip, after a quiet Back link on the same line', async () => {
    await showPlay()
    const h1 = host.querySelector('h1')!
    expect(h1.textContent).not.toBe('')
    expect(h1.hasAttribute('title')).toBe(false)
    const back = [...host.querySelectorAll('a')].find((a) => a.textContent === 'Back to your songs')!
    expect(back.classList.contains('button-secondary')).toBe(false)
    expect(before(back, h1)).toBe(true)
  })

  it('puts the status row under the toolbar and the hint under the status row', async () => {
    await showPlay()
    const bar = host.querySelector('header')!
    const status = host.querySelector('[data-status-row]')!
    const hint = host.querySelector('#play-hint-listen')!.closest('[data-hint-row]')!
    expect(bar.nextElementSibling?.contains(status)).toBe(true)
    expect(status.nextElementSibling).toBe(hint)
    expect(status.querySelector('[role="status"]')).not.toBeNull()
  })
})

describe('Play mode buttons: words', () => {
  it('names the silent mode Play along, and each mode button describes only its own sentence', async () => {
    await showPlay()
    expect(buttonNamed(/Play along$/)).toBeDefined()
    expect(buttonNamed(/song silent|song is silent/)).toBeUndefined()
    expect(buttonNamed(/Watch \(no sound\)/)).toBeUndefined()
    // The short name keeps the whole idea in its title and its description.
    expect(buttonNamed(/Play along$/).getAttribute('title')).toBe('Play along: the song keeps going and you keep up.')
    const describedBy = (name: RegExp): string => {
      const ids = (buttonNamed(name).getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
      expect(ids).toHaveLength(1)
      return document.getElementById(ids[0])?.textContent ?? ''
    }
    expect(describedBy(/^Listen$/)).toBe('Listen: hear the song.')
    expect(describedBy(/Play along$/)).toBe('Play along: the song keeps going and you keep up.')
    expect(describedBy(/^Learn$/)).toBe('Learn: play the lit key; the song waits.')
    expect(text()).toContain('Listen: hear the song. Play along: the song keeps going and you keep up. Learn: play the lit key; the song waits.')
  })

  it('says You play along. The song is silent. while Play along runs', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    expect(text()).toContain('You play along. The song is silent.')
  })
})

describe('Play: a first open and no piano', () => {
  const noPiano = (): void => {
    ;(window as unknown as { pianoLearner: { midi: { status: unknown } } }).pianoLearner.midi.status = () =>
      Promise.resolve({ ok: true, status: { connected: false } })
  }
  const pressedOf = (name: RegExp): string | null => buttonNamed(name).getAttribute('aria-checked')

  it('opens a song with no saved setting at 50% with the step-up box on', async () => {
    await showPlay()
    expect(host.querySelector('[data-speed-value]')?.textContent).toBe('50%')
    expect(buttonNamed(/^Learn/).disabled).toBe(false)
    expect((host.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(true)
  })

  it('shows the first-time line for a song with no saved setting, and Learn hides it', async () => {
    await showPlay()
    expect(text()).toContain('New? Choose Hands: Right, then press Learn.')
    await click(buttonNamed(/^Learn/))
    expect(text()).not.toContain('New? Choose Hands')
  })

  it('hides the first-time line for a song that already has a saved hands setting', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    expect(text()).not.toContain('New? Choose Hands')
  })

  it('does not start Learn with no piano and says to connect the piano first', async () => {
    noPiano()
    await showPlay()
    await click(buttonNamed(/^Learn/))
    expect(pressedOf(/^Learn/)).toBe('false')
    expect(text()).toContain('Connect your piano and switch it on, then press Learn.')
    expect(text()).not.toContain('Waiting for you')
  })

  it('does not start Play along with no piano and says to connect the piano first', async () => {
    noPiano()
    await showPlay()
    await click(buttonNamed(/Play along$/))
    expect(pressedOf(/Play along$/)).toBe('false')
    expect(text()).toContain('Connect your piano and switch it on, then press Play along.')
    expect(text()).not.toContain('You play along. The song is silent.')
  })

  it('Listen needs no piano, and its start replaces the no-piano line', async () => {
    noPiano()
    await showPlay()
    await click(buttonNamed(/^Learn/))
    expect(text()).toContain('Connect your piano and switch it on, then press Learn.')
    await click(buttonNamed('Listen'))
    expect(text()).not.toContain('Connect your piano')
    expect(text()).toContain('Playing with sound.')
  })

  it('a Play along run with no key pressed saves no score and shows no score line', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await act(async () => falling.props!.onEnd())
    expect(localStorage.getItem(`score:${SONG}:watch:both`)).toBeNull()
    expect(text()).not.toContain('Notes right: ')
    expect(text()).not.toContain('New best!')
  })
})

describe('Play: changing settings while a run is going (A5)', () => {
  const lastTime = (events: unknown): number => Math.max(...(events as Array<{ timeMs: number }>).map((e) => e.timeMs))
  const chooseHands = async (label: string): Promise<void> => {
    await click(buttonNamed(/^Hands: /))
    const radio = [...host.querySelectorAll<HTMLInputElement>('input[name="play-hands"]')].find((r) => r.parentElement?.textContent === label)!
    await click(radio)
  }

  it('changeTempo while Listen runs starts the engine song again at the new speed', async () => {
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(2300)
    expect(playCalls).toHaveLength(1)
    const stopsBefore = stopCalls
    await click(buttonNamed(/^Slower/))
    await run(2500)
    expect(speedValue()).toBe('90%')
    expect(playCalls).toHaveLength(2)
    expect(stopCalls).toBeGreaterThan(stopsBefore)
    expect(lastTime(playCalls[1][0])).toBeGreaterThan(lastTime(playCalls[0][0]))
    expect(text()).toContain('Playing with sound.')
  })

  it('changeHands while Listen runs starts the engine song again without the muted hand, and keeps Listen on', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(2300)
    expect(playCalls).toHaveLength(1)
    const heard = (playCalls[0][0] as unknown[]).length
    await click(buttonNamed(/^Hands: /))
    await click([...host.querySelectorAll<HTMLInputElement>('input[name="play-other-hand"]')].find((r) => r.parentElement?.textContent === 'Mute it')!)
    await run(2500)
    expect(playCalls).toHaveLength(2)
    expect((playCalls[1][0] as unknown[]).length).toBeGreaterThan(0)
    expect((playCalls[1][0] as unknown[]).length).toBeLessThan(heard)
    expect(buttonNamed(/Listen$/).getAttribute('aria-checked')).toBe('true')
  })

  it('changeHands while Play along runs goes back to the start, idle, with the new hand', async () => {
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(500)
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('true')
    await chooseHands('Left hand')
    expect(buttonNamed(/^Hands: Left/)).toBeDefined()
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('false')
    expect(playCalls).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem(`hands:${SONG}`)!)).toMatchObject({ choice: 'left' })
  })

  it('Pause then resume in Learn waits at the same step until its key is pressed', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you: F♯5 ('))
    await click(buttonNamed('Pause'))
    expect(buttonNamed(/Learn$/).getAttribute('aria-checked')).toBe('true')
    await click(buttonNamed(/Learn$/))
    await run(1500)
    expect(text()).toContain('Waiting for you: F♯5 (')
    await press(78)
    await until(() => text().includes('Waiting for you: E5 ('))
  })
})

describe('Play: the taller-window hint and the sheet strip (B5)', () => {
  const HINT = 'Notes + sheet works best in a taller window.'
  const setHeight = async (px: number): Promise<void> => {
    await act(async () => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: px })
      window.dispatchEvent(new Event('resize'))
    })
  }
  const radio = (label: string): HTMLInputElement =>
    [...host.querySelectorAll<HTMLInputElement>('[role="radiogroup"][aria-label="Show"] input')].find((r) => r.parentElement?.textContent === label)!

  beforeEach(() => {
    sheet.props = undefined
  })
  afterEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
  })

  it('shows the one-line hint under the sheet in Notes + sheet when the window is under 800 px tall', async () => {
    await setHeight(700)
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    const hint = [...host.querySelectorAll('p')].find((p) => p.textContent === HINT)
    expect(hint).toBeDefined()
    expect(host.querySelector('[data-mock="sheet"]')!.compareDocumentPosition(hint!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('has no hint in a tall window, nor in the other layouts', async () => {
    await setHeight(900)
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    expect(text()).not.toContain(HINT)
    await setHeight(700)
    expect(text()).toContain(HINT)
    await click(radio('Sheet'))
    expect(text()).not.toContain(HINT)
    await click(radio('Falling notes'))
    expect(text()).not.toContain(HINT)
  })

  it('shows the hint at 799 px and not at 800 px', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await setHeight(799)
    await showPlay()
    expect(text()).toContain(HINT)
    await setHeight(800)
    expect(text()).not.toContain(HINT)
  })

  it('tells the sheet which hand to fade', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    expect(sheet.props?.fadedHand).toBe('left')
  })

  it('gives the sheet strip the height of one system as its least height', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    await act(async () => sheet.props!.onSystemHeight!(150))
    const strip = host.querySelector('[data-mock="sheet"]')!.parentElement!
    expect(strip.style.getPropertyValue('--sheet-system')).toBe('150px')
  })
})

describe('Play: why a button is off (B6)', () => {
  const why = (b: HTMLElement): [string | null, string | null] => [b.getAttribute('title'), b.getAttribute('aria-description')]

  it('Pause says nothing is playing while idle, and has only its name as title once something plays', async () => {
    await showPlay()
    expect(why(buttonNamed('Pause'))).toEqual(['Nothing is playing', 'Nothing is playing'])
    await click(buttonNamed(/Play along$/))
    await run(500)
    // The tooltip of an icon button is its name; only the reason for being off is also the description.
    expect(why(buttonNamed('Pause'))).toEqual(['Pause', null])
  })

  it('the tempo + says it is at the top, the - says it is at the bottom, and neither gives a reason in between', async () => {
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    expect(why(buttonNamed(/^Faster/))).toEqual(['Speed is already at the top', 'Speed is already at the top'])
    expect(why(buttonNamed(/^Slower/))).toEqual(['Slower', null])
    await act(async () => root.unmount())
    root = createRoot(host)
    localStorage.clear()
    seed('tempo', { percent: 25, auto: false })
    await showPlay()
    expect(why(buttonNamed(/^Slower/))).toEqual(['Speed is already at the bottom', 'Speed is already at the bottom'])
    expect(why(buttonNamed(/^Faster/))).toEqual(['Faster', null])
  })
})

describe('which control a next-step button changed', () => {
  const state = { hands: 'both', percent: 100, mode: 'learn' } as const
  it('names hands before tempo, tempo before mode, and nothing when nothing changes', () => {
    const base = { label: 'x', resetStreak: true } as const
    expect(stepChange({ ...base, hands: 'right', tempoPercent: 50, mode: 'watch' }, state)).toBe('hands')
    expect(stepChange({ ...base, tempoPercent: 50, mode: 'watch' }, state)).toBe('tempo')
    expect(stepChange({ ...base, mode: 'watch' }, state)).toBe('mode')
    expect(stepChange({ ...base, hands: 'both', tempoPercent: 100, mode: 'learn' }, state)).toBeUndefined()
  })
})

describe('the Open Sound link', () => {
  const soundLink = (): HTMLAnchorElement | null => host.querySelector('a[href="#/sound"]')
  it('is shown when the piano could not be checked', async () => {
    pianoAnswers({ ok: false, error: 'no' })
    await showPlay()
    expect(soundLink()?.textContent).toBe('Open Sound & Delay')
  })
  it('is shown after a run in which no key was played', async () => {
    await showPlay()
    expect(soundLink()).toBeNull()
    await click(buttonNamed(/Play along$/))
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('No keys were played')
    expect(soundLink()?.textContent).toBe('Open Sound & Delay')
  })
})

describe('the help for a piano that is not found', () => {
  it('is in the title and in a hidden copy of the short line, not in the visible words', async () => {
    pianoAnswers({ ok: true, status: { connected: false } })
    await showPlay()
    const help = 'Check that the piano is on and the USB cable is plugged in.'
    const line = [...host.querySelectorAll('[role="status"]')].find((el) => el.textContent?.includes('No piano found'))!
    expect(line.getAttribute('title')).toBe(help)
    expect(line.textContent).toContain(help)
    const copy = [...line.querySelectorAll('span')].find((el) => el.textContent?.includes(help))!
    expect(copy.className).toContain('visuallyHidden')
  })
})

describe('a link that opens Play with a start flag', () => {
  it('has Hands: Right and Learn chosen and started once', async () => {
    await showPlay({ hands: 'right', mode: 'learn' })
    await run(100)
    expect(host.textContent).toContain('Hands: Right')
    expect(buttonNamed(/Learn$/).getAttribute('aria-checked')).toBe('true')
  })
  it('does nothing extra without a flag', async () => {
    await showPlay()
    await run(100)
    expect(host.textContent).toContain('Hands: Both')
    expect(buttonNamed(/Learn$/).getAttribute('aria-checked')).toBe('false')
  })
})

describe('a link start flag runs once', () => {
  it('Hands set to Both afterwards stays Both', async () => {
    await showPlay({ hands: 'right', mode: 'learn' })
    await run(100)
    expect(host.textContent).toContain('Hands: Right')
    await click(buttonNamed(/^Hands/))
    const both = host.querySelector<HTMLInputElement>('#play-hands-panel input[type="radio"][value="both"]')
    expect(both).not.toBeNull()
    await click(both!)
    await run(100)
    expect(host.textContent).toContain('Hands: Both')
  })
})

describe('the left-hand hint follows the notes that are shown', () => {
  // The sample plus a last bar with one whole left-hand note: the whole song travels, bars 1 to 2 are all short notes.
  const withWholeNote = (): unknown => {
    const song = JSON.parse(JSON.stringify(sampleJson)) as { measures: unknown[]; notes: unknown[] }
    song.measures.push({ index: 8, start: 32, timeSignature: { beats: 4, beatUnit: 4 } })
    song.notes.push({ id: 'whole', pitch: 33, start: 32, duration: 4, hand: 'left' })
    return song
  }
  const open = async (): Promise<void> => {
    ;(window as unknown as { pianoLearner: { songs: unknown } }).pianoLearner.songs = { get: () => Promise.resolve({ ok: true, song: withWholeNote() }) }
    await act(async () => {
      root.render(<Play songId="with-whole-note" />)
    })
    await click(buttonNamed(/^Hands/))
  }
  const panel = (): string => host.querySelector('#play-hands-panel')?.textContent ?? ''

  it('says the left hand travels when the song has a whole note', async () => {
    await open()
    expect(panel()).toContain('your hand moves to new places')
  })

  it('says to let go of each note when the looped bars have only short left-hand notes', async () => {
    seed('loop', { on: true, fromBar: 1, toBar: 2 })
    await open()
    expect(panel()).toContain('you do not need to hold the notes')
  })
})

describe('Listen with the sound off', () => {
  const soundOff = (): void => {
    ;(window as unknown as { pianoLearner: { audio: { state: () => Promise<unknown> } } }).pianoLearner.audio.state = () => Promise.resolve({ phase: 'off' })
  }
  const listenButton = (): HTMLButtonElement => buttonNamed(/Listen$/)

  it('keeps Listen lit, counts nothing and says only that the sound is off', async () => {
    soundOff()
    await showPlay()
    await click(listenButton())
    await run(500)
    expect(listenButton().getAttribute('aria-checked')).toBe('true')
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('false')
    expect(text()).toContain('Sound is off. Press Open Sound & Delay to turn it on.')
    expect(text()).not.toContain('Missed')
    expect(host.querySelector('a[href="#/sound"]')?.textContent).toBe('Open Sound & Delay')
    expect(playCalls).toHaveLength(0)
  })

  it('ends without a score, a "Finished" line or "No keys were played"', async () => {
    soundOff()
    await showPlay()
    await click(listenButton())
    await run(500)
    await act(async () => falling.props!.onEnd())
    expect(text()).not.toContain('Finished:')
    expect(text()).not.toContain('0 of')
    expect(text()).not.toContain('No keys were played')
    expect(text()).not.toContain('Missed')
    expect(listenButton().getAttribute('aria-checked')).toBe('true')
    // Nothing was heard, so the end line does not say "again".
    expect(text()).toContain('Song finished with no sound. Press Open Sound & Delay, then Listen.')
    expect(text()).not.toContain('to hear it again')
    expect(host.querySelector('a[href="#/sound"]')?.textContent).toBe('Open Sound & Delay')
  })

  it('does the same when the engine refuses the song', async () => {
    ;(window as unknown as { pianoLearner: { song: { play: () => Promise<unknown> } } }).pianoLearner.song.play = () =>
      Promise.resolve({ ok: false, error: 'No sound device.' })
    await showPlay()
    await click(listenButton())
    await run(5000)
    expect(listenButton().getAttribute('aria-checked')).toBe('true')
    expect(text()).toContain('No sound device.')
    expect(text()).not.toContain('Missed')
    await act(async () => falling.props!.onEnd())
    // Same end as a Listen with the sound off: the line says what to do, and links to Open Sound.
    expect(text()).toContain('Song finished with no sound. Press Open Sound & Delay, then Listen.')
    expect(text()).not.toContain('to hear it again')
    expect(host.querySelector('a[href="#/sound"]')?.textContent).toBe('Open Sound & Delay')
  })
})

describe('Play along finished with no key pressed', () => {
  it('says no keys were played and never "0 of"', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await act(async () => falling.props!.onEnd())
    expect(text()).toContain('No keys were played')
    expect(text()).not.toContain('0 of')
    expect(text()).not.toContain('Finished:')
  })
})

describe('the right-hand hint', () => {
  const handsPanel = async (): Promise<string> => {
    await click(buttonNamed(/^Hands/))
    return host.querySelector('#play-hands-panel')?.textContent ?? ''
  }
  const hintParagraphs = (panelId: string): string[] =>
    [...host.querySelectorAll(`#${panelId} p`)].map((p) => p.textContent ?? '').filter((t) => /^(Left|Right) hand:/.test(t))
  it('shows for Canon when the right hand is asked', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    expect(await handsPanel()).toContain('Right hand: this song uses more than five keys, so your fingers cross. Going down, bring finger 3 over your thumb')
  })
  it('is not shown when only the left hand is practised', async () => {
    seed('hands', { choice: 'left', other: 'hear' })
    await showPlay()
    expect(await handsPanel()).not.toContain('Right hand:')
  })
  it('gives each hand its own paragraph, left first, in the Hands and the Fingers panels', async () => {
    await showPlay()
    await click(buttonNamed(/^Hands/))
    const inHands = hintParagraphs('play-hands-panel')
    expect(inHands).toHaveLength(2)
    expect(inHands[0]).toMatch(/^Left hand: /)
    expect(inHands[1]).toMatch(/^Right hand: /)
    await click(buttonNamed(/^Fingers/))
    expect(hintParagraphs('play-fingers-panel')).toEqual(inHands)
  })
  it('works the hints out once, not again when a key event re-renders the screen', async () => {
    await showPlay()
    await click(buttonNamed(/^Hands/))
    const left = vi.mocked(leftHandHint)
    const right = vi.mocked(rightHandHint)
    const before = [left.mock.calls.length, right.mock.calls.length]
    await press(60)
    await press(62)
    expect([left.mock.calls.length, right.mock.calls.length]).toEqual(before)
  })
})

describe('the other hand as a backing track', () => {
  const lastTime = (events: unknown): number => Math.max(...(events as Array<{ timeMs: number }>).map((e) => e.timeMs))
  const expectedBackingEvents = (hand: 'left' | 'right'): unknown => songEventsPlan(songNotesInSeconds(sampleJson as unknown as Song), DEFAULT_VELOCITY, 1, hand).events
  const leftOnlyAtFull = expectedBackingEvents('left')

  it('Learn with the right hand and the other hand heard starts a backing song of left-hand notes only', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await run(3000)
    expect(playCalls.length).toBeGreaterThan(0)
    // Learn plays one step at a time: the first segment is a part of the left-hand notes, and only of them.
    const first = playCalls[0][0] as unknown[]
    expect(first.length).toBeGreaterThan(0)
    expect(first.length).toBeLessThan((leftOnlyAtFull as unknown[]).length)
    for (const e of first) expect(leftOnlyAtFull).toContainEqual(e)
  })

  it('plays no backing when the other hand is muted or both hands are practised', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'mute' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await run(3000)
    expect(playCalls).toHaveLength(0)
    act(() => root.unmount())
    root = createRoot(host)
    seed('hands', { choice: 'both', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await run(3000)
    expect(playCalls).toHaveLength(0)
  })

  it('stops at a Learn hold and starts again from the clock when the step is done', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you:'))
    await run(100)
    const playsAtHold = playCalls.length
    const stopsAtHold = stopCalls
    expect(playsAtHold).toBeGreaterThan(0)
    expect(stopsAtHold).toBeGreaterThan(0)
    // While the song waits nothing is sent.
    await run(1000)
    expect(playCalls).toHaveLength(playsAtHold)
    const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())!
    const byName = new Map((falling.props!.timed.notes as unknown as Array<{ pitch: number }>).map((n) => [noteName(n.pitch), n.pitch]))
    await press(...m[1].replace(/ \([^)]*\)/g, '').split(/, | and /).map((nm) => byName.get(nm)!))
    await run(100)
    expect(playCalls.length).toBe(playsAtHold + 1)
    expect(playCalls[playsAtHold][1]).toBeGreaterThanOrEqual(0)
  })

  it('stops when Learn is paused', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await run(3000)
    const stopsBefore = stopCalls
    await click(buttonNamed('Pause'))
    expect(stopCalls).toBeGreaterThan(stopsBefore)
  })

  it('starts the backing again at the new speed after a tempo change', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(300)
    const before = playCalls.length
    expect(before).toBeGreaterThan(0)
    await click(buttonNamed(/^Slower/))
    await run(300)
    expect(playCalls.length).toBe(before + 1)
    expect(lastTime(playCalls[before][0])).toBeGreaterThan(lastTime(playCalls[0][0]))
  })

  it('Play along with a loop passes the loop to the engine', async () => {
    seed('loop', { on: true, fromBar: 2, toBar: 2 })
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(100)
    expect(playCalls).toHaveLength(1)
    expect(playCalls[0][1]).toBe(1400)
    expect(playCalls[0][2]).toEqual({ startMs: 1400, endMs: 4800 })
  })

  it('starting Listen stops the backing first, and Listen then plays both hands', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(3000)
    const stopsBefore = stopCalls
    const playsBefore = playCalls.length
    await click(buttonNamed('Listen'))
    await run(100)
    expect(stopCalls).toBeGreaterThan(stopsBefore)
    expect(playCalls).toHaveLength(playsBefore + 1)
    expect((playCalls[playsBefore][0] as unknown[]).length).toBeGreaterThan((leftOnlyAtFull as unknown[]).length)
    // The backing does not start again under Listen.
    await run(3000)
    expect(playCalls).toHaveLength(playsBefore + 1)
  })

  it('Play along does not claim the other hand plays when the sound is off', async () => {
    ;(window as unknown as { pianoLearner: { audio: { state: () => Promise<unknown> } } }).pianoLearner.audio.state = () => Promise.resolve({ phase: 'off' })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(300)
    expect(text()).not.toContain('The other hand plays for you.')
    expect(text()).toContain('You play along. The song is silent.')
  })

  it('Play along says the other hand plays for you, and keeps the old words when it is muted', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(300)
    expect(text()).toContain('You play along. The other hand plays for you.')
    act(() => root.unmount())
    root = createRoot(host)
    seed('hands', { choice: 'right', other: 'mute' })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await run(300)
    expect(text()).toContain('You play along. The song is silent.')
  })

  it('switching from Learn to Play along keeps the backing playing', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await run(300)
    await click(buttonNamed(/Play along$/))
    await run(300)
    const last = playCalls[playCalls.length - 1]
    expect(last[0]).toEqual(leftOnlyAtFull)
    const plays = playCalls.length
    await run(3000)
    expect(playCalls).toHaveLength(plays)
  })

  it('Learn: the backing after a hold starts with nothing that belongs after the next step', async () => {
    seed('tempo', { percent: 100, auto: false })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await until(() => text().includes('Waiting for you:'))
    await run(100)
    const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())!
    const byName = new Map((falling.props!.timed.notes as unknown as Array<{ pitch: number }>).map((n) => [noteName(n.pitch), n.pitch]))
    const at = playCalls.length
    await press(...m[1].replace(/ \([^)]*\)/g, '').split(/, | and /).map((nm) => byName.get(nm)!))
    await run(100)
    expect(playCalls.length).toBe(at + 1)
    const segment = playCalls[at][0] as Array<{ timeMs: number; on: boolean }>
    const fromMs = playCalls[at][1]
    // Every note-on lies inside one step: from the start of the segment to less than a few seconds on, never the whole song.
    const ons = segment.filter((e) => e.on)
    expect(ons.every((e) => e.timeMs >= fromMs)).toBe(true)
    expect(segment.length).toBeLessThan((leftOnlyAtFull as unknown[]).length)
  })

  it('with the sound off sends nothing and shows no error text', async () => {
    ;(window as unknown as { pianoLearner: { audio: { state: () => Promise<unknown> } } }).pianoLearner.audio.state = () => Promise.resolve({ phase: 'off' })
    seed('hands', { choice: 'right', other: 'hear' })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await run(3000)
    expect(playCalls).toHaveLength(0)
    expect(text()).not.toContain('Sound is off')
    expect(text()).not.toContain('could not start')
  })
})

describe('advice for a song read from a video', () => {
  const ADVICE = 'New song from a video: choose Hands: Right, then press Learn. It starts slow, at 50%.'
  const openAs = async (source: Song['source']): Promise<void> => {
    const song = { ...(JSON.parse(JSON.stringify(sampleJson)) as Song), source }
    ;(window as unknown as { pianoLearner: { songs: unknown } }).pianoLearner.songs = { get: () => Promise.resolve({ ok: true, song }) }
    await act(async () => {
      root.render(<Play songId="some-song" />)
    })
  }

  it('shows one line of advice for a song from a video, next to the hint about the modes', async () => {
    await openAs({ kind: 'video', fileName: 'clip.mp4' })
    expect(text()).toContain(ADVICE)
    expect(text().split(ADVICE)).toHaveLength(2)
    expect(host.querySelector('#play-hint-video')?.textContent).toBe(ADVICE)
    expect(host.querySelector('#play-hint-video')?.closest('p')?.textContent).toContain('Learn: play the lit key; the song waits.')
  })

  it('says the real speed, and does not say it starts slow when the speed is high', async () => {
    seed('tempo', { percent: 100, auto: false })
    await openAs({ kind: 'video', fileName: 'clip.mp4' })
    expect(host.querySelector('#play-hint-video')?.textContent).toBe(
      'New song from a video: choose Hands: Right, then press Learn. The speed is 100%. Try 60% or less first.'
    )
  })

  it('shows the advice once: the first-time line is hidden for a video song', async () => {
    await openAs({ kind: 'video', fileName: 'clip.mp4' })
    expect(text()).not.toContain('New? Choose Hands')
    expect(text()).not.toContain('Start with one hand')
  })

  it('shows no advice for a song from a sheet, a file or the sample', async () => {
    await openAs({ kind: 'sheet', fileName: 'tune' })
    expect(text()).not.toContain(ADVICE)
    await openAs({ kind: 'musicxml', fileName: 'tune.musicxml' })
    expect(text()).not.toContain(ADVICE)
    await showPlay()
    expect(text()).not.toContain(ADVICE)
  })
})

describe('Play: the hands over the keyboard', () => {
  const toggle = (): HTMLInputElement => host.querySelector('input[data-hands-toggle]') as HTMLInputElement
  const handsDrawn = (): number => host.querySelectorAll('[data-hands] [data-hand]').length

  it('has a Hands switch that starts on', async () => {
    await showPlay()
    expect(toggle()).not.toBeNull()
    expect(toggle().checked).toBe(true)
    expect(host.querySelector('[data-hands]')).not.toBeNull()
  })

  it('draws the hands while Play along runs, and no hand before it starts', async () => {
    await showPlay()
    expect(handsDrawn()).toBe(0)
    await click(buttonNamed(/Play along$/))
    // The first notes are 1 s in; the hands come when a note is within 0.6 s.
    await until(() => handsDrawn() > 0)
    expect(host.querySelector('[data-hands] [data-finger="1"]')).not.toBeNull()
  })

  it('does not draw them in Listen', async () => {
    await showPlay()
    await click(buttonNamed(/Listen$/))
    await run(2500)
    expect(host.querySelector('[data-hands]')).not.toBeNull()
    expect(handsDrawn()).toBe(0)
  })

  it('turns off and removes the strip, and remembers the choice', async () => {
    await showPlay()
    await click(toggle())
    expect(host.querySelector('[data-hands]')).toBeNull()
    expect(localStorage.getItem('pianoLearner.handsView')).toBe('off')
    await act(async () => root.unmount())
    root = createRoot(host)
    await showPlay()
    expect(toggle().checked).toBe(false)
    expect(host.querySelector('[data-hands]')).toBeNull()
    await click(toggle())
    expect(toggle().checked).toBe(true)
    expect(localStorage.getItem('pianoLearner.handsView')).toBe('on')
  })

  it('is not shown with the sheet alone, and the strip goes with it; it comes back with Notes + sheet', async () => {
    await showPlay()
    const radio = (name: string): HTMLElement => [...host.querySelectorAll('input[name="play-view"]')].find((i) => i.closest('label')!.textContent === name) as HTMLElement
    await click(radio('Sheet'))
    expect(host.querySelector('[data-hands]')).toBeNull()
    expect(toggle()).toBeNull()
    await click(radio('Notes + sheet'))
    expect(host.querySelector('[data-hands]')).not.toBeNull()
    expect(toggle().checked).toBe(true)
  })

  it('draws the hands inside the keyboard board', async () => {
    await showPlay()
    expect(host.querySelector('[role="img"] [data-hands]')).not.toBeNull()
  })

  it('is a real switch named by its visible label, with the word On or Off beside it', async () => {
    await showPlay()
    expect(toggle().getAttribute('role')).toBe('switch')
    const label = toggle().closest('label')!
    const word = label.querySelector('[aria-hidden="true"]')!
    expect(label.textContent).toBe('Show handsOn')
    expect(word.textContent).toBe('On')
    await click(toggle())
    expect(word.textContent).toBe('Off')
  })

  const HANDS_SENTENCE = 'Circles are fingertips with finger numbers. The bar is the palm. The ringed circle is the finger playing now.'
  const handsHint = (): string | undefined => host.querySelector('#play-hint-hands')?.textContent ?? undefined

  it('describes the switch with a visible one-line caption', async () => {
    await showPlay()
    const describedBy = toggle().getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    const described = document.getElementById(describedBy!)!
    expect(described.textContent).toBe('Circles on the keys show your fingers.')
    expect(described.className).not.toContain('visuallyHidden')
  })

  it('shows the hands sentence as hint text while Play along runs with hands on', async () => {
    await showPlay()
    expect(handsHint()).toBeUndefined()
    await click(buttonNamed(/Play along$/))
    await run(100)
    expect(handsHint()).toBe(HANDS_SENTENCE)
  })

  it('shows the hands sentence as hint text while Learn runs with hands on', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn$/))
    await run(100)
    expect(handsHint()).toBe(HANDS_SENTENCE)
  })

  it('does not show the hands hint text in Listen', async () => {
    await showPlay()
    await click(buttonNamed(/Listen$/))
    await run(100)
    expect(handsHint()).toBeUndefined()
  })

  it('does not show the hands hint text while Show hands is off', async () => {
    await showPlay()
    await click(toggle())
    await click(buttonNamed(/Play along$/))
    await run(100)
    expect(handsHint()).toBeUndefined()
    expect(toggle().getAttribute('aria-describedby')).toBeTruthy()
  })

  it('shows the whole hands sentence on a line of its own that wraps, never cut with an ellipsis or a tooltip', async () => {
    await showPlay()
    await click(buttonNamed(/^Learn$/))
    await run(100)
    const p = host.querySelector('#play-hint-hands')!.closest('p')!
    expect(p.hasAttribute('title')).toBe(false)
    expect(p.className).not.toContain('hintOneLine')
    const css = readFileSync(resolve(__dirname, 'Play.module.css'), 'utf8')
    expect(css).not.toContain('.hintOneLine')
    const rule = /\.hintHands\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).not.toMatch(/text-overflow/)
    expect(rule).not.toMatch(/white-space:\s*nowrap/)
  })

  it('takes the three mode explanations off the screen (they stay for a reader) while the hands line is shown, so the row does not grow', async () => {
    await showPlay()
    const modeHints = (): Element[] => ['#play-hint-listen', '#play-hint-play-along', '#play-hint-learn'].map((id) => host.querySelector(id)!)
    expect(modeHints().every((el) => !el.className.includes('visuallyHidden'))).toBe(true)
    await click(buttonNamed(/^Learn$/))
    await run(100)
    expect(modeHints().map((el) => el.className.includes('visuallyHidden'))).toEqual([true, true, true])
    expect(modeHints().map((el) => el.textContent)).toEqual([
      'Listen: hear the song.',
      'Play along: the song keeps going and you keep up.',
      'Learn: play the lit key; the song waits.'
    ])
  })
})

describe('Play toolbar (restyle)', () => {
  const group = (name: string): HTMLElement => host.querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${name}"]`)!
  const radioNamed = (name: string): HTMLButtonElement => [...group('Mode').querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((r) => r.textContent === name)!

  it('the three modes are one radiogroup named Mode: Listen, Play along, Learn, and the one that runs is checked', async () => {
    await showPlay()
    expect([...group('Mode').querySelectorAll('[role="radio"]')].map((r) => r.textContent)).toEqual(['Listen', 'Play along', 'Learn'])
    expect([...group('Mode').querySelectorAll('[role="radio"]')].map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false'])
    await click(radioNamed('Learn'))
    expect(radioNamed('Learn').getAttribute('aria-checked')).toBe('true')
    expect(radioNamed('Play along').getAttribute('aria-checked')).toBe('false')
  })

  it('the arrow keys move the focus between the modes without starting one', async () => {
    await showPlay()
    radioNamed('Listen').focus()
    await act(async () => {
      radioNamed('Listen').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(document.activeElement).toBe(radioNamed('Play along'))
    await act(async () => {
      radioNamed('Play along').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    })
    expect(document.activeElement).toBe(radioNamed('Listen'))
    expect(radioNamed('Play along').getAttribute('aria-checked')).toBe('false')
  })

  it('Pause and Restart song are icon buttons with names, and Pause says why it is off', async () => {
    await showPlay()
    for (const name of ['Pause', 'Restart song']) {
      const button = buttonNamed(name)
      expect(button.getAttribute('aria-label')).toBe(name)
      expect(button.querySelector('svg')).not.toBeNull()
      expect(button.textContent).toBe('')
    }
    expect(buttonNamed('Pause').getAttribute('aria-disabled')).toBe('true')
  })

  it('shows the speed as a plain percent between minus and plus, with the word Speed beside it', async () => {
    seed('tempo', { percent: 70, auto: true })
    await showPlay()
    const speed = host.querySelector('[role="group"][aria-label="Speed"]')!
    expect(speed.querySelector('[data-speed-value]')?.textContent).toBe('70%')
    expect(speed.querySelector('[data-speed-value]')?.getAttribute('aria-hidden')).toBeNull()
    // The word is drawn too, beside the stepper, as a label.
    expect(speed.textContent).toContain('Speed')
  })

  it('has a subtitle under the title with the song version and the piano state, in one status message', async () => {
    await showPlay()
    const sub = host.querySelector('[data-subtitle]')!
    expect(sub.previousElementSibling?.tagName).toBe('H1')
    expect(sub.textContent).toContain('Full version')
    expect(sub.textContent).toContain('Yamaha P-121 connected')
    expect(sub.querySelectorAll('[role="status"]')).toHaveLength(1)
  })

  it('the layout choice keeps its radiogroup Show, each radio named by its words, with an icon beside them', async () => {
    await showPlay()
    const radios = [...group('Show').querySelectorAll('label')]
    expect(radios.map((l) => l.textContent)).toEqual(['Falling notes', 'Sheet', 'Notes + sheet'])
    for (const label of radios) expect(label.querySelector('svg')).not.toBeNull()
  })

  it('with falling notes the legend shows each hand as a small rounded swatch with its letter (like the falling notes), and the pedal has its own item', async () => {
    await showPlay()
    const items = [...host.querySelectorAll('[data-legend-item]')]
    expect(items.map((el) => el.textContent)).toEqual(['RRight', 'LLeft', 'Pedal up'])
    const swatches = items.slice(0, 2).map((el) => el.querySelector('[data-legend-shape]'))
    expect(swatches.map((el) => el?.getAttribute('data-legend-shape'))).toEqual(['rounded', 'rounded'])
    expect(swatches.map((el) => el?.textContent)).toEqual(['R', 'L'])
    // The letter is a picture of the note: the word beside it is the name.
    expect(swatches.every((el) => el?.getAttribute('aria-hidden') === 'true')).toBe(true)
  })

  it('Waiting for you shows as a chip in the status row in Learn', async () => {
    await showPlay()
    await click(radioNamed('Learn'))
    await until(() => text().includes('Waiting for you:'))
    const chip = host.querySelector('[data-status-row] [role="status"]')!
    expect(chip.getAttribute('data-chip')).toBe('')
    expect(chip.textContent).toContain('Waiting for you:')
  })

  it('next-step focus opens the Settings panel so the changed Hands button can take it', async () => {
    seed('tempo', { percent: 100, auto: true })
    await showPlay()
    await click(radioNamed('Play along'))
    await act(async () => {
      for (const l of midiListeners) l([{ kind: 'on', note: 100, velocity: 80, timeUs: 0 } as MidiEvent])
    })
    await act(async () => falling.props!.onEnd())
    const step = host.querySelector<HTMLButtonElement>('[data-next-step]')
    expect(step?.textContent).toMatch(/^Learn the (left|right) hand at 50% speed$/)
    await click(step!)
    expect(host.querySelector<HTMLElement>('#play-settings-panel')!.hidden).toBe(false)
    expect(document.activeElement?.textContent).toContain('Hands: ')
  })
})

describe('Play result card (restyle)', () => {
  const finishLearn = async (): Promise<void> => {
    const notes = falling.props!.timed.notes as unknown as Array<{ pitch: number }>
    const byName = new Map(notes.map((n) => [noteName(n.pitch), n.pitch]))
    let pressed = 0
    for (let i = 0; i < 400 && pressed < notes.length; i++) {
      await until(() => text().includes('Waiting for you:') || pressed >= notes.length, 60_000)
      const m = /Waiting for you: ([^.]*?)\.(?!\d)/.exec(text())
      if (!m) break
      const names = m[1].replace(/ \([^)]*\)/g, '').split(/, | and /)
      await press(...names.map((nm) => byName.get(nm)!))
      pressed += names.length
    }
    await act(async () => falling.props!.onEnd())
  }
  const card = (): HTMLElement => host.querySelector<HTMLElement>('[data-result-card]')!

  it('is a rounded card with a title, the song line, a ring with the percent, the hint strip and the buttons', async () => {
    seed('tempo', { percent: 50, auto: false })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await finishLearn()
    expect(card().querySelector('[data-result-title]')?.textContent).toBe('Clean run')
    expect(card().querySelector('[data-result-sub]')?.textContent).toBe('Canon in D (opening) · Learn · 50% speed')
    expect(card().querySelector('[data-figure] svg circle')).not.toBeNull()
    expect(card().querySelector('[data-figure] [data-score-percent]')?.textContent).toBe('100%')
    expect(card().querySelector('[data-hint-strip]')?.textContent).toContain('Clean run.')
    expect(card().querySelector('[data-badge]')?.textContent).toBe('★ New best')
  })

  it('has a Play again button that starts the same mode again and clears the card', async () => {
    seed('tempo', { percent: 50, auto: false })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await finishLearn()
    const again = [...card().querySelectorAll('button')].find((b) => b.textContent === 'Play again')!
    expect(again).toBeDefined()
    await click(again)
    expect(host.querySelector('[data-result-card]')).toBeNull()
    expect(buttonNamed(/^Learn/).getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(buttonNamed(/^Learn/))
  })

  it('draws no ring arc at 0% (a round end would show a dot), and draws it above 0%', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    expect(card().querySelector('[data-figure] [data-ring-arc]')).toBeNull()
    expect(card().querySelector('[data-figure] svg circle')).not.toBeNull()
    await act(async () => root.unmount())
    root = createRoot(host)
    seed('tempo', { percent: 50, auto: false })
    await showPlay()
    await click(buttonNamed(/^Learn/))
    await finishLearn()
    expect(card().querySelector('[data-figure] [data-ring-arc]')).not.toBeNull()
  })

  it('makes Play again the filled main button when the card has no loop or next-step button', async () => {
    const score = { mode: 'learn', total: 8, hit: 8, pitchPercent: 100, onTime: 0, early: 0, late: 0, wrong: 0, tempoPercent: 100 }
    const result = { score, best: score, isNew: false, hands: 'both', stepNote: undefined, otherHandDone: false, auto: false, slips: undefined } as unknown as Parameters<typeof ResultCard>[0]['result']
    await act(async () => {
      root.render(<ResultCard result={result} songTitle="Song" onPlayAgain={() => undefined} />)
    })
    const buttons = [...host.querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['Play again'])
    expect(buttons[0].classList.contains('button-secondary')).toBe(false)
    expect(buttons[0].classList.contains('button')).toBe(true)
  })

  it('keeps the Replay this run link in the card, after the saved run', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    const link = [...card().querySelectorAll('a')].find((a) => a.textContent === 'Replay this run')
    expect(link?.getAttribute('href')).toBe('#/replay/7')
  })
})

describe('Play: Settings word, the Hands and Loop chips, and menus inside one box', () => {
  const settings = (): HTMLElement => host.querySelector<HTMLElement>('#play-settings-panel')!
  const chip = (which: 'hands' | 'loop'): HTMLButtonElement => host.querySelector<HTMLButtonElement>(`[data-status-row] [data-settings-chip="${which}"]`)!

  it('names the Settings button with the visible word, so the first-time line can point at Hands in it', async () => {
    await showPlay()
    const button = buttonNamed('Settings')
    expect(button.textContent).toBe('Settings')
    expect(button.hasAttribute('aria-label')).toBe(false)
  })

  it('shows the current Hands and Loop choices as chips in the status row', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    seed('loop', { on: true, fromBar: 2, toBar: 3 })
    await showPlay()
    expect(chip('hands').textContent).toBe('Hands: Right')
    expect(chip('loop').textContent).toBe('Loop: 2–3')
  })

  it('says Hands: Both and Loop: off by default, and the chips follow a change made in Settings', async () => {
    await showPlay()
    expect(chip('hands').textContent).toBe('Hands: Both')
    expect(chip('loop').textContent).toBe('Loop: off')
    await click(buttonNamed('Settings'))
    await click([...settings().querySelectorAll('button')].find((b) => /^Hands: /.test(b.textContent ?? ''))!)
    await click(host.querySelector<HTMLInputElement>('#play-hands-panel input[value="left"]')!)
    expect(chip('hands').textContent).toBe('Hands: Left')
  })

  it('a chip opens Settings with its menu open, and the focus is in that menu', async () => {
    await showPlay()
    await click(chip('hands'))
    expect(settings().hidden).toBe(false)
    expect(host.querySelector('#play-hands-panel')).not.toBeNull()
    expect(settings().contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('true')
    // A press on the other chip moves to the Loop menu: one panel at a time.
    await act(async () => {
      chip('loop').dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(settings().hidden).toBe(false)
    await click(chip('loop'))
    expect(host.querySelector('#play-loop-panel')).not.toBeNull()
    expect(host.querySelector('#play-hands-panel')).toBeNull()
  })

  it('hides the chips while the sheet layouts show the result row (it needs the room), and shows them in the falling layout', async () => {
    localStorage.setItem(`layout:${SONG}`, 'both')
    await showPlay()
    const chips = (): HTMLElement => host.querySelector<HTMLElement>('[data-status-row] [data-settings-chip]')!.parentElement!
    expect(chips().hidden).toBe(false)
    await click(buttonNamed(/Play along$/))
    await press(100)
    await act(async () => falling.props!.onEnd())
    expect(host.querySelector('[data-result-row]')).not.toBeNull()
    expect(chips().hidden).toBe(true)
  })

  it('opens the Hands, Loop and Fingers panels inside the Settings box, not as floating boxes', async () => {
    await showPlay()
    await click(buttonNamed('Settings'))
    for (const [name, id] of [[/^Hands: /, 'play-hands-panel'], [/^Loop: /, 'play-loop-panel'], [/^Fingers/, 'play-fingers-panel']] as const) {
      await click([...settings().querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''))!)
      const panel = host.querySelector<HTMLElement>(`#${id}`)!
      expect(settings().contains(panel), id).toBe(true)
      expect(panel.style.top).toBe('')
      expect(panel.style.left).toBe('')
    }
    const css = readFileSync(resolve(__dirname, 'Play.module.css'), 'utf8')
    const rule = /\.handsPanel\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).not.toMatch(/position:\s*fixed/)
  })
})

describe('Play: words (practising, versions, hints)', () => {
  it('says Practising: right hand in the sheet legend, and (not practising) for the faded hand', async () => {
    seed('hands', { choice: 'right', other: 'hear' })
    localStorage.setItem(`layout:${SONG}`, 'sheet')
    await showPlay()
    expect(host.querySelector('#play-legend')?.textContent).toContain('Practising: right hand')
    expect(text()).not.toContain('Practicing')
  })

  it('shows Full version in the subtitle, with the composer after it', async () => {
    await showPlay()
    const info = host.querySelector('[data-subtitle] > span')!.textContent ?? ''
    expect(info.startsWith('Full version')).toBe(true)
  })
})

describe('Play: layout that does not move', () => {
  const css = readFileSync(resolve(__dirname, 'Play.module.css'), 'utf8')
  const rule = (selector: string): string => new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''

  it('keeps the status row 44 px high, and the status words and the subtitle on one line with an ellipsis', () => {
    expect(rule('.statusRow')).toMatch(/\n\s*height:\s*44px/)
    for (const name of ['.soundReason', '.waitLine']) {
      expect(rule(name), name).toMatch(/white-space:\s*nowrap/)
      expect(rule(name), name).toMatch(/text-overflow:\s*ellipsis/)
    }
    expect(rule('.subtitle')).toMatch(/flex-wrap:\s*nowrap/)
    expect(rule('.subtitleStatus')).toMatch(/text-overflow:\s*ellipsis/)
  })

  it('draws the visible status words with a title, and keeps the screen reader copy of the piano state', async () => {
    await showPlay()
    const status = host.querySelector('[data-subtitle] [role="status"]')!
    expect(status.className).toContain('subtitleStatus')
    expect(status.textContent).toContain('Yamaha P-121 connected')
  })
})

describe('Play: focus when a song from the library opens', () => {
  it('moves the focus to the song title when the song has loaded, instead of dropping it to the page', async () => {
    const song = { ...(JSON.parse(JSON.stringify(sampleJson)) as Song), title: 'My Imported Song' }
    let finish: (reply: unknown) => void = () => undefined
    ;(window as unknown as { pianoLearner: { songs: unknown } }).pianoLearner.songs = {
      get: () => new Promise((resolveReply) => (finish = resolveReply))
    }
    await act(async () => {
      root.render(<Play songId="some-song" />)
    })
    const loadingTitle = host.querySelector<HTMLElement>('h1')!
    loadingTitle.focus()
    expect(document.activeElement).toBe(loadingTitle)
    await act(async () => finish({ ok: true, song }))
    const title = host.querySelector<HTMLElement>('h1')!
    expect(title.textContent).toBe('My Imported Song')
    expect(document.activeElement).toBe(title)
  })

  it('leaves the focus alone when it is on something else', async () => {
    const song = { ...(JSON.parse(JSON.stringify(sampleJson)) as Song), title: 'Other' }
    let finish: (reply: unknown) => void = () => undefined
    ;(window as unknown as { pianoLearner: { songs: unknown } }).pianoLearner.songs = {
      get: () => new Promise((resolveReply) => (finish = resolveReply))
    }
    const other = document.createElement('button')
    document.body.append(other)
    await act(async () => {
      root.render(<Play songId="some-song" />)
    })
    other.focus()
    await act(async () => finish({ ok: true, song }))
    expect(document.activeElement).toBe(other)
    other.remove()
  })
})

describe('Play: the result card shows label and value pairs', () => {
  const learnResult = (over: Record<string, unknown> = {}, isNew = false): Parameters<typeof ResultCard>[0]['result'] => {
    const score = { mode: 'learn', total: 48, hit: 48, firstTry: 44, pitchPercent: 92, onTime: 0, early: 0, late: 0, wrong: 2, tempoPercent: 100, ...over }
    return { score, best: score, isNew, hands: 'both', stepNote: undefined, otherHandDone: false, auto: false, slips: undefined } as unknown as Parameters<typeof ResultCard>[0]['result']
  }
  const pairs = (): Array<[string, string]> => [...host.querySelectorAll('[data-stats] dt')].map((dt) => [dt.textContent ?? '', dt.nextElementSibling?.textContent ?? ''])

  it('has First-try notes / 44 of 48 and Wrong keys / 2 for Learn, and the timing caption on its own line', async () => {
    await act(async () => {
      root.render(<ResultCard result={learnResult()} songTitle="Song" />)
    })
    expect(pairs()).toEqual([['First-try notes', '44 of 48'], ['Wrong keys', '2']])
    expect(host.querySelector('[data-caption]')?.textContent).toBe('Learn waits for you, so timing is not scored.')
  })

  it('has Notes right, On time and Wrong keys for Play along', async () => {
    const result = learnResult({ mode: 'watch', firstTry: undefined, hit: 40, total: 48, onTime: 36, early: 2, late: 2, timingPercent: 90, wrong: 1 })
    await act(async () => {
      root.render(<ResultCard result={result} songTitle="Song" />)
    })
    expect(pairs()).toEqual([['Notes right', '40 of 48'], ['On time', '36 of 40 (90%)'], ['Early or late', '2 early, 2 late'], ['Wrong keys', '1']])
    expect(host.querySelector('[data-caption]')).toBeNull()
  })

  it('shows the green New best badge only when the run sets a best', async () => {
    await act(async () => {
      root.render(<ResultCard result={learnResult({}, true)} songTitle="Song" />)
    })
    expect(host.querySelector('[data-badge]')?.textContent).toBe('★ New best')
    await act(async () => {
      root.render(<ResultCard result={learnResult({}, false)} songTitle="Song" />)
    })
    expect(host.querySelector('[data-badge]')).toBeNull()
  })
})

describe('Play: Count-in and Metronome switches', () => {
  let clickCalls: Array<Array<{ timeMs: number; accent: boolean }>>
  let clickStops: number
  beforeEach(() => {
    clickCalls = []
    clickStops = 0
    ;(window as unknown as { pianoLearner: { clicks: unknown } }).pianoLearner.clicks = {
      play: (events: Array<{ timeMs: number; accent: boolean }>) => {
        clickCalls.push(events)
        return Promise.resolve({ ok: true })
      },
      stop: () => {
        clickStops++
        return Promise.resolve({ ok: true })
      }
    }
  })
  const switchOf = (word: string): HTMLInputElement =>
    [...host.querySelectorAll<HTMLInputElement>('input[role="switch"]')].find((i) => i.closest('label')?.textContent?.startsWith(word))!
  const playClock = (): { nowSeconds: () => number } => (falling.props as unknown as { clock: { nowSeconds: () => number } }).clock

  it('has the two switches in Settings: Count-in on and Metronome off, each with its caption', async () => {
    await showPlay()
    expect(switchOf('Count-in').checked).toBe(true)
    expect(switchOf('Metronome').checked).toBe(false)
    expect(switchOf('Count-in').getAttribute('aria-describedby')).not.toBeNull()
    const caption = (word: string): string | null => host.querySelector(`#${switchOf(word).getAttribute('aria-describedby')}`)!.textContent
    expect(caption('Count-in')).toBe('One bar of clicks before Play along or Learn starts.')
    expect(caption('Metronome')).toBe('A click on every beat in Play along (not in Learn).')
  })

  it('remembers both switches after the screen is left and opened again', async () => {
    await showPlay()
    await click(switchOf('Count-in'))
    await click(switchOf('Metronome'))
    expect(switchOf('Count-in').checked).toBe(false)
    expect(switchOf('Metronome').checked).toBe(true)
    await act(async () => root.unmount())
    root = createRoot(host)
    await showPlay()
    expect(switchOf('Count-in').checked).toBe(false)
    expect(switchOf('Metronome').checked).toBe(true)
  })

  it('Play along starts the clock before the practice start and sends one bar of clicks when the count-in is on', async () => {
    await showPlay()
    const before = playClock().nowSeconds()
    await click(buttonNamed(/Play along$/))
    expect(clickCalls).toHaveLength(1)
    expect(clickCalls[0]).toHaveLength(4)
    expect(clickCalls[0][0].accent).toBe(true)
    expect(playClock().nowSeconds()).toBeLessThan(before - 0.5)
  })

  it('Learn counts in too, and pausing stops the clicks', async () => {
    await showPlay()
    await click(buttonNamed(/Learn$/))
    expect(clickCalls).toHaveLength(1)
    await click(buttonNamed(/Pause/))
    expect(clickStops).toBeGreaterThan(0)
  })

  it('starts at the practice start and sends no clicks when the count-in is off', async () => {
    await showPlay()
    await click(switchOf('Count-in'))
    const before = playClock().nowSeconds()
    await click(buttonNamed(/Play along$/))
    expect(clickCalls).toHaveLength(0)
    expect(playClock().nowSeconds()).toBeGreaterThanOrEqual(before)
  })

  it('the metronome clicks in Play along, and not in Learn', async () => {
    await showPlay()
    await click(switchOf('Count-in'))
    await click(switchOf('Metronome'))
    await click(buttonNamed(/Learn$/))
    expect(clickCalls).toHaveLength(0)
    await click(buttonNamed(/Pause/))
    await click(buttonNamed(/Restart song/))
    await click(buttonNamed(/Play along$/))
    expect(clickCalls.length).toBeGreaterThan(0)
  })

  it('switching from Listen to Play along carries on from where the song is, with no count-in and no jump back', async () => {
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(4000)
    const before = playClock().nowSeconds()
    expect(before).toBeGreaterThan(0)
    await click(buttonNamed(/Play along$/))
    expect(clickCalls).toHaveLength(0)
    expect(playClock().nowSeconds()).toBeGreaterThanOrEqual(before)
  })

  it('switching from Listen to Learn carries on from where the song is, with no count-in', async () => {
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    await click(buttonNamed('Listen'))
    await run(4000)
    const before = playClock().nowSeconds()
    await click(buttonNamed(/Learn$/))
    expect(clickCalls).toHaveLength(0)
    expect(playClock().nowSeconds()).toBeGreaterThanOrEqual(before)
  })

  it('pausing in the middle of the song and pressing Play along again resumes without a count-in', async () => {
    await showPlay()
    await click(switchOf('Count-in'))
    await click(buttonNamed(/Play along$/))
    await run(1500)
    await click(switchOf('Count-in'))
    await click(buttonNamed('Pause'))
    await click(buttonNamed(/Play along$/))
    expect(clickCalls).toHaveLength(0)
  })

  it('pausing inside the count-in and pressing Play along again plays the count-in again from its start', async () => {
    await showPlay()
    const start = playClock().nowSeconds()
    await click(buttonNamed(/Play along$/))
    const countInStart = playClock().nowSeconds()
    await run(300)
    await click(buttonNamed('Pause'))
    expect(playClock().nowSeconds()).toBeLessThan(start)
    await click(buttonNamed(/Play along$/))
    expect(clickCalls).toHaveLength(2)
    expect(playClock().nowSeconds()).toBeLessThan(start)
    expect(playClock().nowSeconds()).toBeCloseTo(countInStart, 1)
  })

  it('pausing inside the count-in and pressing Learn again plays the count-in again from its start', async () => {
    await showPlay()
    const start = playClock().nowSeconds()
    await click(buttonNamed(/Learn$/))
    await run(300)
    await click(buttonNamed('Pause'))
    await click(buttonNamed(/Learn$/))
    expect(clickCalls).toHaveLength(2)
    expect(playClock().nowSeconds()).toBeLessThan(start)
  })

  for (const ms of [300, 1000, 2000]) {
    it(`pausing ${ms} ms into the count-in and pressing Play along again plays all the clicks again`, async () => {
      seed('tempo', { percent: 100, auto: false })
      await showPlay()
      await click(buttonNamed(/Play along$/))
      const countInStart = playClock().nowSeconds()
      await run(ms)
      await click(buttonNamed('Pause'))
      await click(buttonNamed(/Play along$/))
      expect(clickCalls).toHaveLength(2)
      expect(clickCalls[1]).toEqual(clickCalls[0])
      expect(playClock().nowSeconds()).toBeCloseTo(countInStart, 1)
    })
    it(`pausing ${ms} ms into the count-in and pressing Learn again plays all the clicks again`, async () => {
      seed('tempo', { percent: 100, auto: false })
      await showPlay()
      await click(buttonNamed(/Learn$/))
      const countInStart = playClock().nowSeconds()
      await run(ms)
      await click(buttonNamed('Pause'))
      await click(buttonNamed(/Learn$/))
      expect(clickCalls).toHaveLength(2)
      expect(clickCalls[1]).toEqual(clickCalls[0])
      expect(playClock().nowSeconds()).toBeCloseTo(countInStart, 1)
    })
  }

  it('changing the hands during the count-in stops the clicks', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    const stopsBefore = clickStops
    await click(buttonNamed(/^Hands: /))
    await click([...host.querySelectorAll<HTMLInputElement>('input[name="play-hands"]')].find((r) => r.parentElement?.textContent === 'Left hand')!)
    expect(clickStops).toBeGreaterThan(stopsBefore)
  })

  it('changing the speed during the count-in stops the leftover clicks and the run goes on', async () => {
    seed('tempo', { percent: 100, auto: false })
    await showPlay()
    await click(buttonNamed(/Play along$/))
    const stopsBefore = clickStops
    await click(buttonNamed(/^Slower/))
    expect(clickStops).toBeGreaterThan(stopsBefore)
    expect(buttonNamed(/Play along$/).getAttribute('aria-checked')).toBe('true')
    const at = playClock().nowSeconds()
    await run(200)
    expect(playClock().nowSeconds()).toBeGreaterThan(at)
  })

  it('changing the loop during the count-in stops the clicks', async () => {
    await showPlay()
    await click(buttonNamed(/Play along$/))
    const stopsBefore = clickStops
    await click(buttonNamed(/^Loop: /))
    await click(host.querySelector('#play-loop-panel input[role="switch"]') as HTMLElement)
    expect(clickStops).toBeGreaterThan(stopsBefore)
  })
})
