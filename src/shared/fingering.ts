// Suggests finger numbers for the notes of ONE hand.
// Dynamic programming (Viterbi) over the note groups in time order: a group is one note, or a chord
// (notes that start together). Every group has a few possible finger choices; the cheapest path wins.
// The left hand is the mirror of the right hand (pitch is negated), so one set of rules serves both.

import type { Finger, Note, Song } from './song/types'

/** Costs, in made-up "effort" points. Lower is better. */
export const COST = {
  /**
   * Repeating a pitch with a different finger. Big, because a repeated key is played with one finger
   * (Twinkle D D must not be 1 then 2): the search shifts the hand earlier instead.
   */
  repeatChange: 12,
  /** A leap of more than an octave: the hand moves, any finger may follow. */
  handMove: 4,
  /** Thumb under or finger over the thumb, by the finger that is not the thumb. */
  cross: { 2: 6, 3: 3.5, 4: 5 } as Record<number, number>,
  /**
   * The thumb under finger 3 across a leap of a fourth, 5 semitones (C E G C: 1 2 3 1 2 3). Textbook broken
   * chords do this. Dearer than a plain finger-3 crossing. Thirds (3 or 4 semitones) still never cross.
   */
  leapCross: 7,
  /**
   * A leap of a fourth up to an octave can be played by moving the whole hand: a fixed price plus this share
   * of the cost of the move as the fingers stand (C2 G2 C3 E3 is 5 4 3 2, not 5 5 4 3). Two different fingers only.
   */
  leapShift: 3,
  leapShiftShare: 0.5,
  /** A move the hand cannot do (crossing on a big step, reversing without the thumb). */
  impossible: 20,
  /** The same finger on two different pitches. */
  sameFinger: 8,
  /**
   * The same finger slides to the next key on a step (2 semitones or less) when one of the two notes is a key
   * played twice in a row (Twinkle: G G A A G F F E E D D C, the hand sits still on the repeat and moves on).
   * Dearer than a plain crossing, so it wins only when the crossing would leave the hand no room (the last C
   * on the thumb), never inside a scale.
   */
  repeatSlide: 3.4,
  /** Extra for a slide on the thumb: the slide belongs on a finger that can spare it, not on the last key. */
  repeatSlideThumb: 0.1,
  /** Per finger of gap that is bigger than the interval needs (a stretch). */
  gapTooWide: 2,
  /** Per finger of gap that is smaller than the interval needs. */
  gapTooNarrow: 1,
  /**
   * A semitone step between the thumb on a white key and finger 3 on a black key, either way. This is the
   * textbook chromatic scale (1 3 1 3 1 2 3 1 3 1 3 1 2 3): cheap, so a run of semitones keeps it.
   */
  chromaticPair: 0.1,
  /**
   * Finger 2 on a white key and finger 3 on the black key a semitone away, either way: not the chromatic
   * way (the thumb takes the white key), so a little dearer than the pair above.
   */
  chromaticTwoThree: 0.3,
  /**
   * Right hand: B flat with a finger other than 4, but only inside a long stepwise run (a scale that goes
   * past a five-finger position). Inside a five-note position the natural fingers win (G A Bb C D is 1 2 3 1 2).
   */
  rightBflatNotFour: 2.5,
  /** Right hand: B flat on finger 4 in a short run, where the hand sits in a position (D E F G A Bb is 1 2 3 1 2 3). */
  shortRunBflatFour: 1,
  /** Finger 5 on a black key. (Finger 4 on a black key is fine: B flat is played with 4 in every flat scale.) */
  blackKey: 1,
  /**
   * Taken off a crossing when the finger that crosses sits on a black key: the raised hand leaves the
   * thumb room, and it puts the long fingers on the black keys (E flat major 3 1 2 3 4 1 2 3).
   */
  crossFromBlackKey: 1.5,
  /**
   * Thumb on a black key. Bigger than the gap between crossing after finger 4 (5) and after finger 3 (4),
   * so a scale like F major keeps 1 2 3 4 1 2 3 4 instead of putting the thumb on B flat.
   */
  blackThumb: 0.5,
  /**
   * Extra cost for each stepwise neighbour (a step of 2 semitones or less, before or after) of a thumb on a
   * black key. In a scale or run the thumb stays on white keys (B flat major starts on 4, not on the thumb),
   * while a thumb that a leap or a rest leaves alone (Fur Elise bass 5 2 1) stays cheap.
   */
  blackThumbStep: 3,
  /**
   * Extra cost when the thumb lands on a black key by crossing (thumb under, or a finger over the thumb).
   * Bigger than the gap between crossing after finger 4 (5) and after finger 3 (4), so F major keeps
   * 1 2 3 4 1 2 3 4. A thumb that steps out onto a black key (Fur Elise bass 5 2 1) stays cheap.
   */
  crossToBlackThumb: 3,
  /** Per finger of unevenness between the gaps of neighbouring chord notes (1 3 5 beats 1 2 5). */
  chordUneven: 0.1,
  /**
   * Extra cost when a crossing happens on a whole-tone step. Textbook scales cross on the half steps
   * (E-F, B-C), going up and coming down, which also breaks the ties between equal-cost fingerings.
   */
  crossWholeStep: 0.5,
  /**
   * Tie-breaker: a crossing costs a little more when its thumb is not on C (0), G (0.05) or F (0.1),
   * the anchors of the textbook C-major patterns: thumb on F and C going up with the right hand,
   * on G and C going up with the left. It replaces "whichever fingering the search met first"
   * when several fingerings cost the same. Small enough (a few crossings cost under 0.5) never
   * to beat a real cost such as a whole-tone crossing.
   */
  thumbAnchor: { 0: 0, 7: 0.05, 5: 0.1 } as Record<number, number>,
  /** The cost of a thumb on any other pitch class. */
  thumbOffAnchor: 0.2,
  /** Per finger that changes when the hand jumps from one chord to the next (a hand shift, not legato). */
  chordShift: 0.25
}

