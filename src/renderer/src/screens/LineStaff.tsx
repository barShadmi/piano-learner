// The notes Claude Code read for one line, drawn as a small read-only staff under the line picture.
// It only draws: no sound, no clock. It draws again a moment after the notes change, and never blocks the screen.
// Two cursors mark places on it: a band on the selected note and a thin line on the note that sounds.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Cursor, OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { lineSong, type Draft } from '../../../shared/review'
import { songToMusicXml } from '../../../shared/song/toMusicXml'
import { stepAtBeat } from '../sheet/cursorSteps'
import styles from './LineStaff.module.css'

type Status = 'drawing' | 'ready' | 'failed'

// Wait this long after the last change before drawing again.
const REDRAW_DELAY_MS = 250
const RESIZE_DELAY_MS = 250
const NOTHING_TO_DRAW = 'No notes to draw on this line.'
const COULD_NOT_DRAW = 'The notes could not be drawn as a staff.'

const readToken = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// Puts a cursor on step `step` (the nth place where something starts), or hides it.
function place(cursor: Cursor | undefined, step: number | undefined): void {
  if (!cursor) return
  try {
    if (step === undefined) {
      cursor.hide()
      return
    }
    cursor.show()
    cursor.reset()
    for (let i = 0; i < step; i++) cursor.next()
  } catch {
    // A cursor that cannot move only loses its mark.
  }
}

interface Props {
  draft: Draft
  lineIndex: number
  /** The selected note, if it is in this line it is marked. */
  selectedId?: string
  /** The song beat of the note that sounds now (the newest start), or undefined. */
  soundingStart?: number
}

