import { useEffect, useRef, useState } from 'react'
import type { MidiEvent } from '../../../shared/audio'
import {
  addNote,
  createHistory,
  deleteNote,
  notesOfLine,
  pushHistory,
  redoDraft,
  setPitch,
  undoDraft,
  unsureNotes,
  canRedo,
  canUndo,
  type Draft,
  type History
} from '../../../shared/review'
import { MAX_SONG_TEXT } from '../../../shared/scans'
import ReviewEditor from './ReviewEditor'
import ReviewHeader from './ReviewHeader'
import { Keys, PianoKeys, usePianoStatus } from './ReviewKeys'
import ReviewNotes from './ReviewNotes'
import ReviewPicture from './ReviewPicture'
import ReviewToolbar from './ReviewToolbar'
import SongSettings from './SongSettings'
import page from '../styles/page.module.css'
import styles from './Review.module.css'
import { chipLabel, isTyping, makeNamer, pitchFromName, shownTitle, type Scope } from './reviewHelpers'
import { useListening } from './useListening'
import { useOpenReview } from './useOpenReview'
import { useReviewPictures } from './useReviewPictures'
import { useReviewSave } from './useReviewSave'
import { useStickyEditor } from './useStickyEditor'
import { useVideoSong } from './useVideoSong'

export { pitchFromName }

