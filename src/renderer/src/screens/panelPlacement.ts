// Where a menu panel (Hands, Loop, Fingers) sits: under its own button, never wider than 360 px or the window,
// and never lower than the top of the keyboard, so the keys and the zone chips stay visible. All numbers are in px.
export const PANEL_MAX_WIDTH = 360
const GAP = 4 // space-1: between the anchor and the panel, and between the panel and the keyboard
const EDGE = 24 // space-5: the panel keeps this far from the window edge
const MIN_HEIGHT = 160 // below this much room the panel slides up over the lanes (never over its own button)

export type PanelPlacementInput = {
  viewportW: number
  viewportH: number
  buttonLeft: number
  buttonRight: number
  buttonBottom: number
  anchorBottom: number // the element the panel opens under: the legend, or the button itself
  keyboardTop?: number // undefined when no keyboard is on the screen
  stageRight?: number // when set, the panel docks to this x (the right edge of the stage) instead of sitting under its button
}

export type PanelPlacement = { top: number; maxHeight: number; maxWidth: number; left?: number; right?: number }

export function panelPlacement(i: PanelPlacementInput): PanelPlacement {
  const limit = (i.keyboardTop ?? i.viewportH) - GAP
  const wanted = i.anchorBottom + GAP
  const lowest = i.buttonBottom + GAP
  const top = Math.max(lowest, Math.min(wanted, limit - MIN_HEIGHT))
  const maxHeight = Math.max(0, limit - top)
  const maxWidth = Math.min(PANEL_MAX_WIDTH, Math.max(0, i.viewportW - EDGE * 2))
  if (i.stageRight !== undefined) return { top, maxHeight, maxWidth, right: Math.max(0, i.viewportW - i.stageRight) }
  const fits = i.buttonLeft + maxWidth <= i.viewportW - EDGE
  return fits
    ? { top, maxHeight, maxWidth, left: Math.max(EDGE, i.buttonLeft) }
    : { top, maxHeight, maxWidth, right: Math.max(EDGE, i.viewportW - i.buttonRight) }
}
