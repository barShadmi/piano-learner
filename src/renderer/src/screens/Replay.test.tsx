// @vitest-environment jsdom
// The Replay screen: fake bridges for the saved run and the song. The lanes are canvas pictures, which jsdom cannot draw,
// so a stand-in records what they were given; the e2e looks at the real pixels.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRunDetail, RunDetail } from '../../../shared/history'
import { MARK_GLYPH, OLD_RUN_WORDS } from '../../../shared/replay'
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
let audioPhase: 'on' | 'off' | 'failed'
let playReply: { ok: true } | { ok: false; error: string }
let playCalls: Array<{ events: Array<{ timeMs: number; note: number; on: boolean }>; fromMs: number }>
let stopCalls: number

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
  audioPhase = 'on'
  playReply = { ok: true }
  playCalls = []
  stopCalls = 0
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    history: {
      getRun: (id: number) => {
        getRunIds.push(id)
        return Promise.resolve(run)
      }
    },
    songs: { get: () => Promise.resolve(songReply) },
    audio: { state: () => Promise.resolve({ phase: audioPhase }) },
    song: {
      play: (events: Array<{ timeMs: number; note: number; on: boolean }>, fromMs: number) => {
        playCalls.push({ events, fromMs })
        return Promise.resolve(playReply)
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
  vi.useRealTimers()
})

