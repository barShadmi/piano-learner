// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LESSONS } from '../../shared/lessons'
import type { LatencyReply } from '../../shared/latency'
import type { SongSummary } from '../../shared/songs'
import Shell from './Shell'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const song = (id: string, kind: SongSummary['kind']): SongSummary => ({ id, title: id, noteCount: 3, level: 'full', groupId: id, kind })
const SONGS: SongSummary[] = [
  song('11111111-1111-4111-8111-111111111111', 'sheet'),
  song('22222222-2222-4222-8222-222222222222', 'midi'),
  song('33333333-3333-4333-8333-333333333333', 'musicxml'),
  song('44444444-4444-4444-8444-444444444444', 'video')
]

let root: Root
let host: HTMLElement
let listCalls: number
let latency: LatencyReply | 'missing'

beforeEach(() => {
  listCalls = 0
  latency = { ok: true, summary: { count: 20, medianMs: 6.24, p95Ms: 8, maxMs: 9, outputMs: 3, bufferFrames: 64, sampleRate: 48000, backend: 'wasapi-shared', underruns: 0 } }
  window.localStorage.clear()
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    songs: {
      list: () => {
        listCalls++
        return Promise.resolve(SONGS)
      }
    },
    get latency() {
      return latency === 'missing' ? undefined : { summary: () => Promise.resolve(latency) }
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

async function show(props: Partial<React.ComponentProps<typeof Shell>> = {}): Promise<void> {
  await act(async () => {
    root.render(
      <Shell active="all" {...props}>
        <main>
          <h1>Screen</h1>
        </main>
      </Shell>
    )
  })
  await act(async () => {})
}

const links = (): HTMLAnchorElement[] => [...host.querySelectorAll<HTMLAnchorElement>('nav a')]
const linkFor = (label: string): HTMLAnchorElement | undefined => links().find((a) => a.textContent?.startsWith(label))
const toggle = (): HTMLButtonElement => host.querySelector('header button[aria-expanded]') as HTMLButtonElement

describe('Shell sidebar', () => {
  it('has the sections Library, Practice and Instrument with real links to the routes', async () => {
    await show()
    expect([...host.querySelectorAll('nav h2')].map((h) => h.textContent)).toEqual(['Library', 'Practice', 'Instrument'])
    expect(links().map((a) => a.getAttribute('href'))).toEqual([
      '#/',
      '#/library/scanned',
      '#/library/midi',
      '#/library/video',
      '#/lessons',
      '#/progress',
      '#/sound'
    ])
    expect(links().map((a) => a.children[1].textContent)).toEqual([
      'All Songs',
      'Scanned',
      'MIDI & XML',
      'From Video',
      'Lessons',
      'Progress',
      'Sound & Delay'
    ])
  })

  it('counts the real song list: families by source, All with the sample', async () => {
    await show()
    const count = (label: string): string => linkFor(label)?.querySelector('[data-count]')?.textContent ?? ''
    expect(count('All Songs')).toBe('5')
    expect(count('Scanned')).toBe('1')
    expect(count('MIDI & XML')).toBe('2')
    expect(count('From Video')).toBe('1')
    expect(listCalls).toBe(1)
  })

  it('uses the list a screen already has, and asks for no second one', async () => {
    await show({ songs: SONGS.slice(0, 2) })
    expect(listCalls).toBe(0)
    expect(linkFor('All Songs')?.querySelector('[data-count]')?.textContent).toBe('3')
    expect(linkFor('MIDI & XML')?.querySelector('[data-count]')?.textContent).toBe('1')
  })

  it('shows lessons done out of all, from the saved progress', async () => {
    window.localStorage.setItem('pianoLearner.lessons.v1', JSON.stringify([LESSONS[0].id]))
    await show()
    expect(linkFor('Lessons')?.querySelector('[data-count]')?.textContent).toBe(`1 / ${LESSONS.length}`)
  })

  it('marks the active row with aria-current and no other', async () => {
    await show({ active: 'scanned' })
    expect(links().filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href'))).toEqual(['#/library/scanned'])
    await show({ active: null })
    expect(links().filter((a) => a.hasAttribute('aria-current'))).toEqual([])
  })

  it('says the sound is on with a dot, words and the measured delay', async () => {
    await show()
    const row = linkFor('Sound & Delay') as HTMLAnchorElement
    expect(row.textContent).toContain('6.2 ms')
    expect(row.textContent).toContain('Sound is on')
    expect(row.querySelector('[data-dot="on"]')).not.toBeNull()
  })

  it('says the sound is off, with a different dot shape, when no output runs', async () => {
    latency = { ok: true, summary: { count: 0, medianMs: 0, p95Ms: 0, maxMs: 0, outputMs: 0, bufferFrames: 0, sampleRate: 0, backend: '', underruns: 0 } }
    await show()
    const row = linkFor('Sound & Delay') as HTMLAnchorElement
    expect(row.textContent).toContain('Sound is off')
    expect(row.textContent).not.toContain(' ms')
    expect(row.querySelector('[data-dot="off"]')).not.toBeNull()
  })

  it('shows just the label when the app has no delay figure', async () => {
    latency = 'missing'
    await show()
    const row = linkFor('Sound & Delay') as HTMLAnchorElement
    expect(row.textContent?.trim()).toBe('Sound & Delay')
    expect(row.querySelector('[data-dot]')).toBeNull()
  })
})

describe('Shell toolbar', () => {
  it('has a sidebar button that says whether the sidebar is open, and closing removes the links from the page', async () => {
    await show()
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(toggle().getAttribute('aria-controls')).toBe(host.querySelector('aside')?.id)
    expect(toggle().getAttribute('aria-label')).toBe('Sidebar')
    await act(async () => toggle().click())
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('nav')).toBeNull()
    await act(async () => toggle().click())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(links()).toHaveLength(7)
  })

  it('remembers a closed sidebar for the next screen', async () => {
    await show()
    await act(async () => toggle().click())
    act(() => root.unmount())
    root = createRoot(host)
    await show()
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('nav')).toBeNull()
  })

  it('shows the title and the toolbar controls it is given, in a header before the screen', async () => {
    await show({ title: <h1>Your songs</h1>, toolbar: <button type="button">Add</button> })
    const header = host.querySelector('header') as HTMLElement
    expect(header.querySelector('h1')?.textContent).toBe('Your songs')
    expect(header.textContent).toContain('Add')
    expect(header.compareDocumentPosition(host.querySelector('main') as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('has a compact bar when the screen gives no title and no controls, and a normal one when it does', async () => {
    await show()
    expect((host.querySelector('header') as HTMLElement).className).toContain('compact')
    await act(async () => root.unmount())
    root = createRoot(host)
    await show({ title: <h1>Your songs</h1> })
    expect((host.querySelector('header') as HTMLElement).className).not.toContain('compact')
  })
})
