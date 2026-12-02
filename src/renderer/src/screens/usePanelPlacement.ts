import { useEffect, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'
import { panelPlacement } from './panelPlacement'

const KEYBOARD = '[role="img"][aria-label="Piano keyboard"]'

// The inline style of an open menu panel. Measured when the panel opens and again whenever the window is resized,
// so the panel keeps its place under its button and above the keyboard. `belowId` is the element it opens under.
// `dockToStage` puts it at the right edge of the stage (the element marked data-stage) so it leaves the lanes' notes clear.
export function usePanelPlacement(open: boolean, button: RefObject<HTMLElement | null>, belowId?: string, dockToStage = false): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>({})

  const measure = (): void => {
    const b = button.current?.getBoundingClientRect()
    if (!b) return
    const below = belowId === undefined ? null : document.getElementById(belowId)
    const keyboard = document.querySelector(KEYBOARD)
    const stage = dockToStage ? document.querySelector('[data-stage]') : null
    const p = panelPlacement({
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      buttonLeft: b.left,
      buttonRight: b.right,
      buttonBottom: b.bottom,
      anchorBottom: (below ?? button.current)!.getBoundingClientRect().bottom,
      keyboardTop: keyboard?.getBoundingClientRect().top,
      stageRight: stage?.getBoundingClientRect().right
    })
    setStyle({ top: p.top, maxHeight: p.maxHeight, maxWidth: p.maxWidth, left: p.left ?? 'auto', right: p.right ?? 'auto' })
  }

  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) measure()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, belowId])

  useEffect(() => {
    if (!open) return
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, belowId])

  return style
}