/** Largest span of a one-direction stepwise run that still counts as inside a five-finger position. */
const POSITION_RUN_SPAN = 8
/**
 * Neighbouring fingers other than the thumb cannot be spread farther than this, in semitones:
 * fingers 3 and 4, and 4 and 5, a major third; fingers 2 and 3 a fourth (a broken chord 5 3 2 1 does that).
 */
function maxNeighbourSpan(low: number): number {
  return low === 2 ? 5 : 4
}
/** Largest step, in semitones, that is still one hand position (an octave). */
const MAX_STEP = 12
/** Largest step a thumb-under or finger-over crossing may cover. */
const MAX_CROSS_STEP = 2
/** The one leap, in semitones, that the thumb may still go under finger 3 for (broken chords). */
const LEAP_CROSS_STEP = 5
/** A silence longer than this, in beats, lets the hand start fresh. */
const REST_GAP = 2
/** Notes starting closer than this, in beats, are one chord. */
const SAME_TIME = 1e-6

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10])

interface Group {
  /**
   * One note per distinct pitch, sorted so the thumb side comes first (low pitch for the right hand,
   * high for the left). Two notes with the same pitch at the same start share one finger.
   */
  notes: Note[]
  /** All the notes of each slot of `notes` (the same pitch, so they share a finger). */
  same: Note[][]
  /** Mirrored pitch of each note: the pitch itself for the right hand, its negative for the left. */
  m: number[]
  start: number
  end: number
  /** Pitch range, in semitones, of the longest one-direction stepwise run through this group (0 for a chord). */
  runSpan: number
  /** Pitch range, in semitones, of the whole stepwise stretch around this group (Infinity for a chord). */
  stretchSpan: number
  /** A single note whose neighbour in time is the same pitch (a key played twice in a row). */
  repeated: boolean
}

interface Choice {
  fingers: Finger[]
  /** Cost of the choice by itself: black keys and the spread inside a chord. */
  own: number
}

