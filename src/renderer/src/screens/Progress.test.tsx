// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HistoryRun } from '../../../shared/history'
import type { SongSummary } from '../../../shared/songs'
import Progress from './Progress'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DAY = 24 * 60 * 60 * 1000
// Local noon today, so "the last 7 days" holds in any time zone the tests run in.
const TODAY = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), 12).getTime()

let root: Root
let host: HTMLElement
let runs: HistoryRun[]
let songs: SongSummary[]
let runsFail: boolean
let songsFail: boolean
let listCalls: unknown[][]

function run(daysAgo: number, pitch: number, timing: number | undefined, songId = 's1'): HistoryRun {
  const score: Record<string, unknown> = {
    pitchPercent: pitch,
    total: 10,
    hit: pitch / 10
  }
  if (timing !== undefined) score.timingPercent = timing
  const at = TODAY - daysAgo * DAY
  return {
    id: at + pitch,
    songId,
    mode: 'watch',
    hands: 'both',
    tempoPercent: 100,
    at,
    score
  }
}

function song(id: string, title: string): SongSummary {
  return { id, title, noteCount: 10, level: 'full', groupId: id, kind: 'midi' }
}

beforeEach(() => {
  runs = []
  songs = [song('s1', 'Canon')]
  runsFail = false
  songsFail = false
  listCalls = []
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    history: {
      listRuns: (...args: unknown[]) => {
        listCalls.push(args)
        return runsFail ? Promise.reject(new Error('no')) : Promise.resolve(runs)
      }
    },
    songs: {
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

describe('Progress screen', () => {
  it('asks for the 500 latest runs of all songs', async () => {
    await show()
    expect(listCalls).toEqual([[undefined, 500]])
  })

  it('shows the plain empty message with a link to the library when there are no runs', async () => {
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Your progress')
    expect(text()).toContain('No runs yet. Play a song in Play along or Learn and your runs show up here.')
    expect(host.querySelector('main a[href="#/"]')).not.toBeNull()
    expect(host.querySelector('svg')).toBeNull()
  })

  it('shows the week line and one card per song with the trend, the best and a chart', async () => {
    runs = [run(0, 80, 90), run(0, 60, 50), run(2, 68, 70), run(10, 10, 20)]
    await show()
    expect(text()).toContain('You practised on 2 of the last 7 days: 3 runs.')
    const cards = host.querySelectorAll('li')
    expect(cards).toHaveLength(1)
    expect(cards[0].querySelector('h2')?.textContent).toBe('Canon')
    expect(cards[0].textContent).toContain('Up 70 points since your first day.')
    expect(cards[0].textContent).toContain('Best: 80% right')
    const svg = cards[0].querySelector('svg') as SVGElement
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toContain('Canon')
    expect(svg.querySelectorAll('circle')).toHaveLength(3)
    const labels = [...svg.querySelectorAll('text')].map((t) => t.textContent)
    expect(labels).toEqual(expect.arrayContaining(['0%', '50%', '100%']))
  })

  it('has the numbers in a real table inside a details that starts closed', async () => {
    runs = [run(0, 80, 90), run(0, 60, 50), run(2, 68, undefined)]
    await show()
    const details = host.querySelector('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')?.textContent).toBe('Show the numbers')
    const heads = [...details.querySelectorAll('thead th')].map((th) => th.textContent)
    expect(heads).toEqual(['Day', 'Runs', 'Best right', 'Best on time'])
    const rows = [...details.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toEqual(['1', '68%', 'Not measured'])
    expect(rows[1]).toEqual(['2', '80%', '90%'])
  })

  it('says not enough days for a song played on one day', async () => {
    runs = [run(1, 50, undefined)]
    await show()
    expect(text()).toContain('Not enough days yet to see a trend.')
  })

  it('keeps the runs of a song that is no longer in the library', async () => {
    runs = [run(0, 40, undefined, 'gone')]
    await show()
    expect(host.querySelector('li h2')?.textContent).toBe('A song that is gone')
  })

  it('names the bundled sample, which the song list does not include', async () => {
    runs = [run(0, 40, undefined, 'canon-opening')]
    await show()
    expect(host.querySelector('li h2')?.textContent).toBe('Canon in D (opening)')
  })

  it('tells several gone songs apart with a number', async () => {
    runs = [run(0, 40, undefined, 'gone-a'), run(1, 40, undefined, 'gone-b')]
    await show()
    expect([...host.querySelectorAll('li h2')].map((h) => h.textContent)).toEqual(['A song that is gone (1)', 'A song that is gone (2)'])
  })

  it('lists the song of the most recent run first', async () => {
    songs = [song('s1', 'Canon'), song('s2', 'Ode')]
    runs = [run(3, 50, undefined, 's1'), run(1, 50, undefined, 's2')]
    await show()
    expect([...host.querySelectorAll('li h2')].map((h) => h.textContent)).toEqual(['Ode', 'Canon'])
  })

  it('says what went wrong and tries again when the runs cannot be read', async () => {
    runsFail = true
    await show()
    expect(text()).toContain('Your runs could not be read.')
    expect(button('Try again')).toBeDefined()
    runsFail = false
    runs = [run(0, 40, undefined)]
    await act(async () => button('Try again')!.click())
    expect(text()).not.toContain('could not be read')
    expect(host.querySelector('li h2')?.textContent).toBe('Canon')
  })

  it('says what went wrong when the songs cannot be read', async () => {
    songsFail = true
    await show()
    expect(text()).toContain('Your songs could not be read.')
    expect(button('Try again')).toBeDefined()
  })

  it('reaches every control by keyboard with no tabindex tricks, and each is a real link, button or summary', async () => {
    runs = [run(0, 80, 90), run(2, 68, 70)]
    await show()
    const controls = host.querySelectorAll('a, button, summary')
    expect(controls.length).toBeGreaterThanOrEqual(2)
    for (const control of controls) expect(control.getAttribute('tabindex')).toBeNull()
    expect(host.querySelector('main a[href="#/"]')?.textContent).toBe('Back to your songs')
  })
})
