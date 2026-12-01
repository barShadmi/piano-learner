// A few notes drawn as a small read-only staff for a lesson step. It only draws: no sound, no clock.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { LessonStep } from '../../../shared/lessons'
import type { Song } from '../../../shared/song'
import { songToMusicXml } from '../../../shared/song/toMusicXml'
import { noteName } from '../keyboard/layout'
import styles from './MiniStaff.module.css'

type StaffNotes = NonNullable<LessonStep['staff']>['notes']
type Status = 'drawing' | 'ready' | 'failed'

const COULD_NOT_DRAW = 'The notes could not be drawn as a staff.'

function lessonSong(notes: StaffNotes): Song {
  return {
    formatVersion: 1,
    id: 'lesson-staff',
    title: 'Lesson',
    keyFifths: 0,
    measures: [{ index: 0, start: 0, timeSignature: { beats: 4, beatUnit: 4 } }],
    tempos: [{ start: 0, bpm: 60 }],
    notes: notes.map((n, i) => ({ id: `n${i}`, pitch: n.pitch, start: n.start, duration: n.duration, hand: n.hand })),
    source: { kind: 'musicxml', fileName: 'lesson' }
  }
}

// "Right hand: C4, D4, E4. Left hand: C3, D3, E3." Notes in the order they are played.
export function staffInWords(notes: StaffNotes): string {
  const part = (hand: 'right' | 'left'): string | undefined => {
    const names = notes
      .filter((n) => n.hand === hand)
      .sort((a, b) => a.start - b.start)
      .map((n) => noteName(n.pitch))
    return names.length > 0 ? `${hand === 'right' ? 'Right hand' : 'Left hand'}: ${names.join(', ')}.` : undefined
  }
  return ['Staff with the notes.', part('right'), part('left')].filter(Boolean).join(' ')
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

export default function MiniStaff({ notes, letters = false }: { notes: StaffNotes; letters?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<Status>('drawing')
  const song = useMemo(() => lessonSong(notes), [notes])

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
      <div
        ref={hostRef}
        {...(status === 'ready' ? { role: 'img', 'aria-label': staffInWords(notes) } : {})}
      />
      {status === 'drawing' ? <p className={styles.note}>Drawing the notes…</p> : null}
      {status === 'failed' ? (
        <p className={styles.note}>{COULD_NOT_DRAW}</p>
      ) : null}
    </div>
          autoBeam: true,
  )
}
