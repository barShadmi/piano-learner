// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import type { SongSummary } from '../../shared/songs'
import * as grouping from './library/groupSongs'
import Shell from './Shell'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('./library/groupSongs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./library/groupSongs')>()
  return { ...actual, groupSongs: vi.fn(actual.groupSongs), libraryCounts: vi.fn(actual.libraryCounts) }
})

const SONGS: SongSummary[] = [{ id: 'a', title: 'a', noteCount: 3, level: 'full', groupId: 'a', kind: 'midi' }]

describe('Shell', () => {
  it('groups and counts the songs once, not again when it redraws with the same list', async () => {
    window.localStorage.clear()
    ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {}
    const host = document.createElement('div')
    const root = createRoot(host)
    const draw = (text: string) =>
      root.render(
        <Shell active="all" songs={SONGS}>
          <main>
            <h1>{text}</h1>
          </main>
        </Shell>
      )
    await act(async () => draw('one'))
    const grouped = vi.mocked(grouping.groupSongs).mock.calls.length
    const counted = vi.mocked(grouping.libraryCounts).mock.calls.length
    expect(grouped).toBeGreaterThan(0)
    await act(async () => draw('two'))
    expect(vi.mocked(grouping.groupSongs).mock.calls.length).toBe(grouped)
    expect(vi.mocked(grouping.libraryCounts).mock.calls.length).toBe(counted)
    act(() => root.unmount())
  })
})
