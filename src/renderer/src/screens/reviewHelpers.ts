// Small pure helpers and constants of the Review screen, kept apart so the screen files stay short.
import type { Hand, Note } from '../../../shared/song'
import { lengthName, namedLength, type Draft } from '../../../shared/review'
import { noteName } from '../../../shared/noteName'
import { DEFAULT_SCAN_TITLE } from '../../../shared/scans'
import type { Spelling } from '../../../shared/videoSpelling'

export const SAVE_AFTER_MS = 500
export const NOT_OPENED = 'The notes could not be opened.'
export const NO_PICTURE = 'The picture of this line could not be opened.'
export const WAITING_HELP = 'Waiting for your key. Press the correct key on your piano, or press Esc to cancel.'
export const COULD_NOT_START = 'The song could not start.'
// From this width the editor sticks to the top of the notes column (see Review.module.css).
export const STICKY_EDITOR_QUERY = '(min-width: 1000px)'

// "The video at 1:12": the time in the video, as minutes and seconds.
export function videoTimeWords(timeS: number): string {
  const whole = Math.max(0, Math.floor(timeS))
  return `The video at ${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// What the screen plays: this line, the whole song, or one bar.
export type Scope = 'line' | 'song' | { bar: number }
export const scopeKey = (scope: Scope): string => (typeof scope === 'string' ? scope : `bar:${scope.bar}`)

const NOTE_BASES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

// "C#4", "Bb3" or "d5" as a MIDI number, or undefined when it is not a note name.
export function pitchFromName(input: string): number | undefined {
  const match = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(input.trim())
  if (!match) return undefined
  const sharp = match[2] === '#' || match[2] === '♯' ? 1 : match[2] === '' ? 0 : -1
  return (Number(match[3]) + 1) * 12 + NOTE_BASES[match[1].toUpperCase()] + sharp
}

export const lengthWords = (beats: number): string =>
  namedLength(beats) === undefined ? lengthName(beats) : `${lengthName(beats)} note`
export const handWord = (hand: Hand): string => (hand === 'right' ? 'right hand' : 'left hand')

// The title box stays empty (and asks for a name) while the title is still the placeholder the app gave.
export const shownTitle = (title: string): string => (title === DEFAULT_SCAN_TITLE ? '' : title)

/** Names a pitch. With an id it uses that note's own sharp or flat (a song read from a video), else the key's. */
export type Namer = (pitch: number, id?: string) => string

/** The key decides sharps or flats, unless a note has its own spelling (the app's reading of a video). */
export function makeNamer(flats: boolean, spelling?: Record<string, Spelling>): Namer {
  return (pitch, id) => {
    const own = id === undefined ? undefined : spelling?.[id]
    return noteName(pitch, own === undefined ? flats : own === 'flat')
  }
}

export function chipLabel(note: Note, name: Namer): string {
  const parts = [name(note.pitch, note.id), lengthWords(note.duration), handWord(note.hand)]
  if (note.finger !== undefined) parts.push(`finger ${note.finger}`)
  if ((note.confidence ?? 1) < 1) parts.push('to check')
  return parts.join(', ')
}

// The draft as it is saved: with the title and composer from the fields.
export function withText(draft: Draft, title: string, composer: string): Draft {
  const song = { ...draft.song, title: title.trim() || DEFAULT_SCAN_TITLE }
  const trimmed = composer.trim()
  if (trimmed) song.composer = trimmed
  else delete song.composer
  return { ...draft, song }
}

export type SaveReply = { ok: true } | { ok: false; error: string }

export interface Saved {
  present: Draft
  title: string
  composer: string
}

export const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
