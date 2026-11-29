// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SongSummary } from '../../../shared/songs'
import Library from './Library'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FULL = '11111111-1111-4111-8111-111111111111'
const BASS = '22222222-2222-4222-8222-222222222222'
const MELODY = '33333333-3333-4333-8333-333333333333'
const SCANNED = '44444444-4444-4444-8444-444444444444'
const IMPORTED = '55555555-5555-4555-8555-555555555555'

const CANON_FAMILY: SongSummary[] = [
  { id: FULL, title: 'Canon', composer: 'Pachelbel', noteCount: 40, level: 'full', groupId: FULL, kind: 'midi' },
  { id: BASS, title: 'Canon', noteCount: 24, level: 'melody-bass', groupId: FULL, kind: 'midi' },
  { id: MELODY, title: 'Canon', noteCount: 12, level: 'melody', groupId: FULL, kind: 'midi' }
]

let root: Root
let host: HTMLElement
let list: SongSummary[]
let listFails: boolean
let listCalls: number
let removeCalls: string[]

beforeEach(() => {
  list = []
  listFails = false
  listCalls = 0
  removeCalls = []
  window.location.hash = '#/'
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    songs: {
      list: () => {
        listCalls++
        return listFails ? Promise.reject(new Error('down')) : Promise.resolve(list)
      },
      import: () => Promise.resolve({ ok: false, cancelled: true }),
      // Like the main process: removing one song removes its whole family.
      remove: (id: string) => {
        removeCalls.push(id)
        const family = list.find((song) => song.id === id)?.groupId
        list = list.filter((song) => song.groupId !== family)
        return Promise.resolve(true)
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

async function show(): Promise<void> {
  await act(async () => {
    root.render(<Library />)
  })
}

const text = (): string => host.textContent ?? ''
const nameOf = (el: Element): string => el.getAttribute('aria-label') ?? el.textContent ?? ''
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => nameOf(b) === name)
const link = (name: string): HTMLAnchorElement | undefined =>
  [...host.querySelectorAll('a')].find((a) => nameOf(a) === name)
const rows = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('li')]

describe('Your songs list', () => {
  it('shows the sample first and a single song with one Play link and no level buttons', async () => {
    list = [{ id: SCANNED, title: 'Page one', noteCount: 9, level: 'full', groupId: SCANNED, kind: 'sheet' }]
    await show()
    await act(async () => {})

    expect(rows()).toHaveLength(2)
    expect(rows()[0].textContent).toContain('Canon in D (opening)')
    expect(link('Play Page one')?.getAttribute('href')).toBe(`#/play/${SCANNED}`)
    expect(text()).toContain('Scanned')
    expect(button('Melody')).toBeUndefined()
    expect(link('Melody')).toBeUndefined()
  })

  it('shows a family of three as one row with a button for each level, simplest first', async () => {
    list = CANON_FAMILY
    await show()
    await act(async () => {})

    expect(rows()).toHaveLength(2)
    const family = rows()[1]
    const levelLinks = [...family.querySelectorAll('a')]
    expect(levelLinks.map((a) => a.textContent)).toEqual(['Melody', 'Melody and bass', 'Full'])
    expect(levelLinks.map((a) => a.getAttribute('href'))).toEqual([
      `#/play/${MELODY}`,
      `#/play/${BASS}`,
      `#/play/${FULL}`
    ])
    expect(family.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Versions of Canon')
  })

  it('shows only the levels a family has', async () => {
    list = [CANON_FAMILY[0], CANON_FAMILY[2]]
    await show()
    await act(async () => {})

    const family = rows()[1]
    expect([...family.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Melody', 'Full'])
  })

  it('takes the title, composer and note count of the full version', async () => {
    list = CANON_FAMILY
    await show()
    await act(async () => {})

    expect(rows()[1].textContent).toContain('Canon')
    expect(rows()[1].textContent).toContain('Pachelbel')
    expect(rows()[1].textContent).toContain('40 notes')
    expect(rows()[1].textContent).not.toContain('12 notes')
  })

  it('says where imported songs and videos came from', async () => {
    list = [
      { id: IMPORTED, title: 'Midi tune', noteCount: 4, level: 'full', groupId: IMPORTED, kind: 'midi' },
      { id: MELODY, title: 'Video tune', noteCount: 4, level: 'full', groupId: MELODY, kind: 'video' }
    ]
    await show()
    await act(async () => {})

    expect(rows()[1].textContent).toContain('Imported')
    expect(rows()[2].textContent).toContain('From video')
  })

  it('asks about the simpler versions when a family is removed, and Yes removes it once and refreshes', async () => {
    list = CANON_FAMILY
    await show()
    await act(async () => {})

    await act(async () => button('Remove Canon')?.click())
    expect(text()).toContain('Remove this song and its simpler versions?')
    expect(removeCalls).toEqual([])

    const listsBefore = listCalls
    await act(async () => button('Yes, remove Canon')?.click())
    // One call, with a song of the family (the main process removes the whole family).
    expect(removeCalls).toHaveLength(1)
    expect(CANON_FAMILY.map((song) => song.id)).toContain(removeCalls[0])
    expect(listCalls).toBeGreaterThan(listsBefore)
    expect(rows()).toHaveLength(1)
    expect(text()).toContain('Removed “Canon”.')
  })

  it('asks only about the song itself when a single song is removed', async () => {
    list = [{ id: SCANNED, title: 'Page one', noteCount: 9, level: 'full', groupId: SCANNED, kind: 'sheet' }]
    await show()
    await act(async () => {})

    await act(async () => button('Remove Page one')?.click())
    expect(text()).toContain('Remove this song?')
    expect(text()).not.toContain('simpler versions')
  })

  it('Keep leaves the song in the list and removes nothing', async () => {
    list = [{ id: SCANNED, title: 'Page one', noteCount: 9, level: 'full', groupId: SCANNED, kind: 'sheet' }]
    await show()
    await act(async () => {})

    await act(async () => button('Remove Page one')?.click())
    await act(async () => button('Keep Page one')?.click())
    expect(removeCalls).toEqual([])
    expect(link('Play Page one')).toBeDefined()
  })

  it('says which level a family without a full version has', async () => {
    list = [
      { id: MELODY, title: 'Simple tune', noteCount: 12, level: 'melody', groupId: FULL, kind: 'midi' },
      { id: BASS, title: 'Simple tune', noteCount: 24, level: 'melody-bass', groupId: FULL, kind: 'midi' }
    ]
    await show()
    await act(async () => {})

    expect(rows()[1].textContent).toContain('· Melody and bass only')
    expect(rows()[1].textContent).not.toContain('Full')
  })

  it('says Melody only for a family that is only the melody', async () => {
    list = [{ id: MELODY, title: 'Tiny tune', noteCount: 3, level: 'melody', groupId: MELODY, kind: 'sheet' }]
    await show()
    await act(async () => {})

    expect(rows()[1].textContent).toContain('· Melody only')
  })

  it('puts the focus back on Remove for that song when Keep is pressed', async () => {
    list = [{ id: SCANNED, title: 'Page one', noteCount: 9, level: 'full', groupId: SCANNED, kind: 'sheet' }]
    await show()
    await act(async () => {})

    await act(async () => button('Remove Page one')?.click())
    await act(async () => button('Keep Page one')?.click())
    expect(document.activeElement).toBe(button('Remove Page one'))
  })

  it('moves the focus to the status message after a removal', async () => {
    list = CANON_FAMILY
    await show()
    await act(async () => {})

    await act(async () => button('Remove Canon')?.click())
    await act(async () => button('Yes, remove Canon')?.click())
    const status = host.querySelector('[role="status"]')
    expect(status?.textContent).toContain('Removed “Canon”.')
    expect(document.activeElement).toBe(status)
  })

  it('says the songs could not be read when the list fails', async () => {
    listFails = true
    await show()
    await act(async () => {})

    expect(text()).toContain('Your songs could not be read.')
  })

  it('says how to add a song when there are none of its own', async () => {
    await show()
    await act(async () => {})

    expect(text()).toContain('You have no songs of your own yet.')
  })
})
