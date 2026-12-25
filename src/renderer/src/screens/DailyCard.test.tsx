// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { localDay } from '../../../shared/dailyPlan'
import type { ProgressData, ProgressRow } from '../../../shared/history'
import { markDone } from '../lessons/progress'
import { markPracticeDay } from '../../../shared/practiceLog'
import { LESSONS } from '../../../shared/lessons'
import type { SongSummary } from '../../../shared/songs'
import DailyCard from './DailyCard'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let progressCalls: Array<[number, string]>
let reply: Promise<ProgressData>

const SONGS: SongSummary[] = [{ id: 'fur-elise', title: 'Fur Elise', noteCount: 40, level: 'full', groupId: 'fur-elise', kind: 'sheet' }]
const today = (): string => localDay(new Date())
const dayBefore = (offset: number): string => localDay(new Date(Date.now() - offset * 86_400_000))

function row(partial: Partial<ProgressRow>): ProgressRow {
  return { songId: 'fur-elise', day: today(), mode: 'watch', hands: 'both', runs: 1, bestPitch: 70, tempoOfBest: 100, ...partial }
}

async function show(songs: SongSummary[] | 'unread' = SONGS): Promise<void> {
  await act(async () => {
    root.render(<DailyCard songs={songs === 'unread' ? undefined : songs} />)
  })
  await act(async () => {})
}

beforeEach(() => {
  localStorage.clear()
  progressCalls = []
  reply = Promise.resolve({ rows: [], firstDays: [] })
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    history: {
      progress: (offset: number, zone: string) => {
        progressCalls.push([offset, zone])
        return reply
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
})

describe('DailyCard', () => {
  it('shows nothing while the history is loading, and asks for it once', async () => {
    reply = new Promise(() => undefined)
    await show()
    expect(host.textContent).toBe('')
    expect(progressCalls).toHaveLength(1)
    expect(progressCalls[0][0]).toBe(new Date().getTimezoneOffset())
  })

  it('shows nothing while the song list is not read yet', async () => {
    await show('unread')
    expect(host.textContent).toBe('')
  })

  it('shows nothing when the history cannot be read, or when the app has no history', async () => {
    reply = Promise.reject(new Error('down'))
    await show()
    expect(host.textContent).toBe('')
  })

  it('shows nothing when the app has no history bridge', async () => {
    delete (window as unknown as { pianoLearner: { history?: unknown } }).pianoLearner.history
    await show()
    expect(host.textContent).toBe('')
  })

  it('shows the title, a warm-up and the next lesson as links with minutes, and no Done yet', async () => {
    await show()
    expect(host.querySelector('h2')?.textContent).toBe("Today's 5 minutes")
    const links = [...host.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/sight-reading', '#/lessons/middle-c'])
    expect(host.textContent).toContain('Warm up')
    expect(host.textContent).toContain('1 min')
    expect(host.textContent).not.toContain('Done')
    expect(host.textContent).toContain('Practice days: 0 this week')
  })

  it('adds the song that was hardest lately, with 3 minutes, between the warm-up and the lesson', async () => {
    reply = Promise.resolve({ rows: [row({ day: dayBefore(2), bestPitch: 60 })], firstDays: [] })
    await show()
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(links).toEqual(['#/sight-reading', '#/play/fur-elise', '#/lessons/middle-c'])
    expect(host.textContent).toContain('Fur Elise')
    expect(host.textContent).toContain('3 min')
  })

  it('collapses the three done steps to one line, with an Again link for each step', async () => {
    reply = Promise.resolve({ rows: [row({})], firstDays: [] })
    markPracticeDay(localStorage, today(), 'sight')
    markPracticeDay(localStorage, today(), 'lesson')
    for (const lesson of ['middle-c', 'finger-numbers']) markDone(lesson)
    await show()
    expect(host.textContent).toContain("That's today's 5 minutes. Nice.")
    expect(host.textContent).toContain('Warm up, a song and a lesson: done')
    expect(host.querySelectorAll('li')).toHaveLength(0)
    expect(host.textContent).not.toContain('Done')
    const links = [...host.querySelectorAll('a')]
    expect(links.map((a) => a.textContent)).toEqual(['Again', 'Again', 'Again'])
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/sight-reading', '#/play/fur-elise', '#/lessons'])
  })

  it('names only the steps that are there when the card is all done', async () => {
    // No runs, so no song step; every lesson done and the warm-up ticked, so no lesson step either. Only the warm-up is left.
    markPracticeDay(localStorage, today(), 'sight')
    for (const lesson of LESSONS) markDone(lesson.id)
    await show()
    expect(host.textContent).toContain('Warm up: done')
    expect(host.textContent).not.toContain('a song')
    expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#/sight-reading'])
  })

  it('does not say the all-done line while a step is open', async () => {
    markPracticeDay(localStorage, today(), 'sight')
    await show()
    expect(host.textContent).toContain('Done')
    expect(host.textContent).not.toContain("That's today's 5 minutes. Nice.")
  })

  it('does not show a run of one day', async () => {
    markPracticeDay(localStorage, today(), 'sight')
    await show()
    expect(host.textContent).not.toContain('in this run')
  })

  it('shows the run from 2 days on the same line as the week, as practice days in this run', async () => {
    markPracticeDay(localStorage, today(), 'sight')
    markPracticeDay(localStorage, dayBefore(2), 'sight')
    await show()
    const lines = [...host.querySelectorAll('p')].map((p) => p.textContent)
    expect(lines).toContain('Practice days: 2 this week · 2 practice days in this run')
    expect(host.textContent).not.toContain('with rest days allowed')
  })

  it('counts days with runs in the history too', async () => {
    reply = Promise.resolve({ rows: [row({ day: dayBefore(1) }), row({ day: today(), songId: 'fur-elise' })], firstDays: [] })
    await show()
    expect(host.textContent).toContain('2 practice days in this run')
  })

  it('names a simplified version of a song with its level, as the Library Continue card does', async () => {
    const simpler: SongSummary[] = [{ id: 'fur-elise-melody', title: 'Fur Elise', noteCount: 20, level: 'melody', groupId: 'fur-elise', kind: 'sheet' }]
    reply = Promise.resolve({ rows: [row({ songId: 'fur-elise-melody', day: dayBefore(2), bestPitch: 60 })], firstDays: [] })
    await show(simpler)
    expect(host.textContent).toContain('Fur Elise (Melody). Best this fortnight: 60% of notes right.')
  })

  it('stays calm: no streak word, no warnings, no countdown', async () => {
    markPracticeDay(localStorage, dayBefore(1), 'sight')
    markPracticeDay(localStorage, dayBefore(2), 'sight')
    await show()
    expect(host.textContent).not.toMatch(/streak|miss|lose|lost|break|only .* left|hurry/i)
  })
})
