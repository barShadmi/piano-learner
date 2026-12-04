// @vitest-environment jsdom
// The Replay screen: fake bridges for the saved run and the song. The lanes are canvas pictures, which jsdom cannot draw,
// so a stand-in records what they were given; the e2e looks at the real pixels.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRunDetail, RunDetail } from '../../../shared/history'
import { OLD_RUN_WORDS } from '../../../shared/replay'
import type { Song } from '../../../shared/song'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import { songNotesInSeconds } from '../../../shared/songTime'
import Replay from './Replay'

const lanes = vi.hoisted(() => ({ props: [] as Array<{ kind: string; notes: Array<{ id: string; wrong?: boolean; finger?: number }>; marks: Array<{ kind: string }>; fadedHand?: string }> }))
vi.mock('./ReplayLane', () => ({
  default: (props: (typeof lanes.props)[number]) => {
    lanes.props.push(props)
    return <div data-mock-lane={props.kind} />
  }
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SONG = sampleJson as unknown as Song
const timed = songNotesInSeconds(SONG).notes
let root: Root
let host: HTMLElement
let run: HistoryRunDetail | undefined
let getRunIds: number[]
let songReply: { ok: true; song: Song } | { ok: false; error: string }

const makeRun = (detail: RunDetail | undefined, over: Partial<HistoryRunDetail> = {}): HistoryRunDetail => ({
  id: 5,
  songId: SONG.id,
  mode: 'watch',
  hands: 'both',
  tempoPercent: 100,
  at: new Date(2026, 11, 4, 10, 30).getTime(),
  score: { pitchPercent: 90, mode: 'watch' },
  detail,
  ...over
})
// One note missed, one hit late, one hit early, one wrong key: every kind of mark.
const MIXED: RunDetail = {
  notes: [
    { id: timed[0]!.id, s: 'missed' },
    { id: timed[1]!.id, s: 'hit', d: 0.3 },
    { id: timed[2]!.id, s: 'hit', d: -0.25 },
    { id: timed[3]!.id, s: 'hit', d: 0.01 }
  ],
  wrong: [{ p: 62, t: 2 }]
}

beforeEach(() => {
  vi.useFakeTimers()
  lanes.props = []
  getRunIds = []
  run = makeRun(MIXED)
  songReply = { ok: true, song: SONG }
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    history: {
      getRun: (id: number) => {
        getRunIds.push(id)
        return Promise.resolve(run)
      }
    },
    songs: { get: () => Promise.resolve(songReply) }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const NO_ID = Symbol('no id')
const show = async (runId: number | typeof NO_ID = 5): Promise<void> => {
  await act(async () => {
    root.render(<Replay runId={runId === NO_ID ? undefined : runId} />)
  })
}
const text = (): string => host.textContent ?? ''
const slider = (): HTMLInputElement => host.querySelector('input[type="range"]')!
const button = (name: RegExp | string): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((b) => (typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? '')))!
const markButtons = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('[data-mark-list] button')]
const press = async (key: string): Promise<void> => {
  await act(async () => {
    slider().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

describe('Replay: a saved run', () => {
  it('names the song and the run, and heads two lanes "The song" and "What you played"', async () => {
    await show()
    expect(getRunIds).toEqual([5])
    expect(host.querySelector('h1')?.textContent).toBe(`Replay: ${SONG.title}`)
    expect(text()).toContain('4 Dec 2026 · Play along · Both hands · Speed 100% · 90% right')
    expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(expect.arrayContaining(['The song', 'What you played']))
    expect(lanes.props.map((p) => p.kind).sort()).toEqual(['played', 'song'])
  })

  it('gives the song lane the written notes and the played lane the played notes, a wrong key among them', async () => {
    await show()
    const song = lanes.props.find((p) => p.kind === 'song')!
    const played = lanes.props.find((p) => p.kind === 'played')!
    expect(song.notes).toHaveLength(SONG.notes.length)
    expect(played.notes.filter((n) => n.wrong)).toHaveLength(1)
    expect(played.notes.filter((n) => !n.wrong)).toHaveLength(3)
  })

  it('shows the fingers Play shows (the song with its suggested fingers)', async () => {
    await show()
    const song = lanes.props.find((p) => p.kind === 'song')!
    expect(song.notes.filter((n) => n.finger !== undefined).length).toBeGreaterThan(song.notes.length / 2)
  })

  it('uses the fingers Bar chose himself', async () => {
    localStorage.setItem(`fingers:${SONG.id}`, JSON.stringify({ [timed[0]!.id]: 5 }))
    await show()
    const song = lanes.props.find((p) => p.kind === 'song')!
    expect(song.notes.find((n) => n.id === timed[0]!.id)?.finger).toBe(5)
  })

  it('dims the hand that was not asked for in a one-hand run, and nothing in a two-hand run', async () => {
    run = makeRun(MIXED, { hands: 'right' })
    await show()
    expect(lanes.props.every((p) => p.fadedHand === 'left')).toBe(true)
    act(() => root.unmount())
    root = createRoot(host)
    lanes.props = []
    run = makeRun(MIXED, { hands: 'both' })
    await show()
    expect(lanes.props.every((p) => p.fadedHand === undefined)).toBe(true)
  })

  it('lists every mistake in words, and counts them in one line', async () => {
    await show()
    const items = markButtons().map((b) => b.textContent ?? '')
    expect(items.some((t) => t.includes('You did not play'))).toBe(true)
    expect(items.some((t) => /was late by 0\.3 s\./.test(t))).toBe(true)
    expect(items.some((t) => /was early by 0\.25 s\./.test(t))).toBe(true)
    expect(items.some((t) => t.includes('You played D4, the song had no D4 here.'))).toBe(true)
    expect(items).toHaveLength(4)
    expect(text()).toContain('1 note missed, 1 early, 1 late, 1 wrong key.')
  })

  it('says "No mistakes." for a clean run and lists nothing', async () => {
    run = makeRun({ notes: [{ id: timed[0]!.id, s: 'hit', d: 0 }], wrong: [] })
    await show()
    expect(text()).toContain('No mistakes.')
    expect(markButtons()).toHaveLength(0)
  })

  it('jumps the replay to a mark when its button is pressed', async () => {
    await show()
    const wrongKey = markButtons().find((b) => b.textContent?.includes('You played D4'))!
    await act(async () => wrongKey.click())
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^0:01 of \d+:\d\d$/)
    expect(Number(slider().value)).toBeCloseTo(1, 1)
  })

  it('starts at 0:00 and the slider says the time as words', async () => {
    await show()
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^0:00 of \d+:\d\d$/)
    expect(slider().getAttribute('aria-label')).toBe('Time')
  })

  it('the slider moves with the arrow keys, Page keys, Home and End', async () => {
    await show()
    await press('ArrowRight')
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^0:01 of /)
    await press('PageUp')
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^0:06 of /)
    await press('ArrowLeft')
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^0:05 of /)
    await press('End')
    const [now, total] = (slider().getAttribute('aria-valuetext') ?? '').split(' of ')
    expect(now).toBe(total)
    await press('Home')
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^0:00 of /)
  })

  it('Play moves the time on, Pause stops it, and 50% moves it half as fast', async () => {
    await show()
    expect(button('Play').getAttribute('aria-pressed')).toBeNull()
    await act(async () => button('Play').click())
    expect(button('Pause')).toBeDefined()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^0:0[12] of /)
    const at = slider().value
    await act(async () => button('Pause').click())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(slider().value).toBe(at)

    await press('Home')
    await act(async () => button('50%').click())
    expect(button('50%').getAttribute('aria-pressed')).toBe('true')
    expect(button('100%').getAttribute('aria-pressed')).toBe('false')
    await act(async () => button('Play').click())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(Number(slider().value)).toBeLessThan(1.3)
    expect(Number(slider().value)).toBeGreaterThan(0.7)
  })

  it('has a way back to the songs and to practise this song', async () => {
    await show()
    const links = [...host.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])
    expect(links).toEqual(expect.arrayContaining([['Back to your songs', '#/'], ['Practise this song', '#/play']]))
  })

  it('plays a song from the library at its own address', async () => {
    run = makeRun(MIXED, { songId: '11111111-1111-4111-8111-111111111111' })
    await show()
    expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain('#/play/11111111-1111-4111-8111-111111111111')
  })
})

