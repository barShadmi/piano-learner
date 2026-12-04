// The note-length rules for notes read from a video: which note value a drawn length means,
// when it is only a guess, and how the cut at the end of a drawn note is told from a rest.
// Pure TypeScript: no screen code and no Node APIs.
import type { Hand } from './song'

/** Note ends in videos come a little early: a note shows about this share of its true length (when the video does not say). */
const SHOWN_LENGTH = 0.9
/** The usual drawn share measured from a video is kept inside this range. */
const SHOWN_MIN = 0.5
const SHOWN_MAX = 1
/** Note lengths in beats: sixteenth up to two bars. */
const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]

/** A note drawn at least this share of the time to the next note of its hand can show the usual cut of the video. */
const LEGATO_SHARE = 0.6
/** The time to the next note counts as a named note value when it is this close (as a share of the value). */
const NAMED_TOLERANCE = 0.08
/** A note drawn this much (seconds) longer than the time to the next note is held under the next notes. */
const HELD_SLACK_S = 0.03
/** How far (seconds, or this share of the usual cut) a cut may differ from the usual cut of the video and still match it. */
const CUT_SLACK_S = 0.04
const CUT_SLACK_SHARE = 0.25
/** A rest has to be at least this long (beats) to explain a note that is shorter than the time to the next one. */
const MIN_REST = 0.25
/** Note values that are dotted: in the doubt band the plain neighbour wins. */
const DOTTED = [0.75, 1.5, 3, 6]
/** A length is "unsure" when its length is this deep inside the gap between two note values (0.5 = exactly between). */
const UNSURE_LENGTH_MIN = 0.35
const UNSURE_LENGTH_MAX = 0.65
/** Or when it is shorter than this many beats. */
const UNSURE_SHORT = 0.15

/** True when a length (in beats) is very short or sits in the middle between two note values. */
function lengthIsDoubtful(wanted: number): boolean {
  if (wanted < UNSURE_SHORT) return true
  for (let i = 0; i + 1 < DURATIONS.length; i++) {
    const lo = DURATIONS[i]
    const hi = DURATIONS[i + 1]
    if (wanted >= lo && wanted <= hi) {
      const share = (wanted - lo) / (hi - lo)
      return share > UNSURE_LENGTH_MIN && share < UNSURE_LENGTH_MAX
    }
  }
  return false
}

/** The note value for a length in beats; in the doubt band between two values a plain one beats a dotted one. */
function roundToValue(wanted: number): number {
  const nearest = DURATIONS.reduce((best, d) => (Math.abs(d - wanted) < Math.abs(best - wanted) ? d : best))
  if (!lengthIsDoubtful(wanted) || !DOTTED.includes(nearest)) return nearest
  const i = DURATIONS.indexOf(nearest)
  const neighbours = [DURATIONS[i - 1], DURATIONS[i + 1]].filter((d) => d !== undefined && !DOTTED.includes(d))
  return neighbours.reduce((best, d) => (Math.abs(d - wanted) < Math.abs(best - wanted) ? d : best), neighbours[0])
}

/** The note value (beats) a time to the next note matches, or undefined when it is not a note value. */
function namedValue(beats: number): number | undefined {
  if (!Number.isFinite(beats)) return undefined
  return DURATIONS.find((d) => Math.abs(beats - d) <= NAMED_TOLERANCE * d)
}

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

interface LengthInput {
  /** Beats the note is drawn, from its start */
  length: number
  /** Beats to the next start of the same hand; Infinity for the last one */
  gap: number
}

/**
 * The share of its time to the next note of the same hand that a note is usually drawn in this video
 * (the median over notes that have a next note, kept between SHOWN_MIN and SHOWN_MAX).
 */
function usualShown(notes: LengthInput[]): number {
  // A note drawn under SHOWN_MIN of the gap is a note followed by a rest, not the video's usual cut.
  const shares = notes.filter((n) => n.gap !== Infinity && n.gap > 0).map((n) => n.length / n.gap)
  const m = median(shares.filter((x) => x >= SHOWN_MIN))
  return m === undefined ? SHOWN_LENGTH : Math.min(SHOWN_MAX, Math.max(SHOWN_MIN, m))
}

/**
 * True when the video cuts every note a fixed time short (rather than a share of its length): the fixed cut then
 * predicts the time to the next note better than the usual share does, over the notes whose next start is a named value.
 */
function cutIsFixedTime(notes: LengthInput[], cutBeats: number, shown: number): boolean {
  const own = notes.filter((n) => n.gap !== Infinity && namedValue(n.gap) !== undefined)
  const byShare = median(own.map((n) => Math.abs(n.length / shown - n.gap) / n.gap))
  const byCut = median(own.map((n) => Math.abs(n.length + cutBeats - n.gap) / n.gap))
  return byShare !== undefined && byCut !== undefined && byCut < byShare
}

