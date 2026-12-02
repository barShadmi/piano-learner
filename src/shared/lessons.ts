// The beginner lessons, as fixed content, and the rule that checks what Bar plays in a step.
// Pure TypeScript: no DOM, no Node APIs. Notes are MIDI numbers: 60 is middle C.
import { noteName } from './noteName'

export interface LessonStep {
  id: string
  title: string
  /** A few short sentences, shown one under another. */
  text: string[]
  /** The keys to light up, and which hand and finger goes on each key. */
  show?: { notes: number[]; hand?: 'right' | 'left'; fingers?: Record<number, number> }
  /** Show all 88 keys. Without it the keyboard is zoomed to about two octaves around the lit keys. */
  wholeKeyboard?: boolean
  /** Do not name the lit keys in words ("Keys shown: ..."). The keys are only pointed at; a later step names them. */
  hideNames?: boolean
  /** What Bar must play. 'any-of': one of the notes. 'all-of': every note, any order.
   *  'in-order': the notes, one after another. */
  play?: { kind: 'any-of' | 'all-of' | 'in-order'; notes: number[]; steady?: boolean }
  /** Notes to draw on a small staff. */
  staff?: {
    /** Print the letter (C, D, E ...) under each note. */
    letters?: boolean
    /** Key signature: sharps count up, flats count down. 2 is D major. Default 0. */
    keyFifths?: number
    notes: { pitch: number; hand: 'right' | 'left'; start: number; duration: number }[]
  }
  /** Said when Bar presses the same letter in another octave instead of the one asked for. */
  otherOctaveHint?: string
  /** Said after a wrong key in an 'any-of' step, after "That was D4.", to say where the right key is. */
  findHint?: string
}

export interface Lesson {
  id: string
  title: string
  summary: string
  steps: LessonStep[]
  /** A button on the finish screen that opens a song to practice. */
  practice?: { label: string; href: string }
}

