// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClickEvent, MidiEvent, MidiStatusReply } from '../../../shared/audio'
import { localDay } from '../../../shared/dailyPlan'
import { loadPracticeLog } from '../../../shared/practiceLog'
import { loadSightReading, makeLine, saveSightReading } from '../../../shared/sightReading'
import { measureStartSeconds, songNotesInSeconds } from '../../../shared/songTime'
import SightReading from './SightReading'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The sheet is drawn by OpenSheetMusicDisplay, which needs a real browser. A stand-in shows which song it was given.
const sheet = vi.hoisted(() => ({ props: [] as Array<{ song: { id: string } }> }))
vi.mock('../sheet/SheetView', () => ({
  default: (props: { song: { id: string } }) => {
    sheet.props.push(props)
    return <div data-sheet-stub data-song={props.song.id} />
  }
}))

// Math.random is fixed, so the line for a level is known to the test: makeLine(level, SEED).
const SEED = Math.floor(0.5 * 4294967296)

let root: Root
let host: HTMLElement
let midiListeners: Array<(events: MidiEvent[]) => void>
let midiReply: MidiStatusReply
let clickCalls: ClickEvent[][]
let stopCalls: number
let elapsedMs: number

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  localStorage.clear()
  sheet.props = []
  midiListeners = []
  clickCalls = []
  stopCalls = 0
  elapsedMs = 0
  midiReply = { ok: true, status: { connected: true, portName: 'Yamaha P-121' } } as MidiStatusReply
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    midi: {
      status: () => Promise.resolve(midiReply),
      onEvents: (callback: (events: MidiEvent[]) => void) => {
        midiListeners.push(callback)
        return () => {
          midiListeners = midiListeners.filter((l) => l !== callback)
        }
      }
    },
    clicks: {
      play: (events: ClickEvent[]) => {
        clickCalls.push(events)
        return Promise.resolve({ ok: true })
      },
      stop: () => {
        stopCalls++
        return Promise.resolve({ ok: true })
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
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const advance = async (ms: number): Promise<void> => {
  elapsedMs += ms
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function show(): Promise<void> {
  await act(async () => {
    root.render(<SightReading />)
  })
  await advance(0)
}

const button = (name: string): HTMLElement => {
  const found = [...host.querySelectorAll<HTMLElement>('button, a')].find((el) => el.textContent?.trim() === name)
  if (!found) throw new Error(`No button called "${name}". Found: ${host.textContent}`)
  return found
}
const click = async (name: string): Promise<void> => {
  await act(async () => {
    button(name).click()
  })
  await advance(0)
}
const isBlocked = (el: HTMLElement): boolean => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled

// Start, then play the line: every note of the line at its own time, except the ones in `skip`. The clock starts at the first
// count-in click, so the song second of a note is its start minus that click time.
async function playLine(level: number, skip: ReadonlySet<number> = new Set()): Promise<void> {
  const line = makeLine(level, SEED)
  const notes = songNotesInSeconds(line).notes
  const barS = measureStartSeconds(line)[1]
  const startS = -barS
  await click('Start')
  const base = elapsedMs
  for (let i = 0; i < notes.length; i++) {
    const wantMs = base + (notes[i].startS - startS) * 1000
    await advance(Math.max(0, wantMs - elapsedMs))
    if (skip.has(i)) continue
    await act(async () => {
      for (const listener of [...midiListeners]) listener([{ kind: 'on', note: notes[i].pitch, velocity: 80, timeUs: performance.now() * 1000 }])
    })
  }
  await advance(1500)
}

describe('the sight-reading screen', () => {
  it('shows one line on the sheet, the level line and Start, with no keyboard and no falling notes', async () => {
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Sight-reading')
    expect(host.querySelector('[data-sheet-stub]')?.getAttribute('data-song')).toBe(`sight-reading-1-${SEED}`)
    expect(host.textContent).toContain('Level 1 of 8: Right hand, C position')
    expect(isBlocked(button('Start'))).toBe(false)
    expect(host.querySelector('[data-note]')).toBeNull()
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('asks for the piano and does not start without it', async () => {
    midiReply = { ok: true, status: { connected: false } } as unknown as MidiStatusReply
    await show()
    expect(host.textContent).toContain('Connect your piano')
    expect(isBlocked(button('Start'))).toBe(true)
    await click('Start')
    expect(clickCalls).toHaveLength(0)
  })

  it('sends one bar of count-in clicks, then scores the keys and shows the result', async () => {
    await show()
    await playLine(1)
    expect(clickCalls).toHaveLength(1)
    expect(clickCalls[0].map((c) => c.timeMs)).toEqual([0, 1000, 2000, 3000])
    expect(clickCalls[0].map((c) => c.accent)).toEqual([true, false, false, false])
    expect(host.textContent).toContain('Notes right 100%')
    expect(host.textContent).toContain('On the beat 100%')
    expect(host.textContent).toContain('Level 1 of 8: Right hand, C position')
    expect(host.textContent).toContain('Nice. Level 2 is next.')
  })

  it('marks today as a practice day when a line is finished', async () => {
    await show()
    await playLine(1)
    expect(loadPracticeLog(localStorage).days[localDay(new Date())]?.sight).toBe(1)
  })

  it('does not mark a practice day when Stop is pressed mid-line', async () => {
    await show()
    await click('Start')
    await advance(2000)
    await click('Stop')
    expect(stopCalls).toBeGreaterThan(0)
    expect(loadPracticeLog(localStorage).days).toEqual({})
  })

  it('does not mark a practice day when the piano is unplugged mid-run', async () => {
    await show()
    await click('Start')
    await advance(1000)
    midiReply = { ok: true, status: { connected: false } } as unknown as MidiStatusReply
    await advance(12000)
    expect(loadPracticeLog(localStorage).days).toEqual({})
  })

  it('rounds the percentages and still passes at 13 notes of 16', async () => {
    await show()
    await playLine(1, new Set([0, 5, 9]))
    expect(host.textContent).toContain('Notes right 81%')
    expect(host.textContent).toContain('Nice. Level 2 is next.')
  })

  it('saves the level up, and the next new line is at the new level', async () => {
    await show()
    await playLine(1)
    const saved = loadSightReading(localStorage)
    expect(saved.level).toBe(2)
    expect(saved.lines).toBe(1)
    await click('New line')
    expect(host.textContent).toContain('Level 2 of 8: Right hand, small skips')
    expect(host.querySelector('[data-sheet-stub]')?.getAttribute('data-song')).toBe(`sight-reading-2-${SEED}`)
    expect(host.textContent).not.toContain('Notes right')
  })

  it('stays calm and on the same level when the line is not passed, and Try again keeps the same line', async () => {
    await show()
    await playLine(1, new Set(Array.from({ length: 16 }, (_, i) => i)))
    expect(host.textContent).toContain('Notes right 0%')
    expect(host.textContent).toContain('Same level again with a fresh line.')
    expect(loadSightReading(localStorage).level).toBe(1)
    await click('Try again')
    expect(host.querySelector('[data-sheet-stub]')?.getAttribute('data-song')).toBe(`sight-reading-1-${SEED}`)
    expect(isBlocked(button('Start'))).toBe(false)
    expect(host.textContent).not.toContain('Notes right')
  })

  it('says it is the top level at level 8 and keeps level 8', async () => {
    saveSightReading(localStorage, { level: 8, best: {}, lines: 0 })
    await show()
    await playLine(8)
    expect(host.textContent).toContain("You've reached the top level.")
    expect(loadSightReading(localStorage).level).toBe(8)
  })

  it('does not save a run that is stopped, and stops the clicks', async () => {
    await show()
    await click('Start')
    await advance(2000)
    await click('Stop')
    expect(stopCalls).toBeGreaterThan(0)
    expect(localStorage.getItem('pianoLearner.sightReading')).toBeNull()
    expect(host.textContent).not.toContain('Notes right')
    expect(isBlocked(button('Start'))).toBe(false)
  })

  it('stops the clicks when the screen is left', async () => {
    await show()
    await click('Start')
    const before = stopCalls
    act(() => root.unmount())
    expect(stopCalls).toBeGreaterThan(before)
    root = createRoot(host)
  })

  it('ignores keys before Start', async () => {
    await show()
    await act(async () => {
      for (const listener of [...midiListeners]) listener([{ kind: 'on', note: 60, velocity: 80, timeUs: performance.now() * 1000 }])
    })
    expect(host.textContent).not.toContain('Notes right')
  })

  it('stops the run when the piano is unplugged: no result is saved, the clicks stop and Connect your piano shows', async () => {
    await show()
    await click('Start')
    await advance(1000)
    const before = stopCalls
    midiReply = { ok: true, status: { connected: false } } as unknown as MidiStatusReply
    await advance(2000)
    expect(stopCalls).toBeGreaterThan(before)
    expect(host.textContent).toContain('Connect your piano')
    expect(isBlocked(button('Start'))).toBe(true)
    await advance(10000)
    expect(localStorage.getItem('pianoLearner.sightReading')).toBeNull()
    expect(host.textContent).not.toContain('Notes right')
  })

  it('says to try the line again or take a new one at the saved level, when that level is higher than the one played', async () => {
    await show()
    await playLine(1)
    await click('Try again')
    await playLine(1, new Set(Array.from({ length: 16 }, (_, i) => i)))
    expect(host.textContent).toContain('Notes right 0%')
    expect(host.textContent).toContain('Try this line again, or take a new one at level 2.')
    expect(host.textContent).not.toContain('Same level again')
  })

  it('says the same level again with a fresh line when the saved level is the one played', async () => {
    await show()
    await playLine(1, new Set(Array.from({ length: 16 }, (_, i) => i)))
    expect(host.textContent).toContain('Same level again with a fresh line.')
    expect(host.textContent).not.toContain('Try this line again')
  })

  it('offers New line before a run and after Stop, at the saved level, with a new seed', async () => {
    saveSightReading(localStorage, { level: 2, best: {}, lines: 0 })
    await show()
    vi.mocked(Math.random).mockReturnValue(0.25)
    await click('New line')
    expect(host.textContent).toContain('Level 2 of 8: Right hand, small skips')
    expect(host.querySelector('[data-sheet-stub]')?.getAttribute('data-song')).toBe(
      `sight-reading-2-${Math.floor(0.25 * 4294967296)}`
    )
    await click('Start')
    await click('Stop')
    vi.mocked(Math.random).mockReturnValue(0.75)
    await click('New line')
    expect(host.querySelector('[data-sheet-stub]')?.getAttribute('data-song')).toBe(
      `sight-reading-2-${Math.floor(0.75 * 4294967296)}`
    )
    expect(isBlocked(button('Start'))).toBe(false)
  })
})