describe('Replay: when there is nothing to show', () => {
  it('says an old run was saved before replays existed, with a way back, and no lanes', async () => {
    run = makeRun(undefined)
    await show()
    expect(text()).toContain(OLD_RUN_WORDS)
    expect(host.querySelector('a[href="#/"]')).not.toBeNull()
    expect(host.querySelector('input[type="range"]')).toBeNull()
    expect(lanes.props).toHaveLength(0)
  })

  it('says a run whose detail could not be kept has no replay, and not that it is old', async () => {
    run = makeRun(undefined, { detailDropped: true })
    await show()
    expect(text()).toContain('The details of this run could not be kept, so there is no replay.')
    expect(text()).not.toContain(OLD_RUN_WORDS)
    expect(lanes.props).toHaveLength(0)
  })

  it('says so in words for a bad id, and asks the history nothing', async () => {
    await show(NO_ID)
    expect(text()).toContain('This replay link is not valid.')
    expect(host.querySelector('a[href="#/"]')).not.toBeNull()
    expect(getRunIds).toEqual([])
  })

  it('says so for a run the history does not have', async () => {
    run = undefined
    await show(9)
    expect(text()).toContain('That run could not be found.')
    expect(host.querySelector('a[href="#/"]')).not.toBeNull()
  })

  it('says so when the history cannot be read', async () => {
    ;(window as unknown as { pianoLearner: { history: { getRun: () => Promise<never> } } }).pianoLearner.history.getRun = () => Promise.reject(new Error('down'))
    await show()
    expect(text()).toContain('That run could not be found.')
  })

  it('says so when the song of the run is gone', async () => {
    run = makeRun(MIXED, { songId: '11111111-1111-4111-8111-111111111111' })
    songReply = { ok: false, error: 'No such song.' }
    await show()
    expect(text()).toContain('The song of this run is no longer in your library.')
    expect(host.querySelector('a[href="#/"]')).not.toBeNull()
  })

  it('shows a loading line before the answer', async () => {
    act(() => root.render(<Replay runId={5} />))
    expect(text()).toContain('Loading the replay…')
    await act(async () => undefined)
  })
})