export const LESSONS: readonly Lesson[] = [
  {
    id: 'middle-c',
    title: 'Middle C',
    summary: 'Find the key in the middle of the piano and play it.',
    steps: [
      {
        id: 'posture',
        title: 'Sit and shape your hands',
        text: [
          'Sit tall, with your back straight.',
          'Keep your fingers curved, as if you hold a small ball.',
          'Keep your wrists level, not high and not low.',
          'Your thumb rests on its side, not flat.',
          'Sit so your forearms are level with the keys and your elbows are a little in front of your body. Keep your feet flat on the floor.'
        ]
      },
      {
        id: 'find',
        title: 'Find middle C',
        text: [
          'Middle C is the C near the middle of the piano. On the screen keyboard it has the word Middle C.',
          'On your piano, find the group of two black keys closest to the middle.',
          'Middle C is the white key just left of the two black keys in the middle.',
          'You will play it with the thumb of your right hand.'
        ],
        show: { notes: [60], hand: 'right' },
        wholeKeyboard: true
      },
      {
        id: 'play',
        title: 'Play middle C',
        text: ['Put your right thumb on middle C and press it.'],
        show: { notes: [60], hand: 'right', fingers: { 60: 1 } },
        play: { kind: 'any-of', notes: [60] },
        otherOctaveHint: 'That is a C, but not the middle one. Find the C in the middle.',
        findHint: 'Middle C is the white key just left of the two black keys.'
      },
      {
        id: 'done',
        title: 'Well done',
        text: ['You found middle C. Many songs start on this key.']
      }
    ]
  },
  {
    id: 'finger-numbers',
    title: 'Finger numbers',
    summary: 'Learn which number goes with each finger.',
    steps: [
      {
        id: 'numbers',
        title: 'Know your finger numbers',
        text: [
          'Your thumb is 1. Index is 2. Middle is 3. Ring is 4. Little finger is 5.',
          'Both hands use the same numbers.'
        ]
      },
      {
        id: 'play',
        title: 'Play C D E',
        text: ['Use your right hand.', 'Play C, D and E with fingers 1, 2 and 3. The C is middle C.'],
        show: { notes: [60, 62, 64], hand: 'right', fingers: { 60: 1, 62: 2, 64: 3 } },
        play: { kind: 'in-order', notes: [60, 62, 64] }
      },
      {
        id: 'done',
        title: 'Well done',
        text: ['Now you know the finger numbers. Next, you will learn where your hand rests.']
      }
    ]
  },
  {
    id: 'five-finger-position',
    title: 'The five-finger position',
    summary: 'Rest each hand on five white keys.',
    steps: [
      {
        id: 'right',
        title: 'Right hand position',
        text: [
          'Put your right thumb on C. Your other fingers rest on the next white keys: D, E, F and G.',
          'Play them one at a time, thumb first. Many songs start from this position.'
        ],
        show: {
          notes: [60, 62, 64, 65, 67],
          hand: 'right',
          fingers: { 60: 1, 62: 2, 64: 3, 65: 4, 67: 5 }
        },
        play: { kind: 'in-order', notes: [60, 62, 64, 65, 67] }
      },
      {
        id: 'left',
        title: 'Left hand position',
        text: [
          'Now the left hand. Its little finger goes on the C below middle C.',
          'Play C, D, E, F and G with fingers 5, 4, 3, 2 and 1.'
        ],
        show: {
          notes: [48, 50, 52, 53, 55],
          hand: 'left',
          fingers: { 48: 5, 50: 4, 52: 3, 53: 2, 55: 1 }
        },
        play: { kind: 'in-order', notes: [48, 50, 52, 53, 55] }
      },
      {
        id: 'done',
        title: 'Well done',
        text: ['Each hand now sits on five white keys. Your hands will move from here.']
      }
    ]
  },
  {
    id: 'two-staffs',
    title: 'The two staffs',
    summary: 'Learn which staff each hand reads.',
    steps: [
      {
        id: 'look',
        title: 'Two staffs',
        text: [
          'Each set of five lines is called a staff. Piano music has two staffs, joined together.',
          'The top staff is usually the right hand. The bottom staff is usually the left hand.'
        ],
        staff: {
          notes: [
            { pitch: 60, hand: 'right', start: 0, duration: 1 },
            { pitch: 62, hand: 'right', start: 1, duration: 1 },
            { pitch: 64, hand: 'right', start: 2, duration: 1 },
            { pitch: 48, hand: 'left', start: 0, duration: 1 },
            { pitch: 50, hand: 'left', start: 1, duration: 1 },
            { pitch: 52, hand: 'left', start: 2, duration: 1 }
          ]
        }
      },
      {
        id: 'clefs',
        title: 'Treble clef and bass clef',
        text: [
          'The curly sign at the start of the top staff is the treble clef. It is for the right hand.',
          'The sign like a backwards C with two dots, at the start of the bottom staff, is the bass clef. It is for the left hand.'
        ],
        staff: {
          notes: [
            { pitch: 67, hand: 'right', start: 0, duration: 1 },
            { pitch: 69, hand: 'right', start: 1, duration: 1 },
            { pitch: 53, hand: 'left', start: 0, duration: 1 },
            { pitch: 55, hand: 'left', start: 1, duration: 1 }
          ]
        }
      },
      {
        id: 'line-or-space',
        title: 'On a line or in a space',
        text: [
          'Each note sits on a line or in a space. A note higher on the staff sounds higher.',
          'From the bottom: E is on the first line, F in the first space.',
          'Play E, F, G and A. The letters are under the notes.'
        ],
        show: { notes: [64, 65, 67, 69], hand: 'right', fingers: { 64: 1, 65: 2, 67: 3, 69: 4 } },
        play: { kind: 'in-order', notes: [64, 65, 67, 69] },
        staff: {
          letters: true,
          notes: [
            { pitch: 64, hand: 'right', start: 0, duration: 1 },
            { pitch: 65, hand: 'right', start: 1, duration: 1 },
            { pitch: 67, hand: 'right', start: 2, duration: 1 },
            { pitch: 69, hand: 'right', start: 3, duration: 1 }
          ]
        }
      },
      {
        id: 'bass-lines',
        title: 'Lines and spaces in the bass clef',
        text: [
          'The bass clef counts the same way, from the bottom line.',
          'In the bass clef, G is on the bottom line and A is in the first space.'
        ],
        show: { notes: [43, 45], hand: 'left', fingers: { 43: 3, 45: 2 } },
        staff: {
          letters: true,
          notes: [
            { pitch: 43, hand: 'left', start: 0, duration: 1 },
            { pitch: 45, hand: 'left', start: 1, duration: 1 }
          ]
        }
      },
      {
        id: 'between',
        title: 'Middle C between the staffs',
        text: ['Middle C sits on a short line between the two staffs.', 'Play it with your right thumb.'],
        show: { notes: [60], hand: 'right', fingers: { 60: 1 } },
        play: { kind: 'any-of', notes: [60] },
        findHint: 'Middle C is the white key just left of the two black keys.',
        staff: { notes: [{ pitch: 60, hand: 'right', start: 0, duration: 1 }] }
      },
      {
        id: 'done',
        title: 'Well done',
        text: ['You can now read which hand plays which staff.']
      }
    ]
  },
  {
    id: 'beats',
    title: 'Beats and note lengths',
    summary: 'Count a steady beat and learn how long each note lasts.',
    steps: [
      {
        id: 'beat',
        title: 'The steady beat',
        text: [
          'Music has a steady beat, like a clock ticking.',
          'Clap slowly and count 1, 2, 3, 4. Then start again at 1.'
        ]
      },
      {
        id: 'lengths',
        title: 'Quarter and half notes',
        text: [
          'A quarter note is 1 beat. Clap once and count 1.',
          'A half note is 2 beats. Clap once and count 1, 2.',
          'The staff shows a quarter note, a half note, then a quarter note. That is 4 beats.'
        ],
        staff: {
          notes: [
            { pitch: 60, hand: 'right', start: 0, duration: 1 },
            { pitch: 62, hand: 'right', start: 1, duration: 2 },
            { pitch: 64, hand: 'right', start: 3, duration: 1 }
          ]
        }
      },
      {
        id: 'whole',
        title: 'The whole note',
        text: [
          'The 4 over 4 at the start means 4 beats in each bar. A bar is the space between two upright lines.',
          'A whole note is 4 beats. It fills a whole bar.',
          'Hold it and count 1, 2, 3, 4.'
        ],
        staff: { notes: [{ pitch: 60, hand: 'right', start: 0, duration: 4 }] }
      },
      {
        id: 'eighths',
        title: 'Eighth notes',
        text: [
          'An eighth note is half a beat. Two eighth notes fill one beat. Count 1 and 2 and 3 4.',
          'On its own, an eighth note has a flag. Side by side, eighth notes are joined by a thick line, called a beam. The beam can be above or below the notes.',
          'The small block on the top staff, after the notes, is a rest: 2 beats with no note. Keep counting 3, 4 in your head.',
          'The block hanging under a line on the bottom staff is a whole rest: the left hand rests the whole bar.'
        ],
        staff: {
          notes: [0, 0.5, 1, 1.5].map((start) => ({ pitch: 60, hand: 'right' as const, start, duration: 0.5 }))
        }
      },
      {
        id: 'count',
        title: 'Play four steady beats',
        text: [
          'Count 1, 2, 3, 4 out loud, at a slow, even pace.',
          'Play middle C once on each count, with your right thumb.'
        ],
        show: { notes: [60], hand: 'right', fingers: { 60: 1 } },
        play: { kind: 'in-order', notes: [60, 60, 60, 60], steady: true },
        staff: {
          notes: [0, 1, 2, 3].map((start) => ({ pitch: 60, hand: 'right' as const, start, duration: 1 }))
        }
      },
      {
        id: 'done',
        title: 'Well done',
        text: ['You know how long notes last. Next, you will meet the black keys.']
      }
    ]
  },
  {
    id: 'black-keys',
    title: 'Black keys and sharps',
    summary: 'Find the black keys and play the notes of Canon in D.',
    practice: { label: 'Practice Canon in D', href: '#/play?hands=right&mode=learn' },
    steps: [
      {
        id: 'groups',
        title: 'Groups of black keys',
        text: [
          'The black keys come in groups of two and of three, again and again along the piano.',
          'Look at the keyboard: two black keys, then three black keys.'
        ],
        show: { notes: [61, 63, 66, 68, 70], hand: 'right' },
        hideNames: true
      },
      {
        id: 'sharp',
        title: 'Sharps: the black key to the right',
        text: [
          'The ♯ sign is called a sharp. It means the black key just right of a white key, like F♯ just right of F.',
          'E and B have no black key on their right. The next key up is the white F or C.',
          'Play F, then F♯.'
        ],
        show: { notes: [65, 66], hand: 'right', fingers: { 65: 2, 66: 3 } },
        play: { kind: 'in-order', notes: [65, 66] }
      },
      {
        id: 'c-sharp',
        title: 'Play C♯',
        text: ['C♯ is the black key just right of middle C. Play it with your right hand.'],
        show: { notes: [61], hand: 'right', fingers: { 61: 2 } },
        play: { kind: 'any-of', notes: [61] },
        otherOctaveHint: 'That is a C♯, but not the one next to middle C.',
        findHint: 'C♯ is the black key just right of middle C.'
      },
      {
        id: 'd-major',
        title: 'Canon is in D major',
        text: [
          "The 'in D' in the name means the song is built around the note D. Musicians call this D major.",
          'Every F and every C is played as F♯ and C♯. The two ♯ signs at the start of each staff say this. They are called the key signature.',
          'On the staff, the F and the C have no ♯ beside them, but you still play F♯ and C♯.'
        ],
        show: { notes: [61, 66], hand: 'right' },
        staff: {
          keyFifths: 2,
          letters: true,
          notes: [
            { pitch: 61, hand: 'right', start: 0, duration: 2 },
            { pitch: 66, hand: 'right', start: 2, duration: 2 }
          ]
        }
      },
      {
        id: 'd-position',
        title: 'The D major position',
        text: [
          'Put your right thumb on D. Your other fingers rest on E, F♯, G and A.',
          'Play them one at a time, thumb first.'
        ],
        show: {
          notes: [62, 64, 66, 67, 69],
          hand: 'right',
          fingers: { 62: 1, 64: 2, 66: 3, 67: 4, 69: 5 }
        },
        play: { kind: 'in-order', notes: [62, 64, 66, 67, 69] }
      },
      {
        id: 'done',
        title: 'Well done',
        text: ['You know the black keys and the D major position. Now try a real song.']
      }
    ]
  }
]

