// A few notes drawn as a small read-only staff for a lesson step. It only draws: no sound, no clock.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { LessonStep } from '../../../shared/lessons'
import type { Song } from '../../../shared/song'
import { songToMusicXml } from '../../../shared/song/toMusicXml'
import { spokenNoteName } from '../../../shared/noteName'
import styles from './MiniStaff.module.css'

type StaffNotes = NonNullable<LessonStep['staff']>['notes']
type Status = 'drawing' | 'ready' | 'failed'

const COULD_NOT_DRAW = 'The notes could not be drawn as a staff.'

function lessonSong(notes: StaffNotes, keyFifths: number): Song {
  return {
    formatVersion: 1,
    id: 'lesson-staff',
    title: 'Lesson',
    keyFifths,
    measures: [{ index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } }],
    tempos: [{ start: 0, bpm: 60 }],
    notes: notes.map((n, i) => ({ id: `n${i}`, pitch: n.pitch, start: n.start, duration: n.duration, hand: n.hand })),
    source: { kind: 'musicxml', fileName: 'lesson' }
  }
}

const BEATS_IN_BAR = 4 // Every lesson staff is one bar of 4 over 4.
const COUNT_WORDS: Partial<Record<number, string>> = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight' }
const LENGTH_WORDS: Partial<Record<number, string>> = { 4: 'whole', 2: 'half', 1: 'quarter', 0.5: 'eighth' }

// "four eighth notes on C4", or "a half note on D4": a run of notes that touch, the same length and the same key.
function notesPhrase(count: number, duration: number, pitch: number): string {
  const length = LENGTH_WORDS[duration] ?? `${duration}-beat`
  const how = count === 1 ? 'a' : (COUNT_WORDS[count] ?? String(count))
  return `${how} ${length} ${count === 1 ? 'note' : 'notes'} on ${spokenNoteName(pitch)}`
}

// The notes of one hand as words, in the order they are played. A gap is "a rest" (or "then a rest" after something),
// and so is the time after the last note up to the end of the bar.
function handPhrase(notes: StaffNotes): string {
  const sorted = [...notes].sort((a, b) => a.start - b.start)
  const pieces: string[] = []
  const rest = (): string => (pieces.length === 0 ? 'a rest' : 'then a rest')
  let cursor = 0
  let i = 0
  while (i < sorted.length) {
    const first = sorted[i]
    if (first.start > cursor) pieces.push(rest())
    let last = i
    while (
      last + 1 < sorted.length &&
      sorted[last + 1].pitch === first.pitch &&
      sorted[last + 1].duration === first.duration &&
      sorted[last + 1].start === sorted[last].start + sorted[last].duration
    ) {
      last++
    }
    pieces.push(notesPhrase(last - i + 1, first.duration, first.pitch))
    cursor = Math.max(cursor, sorted[last].start + sorted[last].duration)
    i = last + 1
  }
  if (cursor < BEATS_IN_BAR && pieces.length > 0) pieces.push(rest())
  return pieces.join(', ')
}

// The order in which keys add sharps and flats.
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B']
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F']
const COUNT_NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven']

// "Staff with two sharps at the start, F sharp and C sharp, and the notes." A key with no sharps or flats is just "Staff with the notes."
function keyPhrase(keyFifths: number): string {
  const count = Math.abs(keyFifths)
  if (keyFifths === 0 || count >= COUNT_NUMBER_WORDS.length) return 'Staff with the notes.'
  const sharps = keyFifths > 0
  const letters = (sharps ? SHARP_ORDER : FLAT_ORDER).slice(0, count).map((letter) => `${letter} ${sharps ? 'sharp' : 'flat'}`)
  const names =
    letters.length === 1 ? letters[0] : `${letters.slice(0, -1).join(', ')} and ${letters[letters.length - 1]}`
  const noun = sharps ? 'sharp' : 'flat'
  const how = count === 1 ? `one ${noun}` : `${COUNT_NUMBER_WORDS[count]} ${noun}s`
  return `Staff with ${how} at the start, ${names}, and the notes.`
}