function isBlack(pitch: number): boolean {
  return BLACK_PITCH_CLASSES.has(((pitch % 12) + 12) % 12)
}

/** The finger gap that fits an interval of `semitones` (0 is not asked). */
function idealGap(semitones: number): number {
  if (semitones <= 2) return 1
  if (semitones <= 4) return 2
  if (semitones === 5) return 3
  return 4
}

/** Cost of going from mirrored pitch a on finger fa to mirrored pitch b on finger fb. */
function stepCost(
  a: number,
  fa: Finger,
  b: number,
  fb: Finger,
  sign: number,
  position = false,
  slide = false
): number {
  const size = Math.abs(b - a)
  if (slide && fa === fb && size >= 1 && size <= MAX_CROSS_STEP) return COST.repeatSlide + (fa === 1 ? COST.repeatSlideThumb : 0)
  let cost = rawStepCost(a, fa, b, fb, sign)
  if (!position && size === 1 && fa + fb === 5 && (fa === 2 || fa === 3)) {
    const blackSide = fa === 3 ? a : b
    if (isBlack(sign * blackSide) && !isBlack(sign * (a + b - blackSide))) cost += COST.chromaticTwoThree
  }
  if (size > 0 && size <= MAX_CROSS_STEP) {
    if (!position) {
      if (fa === 1 && isBlack(sign * a)) cost += COST.blackThumbStep
      if (fb === 1 && isBlack(sign * b)) cost += COST.blackThumbStep
    }
  }
  // A leap of a fourth or more is a hand shift: any two different fingers may follow each other for a small
  // price, except the thumb going under the little finger.
  const littleFingerCross = b > a ? fa === 5 && fb === 1 : fa === 1 && fb === 5
  if (size >= LEAP_CROSS_STEP && size <= MAX_STEP && fa !== fb && !littleFingerCross) {
    return Math.min(cost, COST.leapShift + COST.leapShiftShare * cost)
  }
  return cost
}

function rawStepCost(a: number, fa: Finger, b: number, fb: Finger, sign: number): number {
  const d = b - a
  if (d === 0) return fa === fb ? 0 : COST.repeatChange
  const size = Math.abs(d)
  if (size === 1 && fa + fb === 4 && fa !== fb && fa !== 2 && isBlack(sign * (fa === 3 ? a : b))) {
    return COST.chromaticPair
  }

  if (size > MAX_STEP) return COST.handMove
  const dir = d > 0 ? 1 : -1
  const along = (fb - fa) * dir
  if (along > 0) {
    const gap = idealGap(size)
    // Neighbouring fingers other than the thumb cannot be spread over a big interval.
    const low = Math.min(fa, fb)
    if (along === 1 && low >= 2 && size > maxNeighbourSpan(low)) return COST.impossible
    return along > gap ? (along - gap) * COST.gapTooWide : (gap - along) * COST.gapTooNarrow
  }
  if (along === 0) return COST.sameFinger
  // Against the direction: only the thumb may do that (under going out, a finger over coming back).
  const thumbOk = dir > 0 ? fb === 1 : fa === 1
  const other = dir > 0 ? fa : fb
  // The thumb never goes under the little finger.
  if (!thumbOk || other === 5) return COST.impossible
  if (size > MAX_CROSS_STEP) {
    return other === 3 && size === LEAP_CROSS_STEP ? COST.leapCross : COST.impossible
  }
  const thumbPitch = sign * (dir > 0 ? b : a)
  const anchor = COST.thumbAnchor[((thumbPitch % 12) + 12) % 12] ?? COST.thumbOffAnchor
  const otherPitch = sign * (dir > 0 ? a : b)
  return (
    COST.cross[other] -
    (isBlack(otherPitch) ? COST.crossFromBlackKey : 0) +
    (size === 2 ? COST.crossWholeStep : 0) +
    anchor +
    (isBlack(thumbPitch) ? COST.crossToBlackThumb : 0)
  )
}

