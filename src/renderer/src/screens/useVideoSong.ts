// The song settings of a song read from a video. The scan notes are kept beside the draft, so a change of speed, bar
// length, pickup or key makes the song again from them, without reading the video again. Every run is one step of the
// review's history, so Undo and Redo bring the settings back together with the notes.
import { useEffect, useMemo, useState } from 'react'
import type { Draft, History } from '../../../shared/review'
import type { Song } from '../../../shared/song'
import type { VideoDetails, VideoSettings } from '../../../shared/video'
import {
  keyWords,
  pickupWords,
  runVideoDraft,
  sameBars,
  settingsAreGuess,
  songEdited,
  type VideoBase,
  type VideoRunDraft
} from '../../../shared/videoDraft'
import type { Spelling } from '../../../shared/videoSpelling'

/** What a draft of the history was made from: the run (settings and what it found) and the notes it made. */
interface VideoState {
  run: VideoRunDraft
  baseline: Draft
}

function baseOf(draft: Draft): VideoBase | undefined {
  const { id, title, composer, source } = draft.song
  return source.kind === 'video' ? { id, title, ...(composer === undefined ? {} : { composer }), source } : undefined
}

// The words said after a change, from what the new run really has.
function wordsFor(patch: VideoSettings, run: VideoRunDraft, before: number): string {
  if (patch.bpm !== undefined) {
    if (run.bpm === before) return 'Note lengths kept as they are.'
    return run.bpm > before ? 'Notes are now twice as long.' : 'Notes are now half as long.'
  }
  if (patch.beatsPerBar !== undefined) return `Bars now have ${run.beatsPerBar} beats.`
  if (patch.pickup !== undefined) return `Pickup is now ${pickupWords(run.pickup).toLowerCase()}.`
  if (patch.keyFifths !== undefined) return `Key is now ${keyWords(run.draft.song.keyFifths)}.`
  return "Using the app's guess again."
}

export interface VideoView {
  bpm: number
  tempoUnsure: boolean
  beatsPerBar: 3 | 4
  pickup: number
  keyFifths: number
  usingGuess: boolean
  /** Bar said "keep them" about the note lengths. */
  tempoKept: boolean
  /** Sharp or flat of each black key note, by id. */
  spelling: Record<string, Spelling>
  /** The video time of beat 0 and the tempo: what the pictures depend on. */
  timing: string
}

interface Options {
  scanId: string
  isVideo: boolean
  /** The draft as it was opened. */
  root: Draft | undefined
  history: History<Draft> | null
  /** Puts a new draft in the history (and clears what pointed into the old one). */
  onReplace: (next: Draft) => void
}

