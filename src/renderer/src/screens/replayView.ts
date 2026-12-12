// The small pure helpers of the Replay screen: times in words, slider keys, the pitch range of the lanes, the run line.

import type { SongEvent } from '../../../shared/audio'
import type { LaneNote } from '../../../shared/replay'
import { songEventsPlan } from '../falling/songEvents'

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** Seconds as m:ss, e.g. 65.9 gives "1:05". */
export function clockText(seconds: number): string {
  const whole = Math.floor(Math.max(0, seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** What a screen reader says for the time slider: "1:05 of 2:10". */
export function sliderText(nowS: number, totalS: number): string {
  return `${clockText(clamp(nowS, 0, totalS))} of ${clockText(totalS)}`
}

/** The new time after a key on the slider (arrows 1 s, page keys 5 s, Home and End the ends), or undefined for any other key. */
export function keyStepFor(key: string, nowS: number, totalS: number): number | undefined {
  const step: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }
  if (key === 'Home') return 0
  if (key === 'End') return totalS
  const by = step[key]
  return by === undefined ? undefined : clamp(nowS + by, 0, totalS)
}

/** What the status line says after a jump to a time: "Moved to 0:02 of 0:19". */
export function movedText(nowS: number, totalS: number): string {
  return `Moved to ${sliderText(nowS, totalS)}`
}

/** The time to go to for a mark: one second before it, so Bar sees the note coming. */
export function jumpTimeFor(markS: number, totalS: number): number {
  return clamp(markS - 1, 0, totalS)
}

const LOWEST_KEY = 21
const HIGHEST_KEY = 108

/** The keys a lane shows: whole octaves, from the C at or under the lowest note to the B at or over the highest. Around middle C for no notes. */
export function pitchSpan(notes: readonly { pitch: number }[]): { low: number; high: number } {
  if (notes.length === 0) return { low: 48, high: 71 }
  let low = HIGHEST_KEY
  let high = LOWEST_KEY
  for (const n of notes) {
    low = Math.min(low, n.pitch)
    high = Math.max(high, n.pitch)
  }
  return { low: Math.max(LOWEST_KEY, Math.floor(low / 12) * 12), high: Math.min(HIGHEST_KEY, Math.floor(high / 12) * 12 + 11) }
}

const isWhite = (pitch: number): boolean => ![1, 3, 6, 8, 10].includes(pitch % 12)

/** How many white keys are from `low` to `high`. A lane has one column for each, and a black key sits narrower on the line between two. */
export function whiteKeyCount(low: number, high: number): number {
  let count = 0
  for (let p = low; p <= high; p++) if (isWhite(p)) count++
  return count
}

/**
 * The keys to draw in a lane `widthPx` wide: the span with one octave more each side (kept on the 88 keys) when every white
 * key still gets 16 px, else the span as it is. `minWidthPx` is set only when even that cannot give 16 px: the lane then scrolls.
 */
export function fitSpan(span: { low: number; high: number }, widthPx: number): { low: number; high: number; minWidthPx: number | undefined } {
  const padded = { low: Math.max(LOWEST_KEY, span.low - 12), high: Math.min(HIGHEST_KEY, span.high + 12) }
  if (whiteKeyCount(padded.low, padded.high) * MIN_COLUMN_PX <= widthPx) return { ...padded, minWidthPx: undefined }
  const need = whiteKeyCount(span.low, span.high) * MIN_COLUMN_PX
  return { ...span, minWidthPx: need > widthPx ? need : undefined }
}

/** The index range [from, to) of the notes (sorted by start) that start from `fromS` up to `toS`, found by halving. */
export function windowOf(notes: readonly { startS: number }[], fromS: number, toS: number): [number, number] {
  const firstAfter = (limit: number, inclusive: boolean): number => {
    let lo = 0
    let hi = notes.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const start = notes[mid]!.startS
      if (inclusive ? start <= limit : start < limit) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return [firstAfter(fromS, false), firstAfter(toS, true)]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const HANDS: Record<string, string> = { both: 'Both hands', right: 'Right hand', left: 'Left hand' }

/** The line under the title: date, mode, hands, speed and score, e.g. "4 Dec 2026 · Play along · Both hands · Speed 50% · 90% right". */
export function runLine(run: { at: number; mode: string; hands: string; tempoPercent: number; score: unknown }): string {
  const day = new Date(run.at)
  const learn = run.mode === 'learn'
  const parts = [
    `${day.getDate()} ${MONTHS[day.getMonth()]} ${day.getFullYear()}`,
    learn ? 'Learn' : 'Play along',
    HANDS[run.hands] ?? run.hands,
    `Speed ${run.tempoPercent}%`
  ]
  const percent = (run.score as { pitchPercent?: unknown } | null)?.pitchPercent
  if (typeof percent === 'number' && Number.isFinite(percent)) parts.push(`${percent}% ${learn ? 'right first time' : 'notes right'}`)
  return parts.join(' · ')
}

/** The shortest a note is drawn, in pixels: tall enough for its label. */
export const MIN_NOTE_PX = 16

/**
 * Where a note is in a lane, top and bottom in pixels: its start is `pxPerS` above the hit line for each second still to
 * come. Cut at the top of the lane and at the hit line; undefined when none of it is in view.
 */
export function noteBox(startS: number, endS: number, nowS: number, hitY: number, pxPerS: number): { top: number; bottom: number } | undefined {
  const bottom = Math.min(hitY, hitY - (startS - nowS) * pxPerS)
  const top = Math.max(0, hitY - (endS - nowS) * pxPerS)
  if (bottom <= 0 || top >= hitY || endS <= nowS) return undefined
  return bottom - top < MIN_NOTE_PX ? { top: Math.max(0, bottom - MIN_NOTE_PX), bottom } : { top, bottom }
}

/** The narrowest a white key column of a lane may be, in pixels: wide enough for a hand letter. A wider span makes the lane scroll. */
export const MIN_COLUMN_PX = 16

/** Where a note is across the lane: exactly its key (white keys one column, black keys narrower), less a pixel at each side. */
export function noteColumn(key: { x: number; width: number }, whitePx: number): { x: number; width: number } {
  return { x: key.x * whitePx + 1, width: Math.max(2, key.width * whitePx - 2) }
}

/** The width of the thin stripe that tells the hand when only the finger digit fits in a note (the same 2 px as the falling notes, see falling/label.ts). */
export const DIGIT_STRIPE_PX = 2

/**
 * The hand letter and finger of a note ("R2", "L"): inside the note when it is tall enough (16 px) and wide enough. When
 * only the finger digit fits (a black key is narrow), the digit stays inside with a stripe on the hand's own edge
 * (right edge for the right hand), as on the falling notes: the finger is never dropped. A note with no finger shows the
 * letter alone. Else the label sits beside the note, so the hand is never told by colour alone. `widthOf` measures a text.
 */
export function noteLabel(
  widthOf: (text: string) => number,
  noteWidth: number,
  noteHeight: number,
  hand: 'left' | 'right',
  finger: number | undefined
): { where: 'inside' | 'beside'; text: string; stripe?: 'left' | 'right' } {
  const letter = hand === 'right' ? 'R' : 'L'
  const full = `${letter}${finger ?? ''}`
  if (noteHeight >= MIN_NOTE_PX) {
    if (widthOf(full) <= noteWidth) return { where: 'inside', text: full }
    if (finger !== undefined && widthOf(String(finger)) <= noteWidth - DIGIT_STRIPE_PX) return { where: 'inside', text: String(finger), stripe: hand }
  }
  return { where: 'beside', text: full }
}

/** The marks Bar sees: a Learn run waits for the right key, so it has no early or late and its replay never uses those words. */
export function marksFor<M extends { kind: string }>(mode: string, marks: readonly M[]): M[] {
  return mode === 'learn' ? marks.filter((m) => m.kind !== 'early' && m.kind !== 'late') : [...marks]
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

const CHIP_GAP = 4
export const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Where a word chip goes beside a note: to its right, else to its left, else above it. Never over a box in `avoid` (nor within 4 px of one), never
 * outside the lane and never higher than 4 px from its top. Undefined (no chip) when none of the three is free.
 */
export function placeChip(size: { w: number; h: number }, anchor: Box, bounds: { width: number; top: number; bottom: number }, avoid: readonly Box[]): { x: number; y: number } | undefined {
  const sideY = Math.max(bounds.top, Math.min(anchor.y, bounds.bottom - size.h))
  const tries = [
    { x: anchor.x + anchor.w + CHIP_GAP, y: sideY },
    { x: anchor.x - CHIP_GAP - size.w, y: sideY },
    { x: anchor.x, y: anchor.y - size.h - CHIP_GAP }
  ]
  for (const at of tries) {
    if (at.x < 0 || at.x + size.w > bounds.width || at.y < bounds.top || at.y + size.h > bounds.bottom) continue
    const box = { x: at.x, y: at.y, w: size.w, h: size.h }
    // A note must be at least CHIP_GAP away, so a word never touches a note.
    if (!avoid.some((other) => overlaps(box, { x: other.x - CHIP_GAP, y: other.y - CHIP_GAP, w: other.w + CHIP_GAP * 2, h: other.h + CHIP_GAP * 2 }))) return at
  }
  return undefined
}

/** Puts every other lane at the scrolled lane's sideways place. A lane already there is not written, so the scroll events this causes end at once. */
export function syncScroll(source: HTMLElement, lanes: Iterable<HTMLElement>): void {
  for (const lane of lanes) {
    if (lane !== source && lane.scrollLeft !== source.scrollLeft) lane.scrollLeft = source.scrollLeft
  }
}

/**
 * The engine events for one lane of a replay. Lane times are already real seconds at the run's tempo, so the song plays at
 * speed 1. A key pressed before the song started has a negative time, which the engine cannot play: everything moves
 * later by `leadS` so the gaps between notes stay the same.
 */
export function laneEvents(notes: readonly LaneNote[]): { events: SongEvent[]; leadS: number; cut: boolean } {
  let first = 0
  for (const n of notes) first = Math.min(first, n.startS)
  const leadS = first < 0 ? -first : 0
  const timed = notes.map((n) => ({ id: n.id, pitch: n.pitch, hand: n.hand, startS: n.startS + leadS, endS: n.endS + leadS }))
  const plan = songEventsPlan({ notes: timed, maxDurationS: 0 }, undefined, 1)
  return { events: plan.events, leadS, cut: plan.cut }
}