/** The old reading of a drawn length: the note shows about `shown` of its value. */
function drawnReading(length: number, shown: number): { duration: number; unsure: boolean } {
  const wanted = length / shown
  return { duration: roundToValue(wanted), unsure: lengthIsDoubtful(wanted) }
}

interface Cut {
  /** Seconds */
  value: number
  /** False when no note is drawn most of the way to the next one, so the cut is only a guess from shorter notes. */
  firm: boolean
}

/**
 * The usual cut of the video: how much shorter than the time to the next note a note is drawn.
 * Taken from notes whose next start is a plain named value and that are drawn most of the way to it.
 */
function usualCut(notes: LengthInput[], beatS: number): Cut | undefined {
  const firm: number[] = []
  const guess: number[] = []
  for (const n of notes) {
    const named = namedValue(n.gap)
    if (named === undefined || DOTTED.includes(named) || n.length > n.gap) continue
    const cutS = (n.gap - n.length) * beatS
    if (n.length >= LEGATO_SHARE * n.gap - 1e-6) firm.push(cutS)
    else guess.push(cutS)
  }
  const value = median(firm)
  if (value !== undefined) return { value, firm: true }
  const guessed = median(guess)
  return guessed === undefined ? undefined : { value: guessed, firm: false }
}

/**
 * The length of a note that has a next note in its hand. A note drawn up to the next one, with the usual cut of the video,
 * is written up to that note (a named value); a note drawn well short of it keeps its rest; a note drawn longer is held.
 * When the two readings differ and the cut does not settle it, the note is marked.
 */
function lengthBeforeNext(
  n: LengthInput,
  usual: Cut | undefined,
  beatS: number,
  shown: number
): { duration: number; unsure: boolean } {
  const old = drawnReading(n.length, shown)
  const named = namedValue(n.gap)
  const lengthS = n.length * beatS
  const gapS = n.gap * beatS
  if (named === undefined || lengthS > gapS + HELD_SLACK_S) return old
  const own = gapS - lengthS
  const cut = usual?.value
  if (usual === undefined || cut === undefined) {
    if (old.duration === named) return { duration: named, unsure: old.unsure }
    // No other note shows the cut of this video: guess, and mark it.
    return {
      duration: n.length >= LEGATO_SHARE * n.gap ? named : old.duration,
      unsure: true
    }
  }
  const slack = Math.max(CUT_SLACK_S, CUT_SLACK_SHARE * cut)
  if (Math.abs(own - cut) <= slack) {
    // A cut that is only a guess from short notes does not outweigh the drawn length: keep the rest and mark it.
    return usual.firm || old.duration === named
      ? { duration: named, unsure: false }
      : { duration: old.duration, unsure: true }
  }
  if (old.duration === named) return { duration: named, unsure: old.unsure }
  if (own > cut + slack) {
    // Drawn well short: a rest, when the old reading leaves room for one of at least a sixteenth.
    const clearRest = !old.unsure && old.duration <= n.gap - MIN_REST + 1e-9
    return { duration: old.duration, unsure: !clearRest }
  }
  return { duration: named, unsure: true }
}

/** A note placed on the grid, as far as its length goes. */
export interface LengthNote extends LengthInput {
  hand: Hand
  /** The note value read for it, beats */
  duration: number
  /** True when the length needs a check */
  lengthUnsure: boolean
}

/** Sets duration and lengthUnsure of every note: first those with a next note in their hand, then the last note of each hand. */
export function assignLengths(placed: LengthNote[], beatS: number): void {
  const shown = usualShown(placed)
  const cut = usualCut(
    placed.filter((p) => p.gap !== Infinity),
    beatS
  )
  for (const p of placed) {
    if (p.gap === Infinity) continue
    const got = lengthBeforeNext(p, cut, beatS, shown)
    p.duration = got.duration
    p.lengthUnsure = got.unsure
  }
  const fixedCut = cut !== undefined && cut.firm && cutIsFixedTime(placed, cut.value / beatS, shown)
  for (const hand of ['left', 'right'] as const) {
    const used = new Set(placed.filter((p) => p.hand === hand && p.gap !== Infinity).map((p) => p.duration))
    for (const p of placed) {
      if (p.hand !== hand || p.gap !== Infinity) continue
      // When the video cuts a fixed time off every note the note is read as drawn plus that cut.
      const wanted = fixedCut ? p.length + (cut?.value ?? 0) / beatS : p.length / shown
      const got = { duration: roundToValue(wanted), unsure: lengthIsDoubtful(wanted) }
      p.duration = got.duration
      // A dotted value that no other note of the hand uses is more likely a short plain note.
      const dottedAlone = DOTTED.includes(got.duration) && !used.has(got.duration)
      // When the plain value just above it is one the hand does use, take that and stay sure.
      const above = DURATIONS[DURATIONS.indexOf(got.duration) + 1]
      if (dottedAlone && above !== undefined && !DOTTED.includes(above) && used.has(above)) {
        p.duration = above
        p.lengthUnsure = false
        continue
      }
      p.lengthUnsure = got.unsure || dottedAlone
    }
  }
}
