// Live matching on the Play screen: key presses from the piano against the song, in Watch mode.
// It only listens to key events and reads the clock. It makes no sound and never touches the engine.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { MidiEvent } from '../../../shared/audio'
import {
  createMatcher,
  DEFAULT_WINDOW_S,
  type MatchNote,
  type Matcher,
  type MatchSummary
} from '../../../shared/matching'
import { isOtherHandKey } from '../../../shared/practice'
import { detailFromMatcher } from '../../../shared/replay'
import type { RunDetail } from '../../../shared/history'
import { slipTimes } from '../../../shared/slips'
import { useLatest } from '../useLatest'
import { NoteMarks } from '../falling/noteMarks'
import { EMPTY_TRACK, keyAgeS, nextOffset, usableStamp, type OffsetTrack } from './keyClock'

export type KeyMark = 'hit' | 'wrong'

/** The matcher's counts plus `firstTry`, the Learn figure (notes right first time so far). */
export type LiveSummary = MatchSummary & { firstTry: number }

/** How long a mark stays on a key. */
// The same second as the badge fade in Keyboard.module.css, so a mark never pops out in the middle of the fade.
const KEY_MARK_MS = 1000
/** Missed notes are looked for every 100 ms; the counts are published twice a second at most. */
const TICK_MS = 100
const PUBLISH_MS = 500
export interface UseMatchingOptions {
  notes: readonly MatchNote[]
  /** The notes of the hand Bar does not practise (empty with both hands). Their keys are never wrong keys. */
  others?: readonly MatchNote[]
  /** `speed` is the song speed (1 = normal); missing means 1. */
  clock: { nowSeconds(): number; speed?: number }
  subscribe: (callback: (events: readonly MidiEvent[]) => void) => () => void
  /** True while Play along (or Learn) runs. Otherwise key presses and the clock are ignored. */
  active: boolean
  /** Whether key presses are matched here (default true). Learn turns it off and credits the notes itself. */
  raw?: boolean
  /** The hit window (hitWindowS), default 0.3 s. Read when a matcher is made, so a change shows from the next restart. */
  windowS?: number
}

export interface Matching {
  /** The published counts; `firstTry` is the Learn figure (notes right first time so far). */
  summary: LiveSummary
  /** Marks on the song notes, for the falling notes. Changes without a React render. */
  marks: NoteMarks
  /** Marks on the piano keys for a moment after a press. */
  keyMarks: ReadonlyMap<number, KeyMark>
  /** A number that is new for every press of a key, so a badge that is shown again restarts its fade. */
  keySeq: ReadonlyMap<number, number>
  /** Start again: forget everything. Notes that start well before `fromS` are left out. */
  restart: (fromS: number) => void
  /** The song is over: every note not played is missed. */
  finish: () => void
  /**
   * The counts right now, read from the matcher itself (`summary` is published a little later), with `firstTry`: in Learn,
   * how many notes had the right key as their first press (a wrong key before it takes the note out; a key of a chord
   * pressed right before the wrong one still counts).
   */
  readSummary: () => LiveSummary
  /** The times of the slips of the run so far (missed and late notes, wrong keys), read from the matcher itself. */
  readSlipTimes: () => number[]
  /** What happened to each note and each wrong key, for the replay saved with the run. Without `withDeltas` (Learn) no delta is kept. */
  readDetail: (withDeltas?: boolean) => RunDetail
  /**
   * Learn: these keys were already held when the song reached their note, so the note counts as hit at its
   * start time. A note that already has a result is left alone, and no wrong key is ever counted.
   */
  credit: (pitches: readonly number[], atS: number) => void
  /** Learn: a key that is not the one the song waits for. Counted as a wrong key and marked on the key. */
  wrong: (pitch: number, atS: number) => void
  /** Learn: a key that belongs to the step. Marked on the key only; the note is credited when the step is done. */
  rightKey: (pitch: number) => void
}

function sameSummary(a: LiveSummary, b: LiveSummary): boolean {
  return (
    a.firstTry === b.firstTry &&
    a.total === b.total &&
    a.hit === b.hit &&
    a.onTime === b.onTime &&
    a.early === b.early &&
    a.late === b.late &&
    a.missed === b.missed &&
    a.wrong === b.wrong &&
    a.waiting === b.waiting
  )
}

/**
 * "Right 12 · Missed 2 · Wrong keys 3", or the end-of-song line. While looping (`round` given) it starts with "Round 3 · " and never says Finished.
 * In Learn the count is "Right first time 9 · Wrong keys 3" (the first-press figure the result card uses), with no Missed.
 */
