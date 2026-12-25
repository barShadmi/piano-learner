// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LESSONS } from '../../shared/lessons'
import type { LatencyReply } from '../../shared/latency'
import type { SongSummary } from '../../shared/songs'
import Shell from './Shell'
import { ScreenTitle, ScreenTools } from './ShellSlots'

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
const toggle = (): HTMLButtonElement => host.querySelector('header button[aria-controls], header button[aria-label$="sidebar"]') as HTMLButtonElement

describe('Shell sidebar', () => {
  it('has the sections Library, Practice and Instrument with real links to the routes', async () => {
    await show()
    // The section titles are labels of lists, not headings: the page's one h1 comes first.
    expect(host.querySelectorAll('nav h2')).toHaveLength(0)
    const lists = [...host.querySelectorAll('nav ul[aria-labelledby]')]
    expect(lists.map((ul) => document.getElementById(ul.getAttribute('aria-labelledby') as string)?.textContent)).toEqual(['Library', 'Practice', 'Instrument'])
    expect(links().map((a) => a.getAttribute('href'))).toEqual([
      '#/',
      '#/library/scanned',
      '#/library/midi',
      '#/library/video',
      '#/lessons',
      '#/sight-reading',
      '#/progress',
      '#/sound'
    ])
    expect(links().map((a) => a.children[1].textContent)).toEqual([
      'Your Songs',
      'Scanned',
      'Imported',
      'From a video',
      'Lessons',
      'Sight-reading',
      'Progress',
      'Sound & Delay'
    ])
  })

  it('counts the real song list: families by source, All with the sample', async () => {
    await show()
    const count = (label: string): string => linkFor(label)?.querySelector('[data-count]')?.textContent ?? ''
    expect(count('Your Songs')).toBe('5')
    expect(count('Scanned')).toBe('1')
    expect(count('Imported')).toBe('2')
    expect(count('From a video')).toBe('1')
    expect(listCalls).toBe(1)
  })

  it('uses the list a screen already has, and asks for no second one', async () => {
    await show({ songs: SONGS.slice(0, 2) })
    expect(listCalls).toBe(0)
    expect(linkFor('Your Songs')?.querySelector('[data-count]')?.textContent).toBe('3')
    expect(linkFor('Imported')?.querySelector('[data-count]')?.textContent).toBe('1')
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

  it('says the sound is on with a dot and the measured delay', async () => {
    await show()
    const row = linkFor('Sound & Delay') as HTMLAnchorElement
    expect(row.textContent).toContain('6.2 ms')
    expect(row.querySelector('[data-dot="on"]')).not.toBeNull()
    expect(row.getAttribute('aria-label')).toBe('Sound & Delay, sound is on, delay 6.2 ms')
  })

  it('says the sound is off with the word Off and a ring, and no delay, when no output runs', async () => {
    latency = { ok: true, summary: { count: 0, medianMs: 0, p95Ms: 0, maxMs: 0, outputMs: 0, bufferFrames: 0, sampleRate: 0, backend: '', underruns: 0 } }
    await show()
    const row = linkFor('Sound & Delay') as HTMLAnchorElement
    expect(row.textContent).toContain('Off')
    expect(row.textContent).not.toContain(' ms')
    expect(row.querySelector('[data-dot="off"]')).not.toBeNull()
    expect(row.getAttribute('aria-label')).toBe('Sound & Delay, sound is off')
  })

  it('shows just the label when the app has no delay figure', async () => {
    latency = 'missing'
    await show()
    const row = linkFor('Sound & Delay') as HTMLAnchorElement
    expect(row.textContent?.trim()).toBe('Sound & Delay')
    expect(row.querySelector('[data-dot]')).toBeNull()
    expect(row.getAttribute('aria-label')).toBe('Sound & Delay')
  })

  it('puts the hidden words in the link names: songs, lessons done', async () => {
    window.localStorage.setItem('pianoLearner.lessons.v1', JSON.stringify([LESSONS[0].id]))
    await show()
    expect(linkFor('Your Songs')?.getAttribute('aria-label')).toBe('Your Songs, 5 songs')
    expect(linkFor('Scanned')?.getAttribute('aria-label')).toBe('Scanned, 1 song')
    expect(linkFor('Imported')?.getAttribute('aria-label')).toBe('Imported, 2 songs')
    expect(linkFor('Lessons')?.getAttribute('aria-label')).toBe(`Lessons, 1 of ${LESSONS.length} done`)
  })
})

describe('Shell toolbar', () => {
  it('has a sidebar button named for what it does next, and closing removes the links from the page', async () => {
    await show()
    expect(toggle().getAttribute('aria-controls')).toBe(host.querySelector('aside')?.id)
    expect(toggle().getAttribute('aria-label')).toBe('Hide sidebar')
    await act(async () => toggle().click())
    expect(toggle().getAttribute('aria-label')).toBe('Show sidebar')
    expect(host.querySelector('nav')).toBeNull()
    await act(async () => toggle().click())
    expect(toggle().getAttribute('aria-label')).toBe('Hide sidebar')
    expect(links()).toHaveLength(8)
  })

  it('remembers a closed sidebar for the next screen', async () => {
    await show()
    await act(async () => toggle().click())
    act(() => root.unmount())
    root = createRoot(host)
    await show()
    expect(toggle().getAttribute('aria-label')).toBe('Show sidebar')
    expect(host.querySelector('nav')).toBeNull()
  })

  it('is the one way to fill the toolbar: the screen draws its title and tools with ScreenTitle and ScreenTools, in a header before it', async () => {
    await act(async () => {
      root.render(
        <Shell active="all">
          <main>
            <ScreenTitle id="songs-title">Your songs</ScreenTitle>
            <ScreenTools>
              <button type="button">Add</button>
            </ScreenTools>
          </main>
        </Shell>
      )
    })
    const header = host.querySelector('header') as HTMLElement
    expect(header.querySelector('h1')?.textContent).toBe('Your songs')
    expect(header.textContent).toContain('Add')
    expect(header.compareDocumentPosition(host.querySelector('main') as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(host.querySelector('main h1')).toBeNull()
  })

  it('has one toolbar height whatever the screen gives it (no compact bar)', async () => {
    await show()
    expect((host.querySelector('header') as HTMLElement).className).not.toContain('compact')
  })
})

describe('Shell appearance', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  const appearance = (): HTMLElement | null => host.querySelector('aside [role="radiogroup"]')
  const radioFor = (label: string): HTMLInputElement | undefined =>
    [...host.querySelectorAll<HTMLInputElement>('aside input[type="radio"]')].find((r) => r.closest('label')?.textContent === label)

  it('has the Appearance choice at the bottom of the open sidebar, after the links', async () => {
    await show()
    const aside = host.querySelector('aside') as HTMLElement
    const group = appearance()
    expect(group).not.toBeNull()
    expect(group?.getAttribute('aria-label')).toBe('Appearance')
    // The last block of the sidebar: after the nav, so it sits under the links.
    expect(aside.lastElementChild?.contains(group)).toBe(true)
  })

  it('checks Auto when nothing is stored', async () => {
    await show()
    expect(radioFor('Auto')?.checked).toBe(true)
  })

  it('shows the stored choice as checked', async () => {
    window.localStorage.setItem('theme', 'dark')
    await show()
    expect(radioFor('Dark')?.checked).toBe(true)
    expect(radioFor('Auto')?.checked).toBe(false)
  })

  it('choosing Dark sets the theme and stores it', async () => {
    await show()
    await act(async () => radioFor('Dark')?.click())
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('theme')).toBe('dark')
    expect(radioFor('Dark')?.checked).toBe(true)
  })

  it('choosing Auto removes the stored key', async () => {
    window.localStorage.setItem('theme', 'light')
    await show()
    await act(async () => radioFor('Auto')?.click())
    expect(window.localStorage.getItem('theme')).toBeNull()
  })

  it('is hidden with the sidebar', async () => {
    await show()
    await act(async () => toggle().click())
    expect(appearance()).toBeNull()
  })
})
