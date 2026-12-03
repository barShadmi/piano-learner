// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ScanRemoveReply, UnfinishedScan } from '../../../shared/scans'
import type { SongSummary } from '../../../shared/songs'
import {
  SIMPLIFY_TOO_LONG,
  type SimplifyProgress,
  type SimplifyStartReply,
  type SimplifyStatusReply
} from '../../../shared/simplifyRun'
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
let simplifyStarts: string[]
let simplifyStops: number
let startReply: SimplifyStartReply
let statusReply: SimplifyStatusReply
let unfinished: UnfinishedScan[]
let unfinishedFails: boolean
let scanRemoveCalls: string[]
let scanRemoveReply: ScanRemoveReply
let progressListener: ((event: SimplifyProgress) => void) | undefined

beforeEach(() => {
  list = []
  listFails = false
  listCalls = 0
  removeCalls = []
  unfinished = []
  unfinishedFails = false
  scanRemoveCalls = []
  scanRemoveReply = { ok: true }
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
  ;(window as unknown as { pianoLearner: { scans: unknown } }).pianoLearner.scans = {
    unfinished: () => (unfinishedFails ? Promise.reject(new Error('down')) : Promise.resolve(unfinished)),
    remove: (scanId: string) => {
      scanRemoveCalls.push(scanId)
      if (scanRemoveReply.ok) unfinished = unfinished.filter((scan) => scan.id !== scanId)
      return Promise.resolve(scanRemoveReply)
    }
  }
  simplifyStarts = []
  simplifyStops = 0
  startReply = { ok: true, levels: ['melody', 'melody-bass'] }
  statusReply = { running: false }
  progressListener = undefined
  ;(window as unknown as { pianoLearner: { simplify: unknown } }).pianoLearner.simplify = {
    start: (songId: string) => {
      simplifyStarts.push(songId)
      return Promise.resolve(startReply)
    },
    stop: () => {
      simplifyStops++
      return Promise.resolve({ ok: true })
    },
    status: () => Promise.resolve(statusReply),
    onProgress: (callback: (event: SimplifyProgress) => void) => {
      progressListener = callback
      return () => {
        progressListener = undefined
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

describe('Import video', () => {
  it('is a link to the video start screen, after Import file and Scan sheet music', async () => {
    await show()
    await act(async () => {})

    expect(link('Import video')?.getAttribute('href')).toBe('#/video')
    expect(link('Import video')?.classList.contains('button-secondary')).toBe(true)
    const names = [...host.querySelectorAll('button, a.button')].map(nameOf)
    expect(names.indexOf('Import video')).toBeGreaterThan(names.indexOf('Scan sheet music'))
    expect(names.indexOf('Import video')).toBeLessThan(names.indexOf('Sound'))
  })

  it('is named in the empty message instead of "Videos come later"', async () => {
    await show()
    await act(async () => {})
    expect(text()).toContain('Import video to add a falling-note video')
    expect(text()).not.toContain('Videos come later')
  })
})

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
    expect(family.querySelector('[role="group"]')?.textContent).toContain('Play:')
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
    expect(rows()[2].textContent).toContain('From a video')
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
    expect(text()).not.toContain('and its simpler versions')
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

describe('Make simpler versions', () => {
  const FULL_ONLY: SongSummary = { id: FULL, title: 'Canon', composer: 'Pachelbel', noteCount: 40, level: 'full', groupId: FULL, kind: 'midi' }
  const MAKE = 'Make simpler versions'
  const NOTE = 'Claude Code makes these from your song. It uses your Claude plan.'
  const RUNNING_MELODY = 'Making the simpler versions… Melody (1 of 2)'

  // Sends a progress event from the main process and lets the screen update.
  const send = async (event: SimplifyProgress): Promise<void> => {
    await act(async () => {
      progressListener?.(event)
    })
  }

  const pressMake = async (): Promise<void> => {
    await act(async () => {
      button(MAKE)?.click()
    })
    await act(async () => {})
  }

  it('offers the button on a full song that misses a level, not on the sample', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    expect(button(MAKE)).toBeDefined()
    expect(rows()[0].textContent).not.toContain(MAKE)
  })

  it('offers no button when the family has both simpler levels, or has no full version', async () => {
    list = CANON_FAMILY
    await show()
    await act(async () => {})
    expect(button(MAKE)).toBeUndefined()

    list = [{ id: MELODY, title: 'Tune', noteCount: 12, level: 'melody', groupId: MELODY, kind: 'midi' }]
    await act(async () => root.render(<Library />))
    await act(async () => {})
    expect(button(MAKE)).toBeUndefined()
  })

  it('shows the note about Claude and the plan under the button', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    expect(text()).toContain(NOTE)
  })

  it('starts the run on the full song and shows the level being made with a Stop button', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    await pressMake()
    expect(simplifyStarts).toEqual([FULL])

    await send({ type: 'level', songId: FULL, level: 'melody', position: 1, total: 2 })
    expect(text()).toContain(RUNNING_MELODY)
    expect(button(MAKE)).toBeUndefined()
    expect(button('Stop making')).toBeDefined()
    // The "from your song" sentence is hidden while the run goes.
    expect(text()).not.toContain(NOTE)

    await act(async () => {
      button('Stop making')?.click()
    })
    expect(simplifyStops).toBe(1)
  })

  it('refreshes the list when a level is saved, so its level button appears', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})
    const before = listCalls

    await pressMake()
    list = [FULL_ONLY, { id: MELODY, title: 'Canon', noteCount: 12, level: 'melody', groupId: FULL, kind: 'midi' }]
    await send({ type: 'result', songId: FULL, level: 'melody', status: 'saved' })
    await act(async () => {})

    expect(listCalls).toBeGreaterThan(before)
    expect(link('Play Canon, Melody')?.getAttribute('href')).toBe(`#/play/${MELODY}`)
  })

  it('shows the end message and no Stop button when the run is done', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    await pressMake()
    await send({ type: 'end', songId: FULL, reason: 'done', message: 'The simpler versions are ready.' })

    expect(text()).toContain('The simpler versions are ready.')
    expect(button('Stop making')).toBeUndefined()
  })

  it('shows the plain wording for a plan limit, the same as the Read screen', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    await pressMake()
    await send({ type: 'end', songId: FULL, reason: 'limit', message: 'Something else' })

    expect(text()).toContain('Your Claude plan limit has been reached. Wait for it to reset, then try again.')
    expect(text()).not.toContain('Something else')
  })

  it('shows the plain wording for not signed in, the same as the Read screen', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    await pressMake()
    await send({ type: 'end', songId: FULL, reason: 'not-signed-in', message: 'Something else' })

    expect(text()).toContain(
      'Claude Code is not signed in. Open Claude Code once and sign in with your Claude account, then try again.'
    )
  })

  it('says why a refused start did not run', async () => {
    startReply = { ok: false, error: SIMPLIFY_TOO_LONG }
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    await pressMake()

    expect(text()).toContain(SIMPLIFY_TOO_LONG)
    expect(button('Stop making')).toBeUndefined()
  })

  it('allows only one run: the other rows cannot start while a run is going', async () => {
    list = [FULL_ONLY, { id: SCANNED, title: 'Page one', noteCount: 9, level: 'full', groupId: SCANNED, kind: 'sheet' }]
    await show()
    await act(async () => {})

    await pressMake()
    const other = [...host.querySelectorAll('button')].filter((b) => b.textContent === MAKE)
    expect(other).toHaveLength(1)
    expect(other[0].getAttribute('aria-disabled')).toBe('true')
    await act(async () => {
      other[0].click()
    })

    expect(simplifyStarts).toEqual([FULL])
  })

  it('shows a run that was going when the Library opened', async () => {
    statusReply = { running: true, songId: FULL, level: 'melody', position: 1, total: 2 }
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    expect(text()).toContain(RUNNING_MELODY)
    expect(button('Stop making')).toBeDefined()
  })

  it('shows how the last run ended when the Library opens again', async () => {
    statusReply = { running: false, last: { songId: FULL, reason: 'limit', message: 'Something else' } }
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    expect(text()).toContain('Your Claude plan limit has been reached. Wait for it to reset, then try again.')
  })
})

