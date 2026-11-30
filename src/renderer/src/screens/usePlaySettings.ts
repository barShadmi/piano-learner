import { useCallback, useMemo, useRef, useState } from 'react'
import { appStorage } from '../appStorage'
import { loadLayout, saveLayout, type PlayLayout } from '../../../shared/layout'
import { engineHands, filterNotes, hasSavedHands, loadHands, practised, saveHands, type HandChoice, type HandsSetting } from '../../../shared/hands'
import { fingerSong } from '../../../shared/fingering'
import { clearFingers, loadFingers, saveFingers, setFinger, type FingerMap } from '../../../shared/fingers'
import { inSection, loadLoop, loopSpan, saveLoop, type LoopSetting } from '../../../shared/loop'
import { hitWindowS, matchNotesFor } from '../../../shared/matching'
import { stepsFor } from '../../../shared/waitForKey'
import { hasSavedTempo, loadTempo, saveTempo, speedOf } from '../../../shared/tempo'
import type { Finger, Hand, Song } from '../../../shared/song'
import { DEFAULT_VELOCITY, songEventsPlan } from '../falling/songEvents'
import { measureStartSeconds, songLengthSeconds, songNotesInSeconds } from '../../../shared/songTime'
import { handZones } from '../keyboard/zones'
import { beginPointS, loopLeadStartS } from '../../../shared/practice'

// The song starts 2 seconds before its first note so the first notes can be seen falling in.
export const LEAD_IN_S = 2

// Whether Bar has saved a tempo or a hands choice for this song.
function hasSavedSetting(songId: string): boolean {
  return hasSavedTempo(appStorage(), songId) || hasSavedHands(appStorage(), songId)
}

export interface Tempo {
  percent: number
  auto: boolean
}

