// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProgressData, ProgressRow } from '../../../shared/history'
import { dayOf } from '../../../shared/progress'
import type { SongSummary } from '../../../shared/songs'
import sampleJson from '../../../shared/song/samples/canon-opening.json'
import { validateSong, type Song } from '../../../shared/song'
import { measureStartSeconds, songNotesInSeconds } from '../../../shared/songTime'
import { loadLoop } from '../../../shared/loop'
import { appStorage } from '../appStorage'
import type { RunDetail } from '../../../shared/history'
import Progress from './Progress'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DAY = 24 * 60 * 60 * 1000
// Local noon today, so "the last 7 days" holds in any time zone the tests run in.
const TODAY = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), 12).getTime()
const dayAgo = (n: number): string => dayOf(TODAY - n * DAY)

let root: Root
let host: HTMLElement
let rows: ProgressRow[]
let firstDays: ProgressData['firstDays'] | undefined
let songs: SongSummary[]
let progressFail: boolean
let songsFail: boolean
let progressCalls: unknown[][]
let listRunsCalls: number
let details: Record<number, RunDetail | undefined>
let songReply: { ok: boolean; song?: Song }
let getFails: boolean

function row(daysAgo: number, pitch: number, timing: number | undefined, extra: Partial<ProgressRow> = {}): ProgressRow {
  return {
    songId: 's1',
    day: dayAgo(daysAgo),
    mode: 'watch',
    hands: 'both',
    runs: 1,
    bestPitch: pitch,
    tempoOfBest: 100,
    ...(timing === undefined ? {} : { bestTiming: timing }),
    ...extra
  }
}

function song(id: string, title: string): SongSummary {
  return { id, title, noteCount: 10, level: 'full', groupId: id, kind: 'midi' }
}

function data(): ProgressData {
  const firsts = new Map<string, string>()
  for (const r of rows) if (!firsts.has(r.songId) || r.day < firsts.get(r.songId)!) firsts.set(r.songId, r.day)
  return { rows, firstDays: firstDays ?? [...firsts].map(([songId, day]) => ({ songId, day })) }
}

beforeEach(() => {
  rows = []
  firstDays = undefined
  songs = [song('s1', 'Canon')]
  progressFail = false
  songsFail = false
  progressCalls = []
  listRunsCalls = 0
  details = {}
  songReply = { ok: false }
  getFails = false
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    history: {
      progress: (...args: unknown[]) => {
        progressCalls.push(args)
        return progressFail ? Promise.reject(new Error('no')) : Promise.resolve(data())
      },
      listRuns: () => {
        listRunsCalls += 1
        return Promise.resolve(Object.keys(details).map((id) => ({ id: Number(id) })))
      },
      getRun: (id: number) => (getFails ? Promise.reject(new Error('no')) : Promise.resolve({ id, detail: details[id] }))
    },
    songs: {
      get: () => Promise.resolve(songReply),
      list: () => (songsFail ? Promise.reject(new Error('no')) : Promise.resolve(songs))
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
    root.render(<Progress />)
  })
}

const text = (): string => host.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '') === name)
const statuses = (): Element[] => [...host.querySelectorAll('[role="status"]')]