/**
 * The words a screen reader says for a line with sharps: each sharp after its letter is 'sharp', and a digit after it
 * stays apart ('C♯4' is 'C sharp 4'). A ♯ with no letter before it is also 'sharp' ('the two ♯ signs' is 'the two sharp signs').
 */
export function sharpWords(text: string): string {
  return text
    .replace(/([A-G])♯(\d?)/g, (_match, letter: string, digit: string) => `${letter} sharp${digit ? ` ${digit}` : ''}`)
    .replace(/♯/g, 'sharp')
}

/** The lesson with this id, or undefined when there is none. */
export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((lesson) => lesson.id === id)
}

/** True only for the ids of the lessons in LESSONS. */
export function isLessonId(id: string): boolean {
  return lessonById(id) !== undefined
}

/** The id of the lesson after this one, or undefined after the last lesson or for an unknown id. */
export function nextLessonId(id: string): string | undefined {
  const index = LESSONS.findIndex((lesson) => lesson.id === id)
  if (index === -1 || index === LESSONS.length - 1) return undefined
  return LESSONS[index + 1].id
}

export interface PlayMatch {
  done: boolean
  /** How much of the step is done so far. */
  progress: number
  /** How much the step needs in all. */
  total: number
}

/**
 * Checks the keys Bar has pressed (oldest first) against a step's play rule.
 * - any-of: one press of any listed note is enough. Other keys are ignored.
 * - all-of: each listed note must be pressed at least once, in any order. Other keys are ignored.
 * - in-order: the notes must be pressed one after another, with no other keys between.
 *   After a wrong key, the sequence picks up from the longest part of it that the last presses
 *   still match, so repeated notes work.
 * An empty notes list is never done and has a total of 0.
 */
