import { useEffect, useRef, useState } from 'react'
import type { MidiEvent, MidiStatusReply } from '../../../shared/audio'
import {
  addNote,
  barRange,
  buildDraft,
  canRedo,
  canUndo,
  createHistory,
  deleteNote,
  lengthName,
  lengthWithBeats,
  namedLength,
  notesOfLine,
  nudgePitch,
  pushHistory,
  redoDraft,
  setHand,
  setPitch,
  soundingAtBeat,
  stepDuration,
  undoDraft,
  unsureNotes,
  type Draft,
  type History,
  type PlacedReading,
  type Sounding
} from '../../../shared/review'
import { noteName } from '../../../shared/noteName'
import { DEFAULT_SCAN_TITLE, MAX_SONG_TEXT } from '../../../shared/scans'
import type { Hand, Note } from '../../../shared/song'
import { songEventsPlan } from '../falling/songEvents'
import { SongClock } from '../falling/clock'
import { beatToSeconds, secondsToBeat, songNotesInSeconds } from '../../../shared/songTime'
import BackLink from './BackLink'
import LineStaff from './LineStaff'
import styles from './Review.module.css'
import { SOUND_OFF, soundIsRunning } from './playState'

const SAVE_AFTER_MS = 500
const NOT_OPENED = 'The notes could not be opened.'
const NO_PICTURE = 'The picture of this line could not be opened.'