export function matchStatusText(summary: MatchSummary & { firstTry?: number }, finished: boolean, round?: number, mode: 'watch' | 'learn' = 'watch'): string {
  // A hand with no notes in the song has nothing to count: say so instead of "0 of 0".
  if (summary.total === 0) return 'No notes for this hand in this song'
  const counts =
    mode === 'learn'
      ? `Right first time ${summary.firstTry ?? 0} · Wrong keys ${summary.wrong}`
      : `Right ${summary.hit} · Missed ${summary.missed} · Wrong keys ${summary.wrong}`
  if (round !== undefined) return `Round ${round} · ${counts}`
  if (finished) {
    return `Finished: ${summary.hit} of ${summary.total} ${summary.total === 1 ? 'note' : 'notes'} right.`
  }
  return counts
}

const NO_OTHERS: readonly MatchNote[] = []

export function useMatching({ notes, others = NO_OTHERS, clock, subscribe, active, raw = true, windowS = DEFAULT_WINDOW_S }: UseMatchingOptions): Matching {
  const [marks] = useState(() => new NoteMarks())
  const [first] = useState(() => createMatcher(notes, { windowS }))
  const matcher = useRef<Matcher>(first)
  const [summary, setSummary] = useState<LiveSummary>(() => ({ ...first.summary(), firstTry: 0 }))
  const [keyMarks, setKeyMarks] = useState<ReadonlyMap<number, KeyMark>>(() => new Map())
  const [keySeq, setKeySeq] = useState<ReadonlyMap<number, number>>(() => new Map())
  const seqCounter = useRef(0)
  // Learn: notes right first time so far; whether a wrong key came in the step being waited for; and the keys of that step
  // pressed right before it.
  const firstTry = useRef(0)
  const stepSpoiled = useRef(false)
  const rightBefore = useRef(new Set<number>())
  // The gap between the engine's key clock (timeUs) and performance.now, smallest seen this session: a key delivered with no
  // delay shows the true gap, so anything beyond it is delay in getting the key here.
  const offsetTrack = useRef<OffsetTrack>(EMPTY_TRACK)

  // The newest values, read by the listener and the timers without restarting them.
  const live = useLatest({ active, clock, notes, others, raw, windowS })
  const keyTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  // The counts right now, read from the matcher itself.
  const current = useCallback((): LiveSummary => ({ ...matcher.current.summary(), firstTry: firstTry.current }), [])

  const publish = useCallback(() => {
    const next = current()
    setSummary((prev) => (sameSummary(prev, next) ? prev : next))
  }, [current])

  const markKeys = useCallback((pressed: Map<number, KeyMark>) => {
    setKeyMarks((prev) => {
      const next = new Map(prev)
      for (const [pitch, mark] of pressed) next.set(pitch, mark)
      return next
    })
    setKeySeq((prev) => {
      const next = new Map(prev)
      for (const pitch of pressed.keys()) next.set(pitch, ++seqCounter.current)
      return next
    })
    for (const pitch of pressed.keys()) {
      clearTimeout(keyTimers.current.get(pitch))
      keyTimers.current.set(
        pitch,
        setTimeout(() => {
          keyTimers.current.delete(pitch)
          setKeyMarks((prev) => {
            if (!prev.has(pitch)) return prev
            const next = new Map(prev)
            next.delete(pitch)
            return next
          })
          setKeySeq((prev) => {
            if (!prev.has(pitch)) return prev
            const next = new Map(prev)
            next.delete(pitch)
            return next
          })
        }, KEY_MARK_MS)
      )
    }
  }, [])

  const noteMissed = useCallback(
    (ids: string[]) => {
      for (const id of ids) marks.set(id, 'missed')
    },
    [marks]
  )

  // Key presses. The listener does the matching for the batch in order, then one state update for the keys.
  useEffect(() => {
    return subscribe((events) => {
      if (!live.current.active || !live.current.raw) return
      const at = live.current.clock.nowSeconds()
      // Each key was pressed at its own time, before the batch arrived. How long before: the time since its stamp, less the
      // smallest delivery gap seen this session (see offsetTrack). Each key is judged that long before `at`, in song-seconds.
      const nowUs = performance.now() * 1000
      // The offset moves once per batch, from the batch's smallest gap (see nextOffset).
      let batchGap: number | undefined
      for (const ev of events) {
        if (!usableStamp(ev.timeUs)) continue
        const gap = nowUs - ev.timeUs
        if (Number.isFinite(gap) && (batchGap === undefined || gap < batchGap)) batchGap = gap
      }
      if (batchGap !== undefined) offsetTrack.current = nextOffset(offsetTrack.current, batchGap)
      const offset = offsetTrack.current.offset
      const speed = live.current.clock.speed ?? 1
      const pressed = new Map<number, KeyMark>()
      for (const ev of events) {
        if (ev.kind !== 'on' || ev.velocity <= 0) continue
        const evAt = at - keyAgeS(nowUs, offset, ev.timeUs) * speed
        if (isOtherHandKey(live.current.notes, live.current.others, ev.note, evAt, live.current.windowS)) continue
        const result = matcher.current.press(ev.note, evAt)
        if (result.kind === 'hit') {
          marks.set(result.id, 'hit')
          pressed.set(ev.note, 'hit')
        } else {
          pressed.set(ev.note, 'wrong')
        }
      }
      if (pressed.size > 0) markKeys(pressed)
    })
  }, [subscribe, marks, markKeys, live])

  // While Watch plays: look for missed notes, and publish the counts.
  useEffect(() => {
    if (!active) return
    const ticker = setInterval(() => noteMissed(matcher.current.tick(live.current.clock.nowSeconds())), TICK_MS)
    const publisher = setInterval(publish, PUBLISH_MS)
    return () => {
      clearInterval(ticker)
      clearInterval(publisher)
    }
  }, [active, noteMissed, publish, live])

  // Leaving the screen: no timer is left behind.
  useEffect(() => {
    const timers = keyTimers.current
    return () => {
      for (const t of timers.values()) clearTimeout(t)
      timers.clear()
    }
  }, [])

  const restart = useCallback(
    (fromS: number) => {
      matcher.current = createMatcher(live.current.notes.filter((n) => n.startS >= fromS - live.current.windowS), { windowS: live.current.windowS })
      marks.clear()
      firstTry.current = 0
      stepSpoiled.current = false
      rightBefore.current.clear()
      for (const t of keyTimers.current.values()) clearTimeout(t)
      keyTimers.current.clear()
      setKeyMarks((prev) => (prev.size === 0 ? prev : new Map()))
      setKeySeq((prev) => (prev.size === 0 ? prev : new Map()))
      publish()
    },
    [marks, publish, live]
  )

  const finish = useCallback(() => {
    noteMissed(matcher.current.tick(1e9))
    publish()
  }, [noteMissed, publish])

  const credit = useCallback(
    (pitches: readonly number[], atS: number) => {
      // Notes of a chord start up to 0.05 s after the step start.
      const waiting = new Set(
        matcher.current
          .results()
          .filter((r) => r.status === 'waiting')
          .map((r) => r.id)
      )
      for (const pitch of pitches) {
        // Both hands can have the same pitch in one step: credit every waiting note of it.
        const inStep = live.current.notes.filter(
          (n) => n.pitch === pitch && waiting.has(n.id) && n.startS >= atS - 1e-6 && n.startS <= atS + 0.05 + 1e-6
        )
        for (const note of inStep) {
          const result = matcher.current.press(pitch, note.startS)
          if (result.kind === 'hit') {
            marks.set(result.id, 'hit')
            if (!stepSpoiled.current || rightBefore.current.has(pitch)) firstTry.current++
          }
        }
      }
      // The next step starts clean.
      stepSpoiled.current = false
      rightBefore.current.clear()
      publish()
    },
    [marks, publish, live]
  )

  const wrong = useCallback(
    (pitch: number, atS: number) => {
      if (isOtherHandKey(live.current.notes, live.current.others, pitch, atS, live.current.windowS)) return
      matcher.current.markWrong(pitch, atS)
      stepSpoiled.current = true
      markKeys(new Map([[pitch, 'wrong' as KeyMark]]))
      publish()
    },
    [markKeys, publish, live]
  )

  const rightKey = useCallback(
    (pitch: number) => {
      if (!stepSpoiled.current) rightBefore.current.add(pitch)
      markKeys(new Map([[pitch, 'hit' as KeyMark]]))
    },
    [markKeys]
  )

  const readSummary = current
  const readSlipTimes = useCallback(
    () => slipTimes(matcher.current.results(), new Map(live.current.notes.map((n) => [n.id, n.startS])), matcher.current.wrongPresses()),
    [live]
  )

  const readDetail = useCallback(
    (withDeltas = true) => detailFromMatcher(matcher.current.results(), matcher.current.wrongPresses(), withDeltas),
    []
  )

  return { summary, marks, keyMarks, keySeq, restart, finish, readSummary, readSlipTimes, readDetail, credit, wrong, rightKey }
}