// "Right hand: four eighth notes on C4, then a rest. Left hand: ..." Notes in the order they are played.
export function staffInWords(notes: StaffNotes, keyFifths = 0): string {
  const part = (hand: 'right' | 'left'): string | undefined => {
    const mine = notes.filter((n) => n.hand === hand)
    return mine.length > 0 ? `${hand === 'right' ? 'Right hand' : 'Left hand'}: ${handPhrase(mine)}.` : undefined
  }
  return [keyPhrase(keyFifths), part('right'), part('left')].filter(Boolean).join(' ')
}

// Puts the letter of each pitched note under it, as a lyric. A lyric goes last inside its note.
export function withLetters(xml: string): string {
  return xml.replace(/<note>[\s\S]*?<\/note>/g, (note) => {
    const step = /<step>([A-G])<\/step>/.exec(note)?.[1]
    if (!step) return note
    const sharp = /<alter>1<\/alter>/.test(note) ? '♯' : ''
    return note.replace('</note>', `<lyric><text>${step}${sharp}</text></lyric></note>`)
  })
}

const readToken = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// OSMD leaves empty room around the music. Crop the drawing to what is on it, so the box is as small as the staff.
function fitToContent(host: HTMLElement): void {
  try {
    const svg = host.querySelector('svg')
    if (!svg || typeof svg.getBBox !== 'function') return
    const pad = 8
    const b = svg.getBBox()
    if (b.width === 0 || b.height === 0) return
    svg.setAttribute('viewBox', `${b.x - pad} ${b.y - pad} ${b.width + 2 * pad} ${b.height + 2 * pad}`)
    svg.setAttribute('width', String(b.width + 2 * pad))
    svg.setAttribute('height', String(b.height + 2 * pad))
  } catch {
    // Without the crop the staff is still right, only taller.
  }
}

export default function MiniStaff({
  notes,
  letters = false,
  keyFifths = 0
}: {
  notes: StaffNotes
  letters?: boolean
  keyFifths?: number
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<Status>('drawing')
  const song = useMemo(() => lessonSong(notes, keyFifths), [notes, keyFifths])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    let drawn: { clear: () => void } | undefined
    setStatus('drawing')
    const run = async (): Promise<void> => {
      try {
        const { OpenSheetMusicDisplay: Osmd } = await import('opensheetmusicdisplay')
        if (cancelled) return
        const made = songToMusicXml(song, { hideTempo: true }).xml
        const xml = letters ? withLetters(made) : made
        const instance = new Osmd(host, {
          backend: 'svg',
          autoResize: false,
          drawTitle: false,
          drawSubtitle: false,
          drawComposer: false,
          drawPartNames: false,
          autoBeam: true,
          followCursor: false,
          defaultColorMusic: readToken('--text')
        })
        drawn = instance
        await instance.load(xml)
        if (cancelled) return
        instance.render()
        fitToContent(host)
        setStatus('ready')
      } catch {
        if (!cancelled) setStatus('failed')
      }
    }
    void run()
    return () => {
      cancelled = true
      try {
        drawn?.clear()
      } catch {
        // Nothing to clear.
      }
      host.replaceChildren()
    }
  }, [song, letters])

  return (
    <div className={styles.staff} data-mini-staff={status}>
      {/* The labelled image is this wrapper. OSMD draws into the hidden host inside it, so a screen reader says only the label. */}
      <div {...(status === 'ready' ? { role: 'img', 'aria-label': staffInWords(notes, keyFifths) } : {})}>
        <div ref={hostRef} aria-hidden="true" />
      </div>
      {status === 'drawing' ? <p className={styles.note}>Drawing the notes…</p> : null}
      {status === 'failed' ? (
        <p className={styles.note}>{COULD_NOT_DRAW}</p>
      ) : null}
    </div>
  )
}
