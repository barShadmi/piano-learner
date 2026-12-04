// A number that goes up when the marks must be drawn again: the theme changed, or the picture was resized on screen.
import { useEffect, useState, type RefObject } from 'react'

export function useRedrawTick(stage: RefObject<HTMLElement | null>): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = (): void => setTick((value) => value + 1)
    const watcher = new MutationObserver(bump)
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const scheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : undefined
    scheme?.addEventListener?.('change', bump)
    const sizes = typeof ResizeObserver === 'function' && stage.current ? new ResizeObserver(bump) : undefined
    if (sizes && stage.current) sizes.observe(stage.current)
    return () => {
      watcher.disconnect()
      scheme?.removeEventListener?.('change', bump)
      sizes?.disconnect()
    }
  }, [stage])
  return tick
}
