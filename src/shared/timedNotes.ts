// Notes placed in seconds. Pure types, shared by the matcher and the falling notes.
import type { Finger, Hand } from './song/types'

/** A note with its start and end in seconds. */
export interface NoteTiming {
  id: string
  pitch: number
  hand: Hand
  finger?: Finger
  /** 1..127, when the note has one. */
  velocity?: number
  startS: number
  endS: number
}

/** Notes sorted by start time, plus the longest note length in seconds. */
export interface TimedNotes {
  notes: NoteTiming[]
  maxDurationS: number
}