describe('Make simpler versions: focus, removal and unmount', () => {
  const FULL_ONLY: SongSummary = { id: FULL, title: 'Canon', noteCount: 40, level: 'full', groupId: FULL, kind: 'midi' }
  const PAGE: SongSummary = { id: SCANNED, title: 'Page one', noteCount: 9, level: 'full', groupId: SCANNED, kind: 'sheet' }
  const MAKE = 'Make simpler versions'

  const send = async (event: SimplifyProgress): Promise<void> => {
    await act(async () => {
      progressListener?.(event)
    })
  }
  const pressMake = async (): Promise<void> => {
    await act(async () => {
      button(MAKE)?.click()
    })
    await act(async () => {})
  }
  const statusOf = (row: HTMLElement): HTMLElement => row.querySelector<HTMLElement>('p[aria-live="polite"]') as HTMLElement

  it('moves focus to the status line of the row when the run ends', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    await pressMake()
    await send({ type: 'end', songId: FULL, reason: 'done', message: 'The simpler versions are ready.' })
    await act(async () => {})

    const status = statusOf(rows()[1])
    expect(status.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(status)
  })

  it('moves focus to the page heading when the row is gone after the run', async () => {
    list = [FULL_ONLY]
    await show()
    await act(async () => {})

    await pressMake()
    list = []
    await send({ type: 'end', songId: FULL, reason: 'done', message: 'The simpler versions are ready.' })
    await act(async () => {})

    expect(document.activeElement).toBe(host.querySelector('h1'))
  })

  it('gives the other rows a reason for their disabled button, through aria-describedby', async () => {
    list = [FULL_ONLY, PAGE]
    await show()
    await act(async () => {})

    await pressMake()
    const other = [...host.querySelectorAll('button')].filter((b) => b.textContent === MAKE)
    expect(other).toHaveLength(1)
    const ids = (other[0].getAttribute('aria-describedby') ?? '').split(' ')
    const reason = ids.map((id) => host.ownerDocument.getElementById(id)?.textContent ?? '').join(' ')
    expect(reason).toContain('Another song is being made.')
  })

  it('removing the song being made stops the run first, then removes the song', async () => {
    list = [FULL_ONLY, PAGE]
    await show()
    await act(async () => {})

    await pressMake()
    await act(async () => button('Remove Canon')?.click())
    await act(async () => button('Yes, remove Canon')?.click())
    await act(async () => {})

    expect(simplifyStops).toBe(1)
    expect(removeCalls).toEqual([FULL])
  })

  it('removing another song does not stop the run', async () => {
    list = [FULL_ONLY, PAGE]
    await show()
    await act(async () => {})

    await pressMake()
    await act(async () => button('Remove Page one')?.click())
    await act(async () => button('Yes, remove Page one')?.click())
    await act(async () => {})

    expect(simplifyStops).toBe(0)
    expect(removeCalls).toEqual([SCANNED])
  })

  it('removes the progress listener when the Library unmounts', async () => {
    list = [FULL_ONLY]
    const own = createRoot(document.createElement('div'))
    await act(async () => {
      own.render(<Library />)
    })
    await act(async () => {})
    expect(progressListener).toBeDefined()

    await act(async () => own.unmount())
    expect(progressListener).toBeUndefined()
  })
})