export default function Review({ scanId }: { scanId: string }) {
  const [phase, setPhase] = useState<'loading' | 'empty' | 'ready'>('loading')
  const [isVideo, setIsVideo] = useState(false)
  const [history, setHistory] = useState<History<Draft> | null>(null)
  const [title, setTitle] = useState('')
  const [composer, setComposer] = useState('')
  const [wantedLine, setLineIndex] = useState(0)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [message, setMessage] = useState('')
  // The draft as it was opened (a video song's settings start from it), and how far the video picture is moved, in beats.
  const [root, setRoot] = useState<Draft | undefined>(undefined)
  const [shift, setShift] = useState(0)
  // What the picture buttons said, shown right under them.
  const [pictureSaid, setPictureSaid] = useState('')

  const alive = useRef(true)
  const urls = useRef(new Set<string>())
  // What to focus after the next draw: a CSS selector inside the panel.
  const focusSelector = useRef<string | undefined>(undefined)
  const host = useRef<HTMLElement>(null)
  const editorSlot = useRef<HTMLDivElement>(null)

  // "Play the correct key": the note it waits for (it only counts while that note is selected), and the piano.
  const [waitingFor, setWaitingFor] = useState<string | undefined>(undefined)
  const piano = usePianoStatus(phase === 'ready')
  const taken = useRef(false)

  const present = history?.present
  // Undo, Redo or new settings can leave fewer lines: the line shown never goes past the last one.
  const lineIndex = Math.max(0, Math.min(wantedLine, (present?.lines.length ?? 1) - 1))
  const span = present?.lines[lineIndex]
  const { markSaved, save, saving } = useReviewSave({ scanId, present, title, composer, alive, setMessage })
  const { listening, shown, listenTo, stop, stopSound } = useListening({ present, span, host, setLineIndex, setMessage, setWaitingFor })

  // A new draft made from the video notes: it takes the place of the draft shown, as one step of the history.
  const replaceDraft = (next: Draft): void => {
    if (!history) return
    setHistory(pushHistory(history, next))
    setSelectedId(undefined)
    setWaitingFor(undefined)
    setLineIndex((index) => Math.min(index, next.lines.length - 1))
  }
  const video = useVideoSong({ scanId, isVideo, root, history, onReplace: replaceDraft })
  const { picture, videoPicture } = useReviewPictures({
    scanId,
    isVideo,
    span,
    alive,
    urls,
    timing: video.pictureTiming,
    shift
  })
  useStickyEditor(phase === 'ready', editorSlot)

  useOpenReview({
    scanId,
    alive,
    urls,
    markSaved,
    onKind: setIsVideo,
    onOpen: (draft) => {
      setHistory(createHistory(draft))
      setRoot(draft)
      setTitle(shownTitle(draft.song.title))
      setComposer(draft.song.composer ?? '')
      setPhase('ready')
    },
    onEmpty: (reason) => {
      if (reason) setMessage(reason)
      setPhase('empty')
    }
  })

  // Moves keyboard focus to the note chosen with the arrow keys, or to the neighbour of a deleted note.
  useEffect(() => {
    if (focusSelector.current === undefined) return
    host.current?.querySelector<HTMLElement>(focusSelector.current)?.focus()
    focusSelector.current = undefined
  })

  // Where the back link goes: a song from a video has no pages to read again.
  const back = isVideo ? { to: '#/', label: 'Back to your songs' } : { to: `#/scan/${scanId}/read`, label: 'Back to reading' }

  if (phase === 'loading') {
    return (
      <main className={page.page}>
        <ReviewHeader back={back} isVideo={isVideo} />
        <p className={styles.note}>Opening the notes…</p>
      </main>
    )
  }
  if (phase === 'empty' || !history) {
    return (
      <main className={page.page}>
        <ReviewHeader back={back} isVideo={isVideo} empty />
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
  const name = makeNamer(draft.song.keyFifths < 0, video.view?.spelling)
  // The black keys the app spelled as flats (video songs): the staff writes them the same way as the list.
  const spelling = video.view?.spelling
  const flatPitches = spelling
    ? [...new Set(draft.song.notes.filter((n) => spelling[n.id] === 'flat').map((n) => n.pitch))].sort((a, b) => a - b)
    : undefined
  const groups = notesOfLine(draft, lineIndex)
  const flat = groups.flatMap((g) => [...g.right, ...g.left])
  const selected = draft.song.notes.find((n) => n.id === selectedId)
  const problems = unsureNotes(draft)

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
    const next = undoDraft(history)
    setHistory(next)
    setLineIndex((index) => Math.min(index, next.present.lines.length - 1))
    setMessage('Undid the last change.')
  }
  const redo = (): void => {
    if (!canRedo(history)) return
    const next = redoDraft(history)
    setHistory(next)
    setLineIndex((index) => Math.min(index, next.present.lines.length - 1))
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
    setMessage(`Deleted ${name(selected.pitch, selected.id)}. Undo brings it back.`)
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
    setMessage(`Line ${line + 1}, bar ${bar + 1}: ${chipLabel(target.note, name)}.`)
  }

  const goToLine = (index: number): void => {
    setWaitingFor(undefined)
    setLineIndex(index)
    setSelectedId(undefined)
  }

  // Moves the picture of the video one beat earlier or later than the start of the line, or back to it.
  const shiftPicture = (change: -1 | 0 | 1): void => {
    const next = change === 0 ? 0 : shift + change
    setShift(next)
    const beats = `${Math.abs(next)} ${Math.abs(next) === 1 ? 'beat' : 'beats'}`
    setPictureSaid(next === 0 ? 'The picture is at the start of the line again.' : `The picture is now ${beats} ${next < 0 ? 'earlier' : 'later'} than the start of the line.`)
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
      setMessage(`Changed to ${name(key.note, selected.id)}. Next note to check selected.`)
    } else {
      setMessage(`Changed to ${name(key.note, selected.id)}. No more notes to check.`)
    }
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
    const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
    if (!forward && !backward) return
    event.preventDefault()
    if (flat.length === 0) return
    const at = flat.findIndex((n) => n.id === selectedId)
    const to = at < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, at + (forward ? 1 : -1)))
    select(flat[to].id, true)
  }

  const badge = (index: number): number => problems.filter((p) => p.lineIndex === index).length
  const firstTab = flat.some((n) => n.id === selectedId) ? selectedId : flat[0]?.id
  const listen = (scope: Scope): void => listenTo(scope)

  return (
    <main className={page.page}>
      <ReviewHeader back={back} isVideo={isVideo} onSave={() => void save()} saving={saving} />
      <p className={page.status} role="status">
        {message}
      </p>
      <section className={styles.panel} aria-labelledby="review-title" ref={host}>
        <ReviewToolbar
          history={history}
          lineIndex={lineIndex}
          badge={badge}
          problems={problems.length}
          listening={listening}
          onLine={goToLine}
          onListen={listen}
          onStop={stop}
          onJump={jump}
          onUndo={undo}
          onRedo={redo}
        />

        {video.view ? (
          <SongSettings
            {...video.view}
            said={video.said}
            pending={video.pending}
            onChange={video.change}
            onKeepTempo={video.keepTempo}
            onReset={video.reset}
            onConfirm={video.confirm}
            onCancel={video.cancel}
          />
        ) : null}

        <div className={styles.columns}>
          <div className={styles.pictureColumn}>
            <ReviewPicture
              draft={draft}
              lineIndex={lineIndex}
              span={span}
              isVideo={isVideo}
              picture={picture}
              videoPicture={videoPicture}
              calibration={video.calibration}
              shift={shift}
              onShift={shiftPicture}
              said={pictureSaid}
              selectedId={selectedId}
              soundingStart={shown?.newestStart}
              flatPitches={flatPitches}
            />
          </div>

          <div className={styles.notesColumn}>
            <div className={styles.editorSlot} ref={editorSlot} data-editor-slot="">
              <ReviewEditor
                draft={draft}
                selected={selected}
                name={name}
                waiting={waiting}
                noPiano={noPiano}
                onToggleWaiting={toggleWaiting}
                onChange={(next) => change(next)}
                onSetName={setName}
                onRemove={remove}
              />
            </div>
            <ReviewNotes
              groups={groups}
              name={name}
              shown={shown}
              selectedId={selectedId}
              firstTab={firstTab}
              listening={listening}
              isVideo={isVideo}
              onSelect={(id) => select(id)}
              onListen={listen}
              onAdd={add}
              onListKey={onListKey}
            />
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
            Save to your songs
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
