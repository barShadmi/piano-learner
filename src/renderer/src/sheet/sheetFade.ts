// Two small helpers for the sheet that work on what OSMD has drawn: which staff is faded, and how tall one system is.
// They take plain shapes, so they can be tested without OSMD.
import type { Hand } from '../../../shared/song/types'

/** The part of an OSMD graphical note that is used here. Each call may be missing in a fake or an unusual note. */
export type SheetNote = {
  getSVGGElement?: () => Element | undefined | null
  getBeamSVGs?: () => Element[]
  getLedgerLineSVGs?: () => Element[]
  getSlurSVGs?: () => Element[]
  getTieSVGs?: () => Element[]
}
export type SheetMeasure = { staffEntries: Array<{ graphicalVoiceEntries: Array<{ notes: SheetNote[] }> }> }
/** OSMD's GraphicSheet.MeasureList: one row per measure, one column per staff (staff 0 is the top staff, the right hand). */
export type SheetMeasureList = ReadonlyArray<ReadonlyArray<SheetMeasure | undefined>>

const STAFF_OF: Record<Hand, number> = { right: 0, left: 1 }

/**
 * Marks everything drawn for the faded hand's staff with data-faded (the CSS lowers its opacity), and clears old marks.
 * An element inside one that is already marked is skipped, so the fade is not applied twice.
 */
export function fadeStaff(host: Element, measures: SheetMeasureList, fadedHand: Hand | undefined): void {
  for (const el of host.querySelectorAll('[data-faded]')) el.removeAttribute('data-faded')
  if (fadedHand === undefined) return
  const staff = STAFF_OF[fadedHand]
  const mark = (el: Element | undefined | null): void => {
    if (!el || el.closest('[data-faded]')) return
    el.setAttribute('data-faded', '')
  }
  for (const row of measures) {
    const m = row[staff]
    if (!m) continue
    for (const entry of m.staffEntries) {
      for (const voice of entry.graphicalVoiceEntries) {
        for (const n of voice.notes) {
          mark(n.getSVGGElement?.())
          for (const el of n.getBeamSVGs?.() ?? []) mark(el)
          for (const el of n.getLedgerLineSVGs?.() ?? []) mark(el)
          for (const el of n.getSlurSVGs?.() ?? []) mark(el)
          for (const el of n.getTieSVGs?.() ?? []) mark(el)
        }
      }
    }
  }
}

export type SheetPages = { MusicPages: ReadonlyArray<{ MusicSystems: ReadonlyArray<{ PositionAndShape: { Size: { height: number } } }> }> }

/** The height in pixels of the tallest system on the first page (a system is one grand staff with its notes), or undefined. */
export function systemHeightPx(sheet: SheetPages, unitPx: number): number | undefined {
  const systems = sheet.MusicPages[0]?.MusicSystems ?? []
  if (systems.length === 0) return undefined
  return Math.max(...systems.map((s) => s.PositionAndShape.Size.height)) * unitPx
}
