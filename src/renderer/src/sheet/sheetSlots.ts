// The OSMD drawings behind the sheet: a slot is one OSMD with the host it draws into. One is on screen; the others are
// hidden hosts that hold windows drawn ahead. No React here.
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import type { Hand } from '../../../shared/song/types'
import { firstStepOfBar, type BarWindow } from './barWindow'
import { fadeStaff, systemHeightPx, type SheetMeasureList, type SheetPages } from './sheetFade'

export type Slot = {
  host: HTMLDivElement
  osmd: OpenSheetMusicDisplay
  /** The bars drawn (undefined: all of them, or nothing drawn yet). Set only once a render has succeeded. */
  drawn?: BarWindow
  /** The cursor step the drawing starts on. Set together with `drawn`. */
  base: number
  fade?: (hand: Hand | undefined) => void
  px?: number
}

/** What every slot of one song shares. */
export type SlotEnv = {
  Osmd: typeof OpenSheetMusicDisplay
  xml: string
  onsets: readonly number[]
  barStarts: readonly number[]
  ink: string
  accent: string
}

// OSMD draws one unit as this many pixels at zoom 1.
const OSMD_UNIT_PX = 10

// The host that is not on screen. visibility:hidden already takes it out of the reading order; aria-hidden and inert say so
// outright (its old SVG stays in the page, so it can be reused when the song loops back, and removing it would cost time in the tick).
export const markHidden = (el: HTMLElement): void => {
  el.setAttribute('data-spare', '')
  el.setAttribute('aria-hidden', 'true')
  el.setAttribute('inert', '')
}
export const markVisible = (el: HTMLElement): void => {
  el.removeAttribute('data-spare')
  el.removeAttribute('aria-hidden')
  el.removeAttribute('inert')
}

/** A new OSMD in `where` with the song loaded (not drawn yet). */
export async function makeSlot(env: SlotEnv, where: HTMLDivElement, onMade: (slot: Slot) => void): Promise<Slot> {
  const instance = new env.Osmd(where, {
    backend: 'svg',
    autoResize: false,
    drawTitle: false,
    drawSubtitle: false,
    drawComposer: false,
    drawPartNames: false,
    autoBeam: true,
    followCursor: false,
    defaultColorMusic: env.ink,
    cursorsOptions: [{ type: 0, color: env.accent, alpha: 0.2, follow: false }]
  })
  const slot: Slot = { host: where, osmd: instance, base: 0 }
  onMade(slot)
  // OSMD leaves about 50 px empty above the first line; the screen has room for two lines without it.
  instance.EngravingRules.PageTopMargin = 0
  instance.EngravingRules.PageTopMarginNarrow = 0
  // After a render OSMD puts the cursor back where it was, which is outside a window. The view places it itself.
  instance.EngravingRules.RestoreCursorAfterRerender = false
  await instance.load(env.xml)
  return slot
}

/**
 * Draws `range` (undefined: every bar) into the slot. This is the slow part (render), so it never runs in the tick when the
 * window was drawn ahead. `drawn` and `base` change only after render() has returned: if it throws, the slot is not
 * taken for a finished drawing.
 */
export function drawSlot(env: SlotEnv, slot: Slot, range: BarWindow | undefined): void {
  const instance = slot.osmd
  let base = slot.base
  if (range) {
    // OSMD numbers the bars from 1.
    instance.setOptions({ drawFromMeasureNumber: range.from + 1, drawUpToMeasureNumber: range.to + 1 })
    base = firstStepOfBar(env.onsets, env.barStarts[range.from] ?? 0)
  }
  instance.render()
  slot.drawn = range
  slot.base = base
  const sheet = instance.GraphicSheet as unknown as (SheetPages & { MeasureList: SheetMeasureList }) | undefined
  slot.fade = undefined
  slot.px = undefined
  if (sheet) {
    slot.fade = (hand: Hand | undefined): void => fadeStaff(slot.host, sheet.MeasureList, hand)
    slot.px = systemHeightPx(sheet, OSMD_UNIT_PX * (instance.zoom || 1))
  }
}

/** The slot on screen takes over the fade and the height report. */
export function presentSlot(
  slot: Slot,
  fadedHand: Hand | undefined,
  setFade: (fade: Slot['fade']) => void,
  onSystemHeight: ((px: number) => void) | undefined
): void {
  setFade(slot.fade)
  if (slot.px !== undefined) onSystemHeight?.(slot.px)
  slot.fade?.(fadedHand)
}

/** Swaps the drawing that was made ahead onto the screen: `next` shows, `old` hides. */
export function swapHosts(next: Slot, old: Slot): void {
  markVisible(next.host)
  markHidden(old.host)
}

/** Removes the cursor picture and the drawing of a slot (clear() leaves the cursor on the page, so it goes first). */
export function disposeSlot(slot: Slot): void {
  try {
    slot.osmd.cursor?.Dispose()
  } catch {
    // Nothing to remove.
  }
  try {
    slot.osmd.clear()
  } catch {
    // Nothing to clear.
  }
}