export function matchPlay(
  play: { kind: 'any-of' | 'all-of' | 'in-order'; notes: number[] },
  pressedInOrder: number[]
): PlayMatch {
  if (play.notes.length === 0) return { done: false, progress: 0, total: 0 }

  if (play.kind === 'any-of') {
    const done = pressedInOrder.some((key) => play.notes.includes(key))
    return { done, progress: done ? 1 : 0, total: 1 }
  }

  if (play.kind === 'all-of') {
    const needed = new Set(play.notes)
    const heard = new Set(pressedInOrder.filter((key) => needed.has(key)))
    return { done: heard.size === needed.size, progress: heard.size, total: needed.size }
  }

  // In-order: after each press, progress is the longest start of the sequence that ends the
  // presses so far. This handles repeated notes (KMP-style fallback).
  const total = play.notes.length
  let progress = 0
  for (let i = 0; i < pressedInOrder.length; i++) {
    progress = 0
    for (let k = Math.min(total, i + 1); k >= 1; k--) {
      let matches = true
      for (let j = 0; j < k; j++) {
        if (pressedInOrder[i + 1 - k + j] !== play.notes[j]) {
          matches = false
          break
        }
      }
      if (matches) {
        progress = k
        break
      }
    }
    if (progress === total) break
  }
  return { done: progress === total, progress, total }
}