describe('Progress screen', () => {
  it('asks the database for the counts with this computer\'s time zone offset, not for a capped list of runs', async () => {
    await show()
    expect(progressCalls).toEqual([[new Date().getTimezoneOffset(), Intl.DateTimeFormat().resolvedOptions().timeZone]])
    expect(listRunsCalls).toBe(0)
  })

  it('offers "Replay your last run" on a setup that has a saved run, going to that run\'s replay, named with the song', async () => {
    rows = [row(1, 70, 60, { lastRunId: 4 }), row(0, 80, 90, { lastRunId: 9 }), row(0, 50, undefined, { hands: 'right' })]
    await show()
    const links = [...host.querySelectorAll('a')].filter((a) => a.textContent === 'Replay your last run')
    // Only the setup with a run to replay has the link.
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute('href')).toBe('#/replay/9?from=progress')
    expect(links[0].getAttribute('aria-label')).toBe('Replay your last run: Canon, Play along, both hands')
    expect(links[0].closest('section')?.querySelector('h3')?.textContent).toContain('Play along, both hands')
  })

  it('has exactly one status line in the page from the first render, while loading and after', async () => {
    let finish: (value: ProgressData) => void = () => undefined
    ;(window as unknown as { pianoLearner: { history: { progress: () => Promise<ProgressData> } } }).pianoLearner.history.progress = () =>
      new Promise((resolve) => {
        finish = resolve
      })
    await act(async () => {
      root.render(<Progress />)
    })
    expect(statuses()).toHaveLength(1)
    expect(statuses()[0].textContent).toBe('Loading your progress…')
    rows = [row(0, 80, 90)]
    const status = statuses()[0]
    await act(async () => finish(data()))
    expect(statuses()).toHaveLength(1)
    expect(statuses()[0]).toBe(status)
    expect(statuses()[0].textContent).toBe('You practised on 1 of the last 7 days: 1 run.')
  })

  it('shows the plain empty message and one text link back to the songs', async () => {
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Your progress')
    expect(statuses()[0].textContent).toBe('No runs yet. Play a song to the end in Play along or Learn and it shows up here.')
    // With nothing to show, the page itself offers the way back to the songs, as a visible text link.
    const links = host.querySelectorAll('main a, main button')
    expect(links).toHaveLength(1)
    expect(links[0].textContent).toBe('Back to your songs')
    expect(links[0].getAttribute('href')).toBe('#/')
    expect(host.querySelector('svg')).toBeNull()
  })

  it('shows the week line and one card per song with a section, a trend, the best with its speed and a short-labelled chart', async () => {
    rows = [row(0, 80, 90, { runs: 2 }), row(2, 68, 70), row(10, 10, 20)]
    firstDays = [{ songId: 's1', day: dayAgo(40) }]
    await show()
    // Days 0 and 2 are in the week (3 runs); the row 10 days ago is not.
    expect(statuses()[0].textContent).toBe('You practised on 2 of the last 7 days: 3 runs.')
    const cards = host.querySelectorAll('li')
    expect(cards).toHaveLength(1)
    expect(cards[0].querySelector('h2')?.textContent).toBe('Canon')
    // The true first day of the song, even when it is older than every row shown.
    expect(cards[0].textContent).toContain('First practised')
    const section = cards[0].querySelector('section') as HTMLElement
    expect(section.querySelector('h3')?.textContent).toBe('Play along, both hands')
    expect(section.getAttribute('aria-labelledby')).toBe(section.querySelector('h3')?.id)
    expect(section.textContent).toContain('Up 70 points at 100% speed since your first days.')
    expect(section.textContent).toContain('Best: 80% notes right at 100% speed')
    const svg = section.querySelector('svg') as SVGElement
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toBe('Best notes right per day: Canon, Play along, both hands.')
    expect(svg.querySelectorAll('circle')).toHaveLength(3)
    const labels = [...svg.querySelectorAll('text')].map((t) => t.textContent)
    expect(labels).toEqual(expect.arrayContaining(['0%', '50%', '100%']))
  })

  it('keeps Learn and Play along, and each hands choice, in their own sections', async () => {
    rows = [
      row(1, 70, 60),
      row(0, 80, 70),
      row(1, 90, undefined, { mode: 'learn' }),
      row(0, 100, undefined, { mode: 'learn' }),
      row(0, 50, 40, { hands: 'right' })
    ]
    await show()
    const titles = [...host.querySelectorAll('li section h3')].map((h) => h.textContent)
    expect(titles).toHaveLength(3)
    expect(titles).toEqual(expect.arrayContaining(['Play along, both hands', 'Learn, both hands', 'Play along, right hand']))
    expect(host.querySelectorAll('li section svg')).toHaveLength(3)
    const learn = [...host.querySelectorAll('li section')].find((s) => s.querySelector('h3')?.textContent === 'Learn, both hands')!
    expect(learn.textContent).toContain('Best: 100% right first time at 100% speed')
    expect(learn.textContent).not.toContain('Play along')
  })

  it('does not say Down when the speed went up', async () => {
    rows = [
      row(3, 90, 80, { tempoOfBest: 60 }),
      row(2, 92, 80, { tempoOfBest: 60 }),
      row(1, 70, 60, { tempoOfBest: 80 }),
      row(0, 75, 60, { tempoOfBest: 80 })
    ]
    await show()
    expect(text()).toContain('Up from 60% to 80% speed.')
    expect(text()).not.toContain('Down')
  })

  it('names the Learn score right first time everywhere, and the Play along score notes right', async () => {
    rows = [row(1, 70, undefined, { mode: 'learn' }), row(0, 80, undefined, { mode: 'learn' })]
    await show()
    const section = host.querySelector('li section') as HTMLElement
    expect(section.textContent).toContain('Best right first time each day')
    expect(section.querySelector('svg')?.getAttribute('aria-label')).toContain('Best right first time per day')
    expect(section.textContent).not.toContain('notes right')
  })

  it('says Hide the numbers while the numbers are open', async () => {
    rows = [row(1, 70, 60), row(0, 80, 70)]
    await show()
    const details = host.querySelector('li section details') as HTMLDetailsElement
    const summary = details.querySelector('summary') as HTMLElement
    expect(summary.textContent).toBe('Show the numbers')
    await act(async () => {
      details.open = true
      details.dispatchEvent(new Event('toggle'))
    })
    expect(summary.textContent).toBe('Hide the numbers')
  })

  it('has the numbers in a real table inside a details that starts closed, with the speed of each day', async () => {
    rows = [row(2, 68, undefined, { runs: 1, tempoOfBest: 60 }), row(0, 80, 90, { runs: 2 }), row(1, 100, undefined, { mode: 'learn' })]
    await show()
    const sections = [...host.querySelectorAll('li section')]
    const play = sections.find((s) => s.querySelector('h3')?.textContent === 'Play along, both hands')!
    const details = play.querySelector('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')?.textContent).toBe('Show the numbers')
    expect(details.querySelector('table')?.getAttribute('aria-label')).toBe('Numbers for Canon, Play along, both hands')
    const heads = [...details.querySelectorAll('thead th')].map((th) => th.textContent)
    expect(heads).toEqual(['Day', 'Speed', 'Runs', 'Best notes right', 'Best on time'])
    const cells = [...details.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
    expect(cells).toEqual([
      ['60%', '1', '68%', 'Not measured'],
      ['100%', '2', '80%', '90%']
    ])
    const learnHeads = [...sections.find((s) => s.querySelector('h3')?.textContent === 'Learn, both hands')!.querySelectorAll('thead th')].map((th) => th.textContent)
    expect(learnHeads).toEqual(['Day', 'Speed', 'Runs', 'Best right first time'])
    const learn = sections.find((s) => s.querySelector('h3')?.textContent === 'Learn, both hands')!
    expect([...learn.querySelectorAll('tbody td')].map((td) => td.textContent)).toEqual(['100%', '1', '100%'])
  })

  it('says once under the trend line that Learn has no timing, and never in a Play along setup', async () => {
    rows = [row(1, 70, undefined, { mode: 'learn' }), row(0, 80, undefined, { mode: 'learn' }), row(0, 80, 90)]
    await show()
    const sections = [...host.querySelectorAll('li section')]
    const learn = sections.find((s) => s.querySelector('h3')?.textContent === 'Learn, both hands')!
    expect(learn.textContent!.split('Learn has no timing.')).toHaveLength(2)
    const paragraphs = [...learn.querySelectorAll('p')].map((p) => p.textContent)
    expect(paragraphs.indexOf('Learn has no timing.')).toBe(1 + paragraphs.findIndex((t) => /points|same|trend/.test(t ?? '')))
    const play = sections.find((s) => s.querySelector('h3')?.textContent === 'Play along, both hands')!
    expect(play.textContent).not.toContain('Learn has no timing')
  })

  it('has a visible caption above each chart', async () => {
    rows = [row(1, 70, 60), row(0, 80, 70)]
    await show()
    const section = host.querySelector('li section') as HTMLElement
    const caption = [...section.querySelectorAll('p')].find((p) => p.textContent === 'Best notes right each day')!
    expect(caption).toBeDefined()
    expect(caption.closest('svg')).toBeNull()
    const svg = section.querySelector('svg')!
    expect(caption.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('places each day by its real day number, so a gap of days shows as a gap', async () => {
    rows = [row(10, 60, undefined), row(9, 65, undefined), row(0, 80, undefined)]
    await show()
    const cx = [...host.querySelectorAll('li section svg circle')].map((c) => Number(c.getAttribute('cx')))
    expect(cx).toHaveLength(3)
    expect((cx[1] - cx[0]) / (cx[2] - cx[1])).toBeCloseTo(1 / 9, 5)
  })

  it('breaks the line where the speed changes, uses a different dot shape for each speed and names them in a key', async () => {
    rows = [
      row(5, 60, undefined, { tempoOfBest: 60 }),
      row(4, 65, undefined, { tempoOfBest: 60 }),
      row(3, 70, undefined, { tempoOfBest: 80 }),
      row(2, 75, undefined, { tempoOfBest: 80 }),
      row(1, 80, undefined, { tempoOfBest: 100 })
    ]
    await show()
    const svg = host.querySelector('li section svg')!
    expect(svg.querySelectorAll('polyline')).toHaveLength(2)
    expect(svg.querySelectorAll('circle')).toHaveLength(2)
    expect(svg.querySelectorAll('rect[data-dot]')).toHaveLength(2)
    expect(svg.querySelectorAll('polygon[data-dot]')).toHaveLength(1)
    const key = host.querySelector('li section [data-key]')!
    expect(key.textContent).toContain('60% speed')
    expect(key.textContent).toContain('80% speed')
    expect(key.textContent).toContain('100% speed')
  })

  it('shows no key when every day is at the same speed', async () => {
    rows = [row(1, 70, undefined), row(0, 80, undefined)]
    await show()
    expect(host.querySelector('[data-key]')).toBeNull()
  })

  it('says not enough days for a setup played on one day', async () => {
    rows = [row(1, 50, undefined)]
    await show()
    expect(text()).toContain('Not enough days yet to see a trend.')
  })

  it('keeps the runs of a song that is no longer in the library', async () => {
    rows = [row(0, 40, undefined, { songId: 'gone' })]
    await show()
    expect(host.querySelector('li h2')?.textContent).toBe('A deleted song')
  })

  it('names the bundled sample, which the song list does not include', async () => {
    rows = [row(0, 40, undefined, { songId: 'canon-opening' })]
    await show()
    expect(host.querySelector('li h2')?.textContent).toBe('Canon in D (opening)')
  })

  it('tells several deleted songs apart with a number', async () => {
    rows = [row(0, 40, undefined, { songId: 'gone-a' }), row(1, 40, undefined, { songId: 'gone-b' })]
    await show()
    expect([...host.querySelectorAll('li h2')].map((h) => h.textContent)).toEqual(['A deleted song (1)', 'A deleted song (2)'])
  })

  it('lists the song practised most recently first', async () => {
    songs = [song('s1', 'Canon'), song('s2', 'Ode')]
    rows = [row(3, 50, undefined, { songId: 's1' }), row(1, 50, undefined, { songId: 's2' })]
    await show()
    expect([...host.querySelectorAll('li h2')].map((h) => h.textContent)).toEqual(['Ode', 'Canon'])
  })

  it('says what went wrong with the next step and tries again when the progress cannot be read', async () => {
    progressFail = true
    await show()
    expect(statuses()).toHaveLength(1)
    expect(statuses()[0].textContent).toBe('Your progress could not be read. Press Try again.')
    expect(button('Try again')).toBeDefined()
    progressFail = false
    rows = [row(0, 40, undefined)]
    await act(async () => button('Try again')!.click())
    expect(text()).not.toContain('could not be read')
    expect(button('Try again')).toBeUndefined()
    expect(host.querySelector('li h2')?.textContent).toBe('Canon')
  })

  it('says what went wrong with the next step when the song names cannot be read', async () => {
    songsFail = true
    await show()
    expect(statuses()[0].textContent).toBe('Your song names could not be read. Press Try again.')
    expect(button('Try again')).toBeDefined()
  })

  it('sets nothing when the screen is gone before the answer comes', async () => {
    const complaint = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let finish: (value: ProgressData) => void = () => undefined
    ;(window as unknown as { pianoLearner: { history: { progress: () => Promise<ProgressData> } } }).pianoLearner.history.progress = () =>
      new Promise((resolve) => {
        finish = resolve
      })
    await act(async () => {
      root.render(<Progress />)
    })
    await act(async () => root.render(<div />))
    rows = [row(0, 40, undefined)]
    await act(async () => finish(data()))
    expect(complaint).not.toHaveBeenCalled()
    expect(host.querySelector('li')).toBeNull()
    complaint.mockRestore()
  })

  it('reaches every control by keyboard with no tabindex tricks, and each is a real link, button or summary', async () => {
    rows = [row(0, 80, 90), row(2, 68, 70)]
    await show()
    const controls = host.querySelectorAll('a, button, summary')
    expect(controls.length).toBeGreaterThanOrEqual(1)
    for (const control of controls) expect(control.getAttribute('tabindex')).toBeNull()
    // With runs to show, the sidebar is the way back: no link in the page.
    expect(host.querySelector('main a[href="#/"]')).toBeNull()
  })

  describe('Where I slip', () => {
    const checked = validateSong({ ...sampleJson, id: 's1' })
    const SONG: Song = checked.ok ? checked.song : (undefined as never)
    const starts = measureStartSeconds(SONG)
    const timed = songNotesInSeconds(SONG).notes
    // The ids of the notes that start in bar 2.
    const bar2 = timed.filter((n) => n.startS >= starts[1] && n.startS < starts[2]).map((n) => n.id)
    const detail = (missed: string[]): RunDetail => ({
      notes: timed.map((n) => ({ id: n.id, s: missed.includes(n.id) ? 'missed' : 'hit' })),
      wrong: []
    })
    const slipRuns = (): void => {
      rows = [row(0, 80, 90)]
      songReply = { ok: true, song: SONG }
      details = { 1: detail(bar2.slice(0, 1)), 2: detail(bar2.slice(0, 1)), 3: detail([]) }
    }

    it('shows the worst bar of the saved runs with a button that sets the loop and opens Play', async () => {
      slipRuns()
      window.location.hash = '#/progress'
      await show()
      expect(text()).toContain('Where I slip')
      expect(text()).toContain('Bar 2: a slip in 2 of your last 3 runs')
      const go = button('Practise bars 2 to 3')
      expect(go).toBeDefined()
      expect(go!.className).toContain('soft')
      await act(async () => {
        go!.click()
      })
      expect(loadLoop(appStorage(), 's1', starts.length)).toEqual({ on: true, fromBar: 2, toBar: 3 })
      expect(window.location.hash).toBe('#/play/s1')
    })

    it('opens the sample at #/play', async () => {
      slipRuns()
      rows = [row(0, 80, 90, { songId: sampleJson.id })]
      songReply = { ok: false }
      await show()
      const go = button('Practise bars 2 to 3')
      expect(go).toBeDefined()
      await act(async () => {
        go!.click()
      })
      expect(window.location.hash).toBe('#/play')
    })

    it('shows nothing when the song cannot be loaded, a run cannot be read, or there are too few runs', async () => {
      slipRuns()
      songReply = { ok: false }
      await show()
      expect(text()).not.toContain('Where I slip')
      act(() => root.unmount())
      root = createRoot(host)
      songReply = { ok: true, song: SONG }
      getFails = true
      await show()
      expect(text()).not.toContain('Where I slip')
      act(() => root.unmount())
      root = createRoot(host)
      getFails = false
      details = { 1: detail(bar2.slice(0, 1)) }
      await show()
      expect(text()).not.toContain('Where I slip')
    })
  })
})
