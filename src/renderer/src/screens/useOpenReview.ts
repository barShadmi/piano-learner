// Opens the review: the draft that was saved, or (for a scan of sheet music) one built from what Claude read.
import { useEffect, type MutableRefObject } from 'react'
import { buildDraft, type Draft, type PlacedReading } from '../../../shared/review'
import { DEFAULT_SCAN_TITLE } from '../../../shared/scans'
import { NOT_OPENED, shownTitle, type Saved } from './reviewHelpers'

interface Options {
  scanId: string
  alive: MutableRefObject<boolean>
  urls: MutableRefObject<Set<string>>
  markSaved: (saved: Saved) => void
  /** Says whether the scan was read from a video (it has no pages to read again and no sheet picture). */
  onKind: (fromVideo: boolean) => void
  onOpen: (draft: Draft) => void
  /** Nothing to show: the reason, or no words when it is just "nothing was read yet". */
  onEmpty: (message: string) => void
}

export function useOpenReview({ scanId, alive: aliveRef, urls: urlsRef, markSaved, onKind, onOpen, onEmpty }: Options): void {
  useEffect(() => {
    aliveRef.current = true
    void (async () => {
      try {
        const saved = await window.pianoLearner.scans.review(scanId)
        if (!aliveRef.current) return
        const fromVideo = saved.ok && saved.video === true
        onKind(fromVideo)
        if (saved.ok && saved.draft && saved.draft.lines.length > 0) {
          markSaved({ present: saved.draft, title: shownTitle(saved.draft.song.title), composer: saved.draft.song.composer ?? '' })
          onOpen(saved.draft)
          return
        }
        if (fromVideo) {
          onEmpty(NOT_OPENED)
          return
        }
        const result = await window.pianoLearner.scanner.result(scanId)
        if (!aliveRef.current) return
        const readings: PlacedReading[] = []
        if (result.ok && result.result) {
          for (const entry of result.result.lines) {
            if (entry.status === 'ok' && entry.reading) {
              readings.push({ page: entry.page, line: entry.line, reading: entry.reading })
            }
          }
        }
        readings.sort((a, b) => a.page - b.page || a.line - b.line)
        const draft =
          readings.length > 0
            ? buildDraft(readings, { id: crypto.randomUUID(), title: DEFAULT_SCAN_TITLE, fileName: DEFAULT_SCAN_TITLE })
            : undefined
        if (draft && draft.lines.length > 0) onOpen(draft)
        else onEmpty('')
      } catch (error) {
        console.error('The review could not be opened:', error)
        if (aliveRef.current) onEmpty(NOT_OPENED)
      }
    })()
    const ownUrls = urlsRef.current
    return () => {
      aliveRef.current = false
      for (const url of ownUrls) URL.revokeObjectURL(url)
      ownUrls.clear()
    }
    // The callbacks only set state or a ref, and the effect must run once for each scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId])
}