const NO_ID = Symbol('no id')
const show = async (runId: number | typeof NO_ID = 5, from?: 'progress'): Promise<void> => {
  await act(async () => {
    root.render(<Replay runId={runId === NO_ID ? undefined : runId} from={from} />)
  })
}
const text = (): string => host.textContent ?? ''
const slider = (): HTMLInputElement => host.querySelector('input[type="range"]')!
// A button is found by its name: the label when it has one (the round Play button is an icon), else its words.
const nameOf = (b: Element): string => b.getAttribute('aria-label') ?? b.textContent ?? ''
const button = (name: RegExp | string): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((b) => (typeof name === 'string' ? nameOf(b) === name : name.test(nameOf(b))))!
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
    expect(text()).toContain('4 Dec 2026 · Play along · Both hands · Speed 100% · 90% notes right')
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
    expect(items.some((t) => /was late by 0\.3 seconds\./.test(t))).toBe(true)
    expect(items.some((t) => /was early by 0\.25 seconds\./.test(t))).toBe(true)
    expect(items.some((t) => /You played D4(;| where| too| before)/.test(t))).toBe(true)
    expect(items.some((t) => t.includes('the song had no'))).toBe(false)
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
    expect(slider().getAttribute('aria-label')).toBe('Replay time')
  })

  it('uses the same shapes in the list as in the lanes: a dashed box, arrows and a cross', async () => {
    await show()
    const glyph = (kind: string): Element | null => host.querySelector(`[data-mark-list] [data-glyph="${kind}"]`)
    expect(glyph('missed')).not.toBeNull()
    expect(glyph('early')?.textContent).toBe(MARK_GLYPH.early)
    expect(glyph('late')?.textContent).toBe(MARK_GLYPH.late)
    expect(glyph('wrong')?.textContent).toBe(MARK_GLYPH.wrong)
  })

  it('names every shape in the legend, in words, and no longer says "Bar"', async () => {
    await show()
    const legend = host.querySelector('[data-legend]')?.textContent ?? ''
    for (const word of ['Dashed box', 'missed', 'wrong key', 'early', 'late', 'played again', 'Number = finger']) expect(legend).toContain(word)
    expect(legend).toContain(MARK_GLYPH.again)
    expect(legend).toContain(MARK_GLYPH.early)
    expect(legend).toContain(MARK_GLYPH.late)
    expect(legend).not.toContain('Bar =')
  })

  it('has Play as a round icon button named Play, then Pause, and ink is left to the chosen speed', async () => {
    await show()
    const play = button('Play')
    expect(play.textContent).toBe('')
    expect(play.querySelector('svg')).not.toBeNull()
    expect(play.className).not.toMatch(/(^|\s)button(\s|$)/)
    expect(play.className).toContain('playButton')
    await act(async () => play.click())
    expect(button('Pause').querySelector('svg')).not.toBeNull()
  })

  it('says nothing about early or late for a Learn run: no marks, no words, no arrows in the legend', async () => {
    run = makeRun(MIXED, { mode: 'learn', score: { pitchPercent: 90, mode: 'learn' } })
    await show()
    const items = markButtons().map((b) => b.textContent ?? '')
    expect(items).toHaveLength(2)
    expect(items.join(' ')).not.toMatch(/early|late/i)
    expect(text()).toContain('1 note missed, 1 wrong key.')
    expect(text()).toContain('Mistakes (2)')
    const legend = host.querySelector('[data-legend]')?.textContent ?? ''
    expect(legend).not.toMatch(/early|late/)
    expect(legend).toContain('Dashed box')
    for (const lane of lanes.props.filter((p) => p.kind === 'played')) expect(lane.marks.map((m) => m.kind).sort()).toEqual(['missed', 'wrong'])
    expect(text()).not.toMatch(/Left arrow|Right arrow/)
  })

  it('has a visible "Replay speed" label and the buttons "100% speed" and "50% speed"', async () => {
    await show()
    const labelId = host.querySelector('[role="group"]')?.getAttribute('aria-labelledby')
    expect(labelId).toBeTruthy()
    expect(document.getElementById(labelId!)?.textContent).toBe('Replay speed')
    expect(button('100% speed').getAttribute('aria-pressed')).toBe('true')
    expect(button('50% speed').getAttribute('aria-pressed')).toBe('false')
  })

  it('goes back to Your progress when the run was opened from there, in the toolbar and on a problem page', async () => {
    await show(5, 'progress')
    const back = host.querySelector('header a[href="#/progress"]') as HTMLElement
    expect(back.textContent).toBe('Back to your progress')
    expect(host.querySelector('header a[href="#/"]')).toBeNull()
    await act(async () => root.render(null))
    await show(NO_ID, 'progress')
    const links = [...host.querySelectorAll('a')].filter((a) => a.textContent === 'Back to your progress')
    expect(links.length).toBe(2)
  })

  it('makes the way back an arrow in the toolbar, named in words', async () => {
    await show()
    const back = host.querySelector('header a[href="#/"]') as HTMLElement
    expect(back.textContent).toBe('Back to your songs')
    expect(back.getAttribute('title')).toBe('Back to your songs')
    expect(back.querySelector('svg')).not.toBeNull()
  })

  it('says a jump to a mistake in the status line, and has one status line from the first moment', async () => {
    await show()
    expect(host.querySelector('p[role="status"]')?.textContent).toBe('')
    expect(host.querySelectorAll('p[role="status"]')).toHaveLength(1)
    // It is for a screen reader only while the replay is showing: no empty gap on the page.
    expect(host.querySelector('p[role="status"]')?.className).toContain('visuallyHidden')
    await act(async () => markButtons()[0]!.click())
    expect(host.querySelector('p[role="status"]')?.textContent).toMatch(/^Moved to 0:0\d of \d+:\d\d$/)
    // Moving the slider by hand makes that sentence old: it goes.
    await press('ArrowRight')
    expect(host.querySelector('p[role="status"]')?.textContent).toBe('')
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

  it('Play moves the time on, Pause stops it, and 50% speed moves it half as fast', async () => {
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
    await act(async () => button('50% speed').click())
    expect(button('50% speed').getAttribute('aria-pressed')).toBe('true')
    expect(button('100% speed').getAttribute('aria-pressed')).toBe('false')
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

describe('Replay: the header and the list', () => {
  it('puts the toolbar first: the back arrow, the title, then Practise this song at the right', async () => {
    await show()
    const row = host.querySelector('main')!.firstElementChild!
    expect(row.tagName).toBe('HEADER')
    expect(row.querySelector('h1')?.textContent).toBe(`Replay: ${SONG.title}`)
    expect([...row.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Back to your songs', 'Practise this song'])
    expect(row.firstElementChild?.tagName).toBe('A')
    expect(host.querySelectorAll('h1')).toHaveLength(1)
  })

  it('counts the mistakes in the heading of the list', async () => {
    await show()
    expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).toContain('Mistakes (4)')
  })

  it('keeps a message that Bar must read visible: loading, a problem, no replay', async () => {
    run = makeRun(undefined)
    await show()
    expect(host.querySelector('p[role="status"]')?.className).not.toContain('visuallyHidden')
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
    expect(text()).toContain('This run has no replay. Its notes were too many, or damaged, to save.')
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

  it('also offers a visible text link back to the songs in the page, not only the toolbar arrow', async () => {
    run = undefined
    await show(9)
    const link = host.querySelector('main > div a[href="#/"]') as HTMLElement
    expect(link.textContent).toBe('Back to your songs')
    expect(link.querySelector('svg')).toBeNull()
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
    expect(text()).toContain('This song was deleted, so this run cannot be replayed.')
    expect(host.querySelector('a[href="#/"]')).not.toBeNull()
  })

  it('shows a loading line before the answer', async () => {
    act(() => root.render(<Replay runId={5} />))
    expect(text()).toContain('Loading the replay…')
    await act(async () => undefined)
  })
})

describe('Replay: Hear it', () => {
  const hear = (lane: 'The song' | 'What you played'): HTMLButtonElement => button(new RegExp(`^(Hear it|Stop): ${lane}$`))
  const click = async (b: HTMLButtonElement): Promise<void> => {
    await act(async () => {
      b.click()
    })
  }

  it('has one Hear it button for each lane', async () => {
    await show()
    expect(hear('The song').getAttribute('aria-label')).toBe('Hear it: The song')
    expect(hear('What you played').getAttribute('aria-label')).toBe('Hear it: What you played')
    expect(hear('The song').textContent).toBe('Hear it')
  })

  it('plays the song lane through the engine: every correct note, from the start', async () => {
    await show()
    await click(hear('The song'))
    expect(playCalls).toHaveLength(1)
    expect(playCalls[0]!.fromMs).toBe(0)
    expect(playCalls[0]!.events.filter((e) => e.on)).toHaveLength(timed.length)
  })

  it('plays what he pressed: the wrong key is there and the missed note is not', async () => {
    await show()
    await click(hear('What you played'))
    const ons = playCalls[0]!.events.filter((e) => e.on)
    expect(ons.some((e) => e.note === 62)).toBe(true)
    expect(ons).toHaveLength(3 + 1)
  })

  it('turns into Stop while it plays, and pressing it stops the engine', async () => {
    await show()
    await click(hear('The song'))
    const stop = hear('The song')
    expect(stop.textContent).toBe('Stop')
    expect(stop.getAttribute('aria-label')).toBe('Stop: The song')
    await click(stop)
    expect(stopCalls).toBeGreaterThan(0)
    expect(hear('The song').textContent).toBe('Hear it')
  })

  it('plays one lane at a time: starting the other one stops the first', async () => {
    await show()
    await click(hear('The song'))
    await click(hear('What you played'))
    expect(playCalls).toHaveLength(2)
    expect(hear('The song').textContent).toBe('Hear it')
    expect(hear('What you played').textContent).toBe('Stop')
  })

  it('goes back to Hear it when the lane has finished', async () => {
    await show()
    await click(hear('What you played'))
    await act(async () => {
      vi.advanceTimersByTime(120_000)
    })
    expect(hear('What you played').textContent).toBe('Hear it')
  })

  it('stops the engine when the screen is left', async () => {
    await show()
    await click(hear('The song'))
    const before = stopCalls
    act(() => root.unmount())
    expect(stopCalls).toBeGreaterThan(before)
    root = createRoot(host)
  })

  it('says in plain words that the sound is off, and does not ask the engine to play', async () => {
    audioPhase = 'off'
    await show()
    await click(hear('The song'))
    expect(playCalls).toHaveLength(0)
    expect(host.querySelector('[data-hear-reason]')?.textContent).toMatch(/sound is off/i)
    expect(hear('The song').textContent).toBe('Hear it')
  })

  it('shows the engine\'s own reason when it refuses the song', async () => {
    playReply = { ok: false, error: 'The engine says no.' }
    await show()
    await click(hear('The song'))
    expect(host.querySelector('[data-hear-reason]')?.textContent).toBe('The engine says no.')
    expect(hear('The song').textContent).toBe('Hear it')
  })
})