export default function LineStaff({ draft, lineIndex, selectedId, soundingStart }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<Status>('drawing')
  const [width, setWidth] = useState('')
  const song = useMemo(() => lineSong(draft, lineIndex), [draft, lineIndex])
  const span = draft.lines[lineIndex]
  // What is drawn now: the song, after the short wait. A new line is drawn at once.
  const [drawn, setDrawn] = useState<{ song: typeof song; line: number }>({ song, line: lineIndex })
  const onsets = useRef<number[]>([])
  const cursors = useRef<Cursor[]>([])
  // Counts finished drawings, so the marks are put on again after each.
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const timer = setTimeout(
      () => setDrawn((old) => (old.song === song && old.line === lineIndex ? old : { song, line: lineIndex })),
      drawn.line === lineIndex ? REDRAW_DELAY_MS : 0
    )
    return () => clearTimeout(timer)
    // `drawn.line` only decides how long to wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song, lineIndex])

  // Watch the width (debounced) and the theme, so the music is drawn again.
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = (): void => setWidth(`${Math.round(wrap.clientWidth)}|${document.documentElement.dataset.theme ?? ''}`)
    update()
    const later = (): void => {
      clearTimeout(timer)
      timer = setTimeout(update, RESIZE_DELAY_MS)
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : undefined
    resize?.observe(wrap)
    const theme = new MutationObserver(later)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      clearTimeout(timer)
      resize?.disconnect()
      theme.disconnect()
    }
  }, [])

  // The drawing that is on the screen now. A new one is made out of sight and swapped in when it is ready,
  // so the old one stays and the column does not jump.
  const committed = useRef<{ osmd: OpenSheetMusicDisplay; stage: HTMLElement } | undefined>(undefined)

  const removeDrawing = (): void => {
    const old = committed.current
    committed.current = undefined
    cursors.current = []
    if (!old) return
    for (const cursor of old.osmd.cursors ?? []) {
      try {
        cursor.Dispose()
      } catch {
        // Nothing to remove.
      }
    }
    try {
      old.osmd.clear()
    } catch {
      // Nothing to clear.
    }
    old.stage.remove()
  }

  useEffect(() => {
    const host = hostRef.current
    const lineSongNow = drawn.song
    if (!host) return
    if (!lineSongNow) {
      // A line with nothing to draw shows no old picture.
      removeDrawing()
      return
    }
    if (width === '') return
    let cancelled = false
    let pending: { osmd: OpenSheetMusicDisplay; stage: HTMLElement } | undefined
    if (!committed.current) setStatus('drawing')

    const run = async (): Promise<void> => {
      try {
        const { OpenSheetMusicDisplay: Osmd } = await import('opensheetmusicdisplay')
        if (cancelled) return
        const { xml, onsets: found } = songToMusicXml(lineSongNow)
        const stage = document.createElement('div')
        stage.style.cssText = 'position:absolute;top:0;left:0;width:100%;visibility:hidden'
        host.append(stage)
        const instance = new Osmd(stage, {
          backend: 'svg',
          autoResize: false,
          drawTitle: false,
          drawSubtitle: false,
          drawComposer: false,
          drawPartNames: false,
          followCursor: false,
          defaultColorMusic: readToken('--text'),
          cursorsOptions: [
            { type: 0, color: readToken('--accent'), alpha: 0.25, follow: false },
            { type: 1, color: readToken('--text'), alpha: 0.9, follow: false }
          ]
        })
        pending = { osmd: instance, stage }
        instance.EngravingRules.PageTopMargin = 0
        instance.EngravingRules.PageTopMarginNarrow = 0
        await instance.load(xml)
        if (cancelled) return
        instance.render()
        // Ready: the old drawing goes and the new one takes its place.
        removeDrawing()
        stage.style.cssText = ''
        committed.current = pending
        pending = undefined
        onsets.current = found
        cursors.current = [...instance.cursors]
        setStatus('ready')
        setVersion((v) => v + 1)
      } catch {
        if (!cancelled) setStatus('failed')
      }
    }
    void run()

    return () => {
      cancelled = true
      // A drawing that was not finished is thrown away; the one on the screen stays.
      if (pending) {
        for (const cursor of pending.osmd.cursors ?? []) {
          try {
            cursor.Dispose()
          } catch {
            // Nothing to remove.
          }
        }
        try {
          pending.osmd.clear()
        } catch {
          // Nothing to clear.
        }
        pending.stage.remove()
      }
    }
  }, [drawn, width])

  // Leaving the screen removes the drawing.
  useEffect(() => {
    const host = hostRef.current
    return () => {
      removeDrawing()
      host?.replaceChildren()
    }
  }, [])

  // Where the two marks go: beats inside this line, or undefined when the note is in another line.
  const selected = span && selectedId ? draft.song.notes.find((n) => n.id === selectedId) : undefined
  const inLine = (start: number): boolean => span !== undefined && start >= span.startBeat && start < span.endBeat
  const ready = drawn.line === lineIndex
  const selectedBeat = ready && selected && inLine(selected.start) ? selected.start - span.startBeat : undefined
  const soundingBeat =
    ready && soundingStart !== undefined && inLine(soundingStart) ? soundingStart - span.startBeat : undefined

  // Puts the marks on the drawing: the step is the last place that starts at or before the beat.
  useEffect(() => {
    if (status !== 'ready') return
    const step = (beat: number | undefined): number | undefined =>
      beat === undefined ? undefined : stepAtBeat(onsets.current, beat + 1e-6)
    place(cursors.current[0], step(selectedBeat))
    place(cursors.current[1], step(soundingBeat))
  }, [status, version, selectedBeat, soundingBeat])

  return (
    <div className={styles.staff} ref={wrapRef}>
      <div
        ref={hostRef}
        style={{ position: 'relative' }}
        data-line-staff={status}
        role="img"
        aria-label={`Line ${lineIndex + 1} as a staff, read by Claude Code. The same notes are in the list of notes on this screen.`}
      />
      {song === undefined ? <p className={styles.note}>{NOTHING_TO_DRAW}</p> : null}
      {song !== undefined && status === 'drawing' ? <p className={styles.note}>Drawing the notes…</p> : null}
      {status === 'failed' ? (
        <p className={styles.note} role="status">
          {COULD_NOT_DRAW}
        </p>
      ) : null}
    </div>
  )
}