export function useVideoSong({ scanId, isVideo, root, history, onReplace }: Options) {
  const [details, setDetails] = useState<VideoDetails | null>(null)
  const [made, setMade] = useState<ReadonlyMap<Song, VideoState>>(new Map())
  // What was said after the last change, and the song it was said about: it goes away when the song is another one.
  const [said, setSaid] = useState<{ text: string; song: Song } | undefined>(undefined)
  const [pending, setPending] = useState<{ settings: VideoSettings; patch: VideoSettings } | undefined>(undefined)
  // The timing the main side has been told about. The pictures wait for it.
  const [told, setTold] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (!isVideo) return
    let live = true
    void (async () => {
      try {
        const reply = await window.pianoLearner.video.details(scanId)
        if (live && reply.ok) setDetails(reply.details)
      } catch (error) {
        console.error('The video notes could not be opened:', error)
      }
    })()
    return () => {
      live = false
    }
  }, [scanId, isVideo])

  const notes = details?.notes
  const initial = useMemo<VideoState | undefined>(() => {
    const base = root ? baseOf(root) : undefined
    if (!details || !notes || notes.length === 0 || !base) return undefined
    const run = runVideoDraft(notes, base, details.settings)
    return { run, baseline: run.draft }
  }, [details, notes, root])

  // The state of the draft shown: the newest run in the history at or before it (edits keep the run they started from).
  let state: VideoState | undefined = initial
  if (history) {
    for (const draft of [history.present, ...[...history.past].reverse()]) {
      const found = made.get(draft.song)
      if (found) {
        state = found
        break
      }
    }
  }

  const present = history?.present
  const edited = state && present ? songEdited(present, state.baseline) : false

  // Makes the song again with these settings. `force` drops the notes Bar edited without asking again.
  const run = (settings: VideoSettings, patch: VideoSettings, force: boolean): void => {
    if (!state || !present || !notes) return
    const base = baseOf(present)
    if (!base) return
    const next = runVideoDraft(notes, base, settings)
    const nextState: VideoState = { run: next, baseline: next.draft }
    let draft = next.draft
    if (sameBars(next.draft.song, state.baseline.song)) {
      // Only the key (or nothing) differs: Bar's edits stay.
      // The black keys are spelled again for the new key (a note Bar moved to another key loses its spelling).
      const again = new Map(next.draft.song.notes.map((n) => [n.id, n]))
      const notesAgain = present.song.notes.map((n) => {
        const fresh = again.get(n.id)
        const kept = { ...n }
        delete kept.spelling
        return fresh && fresh.pitch === n.pitch && fresh.spelling !== undefined ? { ...kept, spelling: fresh.spelling } : kept
      })
      draft = { ...present, song: { ...present.song, keyFifths: next.draft.song.keyFifths, notes: notesAgain } }
    } else if (edited && !force) {
      setPending({ settings, patch })
      return
    }
    setPending(undefined)
    setMade((old) => new Map(old).set(draft.song, nextState))
    onReplace(draft)
    setSaid({ text: wordsFor(patch, next, state.run.bpm), song: draft.song })
  }

  const settings = state?.run.settings ?? {}
  // Asking for what is already there changes nothing.
  const same = (patch: VideoSettings): boolean =>
    !state ||
    ((patch.bpm === undefined || patch.bpm === state.run.bpm) &&
      (patch.beatsPerBar === undefined || patch.beatsPerBar === state.run.beatsPerBar) &&
      (patch.pickup === undefined || patch.pickup === state.run.pickup) &&
      (patch.keyFifths === undefined || patch.keyFifths === state.run.draft.song.keyFifths))
  const change = (patch: VideoSettings): void => {
    if (same(patch)) return
    const next = { ...settings, ...patch }
    // Choosing note lengths with a button is not "keep them".
    if (patch.bpm !== undefined) delete next.tempoKept
    run(next, patch, false)
  }
  const keepTempo = (): void => {
    if (state) run({ ...settings, bpm: state.run.bpm, tempoKept: true }, { bpm: state.run.bpm }, false)
  }
  const reset = (): void => run({}, {}, false)
  const confirm = (): void => {
    if (pending) run(pending.settings, pending.patch, true)
  }
  const cancel = (): void => setPending(undefined)

  const view: VideoView | undefined = state && {
    bpm: state.run.bpm,
    tempoUnsure: state.run.result.tempoUnsure,
    beatsPerBar: state.run.beatsPerBar,
    pickup: state.run.pickup,
    keyFifths: state.run.draft.song.keyFifths,
    usingGuess: settingsAreGuess(state.run.settings),
    tempoKept: state.run.settings.tempoKept === true,
    spelling: state.run.result.spelling,
    timing: `${state.run.result.startS}|${state.run.bpm}`
  }

  // Tells the main side the settings and the timing that follow, so the pictures use them. A failure is only logged:
  // the song is still right on the screen.
  const saveKey = state ? `${JSON.stringify(state.run.settings)}|${state.run.result.startS}|${state.run.bpm}` : undefined
  const first = initial ? `${JSON.stringify(initial.run.settings)}|${initial.run.result.startS}|${initial.run.bpm}` : undefined
  useEffect(() => {
    // What was kept when the draft was made is already there.
    if (!state || !saveKey || !view || (saveKey === first && told === undefined)) return
    let live = true
    void (async () => {
      try {
        await window.pianoLearner.video.saveSettings({
          scanId,
          settings: state.run.settings,
          startS: state.run.result.startS,
          bpm: state.run.bpm
        })
      } catch (error) {
        console.error('The song settings could not be saved:', error)
      }
      if (live) setTold(view.timing)
    })()
    return () => {
      live = false
    }
    // Only a change of settings or timing sends anything.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveKey])

  // The pictures use the timing once the main side has it: at the start it already has, later after the save above.
  const pictureTiming = !view ? 'none' : told === undefined ? (saveKey === first ? view.timing : undefined) : told === view.timing ? told : undefined

  return {
    /** Shown for a video song whose notes were kept. */
    view,
    calibration: details?.calibration,
    /** The timing the pictures may use now (the main side has been told); undefined until known. */
    pictureTiming,
    /** The words about the last change, while the song on the screen is the one it made. */
    said: said && present && said.song === present.song ? said.text : '',
    pending: pending !== undefined,
    change,
    keepTempo,
    reset,
    confirm,
    cancel
  }
}
