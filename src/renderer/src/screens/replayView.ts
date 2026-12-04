// The small pure helpers of the Replay screen: times in words, slider keys, the pitch range of the lanes, the run line.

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

/** The time to go to for a mark: one second before it, so Bar sees the note coming. */
export function jumpTimeFor(markS: number, totalS: number): number {
  return clamp(markS - 1, 0, totalS)
}

/** The lowest and highest key the lanes show: every note, one key to spare, and at least an octave wide. Around middle C for no notes. */
export function pitchSpan(notes: readonly { pitch: number }[]): { low: number; high: number } {
  if (notes.length === 0) return { low: 53, high: 72 }
  let low = 127
  let high = 0
  for (const n of notes) {
    low = Math.min(low, n.pitch)
    high = Math.max(high, n.pitch)
  }
  low = Math.max(0, low - 1)
  high = Math.min(127, high + 1)
  while (high - low < 12) {
    if (low > 0) low--
    if (high - low < 12 && high < 127) high++
  }
  return { low, high }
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
  if (typeof percent === 'number' && Number.isFinite(percent)) parts.push(`${percent}% right${learn ? ' first time' : ''}`)
  return parts.join(' · ')
}

const MIN_NOTE_PX = 16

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

/** The narrowest a key column of a lane may be, in pixels: wide enough for a hand letter. A wider span makes the lane scroll. */
export const MIN_COLUMN_PX = 16

/** The least width of a lane with `columns` keys. */
export function laneMinWidth(columns: number): number {
  return columns * MIN_COLUMN_PX
}

/** Where a note is across the lane: exactly its key's column, less a pixel at each side. */
export function noteColumn(pitch: number, lowPitch: number, columnPx: number): { x: number; width: number } {
  return { x: (pitch - lowPitch) * columnPx + 1, width: Math.max(2, columnPx - 2) }
}

/** Puts every other lane at the scrolled lane's sideways place. A lane already there is not written, so the scroll events this causes end at once. */
export function syncScroll(source: HTMLElement, lanes: Iterable<HTMLElement>): void {
  for (const lane of lanes) {
    if (lane !== source && lane.scrollLeft !== source.scrollLeft) lane.scrollLeft = source.scrollLeft
  }
}