describe('Not finished yet', () => {
  const SCAN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const SCAN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const MARCH = new Date(2026, 2, 5, 12).getTime()
  const named: UnfinishedScan = { id: SCAN_A, title: 'Moon Song', createdAt: MARCH, pageCount: 3, step: 'check' }
  const unnamed: UnfinishedScan = { id: SCAN_B, createdAt: MARCH, pageCount: 1, step: 'lines' }

  const section = (): HTMLElement | null =>
    [...host.querySelectorAll<HTMLElement>('section')].find((el) => el.textContent?.includes('Not finished yet')) ?? null

  it('shows no section when there are no unfinished scans, or the list cannot be read', async () => {
    await show()
    await act(async () => {})
    expect(text()).not.toContain('Not finished yet')

    unfinishedFails = true
    await act(async () => root.render(<Library />))
    await act(async () => {})
    expect(text()).not.toContain('Not finished yet')
  })

  it('lists each scan with its title or its date, its page count and how far it got', async () => {
    unfinished = [named, unnamed]
    await show()
    await act(async () => {})

    const heading = host.querySelector('h2')
    expect(heading?.textContent).toBe('Not finished yet')
    const items = [...(section()?.querySelectorAll('li') ?? [])]
    expect(items).toHaveLength(2)
    expect(items[0].textContent).toContain('Moon Song')
    expect(items[0].textContent).toContain('3 pages')
    expect(items[0].textContent).toContain('Next: finish checking the notes')
    expect(items[1].textContent).toContain('Scan from 5 March 2026, 12:00')
    expect(items[1].textContent).toContain('1 page')
    expect(items[1].textContent).not.toContain('1 pages')
    expect(items[1].textContent).toContain('Next: read the music')
  })

  it('Carry on goes to the screen of the step reached', async () => {
    const at = (id: string, step: UnfinishedScan['step']): UnfinishedScan => ({ id, createdAt: MARCH, pageCount: 2, step, title: step })
    unfinished = [
      at('11111111-0000-4000-8000-000000000001', 'pages'),
      at('11111111-0000-4000-8000-000000000002', 'lines'),
      at('11111111-0000-4000-8000-000000000003', 'read'),
      at('11111111-0000-4000-8000-000000000004', 'check')
    ]
    await show()
    await act(async () => {})

    expect(link('Carry on with pages, 5 March 2026, 12:00, 2 pages, Next: find the lines')?.getAttribute('href')).toBe('#/scan/11111111-0000-4000-8000-000000000001/clean')
    expect(link('Carry on with lines, 5 March 2026, 12:00, 2 pages, Next: read the music')?.getAttribute('href')).toBe('#/scan/11111111-0000-4000-8000-000000000002/lines')
    expect(link('Carry on with read, 5 March 2026, 12:00, 2 pages, Next: check the notes')?.getAttribute('href')).toBe('#/scan/11111111-0000-4000-8000-000000000003/read')
    expect(link('Carry on with check, 5 March 2026, 12:00, 2 pages, Next: finish checking the notes')?.getAttribute('href')).toBe('#/scan/11111111-0000-4000-8000-000000000004/review')
    expect(link('Carry on with pages, 5 March 2026, 12:00, 2 pages, Next: find the lines')?.textContent).toBe('Carry on')
    // "Carry on" is an outline button, not a filled one, so the Play buttons of songs stay the only filled ones.
    expect(link('Carry on with pages, 5 March 2026, 12:00, 2 pages, Next: find the lines')?.className).toContain('button-secondary')
  })

  it('says apart two scans of the same day by their time, and says how far a half-read scan got', async () => {
    const later = new Date(2026, 2, 5, 15, 30).getTime()
    unfinished = [
      { id: SCAN_B, createdAt: later, pageCount: 2, step: 'read', linesRead: 3, linesTotal: 20 },
      { id: SCAN_A, createdAt: MARCH, pageCount: 2, step: 'read' }
    ]
    await show()
    await act(async () => {})
    const items = [...(section()?.querySelectorAll('li') ?? [])]
    expect(items[0].textContent).toContain('Scan from 5 March 2026, 15:30')
    expect(items[1].textContent).toContain('Scan from 5 March 2026, 12:00')
    expect(items[0].textContent).toContain('Reading: 3 of 20 lines read')
    expect(items[0].textContent).not.toContain('Next: check the notes')
    expect(items[1].textContent).toContain('Next: check the notes')
    expect(link('Carry on with Scan from 5 March 2026, 15:30, 2 pages, Reading: 3 of 20 lines read')).toBeDefined()
  })

  it('shows the date and time of a named scan too, so two with the same name can be told apart', async () => {
    unfinished = [named]
    await show()
    await act(async () => {})
    expect(section()?.textContent).toContain('5 March 2026, 12:00')
  })

  it('asks Yes or Keep before removing, and Keep removes nothing and puts the focus back on Remove', async () => {
    unfinished = [named]
    await show()
    await act(async () => {})

    await act(async () => button('Remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    expect(text()).toContain('Remove this scan? Its pages and everything read from it are deleted.')
    expect(scanRemoveCalls).toEqual([])
    await act(async () => button('Keep scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    expect(scanRemoveCalls).toEqual([])
    expect(document.activeElement).toBe(button('Remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes'))
  })

  it('Yes removes the scan by its id, refreshes the list, and says so with the focus on the status', async () => {
    unfinished = [named, unnamed]
    await show()
    await act(async () => {})

    await act(async () => button('Remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    await act(async () => button('Yes, remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    await act(async () => {})

    expect(scanRemoveCalls).toEqual([SCAN_A])
    expect(rows().map((row) => row.textContent).join('|')).not.toContain('Moon Song')
    expect(text()).toContain('Scan from 5 March 2026, 12:00')
    const status = host.querySelector('p[role="status"]')
    expect(status?.textContent).toContain('Removed “Moon Song”.')
    expect(document.activeElement).toBe(status)
  })

  it('removing the last scan takes the whole section away', async () => {
    unfinished = [named]
    await show()
    await act(async () => {})

    await act(async () => button('Remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    await act(async () => button('Yes, remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    await act(async () => {})
    expect(text()).not.toContain('Not finished yet')
  })

  it('says so and keeps the scan when it could not be removed', async () => {
    scanRemoveReply = { ok: false, error: 'The scan could not be removed.' }
    unfinished = [named]
    await show()
    await act(async () => {})

    await act(async () => button('Remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    await act(async () => button('Yes, remove scan Moon Song, 5 March 2026, 12:00, 3 pages, Next: finish checking the notes')?.click())
    await act(async () => {})
    expect(text()).toContain('The scan could not be removed.')
    expect(text()).toContain('Moon Song')
  })
})
