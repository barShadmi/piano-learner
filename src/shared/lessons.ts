// The four beginner lessons, as fixed content, and the rule that checks what Bar plays in a step.
// Pure TypeScript: no DOM, no Node APIs. Notes are MIDI numbers: 60 is middle C.

export interface LessonStep {
  id: string
  title: string
  /** A few short sentences, shown one under another. */
  text: string[]
  /** The keys to light up, and which hand and finger goes on each key. */
  show?: { notes: number[]; hand?: 'right' | 'left'; fingers?: Record<number, number> }
  /** Show all 88 keys. Without it the keyboard is zoomed to about two octaves around the lit keys. */
  wholeKeyboard?: boolean
  /** What Bar must play. 'any-of': one of the notes. 'all-of': every note, any order.
   *  'in-order': the notes, one after another. */
  play?: { kind: 'any-of' | 'all-of' | 'in-order'; notes: number[] }
  /** Notes to draw on a small staff. */
  staff?: {
    notes: { pitch: number; hand: 'right' | 'left'; start: number; duration: number }[]
  }
}

export interface Lesson {
  id: string
  title: string
  summary: string
  steps: LessonStep[]
}

export const LESSONS: readonly Lesson[] = [
  {
    id: 'middle-c',
    title: 'Middle C',
    summary: 'Find the key in the middle of the piano and play it.',
    steps: [
      {
        id: 'find',
        title: 'Find middle C',
        text: [
          'Middle C is the C in the middle of the piano.',
          'Look for a group of two black keys. The white key just to the left of that group is C.',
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
        play: { kind: 'any-of', notes: [60] }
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
          'Play them one at a time, thumb first.'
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
    summary: 'Learn the top and bottom lines of piano music.',
    steps: [
      {
        id: 'look',
        title: 'Two staffs',
        text: [
          'Piano music has two staffs, joined together.',
          'Each set of five lines is called a staff.',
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
        id: 'between',
        title: 'Middle C between the staffs',
        text: ['Middle C sits on a short line between the two staffs.', 'Play it with your right thumb.'],
        show: { notes: [60], hand: 'right', fingers: { 60: 1 } },
        play: { kind: 'any-of', notes: [60] },
        staff: { notes: [{ pitch: 60, hand: 'right', start: 0, duration: 1 }] }
      },
      {
        id: 'done',
        title: 'Well done',
        text: ['You can now read which hand plays which staff.']
      }
    ]
  }
]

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