// Everything Bar chooses for one song (tempo, hands, loop, fingers, layout), remembered per song, and the notes and
// plans that follow from those choices. It never touches a run: the clock, the matcher and the engine song belong to
// usePlayRun, which reads these values and has its own handlers for a change while a run is going.
export function usePlaySettings(song: Song) {
  // Bar's own finger choices. They change only what is drawn (the fingers on the falling notes and in the Fingers
  // panel). Everything that decides a run (the clock, the matcher, the waiter, the engine song) reads `timed`, which
  // is built from the song alone and so keeps the same identity when a finger changes.
  const [overrides, setOverrides] = useState<FingerMap>(() => loadFingers(appStorage(), song.id))
  const fingered = useMemo(() => fingerSong(song, overrides), [song, overrides])
  const timed = useMemo(() => songNotesInSeconds(song), [song])
  const fingeredTimed = useMemo(() => songNotesInSeconds(fingered), [fingered])
  // The tempo (percent of the written speed) and the step-up box, remembered per song.
  const [tempo, setTempo] = useState<Tempo>(() => loadTempo(appStorage(), song.id))
  const speed = speedOf(tempo.percent)
  // The newest speed, for timers and answers that arrive after a tempo change but before the next render.
  const speedRef = useRef(speed)
  // The hit window for this song at this speed: half a beat (the beat is longer when slower), at most 0.3 s, at least 0.1 s.
  const bpm = song.tempos[0]?.bpm
  const windowS = hitWindowS(bpm !== undefined && bpm > 0 ? 60 / bpm / speed : undefined)
  // Which hand Bar practises, and whether the other hand is heard in Listen. Remembered per song.
  const [hands, setHands] = useState<HandsSetting>(() => loadHands(appStorage(), song.id))
  // The first-time line: shown until the song has a saved setting or Bar has started a run (see firstTimeShown).
  const [savedSetting, setSavedSetting] = useState(() => hasSavedSetting(song.id))
  const playedHands = engineHands(hands.choice, hands.other)
  const startS = timed.notes.length > 0 ? timed.notes[0].startS - LEAD_IN_S : 0
  const endS = useMemo(() => songLengthSeconds(song), [song])
  // The loop: a range of whole bars that plays again and again, remembered per song.
  const barCount = song.measures.length
  const measureStarts = useMemo(() => measureStartSeconds(song), [song])
  const [loop, setLoop] = useState<LoopSetting>(() => loadLoop(appStorage(), song.id, barCount))
  const looping = loop.on
  const { fromBar, toBar } = loop
  const span = useMemo(() => loopSpan({ on: true, fromBar, toBar }, measureStarts, endS), [fromBar, toBar, measureStarts, endS])
  // While the loop is on the clock never goes past the end of the section.
  const endLimit = looping ? span.endS : endS
  // Listen sends only the section to the engine while the loop is on, so the bar after it is never heard.
  const engineTimed = useMemo(() => (looping ? { ...timed, notes: inSection(timed.notes, span) } : timed), [timed, looping, span])
  // What the falling notes draw: the same notes and times as `engineTimed`, with the fingers.
  const shownTimed = useMemo(() => (looping ? { ...fingeredTimed, notes: inSection(fingeredTimed.notes, span) } : fingeredTimed), [fingeredTimed, looping, span])
  const plan = useMemo(() => songEventsPlan(engineTimed, DEFAULT_VELOCITY, speed, playedHands), [engineTimed, speed, playedHands])
  const allMatchNotes = useMemo(() => matchNotesFor(song, timed), [song, timed])
  // Watch and Learn ask only for the practised hand's notes (and, in a loop, only the section's). The other hand's notes still fall, faded.
  const handNotes = useMemo(() => filterNotes(allMatchNotes, hands.choice), [allMatchNotes, hands.choice])
  const matchNotes = useMemo(() => (looping ? inSection(handNotes, span) : handNotes), [handNotes, looping, span])
  const otherNotes = useMemo(() => allMatchNotes.filter((n) => !practised(n.hand, hands.choice)), [allMatchNotes, hands.choice])
  const fadedHand: Hand | undefined = hands.choice === 'right' ? 'left' : hands.choice === 'left' ? 'right' : undefined
  // The range each practised hand plays in the notes the falling notes show (the loop section when the loop is on).
  const zones = useMemo(() => handZones(shownTimed.notes, fadedHand), [shownTimed, fadedHand])
  const waitSteps = useMemo(() => stepsFor(matchNotes), [matchNotes])
  // Where Watch and Learn begin for a hand choice and a loop: the first note Bar must play (with both hands this is
  // startS), or one second before the section (the normal lead-in when the section starts with the song).
  const beginFor = useCallback(
    (choice: HandChoice, setting: LoopSetting): number =>
      beginPointS(allMatchNotes, choice, setting, measureStarts, endS, LEAD_IN_S, startS),
    [allMatchNotes, measureStarts, endS, startS]
  )
  const practiceStart = useMemo(() => beginFor(hands.choice, loop), [beginFor, hands.choice, loop])
  // Listen plays both hands, so it begins at the first note of either hand.
  const listenStartFor = useCallback(
    (section: { startS: number; endS: number }): number =>
      loopLeadStartS(section.startS, inSection(allMatchNotes, section), LEAD_IN_S, startS),
    [allMatchNotes, startS]
  )
  const listenStart = useMemo(() => (looping ? listenStartFor(span) : startS), [looping, listenStartFor, span, startS])
  // What fills the area above the keyboard: the falling notes (the default), the sheet, or both. Remembered per song.
  const [layout, setLayout] = useState<PlayLayout>(() => loadLayout(appStorage(), song.id))

  // Remember the tempo and the box for this song, and use them from now on.
  const keepTempo = useCallback(
    (next: Tempo) => {
      speedRef.current = speedOf(next.percent)
      setTempo(next)
      saveTempo(appStorage(), song.id, next)
      setSavedSetting(true)
    },
    [song.id]
  )
  const keepHands = useCallback(
    (next: HandsSetting) => {
      setHands(next)
      saveHands(appStorage(), song.id, next)
      setSavedSetting(true)
    },
    [song.id]
  )
  const keepLoop = useCallback(
    (next: LoopSetting) => {
      setLoop(next)
      saveLoop(appStorage(), song.id, next)
    },
    [song.id]
  )
  const keepLayout = useCallback(
    (value: PlayLayout) => {
      setLayout(value)
      saveLayout(appStorage(), song.id, value)
    },
    [song.id]
  )
  // Bar picks a finger, or asks for the suggestions again for a bar. Remembered for this song.
  const changeFinger = useCallback(
    (noteId: string, finger: Finger) => {
      const next = setFinger(overrides, noteId, finger)
      setOverrides(next)
      saveFingers(appStorage(), song.id, next)
    },
    [overrides, song.id]
  )
  const resetBarFingers = useCallback(
    (noteIds: string[]) => {
      const next = clearFingers(overrides, noteIds)
      setOverrides(next)
      saveFingers(appStorage(), song.id, next)
    },
    [overrides, song.id]
  )

  return {
    fingered, timed, tempo, speed, speedRef, windowS, hands, loop, layout, savedSetting, playedHands,
    startS, endS, barCount, measureStarts, looping, span, endLimit, engineTimed, shownTimed, plan,
    allMatchNotes, matchNotes, otherNotes, fadedHand, zones, waitSteps, beginFor, practiceStart,
    listenStartFor, listenStart,
    keepTempo, keepHands, keepLoop, keepLayout, changeFinger, resetBarFingers
  }
}

export type PlaySettings = ReturnType<typeof usePlaySettings>