export const STEADY_MESSAGE = 'Keep the gaps even. Count out loud and try again.'

export type SteadyReason = 'steady' | 'uneven' | 'fast' | 'slow'

/** What to say for a run that is not steady. 'steady' has no message. */
export const STEADY_MESSAGES: Record<Exclude<SteadyReason, 'steady'>, string> = {
  uneven: STEADY_MESSAGE,
  fast: 'Even, but quick. Count slower and try again.',
  slow: 'Even, but very slow. Count a little faster and try again.'
}

/**
 * Whether press times (seconds, oldest first) make a steady beat, and if not, why. Every gap must be within 25% of
 * the median gap ('uneven' otherwise; fewer than two presses is 'uneven' too). Even gaps whose median is under
 * 0.4 seconds are 'fast', and over 1.5 seconds 'slow'.
 */
export function steadyReason(times: readonly number[]): SteadyReason {
  if (times.length < 2) return 'uneven'
  const gaps = times.slice(1).map((t, i) => t - times[i])
  const sorted = [...gaps].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  if (!gaps.every((gap) => Math.abs(gap - median) <= 0.25 * median)) return 'uneven'
  if (median < 0.4) return 'fast'
  if (median > 1.5) return 'slow'
  return 'steady'
}

/** True when the presses make a steady beat (see steadyReason). */
export function isSteady(times: readonly number[]): boolean {
  return steadyReason(times) === 'steady'
}

/**
 * A short help line for the last key Bar pressed in a step, or undefined when there is nothing to say.
 * - in-order: the last key did not carry the sequence on. It names that key and the one that was due.
 * - any-of: the last key is not one of the notes. It names the key, then says where the right one is.
 * - a step with an otherOctaveHint: the last key is the right letter in the wrong octave.
 * Nothing is said once the step is done.
 */
export function wrongKeyHint(step: LessonStep, pressedInOrder: number[]): string | undefined {
  const play = step.play
  if (!play || pressedInOrder.length === 0) return undefined
  if (matchPlay(play, pressedInOrder).done) return undefined
  const last = pressedInOrder[pressedInOrder.length - 1]
  if (play.kind === 'in-order') {
    const before = matchPlay(play, pressedInOrder.slice(0, -1)).progress
    if (matchPlay(play, pressedInOrder).progress === before + 1) return undefined
    return `That was ${noteName(last)}, not ${noteName(play.notes[before])}. Start again from the first key.`
  }
  if (play.kind === 'any-of' && !play.notes.includes(last)) {
    if (step.otherOctaveHint && play.notes.some((n) => n % 12 === last % 12)) return step.otherOctaveHint
    return step.findHint ? `That was ${noteName(last)}. ${step.findHint}` : `That was ${noteName(last)}.`
  }
  return undefined
}