// "The video at 1:12": the time in the video, as minutes and seconds.
function videoTimeWords(timeS: number): string {
  const whole = Math.max(0, Math.floor(timeS))
  return `The video at ${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
// From this width the editor sticks to the top of the notes column (see Review.module.css).
const STICKY_EDITOR_QUERY = '(min-width: 1000px)'
const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// What the screen plays: this line, the whole song, or one bar.
type Scope = 'line' | 'song' | { bar: number }
const scopeKey = (scope: Scope): string => (typeof scope === 'string' ? scope : `bar:${scope.bar}`)

const NOTE_BASES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

// "C#4", "Bb3" or "d5" as a MIDI number, or undefined when it is not a note name.
export function pitchFromName(input: string): number | undefined {
  const match = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(input.trim())
  if (!match) return undefined
  const sharp = match[2] === '#' || match[2] === '♯' ? 1 : match[2] === '' ? 0 : -1
  return (Number(match[3]) + 1) * 12 + NOTE_BASES[match[1].toUpperCase()] + sharp
}

const lengthWords = (beats: number): string =>
  namedLength(beats) === undefined ? lengthName(beats) : `${lengthName(beats)} note`
const handWord = (hand: Hand): string => (hand === 'right' ? 'right hand' : 'left hand')

// The title box stays empty (and asks for a name) while the title is still the placeholder the app gave.
const shownTitle = (title: string): string => (title === DEFAULT_SCAN_TITLE ? '' : title)

function chipLabel(note: Note, flats: boolean): string {
  const parts = [noteName(note.pitch, flats), lengthWords(note.duration), handWord(note.hand)]
  if (note.finger !== undefined) parts.push(`finger ${note.finger}`)
  if ((note.confidence ?? 1) < 1) parts.push('to check')
  return parts.join(', ')
}

// The draft as it is saved: with the title and composer from the fields.
function withText(draft: Draft, title: string, composer: string): Draft {
  const song = { ...draft.song, title: title.trim() || DEFAULT_SCAN_TITLE }
  const trimmed = composer.trim()
  if (trimmed) song.composer = trimmed
  else delete song.composer
  return { ...draft, song }
}

type SaveReply = { ok: true } | { ok: false; error: string }

interface Saved {
  present: Draft
  title: string
  composer: string
}

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)

// Listens for keys on the whole window while it is shown.
// It subscribes once and always calls the newest handler.
function Keys({ onKey }: { onKey: (event: KeyboardEvent) => void }): null {
  const latest = useRef(onKey)
  useEffect(() => {
    latest.current = onKey
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => latest.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
  return null
}

// Listens to the piano's keys while it is shown. Only the screen's "Play the correct key" state shows it.
function PianoKeys({ onKeys }: { onKeys: (events: MidiEvent[]) => void }): null {
  const latest = useRef(onKeys)
  useEffect(() => {
    latest.current = onKeys
  })
  useEffect(() => window.pianoLearner.midi.onEvents((events) => latest.current(events)), [])
  return null
}

const WAITING_HELP = 'Waiting for your key. Press the correct key on your piano, or press Esc to cancel.'
const COULD_NOT_START = 'The song could not start.'

export default function Review({ scanId }: { scanId: string }) {
  const [phase, setPhase] = useState<'loading' | 'empty' | 'ready'>('loading')
  const [isVideo, setIsVideo] = useState(false)
  const [history, setHistory] = useState<History<Draft> | null>(null)
  const [title, setTitle] = useState('')
  const [composer, setComposer] = useState('')
  const [lineIndex, setLineIndex] = useState(0)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  // The blob address of each line picture, by "page:line" (null when it could not be opened).
  const [pictures, setPictures] = useState<Record<string, string | null>>({})
  // The video picture of each line of a video song, by line index (null when the video is not there any more).
  const [videoPictures, setVideoPictures] = useState<Record<number, { url: string; words: string } | null>>({})
  const videoAsked = useRef(new Set<number>())

  const alive = useRef(true)
  const urls = useRef(new Set<string>())
  const asked = useRef(new Set<string>())
  // What was last saved (null: nothing yet), and what is waiting for the timer.
  const lastSaved = useRef<Saved | null>(null)
  const pending = useRef<Saved | null>(null)
  const inFlight = useRef(0)
  const queue = useRef<Promise<SaveReply>>(Promise.resolve({ ok: true }))
  // What to focus after the next draw: a CSS selector inside the panel.
  const focusSelector = useRef<string | undefined>(undefined)
  const host = useRef<HTMLElement>(null)
  const editorSlot = useRef<HTMLDivElement>(null)

  // "Play the correct key": the note it waits for (it only counts while that note is selected), and the piano.
  const [waitingFor, setWaitingFor] = useState<string | undefined>(undefined)
  const [piano, setPiano] = useState<MidiStatusReply | undefined>(undefined)
  const taken = useRef(false)
  // Listening: what the engine plays now. `session` changes on every start and stop, so a late answer is ignored.
  const [listening, setListening] = useState<string | undefined>(undefined)
  // What sounds now, from the song clock. It only changes when a note starts or ends, never every frame.
  const [now, setNow] = useState<Sounding | undefined>(undefined)
  const clock = useRef(new SongClock())
  const latestSong = useRef<Draft | undefined>(undefined)
  const lastNowKey = useRef('')
  const session = useRef(0)
  const soundOn = useRef(false)
  const endTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Stops the engine song and the timer that ends it. Silent when nothing plays.
  const stopSound = (): void => {
    session.current++
    clearTimeout(endTimer.current)
    endTimer.current = undefined
    clock.current.pause()
    setListening(undefined)
    if (!soundOn.current) return
    soundOn.current = false
    window.pianoLearner.song.stop().then(
      () => undefined,
      () => undefined
    )
  }

  // Leaving the screen stops the sound.
  useEffect(() => {
    return () => {
      // A counter, not a node: the latest value is wanted here, so a late answer cannot start sound after leaving.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      session.current++
      clearTimeout(endTimer.current)
      if (soundOn.current) {
        soundOn.current = false
        window.pianoLearner.song.stop().then(
          () => undefined,
          () => undefined
        )
      }
    }
  }, [])

  // While the engine plays, the song clock says which notes sound. It is only read here, one frame at a time.
  useEffect(() => {
    if (!listening) return
    let raf = 0
    const tick = (): void => {
      const draftNow = latestSong.current
      if (draftNow) {
        const beat = secondsToBeat(draftNow.song.tempos, clock.current.nowSeconds())
        const at = soundingAtBeat(draftNow.song, beat)
        const key = `${at.ids.join(',')}|${at.bar}|${at.newestStart}`
        if (key !== lastNowKey.current) {
          lastNowKey.current = key
          setNow(at)
          // The list shows one line, so it moves to the line of the note that sounds.
          if (at.newestStart !== undefined) {
            const start = at.newestStart
            const to = draftNow.lines.findIndex((l) => start >= l.startBeat && start < l.endBeat)
            if (to >= 0) setLineIndex(to)
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [listening])

  // Is the piano connected? Checked now and every 2 seconds, as on the Play screen.
  useEffect(() => {
    if (phase !== 'ready') return
    let cancelled = false
    const ask = (): void => {
      const show = (reply: MidiStatusReply): void => {
        if (!cancelled) setPiano(reply)
      }
      window.pianoLearner.midi.status().then(show, () => show({ ok: false, error: 'The piano did not answer.' }))
    }
    ask()
    const timer = setInterval(ask, 2000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [phase])

  // Opens the saved draft, or builds one from what Claude read.
  useEffect(() => {
    alive.current = true
    void (async () => {
      try {
        const saved = await window.pianoLearner.scans.review(scanId)
        if (!alive.current) return
        // A scan read from a video has no pages to read again and no sheet picture.
        const fromVideo = saved.ok && saved.video === true
        setIsVideo(fromVideo)
        if (saved.ok && saved.draft && saved.draft.lines.length > 0) {
          lastSaved.current = {
            present: saved.draft,
            title: shownTitle(saved.draft.song.title),
            composer: saved.draft.song.composer ?? ''
          }
          open(saved.draft)
          return
        }
        if (fromVideo) {
          setMessage(NOT_OPENED)
          setPhase('empty')
          return
        }
        const result = await window.pianoLearner.scanner.result(scanId)
        if (!alive.current) return
        const readings: PlacedReading[] = []
        if (result.ok && result.result) {
          for (const entry of result.result.lines) {
            if (entry.status === 'ok' && entry.reading) {
              readings.push({ page: entry.page, line: entry.line, reading: entry.reading })
            }
          }
        }
        readings.sort((a, b) => a.page - b.page || a.line - b.line)
        const draft =
          readings.length > 0
            ? buildDraft(readings, {
                id: crypto.randomUUID(),
                title: DEFAULT_SCAN_TITLE,
                fileName: DEFAULT_SCAN_TITLE
              })
            : undefined
        if (draft && draft.lines.length > 0) open(draft)
        else setPhase('empty')
      } catch (error) {
        console.error('The review could not be opened:', error)
        if (alive.current) {
          setMessage(NOT_OPENED)
          setPhase('empty')
        }
      }
    })()
    function open(draft: Draft): void {
      setHistory(createHistory(draft))
      setTitle(shownTitle(draft.song.title))
      setComposer(draft.song.composer ?? '')
      setPhase('ready')
    }
    const ownUrls = urls.current
    return () => {
      alive.current = false
      for (const url of ownUrls) URL.revokeObjectURL(url)
      ownUrls.clear()
    }
  }, [scanId])

  // Saves what is waiting. Saves go one after another, so an older save that fails can never land after a newer
  // one. Gives the reply of the last save, so Save to my songs can wait for it.
  const flush = (): Promise<SaveReply> => {
    const wanted = pending.current
    if (!wanted) return queue.current
    pending.current = null
    const before = lastSaved.current
    lastSaved.current = wanted
    const draft = withText(wanted.present, wanted.title, wanted.composer)
    const run = async (): Promise<SaveReply> => {
      let reply: SaveReply
      try {
        reply = await window.pianoLearner.scans.saveReview(scanId, draft)
      } catch (error) {
        console.error('The review could not be saved:', error)
        reply = { ok: false, error: 'The review could not be saved.' }
      }
      if (!reply.ok) {
        // Keep it waiting, so the next change or Save tries again, unless something newer was already sent.
        if (lastSaved.current === wanted) {
          lastSaved.current = before
          if (pending.current === null) pending.current = wanted
        }
        if (alive.current) setMessage(reply.error)
      }
      return reply
    }
    // With nothing in flight the save is sent at once (so a closing window still sends it), else it waits its turn.
    const task = inFlight.current === 0 ? run() : queue.current.then(run)
    inFlight.current++
    queue.current = task.then((reply) => {
      inFlight.current--
      return reply
    })
    return queue.current
  }

  // Every change is saved 500 ms after the last one. Going back to what is already saved saves nothing.
  const present = history?.present
  useEffect(() => {
    latestSong.current = present
  })
  useEffect(() => {
    if (!present) return
    const last = lastSaved.current
    if (last && last.present === present && last.title === title && last.composer === composer) {
      pending.current = null
      return
    }
    pending.current = { present, title, composer }
    const timer = setTimeout(() => void flush(), SAVE_AFTER_MS)
    return () => clearTimeout(timer)
    // flush only uses refs and the scan id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present, title, composer])

  // Leaving the screen, or closing the window, saves a change that is still waiting.
  useEffect(() => {
    const closing = (): void => void flush()
    window.addEventListener('pagehide', closing)
    window.addEventListener('beforeunload', closing)
    return () => {
      window.removeEventListener('pagehide', closing)
      window.removeEventListener('beforeunload', closing)
      void flush()
    }
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  // The bar and the note that sound are kept in view, without smooth scrolling when the user wants less motion.
  const soundingBar = listening ? now?.bar : undefined
  const soundingKey = listening ? (now?.ids.join(',') ?? '') : ''
  useEffect(() => {
    if (soundingBar === undefined) return
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
    const root = host.current
    const bar = root?.querySelector<HTMLElement>('section[data-bar][data-sounding]')
    const chipNow = root?.querySelector<HTMLElement>('button[data-chip][data-sounding]')
    bar?.scrollIntoView?.({ block: 'nearest', behavior })
    chipNow?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior })
  }, [soundingBar, soundingKey])

  // The editor sticks to the top, so the page keeps room that high above what it scrolls to: a note chosen with the
  // arrow keys, or the one that sounds, is then never hidden under the editor. The CSS reads the number.
  useEffect(() => {
    if (phase !== 'ready') return
    const slot = editorSlot.current
    if (!slot) return
    const root = document.documentElement
    const update = (): void => {
      const stuck = typeof window.matchMedia === 'function' && window.matchMedia(STICKY_EDITOR_QUERY).matches
      root.style.setProperty('--review-editor-height', `${stuck ? Math.ceil(slot.getBoundingClientRect().height) : 0}px`)
    }
    root.dataset.reviewEditor = ''
    update()
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : undefined
    watcher?.observe(slot)
    window.addEventListener('resize', update)
    return () => {
      watcher?.disconnect()
      window.removeEventListener('resize', update)
      root.style.removeProperty('--review-editor-height')
      delete root.dataset.reviewEditor
    }
  }, [phase])

  // The picture of the line shown.
  const span = present?.lines[lineIndex]
  const pictureKey = span ? `${span.page}:${span.line}` : undefined
  useEffect(() => {
    if (isVideo || !span || !pictureKey || asked.current.has(pictureKey)) return
    asked.current.add(pictureKey)
    void (async () => {
      let url: string | null = null
      try {
        const reply = await window.pianoLearner.scans.lineImage(scanId, span.page - 1, span.line - 1)
        if (reply.ok && alive.current) {
          url = URL.createObjectURL(new Blob([new Uint8Array(reply.data)], { type: 'image/png' }))
          urls.current.add(url)
        }
      } catch (error) {
        console.error('The line picture could not be opened:', error)
      }
      if (alive.current) setPictures((old) => ({ ...old, [pictureKey]: url }))
    })()
  }, [scanId, span, pictureKey, isVideo])

  // The video picture of the line shown, for a video song: the video at the start of the line. When the video is
  // gone (the app was closed since), there is simply no picture.
  useEffect(() => {
    if (!isVideo || !span || videoAsked.current.has(lineIndex)) return
    videoAsked.current.add(lineIndex)
    const index = lineIndex
    void (async () => {
      let found: { url: string; words: string } | null = null
      try {
        const reply = await window.pianoLearner.video.frameForScan({ scanId, beat: span.startBeat })
        if (reply.ok && alive.current) {
          const url = URL.createObjectURL(new Blob([new Uint8Array(reply.data)], { type: 'image/jpeg' }))
          urls.current.add(url)
          found = { url, words: videoTimeWords(reply.timeS) }
        }
      } catch (error) {
        console.error('The video picture could not be opened:', error)
      }
      if (alive.current) setVideoPictures((old) => ({ ...old, [index]: found }))
    })()
  }, [scanId, span, lineIndex, isVideo])

  // Moves keyboard focus to the note chosen with the arrow keys, or to the neighbour of a deleted note.
  useEffect(() => {
    if (focusSelector.current === undefined) return
    host.current?.querySelector<HTMLElement>(focusSelector.current)?.focus()
    focusSelector.current = undefined
  })

  if (phase === 'loading') {
    return (
      <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="review-title">
          Check the notes
        </h1>
        <div className={styles.actions}>
          <BackLink to={isVideo ? '#/' : `#/scan/${scanId}/read`}>{isVideo ? 'Back to your songs' : 'Back to reading'}</BackLink>
        </div>
      </div>
        <p className={styles.note}>Opening the notes…</p>
      </main>
    )
  }
  if (phase === 'empty' || !history) {
    return (
      <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="review-title">
          Check the notes
        </h1>
        <div className={styles.actions}>
          <BackLink to={isVideo ? '#/' : `#/scan/${scanId}/read`}>{isVideo ? 'Back to your songs' : 'Back to reading'}</BackLink>
        </div>
      </div>
        <section className={styles.panel}>
          <p className={styles.note} role="status">
            {message || 'No notes were read yet. Read the music first, then come back here to check the notes.'}
          </p>
          <div className={styles.controls}>
            {isVideo ? (
              <a href="#/" className="button">
                Back to your songs
              </a>
            ) : (
              <a href={`#/scan/${scanId}/read`} className="button">
                Go to Read the music
              </a>
            )}
          </div>
        </section>
      </main>
    )
  }

  const draft = history.present
  const flats = draft.song.keyFifths < 0
  const groups = notesOfLine(draft, lineIndex)
  const flat = groups.flatMap((g) => [...g.right, ...g.left])
  const selected = draft.song.notes.find((n) => n.id === selectedId)
  const problems = unsureNotes(draft)
  const picture = pictureKey ? pictures[pictureKey] : undefined
  const videoPicture = videoPictures[lineIndex]

  // Gives the change to the history, or says nothing changed.
  const change = (next: Draft, nowSelected?: string): void => {
    if (next === draft) {
      setMessage('That cannot go any further.')
      return
    }
    setHistory(pushHistory(history, next))
    setMessage('')
    if (nowSelected !== undefined) setSelectedId(nowSelected)
  }

  const select = (id: string, fromKeyboard = false): void => {
    setWaitingFor(undefined)
    setSelectedId(id)
    if (fromKeyboard) focusSelector.current = `[data-note-id="${id}"]`
  }

  const undo = (): void => {
    if (!canUndo(history)) return
    setHistory(undoDraft(history))
    setMessage('Undid the last change.')
  }
  const redo = (): void => {
    if (!canRedo(history)) return
    setHistory(redoDraft(history))
    setMessage('Redid the change.')
  }

  const remove = (): void => {
    if (!selected) return
    const at = flat.findIndex((n) => n.id === selected.id)
    const neighbour = flat[at + 1] ?? flat[at - 1]
    const next = deleteNote(draft, selected.id)
    if (next === draft) return
    setHistory(pushHistory(history, next))
    setSelectedId(neighbour?.id)
    // The Delete button goes away with the note, so focus moves to the neighbour, or to "Add a note" of the bar.
    const bar = groups.find((g) => [...g.right, ...g.left].some((n) => n.id === selected.id))
    focusSelector.current = neighbour
      ? `[data-note-id="${neighbour.id}"]`
      : `[data-add-measure="${bar?.measure ?? groups[0]?.measure ?? 0}"]`
    setMessage(`Deleted ${noteName(selected.pitch, flats)}. Undo brings it back.`)
  }

  const setName = (value: string): void => {
    if (!selected) return
    const midi = pitchFromName(value)
    if (midi === undefined) {
      setMessage(`“${value.trim()}” is not a note name. Try C4 or F♯3.`)
      return
    }
    const next = setPitch(draft, selected.id, midi)
    if (next === draft && midi !== selected.pitch) setMessage('That note is outside the piano.')
    else change(next)
  }

  const add = (measure: number): void => {
    const group = groups.find((g) => g.measure === measure)
    const inThisBar = selected && group && [...group.right, ...group.left].some((n) => n.id === selected.id)
    const result = addNote(draft, inThisBar && selected ? { afterId: selected.id } : { measure, hand: 'right' })
    if (result.id === undefined) {
      setMessage('A note could not be added there.')
      return
    }
    setHistory(pushHistory(history, result.draft))
    setSelectedId(result.id)
    setMessage('Added a note. Change its pitch and length below.')
  }

  // Jumps to the next or previous note Claude was not sure about, across lines, and wraps around.
  const jump = (direction: 1 | -1): void => {
    if (problems.length === 0) return
    const at = problems.findIndex((p) => p.note.id === selectedId)
    let target = problems[direction === 1 ? 0 : problems.length - 1]
    if (at >= 0) {
      target = problems[(at + direction + problems.length) % problems.length]
    } else if (selected) {
      const after = problems.find((p) => p.note.start > selected.start)
      const before = [...problems].reverse().find((p) => p.note.start < selected.start)
      target = (direction === 1 ? after : before) ?? target
    }
    if (target.lineIndex >= 0) setLineIndex(target.lineIndex)
    select(target.note.id)
    // The status line says where the note is, since the picture and the list change under the user's eyes.
    const line = target.lineIndex >= 0 ? target.lineIndex : lineIndex
    const bar = draft.song.measures.reduce((found, m, i) => (m.start <= target.note.start ? i : found), 0)
    setMessage(`Line ${line + 1}, bar ${bar + 1}: ${chipLabel(target.note, flats)}.`)
  }

  const goToLine = (index: number): void => {
    setWaitingFor(undefined)
    setLineIndex(index)
    setSelectedId(undefined)
  }

  const waiting = selected !== undefined && waitingFor === selected.id
  // No piano: the button is off and the reason is shown next to it. Not decided until the first answer.
  const noPiano = piano !== undefined && (!piano.ok || !piano.status.connected)

  // Starts or cancels "Play the correct key" on the selected note. Starting stops any song that plays.
  const toggleWaiting = (): void => {
    if (!selected) return
    if (waiting) {
      setWaitingFor(undefined)
      setMessage('Cancelled. The note was not changed.')
      return
    }
    if (noPiano) return
    stopSound()
    taken.current = false
    setWaitingFor(selected.id)
    setMessage('')
  }

  // The next key pressed down replaces the pitch, then the next note to check is selected.
  const onPianoKeys = (events: MidiEvent[]): void => {
    if (!selected || !waiting || taken.current) return
    const key = events.find((e) => e.kind === 'on')
    if (!key) return
    const next = setPitch(draft, selected.id, key.note)
    if (next === draft) {
      setMessage('That key is outside the notes a song can have. Try another key.')
      return
    }
    taken.current = true
    setHistory(pushHistory(history, next))
    setWaitingFor(undefined)
    const rest = unsureNotes(next)
    const target = rest.find((p) => p.note.start > selected.start) ?? rest[0]
    if (target) {
      if (target.lineIndex >= 0) setLineIndex(target.lineIndex)
      setSelectedId(target.note.id)
      setMessage(`Changed to ${noteName(key.note, flats)}. Next note to check selected.`)
    } else {
      setMessage(`Changed to ${noteName(key.note, flats)}. No more notes to check.`)
    }
  }

  // Plays this line (from the start of the line) or the whole song through the engine, as the Play screen does.
  const listenTo = (scope: Scope): void => {
    const mine = ++session.current
    clearTimeout(endTimer.current)
    endTimer.current = undefined
    setWaitingFor(undefined)
    const timed = songNotesInSeconds(draft.song)
    let notes = timed.notes
    // The part to play: the line, or one bar. The song clock starts at the beginning of that part.
    const part = scope === 'line' ? span : typeof scope === 'object' ? barRange(draft.song, scope.bar) : undefined
    let offset = 0
    if (part) {
      const inside = new Set(
        draft.song.notes.filter((n) => n.start >= part.startBeat && n.start < part.endBeat).map((n) => n.id)
      )
      offset = beatToSeconds(draft.song.tempos, part.startBeat)
      notes = notes.filter((n) => inside.has(n.id)).map((n) => ({ ...n, startS: n.startS - offset, endS: n.endS - offset }))
    }
    if (notes.length === 0) {
      setListening(undefined)
      setMessage('There are no notes to listen to.')
      return
    }
    const { events } = songEventsPlan({ notes, maxDurationS: timed.maxDurationS })
    const endMs = events.reduce((most, e) => Math.max(most, e.timeMs), 0)
    const failed = (reason: string): void => {
      if (mine !== session.current) return
      soundOn.current = false
      setListening(undefined)
      setMessage(reason)
    }
    window.pianoLearner.audio.state().then(
      (state) => {
        if (mine !== session.current) return
        if (!soundIsRunning(state)) {
          failed(SOUND_OFF)
          return
        }
        soundOn.current = true
        window.pianoLearner.song.play(events, 0).then(
          (reply) => {
            if (mine !== session.current) return
            if (!reply.ok) {
              failed(reply.error)
              return
            }
            lastNowKey.current = ''
            setNow(undefined)
            clock.current.seek(offset)
            clock.current.play()
            setListening(scopeKey(scope))
            setMessage(
              scope === 'line' ? 'Playing this line.' : scope === 'song' ? 'Playing the whole song.' : `Playing bar ${scope.bar + 1}.`
            )
            // The engine does not say when the song ends, so the screen works it out.
            endTimer.current = setTimeout(() => {
              if (mine !== session.current) return
              endTimer.current = undefined
              soundOn.current = false
              setListening(undefined)
              setMessage('')
            }, endMs + 500)
          },
          () => failed(COULD_NOT_START)
        )
      },
      () => failed(COULD_NOT_START)
    )
  }

  const stop = (): void => {
    if (!listening && !soundOn.current) return
    stopSound()
    setMessage('Stopped.')
  }

  const save = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    setMessage('Saving…')
    const written = await flush()
    if (!written.ok) {
      setMessage(written.error)
      setSaving(false)
      return
    }
    try {
      const reply = await window.pianoLearner.songs.saveReviewed(scanId, title, composer)
      if (reply.ok) {
        window.location.hash = '#/'
        return
      }
      if (alive.current) setMessage(reply.error)
    } catch (error) {
      console.error('The song could not be saved:', error)
      if (alive.current) setMessage('The song could not be saved.')
    }
    if (alive.current) setSaving(false)
  }

  const onKeys = (event: KeyboardEvent): void => {
    // Esc cancels waiting for a key even from inside a field, where it has no other job.
    if (event.key === 'Escape' && waiting) {
      event.preventDefault()
      toggleWaiting()
      return
    }
    if (isTyping(event.target)) return
    const command = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (command && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
    } else if (command && key === 'y') {
      event.preventDefault()
      redo()
    } else if (event.key === 'Delete' && selected) {
      event.preventDefault()
      remove()
    }
  }

  const onListKey = (event: React.KeyboardEvent): void => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
    if (!forward && !back) return
    event.preventDefault()
    if (flat.length === 0) return
    const at = flat.findIndex((n) => n.id === selectedId)
    const to = at < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, at + (forward ? 1 : -1)))
    select(flat[to].id, true)
  }

  const shown = listening ? now : undefined
  const badge = (index: number): number => problems.filter((p) => p.lineIndex === index).length
  const firstTab = flat.some((n) => n.id === selectedId) ? selectedId : flat[0]?.id

  return (
    <main className={styles.screen}>
      <div className={styles.header}>
        <h1 className={styles.title} id="review-title">
          Check the notes
        </h1>
        <div className={styles.actions}>
          <BackLink to={isVideo ? '#/' : `#/scan/${scanId}/read`}>{isVideo ? 'Back to your songs' : 'Back to reading'}</BackLink>
        </div>
      </div>
      <p className={styles.status} role="status">
        {message}
      </p>
      <section className={styles.panel} aria-labelledby="review-title" ref={host}>
        <div className={styles.toolbar}>
          <nav className={styles.strip} aria-label="Lines">
            {draft.lines.map((_, i) => {
              const count = badge(i)
              return (
                <button
                  key={i}
                  type="button"
                  className={`button button-secondary ${styles.lineButton}`}
                  aria-current={i === lineIndex ? 'true' : undefined}
                  onClick={() => goToLine(i)}
                >
                  {`Line ${i + 1}`}
                  {count > 0 ? (
                    <>
                      {' · '}
                      <span className={styles.badge}>{`${count} to check`}</span>
                    </>
                  ) : null}
                </button>
              )
            })}
          </nav>
          <div className={styles.controls}>
            <button
              type="button"
              className="button button-secondary"
              aria-pressed={listening === 'line'}
              onClick={() => listenTo('line')}
            >
              Listen to this line
            </button>
            <button
              type="button"
              className="button button-secondary"
              aria-pressed={listening === 'song'}
              onClick={() => listenTo('song')}
            >
              Listen to the whole song
            </button>
            <button
              type="button"
              className="button button-secondary"
              aria-disabled={!listening}
              onClick={stop}
            >
              Stop
            </button>
          </div>
          <div className={styles.controls}>
            <p className={styles.progress}>Notes to check: {problems.length}</p>
            <button
              type="button"
              className="button button-secondary"
              aria-disabled={problems.length === 0}
              onClick={() => jump(-1)}
            >
              Previous note to check
            </button>
            <button
              type="button"
              className="button button-secondary"
              aria-disabled={problems.length === 0}
              onClick={() => jump(1)}
            >
              Next note to check
            </button>
            <button
              type="button"
              className="button button-secondary"
              aria-disabled={!canUndo(history)}
              onClick={undo}
            >
              Undo
            </button>
            <button
              type="button"
              className="button button-secondary"
              aria-disabled={!canRedo(history)}
              onClick={redo}
            >
              Redo
            </button>
          </div>
        </div>

        <div className={styles.columns}>
          <div className={styles.pictureColumn}>
            {isVideo ? null : (
              <h2 className={styles.heading}>{span ? `Your sheet: page ${span.page}, line ${span.line}` : 'Your sheet'}</h2>
            )}
            {isVideo && videoPicture ? (
              <>
                <img className={styles.picture} src={videoPicture.url} alt={videoPicture.words} loading="lazy" />
                <p className={styles.note}>This is the video at the start of this line. Compare it with the notes marked ?.</p>
              </>
            ) : isVideo ? (
              <p className={styles.note}>
                {videoPicture === null ? 'The picture of the video is not kept after the app is closed.' : 'Opening the picture…'}
              </p>
            ) : picture ? (
              <img
                className={styles.picture}
                src={picture}
                alt={span ? `Line ${span.line} of page ${span.page}` : 'Line'}
              />
            ) : (
              <p className={styles.note}>{picture === null ? NO_PICTURE : 'Opening the picture…'}</p>
            )}
            <h2 className={styles.heading}>{isVideo ? 'The notes the app read from the video' : 'What Claude Code read'}</h2>
            <LineStaff draft={draft} lineIndex={lineIndex} selectedId={selectedId} soundingStart={shown?.newestStart} />
          </div>

          <div className={styles.notesColumn}>
            <div className={styles.editorSlot} ref={editorSlot} data-editor-slot="">
            {selected ? (
              <section className={styles.editor} aria-label="Edit the selected note">
                <h2 className={styles.heading}>
                  Selected note: {noteName(selected.pitch, flats)}, {lengthWithBeats(selected.duration)}, {handWord(selected.hand)}
                </h2>
                <div className={styles.editRow} role="group" aria-label="Pitch">
                  <span className={styles.rowLabel} aria-hidden="true">
                    Pitch
                  </span>
                  <div className={styles.controls}>
                    <button
                      type="button"
                      className={`button button-secondary ${styles.playKey}`}
                      aria-pressed={waiting}
                      aria-disabled={noPiano && !waiting}
                      aria-describedby={noPiano ? 'review-piano-note' : undefined}
                      onClick={toggleWaiting}
                    >
                      Play the correct key
                    </button>
                    <button type="button" className="button button-secondary" onClick={() => change(nudgePitch(draft, selected.id, 1))}>
                      One key up
                    </button>
                    <button type="button" className="button button-secondary" onClick={() => change(nudgePitch(draft, selected.id, -1))}>
                      One key down
                    </button>
                    <button type="button" className="button button-secondary" onClick={() => change(nudgePitch(draft, selected.id, 12))}>
                      Octave up (8 white keys)
                    </button>
                    <button type="button" className="button button-secondary" onClick={() => change(nudgePitch(draft, selected.id, -12))}>
                      Octave down (8 white keys)
                    </button>
                    <label className={styles.nameField}>
                      <span className={styles.fieldLabel}>Type a note name, then press Enter</span>
                      <input
                        key={`${selected.id}:${selected.pitch}`}
                        className={styles.input}
                        defaultValue={noteName(selected.pitch, flats)}
                        spellCheck={false}
                        autoComplete="off"
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') setName(event.currentTarget.value)
                        }}
                      />
                    </label>
                  </div>
                </div>
                {noPiano ? (
                  <p className={styles.note} id="review-piano-note" data-piano-note="">
                    Connect your piano and turn it on to use this.
                  </p>
                ) : null}
                <p
                  className={waiting ? styles.waiting : styles.waitingOff}
                  role="status"
                  aria-live="polite"
                  data-waiting=""
                >
                  {waiting ? <span aria-hidden="true">● </span> : null}
                  {waiting ? WAITING_HELP : ''}
                </p>
                <div className={styles.editRow} role="group" aria-label="Length">
                  <span className={styles.rowLabel} aria-hidden="true">
                    Length
                  </span>
                  <div className={styles.controls}>
                    <button type="button" className="button button-secondary" onClick={() => change(stepDuration(draft, selected.id, -1))}>
                      Shorter
                    </button>
                    <button type="button" className="button button-secondary" onClick={() => change(stepDuration(draft, selected.id, 1))}>
                      Longer
                    </button>
                  </div>
                </div>
                <div className={styles.editRow} role="group" aria-label="Hand">
                  <span className={styles.rowLabel} aria-hidden="true">
                    Hand
                  </span>
                  <div className={styles.controls}>
                    {(['right', 'left'] as const).map((hand) => (
                      <button
                        key={hand}
                        type="button"
                        className={`button button-secondary ${styles.handButton}`}
                        aria-pressed={selected.hand === hand}
                        onClick={() => {
                          if (selected.hand !== hand) change(setHand(draft, selected.id, hand))
                        }}
                      >
                        {hand === 'right' ? 'Right hand' : 'Left hand'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.editRow} role="group" aria-label="Delete">
                  <button type="button" className={`button button-secondary ${styles.deleteButton}`} onClick={remove}>
                    Delete note
                  </button>
                </div>
              </section>
            ) : (
              <p className={styles.note}>Pick a note to change it. You can also use the arrow keys.</p>
            )}
            </div>
            <h2 className={styles.heading}>Notes in this line</h2>
            <p className={styles.note}>
              ? = {isVideo ? 'the app' : 'Claude Code'} was not sure about this note.
              {isVideo ? ' Its start or its length may be a little off, so check it against the video.' : ''} C4 is middle C. A quarter note is 1 beat.
            </p>
            {/* The arrow keys move the selection inside this list. */}
            <div className={styles.bars} role="group" aria-label="Notes" onKeyDown={onListKey}>
              {groups.map((group) => (
                <section
                  key={group.measure}
                  className={styles.bar}
                  aria-label={`Bar ${group.measure + 1}`}
                  data-bar={group.measure}
                  data-sounding={shown?.bar === group.measure ? 'true' : undefined}
                >
                  <h3 className={styles.barTitle}>
                    <span className={styles.soundMark} aria-hidden="true" data-sounding-mark="">
                      ▶
                    </span>
                    Bar {group.measure + 1}
                  </h3>
                  {(['right', 'left'] as const).map((hand) => {
                    const notes = hand === 'right' ? group.right : group.left
                    return (
                      <div key={hand} className={styles.row} data-hand={hand}>
                        <h4 className={styles.handTitle}>{hand === 'right' ? 'Right hand' : 'Left hand'}</h4>
                        <div className={styles.chips}>
                          {notes.length === 0 ? <span className={styles.none}>No notes</span> : null}
                          {notes.map((note) => {
                            const unsure = (note.confidence ?? 1) < 1
                            return (
                              <button
                                key={note.id}
                                type="button"
                                data-chip=""
                                data-note-id={note.id}
                                data-hand={note.hand}
                                data-unsure={unsure ? 'true' : undefined}
                                data-sounding={shown?.ids.includes(note.id) ? 'true' : undefined}
                                className={styles.chip}
                                aria-label={chipLabel(note, flats)}
                                aria-pressed={note.id === selectedId}
                                tabIndex={note.id === firstTab ? 0 : -1}
                                onClick={() => select(note.id)}
                              >
                                <span className={styles.soundMark} aria-hidden="true" data-sounding-mark="">
                                  ▶
                                </span>
                                <span className={styles.chipName}>{noteName(note.pitch, flats)}</span>
                                <span className={styles.chipLength}>{lengthName(note.duration)}</span>
                                {note.finger !== undefined ? (
                                  <span className={styles.chipLength}>finger {note.finger}</span>
                                ) : null}
                                {unsure ? <span className={styles.unsure}>?</span> : null}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                  <div className={styles.controls}>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-label={`Listen to this bar, bar ${group.measure + 1}`}
                      aria-pressed={listening === scopeKey({ bar: group.measure })}
                      onClick={() => listenTo({ bar: group.measure })}
                    >
                      Listen to this bar
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-label={`Add a note, bar ${group.measure + 1}`}
                      data-add-measure={group.measure}
                      onClick={() => add(group.measure)}
                    >
                      Add a note
                    </button>
                  </div>
                </section>
              ))}
            </div>

          </div>
        </div>

        <div className={styles.saveRow}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Title</span>
            <input
              className={styles.input}
              aria-label="Title"
              placeholder="Name this song"
              value={title}
              maxLength={MAX_SONG_TEXT}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Composer</span>
            <input
              className={styles.input}
              aria-label="Composer"
              value={composer}
              maxLength={MAX_SONG_TEXT}
              onChange={(event) => setComposer(event.target.value)}
            />
          </label>
          <button type="button" className="button" aria-disabled={saving} onClick={() => void save()}>
            Save to my songs
          </button>
        </div>
      </section>
      {/* Ctrl+Z, Ctrl+Y and Delete anywhere on the screen, except inside a text field (which has its own). */}
      <Keys onKey={onKeys} />
      {/* Listens to the piano only while the screen waits for a key. */}
      {waiting ? <PianoKeys onKeys={onPianoKeys} /> : null}
    </main>
  )
}