function noteCost(pitch: number, finger: Finger, sign: number, runSpan: number): number {
  // Right hand: B flat in a long scale run is played with finger 4 (B flat, E flat, A flat major all do).
  let bflatPenalty = 0
  if (sign === 1 && pitch % 12 === 10) {
    if (runSpan > POSITION_RUN_SPAN) bflatPenalty = finger !== 4 ? COST.rightBflatNotFour : 0
    else if (finger === 4) bflatPenalty = COST.shortRunBflatFour
  }
  if (!isBlack(pitch)) return 0
  if (finger === 1) return COST.blackThumb + bflatPenalty
  return (finger === 5 ? COST.blackKey : 0) + bflatPenalty
}

/** Every increasing set of `count` fingers out of 1..5. */
function increasingSets(count: number): Finger[][] {
  const out: Finger[][] = []
  const walk = (from: number, chosen: Finger[]): void => {
    if (chosen.length === count) {
      out.push(chosen)
      return
    }
    for (let f = from; f <= 5; f++) walk(f + 1, [...chosen, f as Finger])
  }
  walk(1, [])
  return out
}

const SETS = [0, 1, 2, 3, 4, 5].map(increasingSets)

function groupNotes(notes: Note[], mirror: boolean): Group[] {
  const sign = mirror ? -1 : 1
  const sorted = [...notes].sort(
    (a, b) =>
      a.start - b.start || sign * (a.pitch - b.pitch) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
  const groups: Group[] = []
  for (const note of sorted) {
    const last = groups[groups.length - 1]
    if (last && Math.abs(note.start - last.start) < SAME_TIME) {
      last.end = Math.max(last.end, note.start + note.duration)
      if (last.notes[last.notes.length - 1].pitch === note.pitch) {
        last.same[last.same.length - 1].push(note)
      } else {
        last.notes.push(note)
        last.same.push([note])
        last.m.push(sign * note.pitch)
      }
    } else {
      groups.push({
        notes: [note],
        same: [[note]],
        m: [sign * note.pitch],
        start: note.start,
        end: note.start + note.duration,
        runSpan: 0,
        stretchSpan: Infinity,
        repeated: false
      })
    }
  }
  measureRuns(groups)
  for (let i = 0; i + 1 < groups.length; i++) {
    const a = groups[i]
    const b = groups[i + 1]
    if (a.notes.length === 1 && b.notes.length === 1 && a.m[0] === b.m[0] && b.start - a.end <= REST_GAP) {
      a.repeated = true
      b.repeated = true
    }
  }
  return groups
}

/** Fill in runSpan and stretchSpan: how far the stepwise line around each single note reaches. */
function measureRuns(groups: Group[]): void {
  const single = (g: Group): boolean => g.notes.length === 1
  const stepwise = (a: Group, b: Group): boolean => {
    if (!single(a) || !single(b) || b.start - a.end > REST_GAP) return false
    const size = Math.abs(b.m[0] - a.m[0])
    return size >= 1 && size <= MAX_CROSS_STEP
  }
  // Stretches: maximal chains of stepwise neighbours. Runs: the same chains cut where the direction turns.
  let from = 0
  while (from < groups.length) {
    let to = from
    while (to + 1 < groups.length && stepwise(groups[to], groups[to + 1])) to++
    if (single(groups[from])) {
      const pitches = groups.slice(from, to + 1).map((g) => g.m[0])
      const stretch = Math.max(...pitches) - Math.min(...pitches)
      let runFrom = from
      for (let i = from; i <= to; i++) {
        const turns =
          i > from &&
          i < to &&
          Math.sign(groups[i].m[0] - groups[i - 1].m[0]) !== Math.sign(groups[i + 1].m[0] - groups[i].m[0])
        if (turns || i === to) {
          const run = groups.slice(runFrom, i + 1).map((g) => g.m[0])
          const span = Math.max(...run) - Math.min(...run)
          for (let k = runFrom; k <= i; k++) groups[k].runSpan = Math.max(groups[k].runSpan, span)
          runFrom = i
        }
      }
      for (let k = from; k <= to; k++) groups[k].stretchSpan = stretch
    }
    from = to + 1
  }
}

/** The finger wanted for a slot: the first valid fixed finger of the notes in it. */
function wantedFinger(slot: Note[], fixed?: Map<string, Finger>): Finger | undefined {
  if (!fixed) return undefined
  for (const note of slot) {
    const want = fixed.get(note.id)
    if (want !== undefined) return want
  }
  return undefined
}

function choicesFor(group: Group, sign: number, fixed?: Map<string, Finger>): Choice[] {
  const n = group.notes.length
  const all: Finger[][] =
    n <= 5 ? SETS[n] : [group.notes.map((_, i) => Math.min(i + 1, 5) as Finger)]
  let usable = all
  if (fixed) {
    const matching = all.filter((fingers) =>
      group.same.every((slot, i) => {
        const want = wantedFinger(slot, fixed)
        return want === undefined || want === fingers[i]
      })
    )
    // Fixed fingers that cannot all hold in one chord: keep the full list, the fixed ones are put back at the end.
    if (matching.length > 0) usable = matching
  }
  return usable.map((fingers) => {
    let own = 0
    for (let i = 0; i < n; i++) {
      own += noteCost(group.notes[i].pitch, fingers[i], sign, group.runSpan)
      if (i > 0) own += stepCost(group.m[i - 1], fingers[i - 1], group.m[i], fingers[i], sign)
      if (i > 1) {
        own +=
          COST.chordUneven *
          Math.abs(fingers[i] - fingers[i - 1] - (fingers[i - 1] - fingers[i - 2]))
      }
    }
    return { fingers, own }
  })
}

/** The notes of the two groups that sit closest together in pitch. */
function closestPair(a: Group, b: Group): [number, number] {
  let bestI = 0
  let bestJ = 0
  let best = Infinity
  for (let i = 0; i < a.m.length; i++) {
    for (let j = 0; j < b.m.length; j++) {
      const gap = Math.abs(a.m[i] - b.m[j])
      if (gap < best) {
        best = gap
        bestI = i
        bestJ = j
      }
    }
  }
  return [bestI, bestJ]
}

/** Cost of the hand jumping from one chord to another: a small price per finger that changes. */
function chordShift(a: Finger[], b: Finger[]): number {
  const inA = new Set(a)
  const inB = new Set(b)
  let different = 0
  for (const f of inA) if (!inB.has(f)) different++
  for (const f of inB) if (!inA.has(f)) different++
  return different * COST.chordShift
}

/** Keep only fixed fingers that are whole numbers from 1 to 5 (the data may come from a file or storage). */
function validFixed(fixed?: Map<string, Finger>): Map<string, Finger> | undefined {
  if (!fixed) return undefined
  const ok = new Map<string, Finger>()
  for (const [id, finger] of fixed) {
    if (Number.isInteger(finger) && finger >= 1 && finger <= 5) ok.set(id, finger)
  }
  return ok
}

/**
 * Suggest a finger for every note. `notes` belong to ONE hand: the hand of the first note decides
 * the direction, and the function does not filter by hand (the caller passes one hand at a time).
 * `fixed` fingers (printed or chosen by Bar) are kept and the rest fit around them; fixed values
 * that are not whole numbers from 1 to 5 are ignored.
 */
export function suggestFingering(
  notes: readonly Note[],
  fixedIn?: Map<string, Finger>
): Map<string, Finger> {
  const result = new Map<string, Finger>()
  if (notes.length === 0) return result
  const fixed = validFixed(fixedIn)

  const sign = notes[0].hand === 'left' ? -1 : 1
  const groups = groupNotes([...notes], sign === -1)
  const choices = groups.map((g) => choicesFor(g, sign, fixed))

  // cost[g][c]: cheapest total up to group g, ending in choice c. from[g][c]: the choice before it.
  let prevCost = choices[0].map((c) => c.own)
  const from: number[][] = [choices[0].map(() => -1)]
  for (let g = 1; g < groups.length; g++) {
    const prev = groups[g - 1]
    const cur = groups[g]
    const resets = cur.start - prev.end > REST_GAP
    const [pi, ci] = closestPair(prev, cur)
    const cost: number[] = []
    const back: number[] = []
    for (let c = 0; c < choices[g].length; c++) {
      let best = Infinity
      let bestP = 0
      for (let p = 0; p < choices[g - 1].length; p++) {
        const bothChords = prev.notes.length > 1 && cur.notes.length > 1
        const move = resets
          ? 0
          : bothChords
            ? chordShift(choices[g - 1][p].fingers, choices[g][c].fingers)
            : stepCost(
                prev.m[pi],
                choices[g - 1][p].fingers[pi],
                cur.m[ci],
                choices[g][c].fingers[ci],
                sign,
                prev.stretchSpan <= POSITION_RUN_SPAN && cur.stretchSpan <= POSITION_RUN_SPAN,
                prev.repeated !== cur.repeated && prev.notes.length === 1 && cur.notes.length === 1
              )
        const total = prevCost[p] + move
        if (total < best) {
          best = total
          bestP = p
        }
      }
      cost.push(best + choices[g][c].own)
      back.push(bestP)
    }
    prevCost = cost
    from.push(back)
  }

  let pick = 0
  for (let c = 1; c < prevCost.length; c++) if (prevCost[c] < prevCost[pick]) pick = c
  for (let g = groups.length - 1; g >= 0; g--) {
    const fingers = choices[g][pick].fingers
    groups[g].same.forEach((slot, i) => {
      const finger = wantedFinger(slot, fixed) ?? fingers[i]
      for (const note of slot) result.set(note.id, finger)
    })
    pick = from[g][pick]
  }
  return result
}

/** True for a whole number from 1 to 5. */
function isFinger(value: unknown): value is Finger {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5
}

/**
 * A new song in which every note has a finger. Per hand, in this order:
 * - a finger already on the note that is not 'auto' (printed, or chosen before) is kept with its source;
 * - an override (Bar's choice) wins over everything and is marked 'user';
 * - the rest get suggestions, computed with the fixed fingers as constraints, marked 'auto'.
 * The song it is given is not changed. Overrides for note ids not in the song are ignored.
 */
export function fingerSong(
  song: Song,
  overrides: ReadonlyMap<string, Finger> | Record<string, Finger>
): Song {
  const chosen = new Map<string, unknown>(
    overrides instanceof Map ? overrides : Object.entries(overrides)
  )

  // The fingers that are decided before the suggestion, by note id.
  const decided = new Map<string, { finger: Finger; source: Note['fingerSource'] }>()
  for (const note of song.notes) {
    const override = chosen.get(note.id)
    if (isFinger(override)) {
      decided.set(note.id, { finger: override, source: 'user' })
    } else if (isFinger(note.finger) && note.fingerSource !== 'auto') {
      decided.set(note.id, { finger: note.finger, source: note.fingerSource })
    }
  }

  // Suggest for each hand on its own, with the decided fingers fixed.
  const suggested = new Map<string, Finger>()
  for (const hand of ['left', 'right'] as const) {
    const handNotes = song.notes.filter((note) => note.hand === hand)
    if (handNotes.length === 0) continue
    const fixed = new Map<string, Finger>()
    for (const note of handNotes) {
      const d = decided.get(note.id)
      if (d) fixed.set(note.id, d.finger)
    }
    for (const [id, finger] of suggestFingering(handNotes, fixed)) {
      if (!fixed.has(id)) suggested.set(id, finger)
    }
  }

  const notes = song.notes.map((note): Note => {
    const d = decided.get(note.id)
    if (d) return { ...note, finger: d.finger, fingerSource: d.source }
    const finger = suggested.get(note.id)
    if (finger === undefined) return { ...note }
    return { ...note, finger, fingerSource: 'auto' }
  })
  return { ...song, notes }
}
