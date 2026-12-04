import { useEffect, type RefObject } from 'react'
import { STICKY_EDITOR_QUERY } from './reviewHelpers'

// The editor sticks to the top, so the page keeps room that high above what it scrolls to: a note chosen with the
// arrow keys, or the one that sounds, is then never hidden under the editor. The CSS reads the number.
export function useStickyEditor(ready: boolean, slotRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    if (!ready) return
    const slot = slotRef.current
    if (!slot) return
    const root = document.documentElement
    const update = (): void => {
      const stuck = typeof window.matchMedia === 'function' && window.matchMedia(STICKY_EDITOR_QUERY).matches
      root.style.setProperty('--review-editor-height', `${stuck ? Math.ceil(slot.getBoundingClientRect().height) : 0}px`)
    }
    root.dataset.reviewEditor = ''
    update()
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : undefined
    watcher?.observe(slot)
    window.addEventListener('resize', update)
    return () => {
      watcher?.disconnect()
      window.removeEventListener('resize', update)
      root.style.removeProperty('--review-editor-height')
      delete root.dataset.reviewEditor
    }
  }, [ready, slotRef])
}
