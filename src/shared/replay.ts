// The replay of a run: what to save about a run, and the maths that places it in two lanes.
// Pure TypeScript. No DOM, no Node.
import type { RunDetail } from './history'
import { DEFAULT_ON_TIME_S, type NoteResult, type WrongPress } from './matching'
import { noteName } from './noteName'
import { songNotesInSeconds } from './songTime'
import type { Finger, Hand, Song } from './song/types'

const round = (value: number): number => Math.round(value * 1000) / 1000

/** The detail to save for a finished run, from the matcher's results and wrong keys. Notes still waiting are left out; `withDeltas` false (Learn) leaves the delta out. */
export function detailFromMatcher(results: readonly NoteResult[], wrong: readonly WrongPress[], withDeltas = true): RunDetail {
  const notes: RunDetail['notes'] = []
  for (const r of results) {
    if (r.status === 'waiting') continue
    const note: RunDetail['notes'][number] = { id: r.id, s: r.status }
    if (withDeltas && r.status === 'hit' && r.deltaS !== undefined && Number.isFinite(r.deltaS)) note.d = round(r.deltaS)
    notes.push(note)
  }
  return { notes, wrong: wrong.map((w) => ({ p: w.pitch, t: round(w.atS) })) }
}

/** A note in a replay lane, in seconds of the run (at its tempo). `wrong` is a key that the song did not ask for. */
export interface LaneNote {
  id: string
  pitch: number
  hand: Hand
  startS: number
  endS: number
  finger?: Finger
  /** True for a real wrong key: the lane draws it with a cross. */
  wrong?: boolean
  /** For a key that is not one of the song's notes: what it was (wrong key, or a key of a note that came early or late). */
  press?: Mark['kind']
}

/** One mistake, placed in time, with a sentence for Bar. */
export interface Mark {
  kind: 'missed' | 'early' | 'late' | 'again' | 'wrong'
  atS: number
  pitch: number
  noteId?: string
  words: string
}

export interface Replay {
  lanes: { correct: LaneNote[]; played: LaneNote[] }
  marks: Mark[]
  durationS: number
}

/** What the replay says for a run saved before the detail was kept. */
export const OLD_RUN_WORDS = 'This run was saved before replays existed.'

const WRONG_NOTE_S = 0.2
// A wrong key of a pitch the song plays within this many seconds after it came early; within LATE_S after the note ended, late.
const EARLY_S = 1
const LATE_S = 0.5
// A wrong key names the note the song wanted when one of the same hand is this near (seconds).
const NEAR_S = 0.5

/** The word for each kind of mark, in the lanes, the list and the legend. */
export const MARK_WORDS: Record<Mark['kind'], string> = { missed: 'Missed', early: 'Early', late: 'Late', again: 'Played again', wrong: 'Wrong key' }
/** The one shape for each kind: a dashed box (missed, drawn as a box and so not a character), a left arrow (early), a right arrow (late), a round arrow (played again), a cross (wrong key). */
export const MARK_GLYPH: Record<Exclude<Mark['kind'], 'missed'>, string> = { early: '◂', late: '▸', again: '↻', wrong: '✕' }

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// A time in words: 0.15 seconds, 1 second.
const secondsWords = (s: number): string => {
  const value = Number(Math.abs(s).toFixed(2))
  return `${value} ${value === 1 ? 'second' : 'seconds'}`
}

interface TimedNote {
  id: string
  pitch: number
  hand: Hand
  startS: number
  endS: number
}

/** What a key that was not a hit was, and the hand to draw it on. `late` is the song note it came too late for. */
interface PressSaid {
  kind: Mark['kind']
  words: string
  hand: Hand
  late?: TimedNote
}

/**
 * What Bar's extra key was, from the song's notes (in song seconds): before the song started, still sounding, early or
 * late for a note of that pitch, else a wrong key. `status` is how each note of the song went; `real` turns song
 * seconds into the seconds of the run, which is what the words say.
 */
function wrongKeyMark(timed: readonly TimedNote[], status: ReadonlyMap<string, string>, pitch: number, t: number, real: (songS: number) => number): PressSaid {
  const name = noteName(pitch)
  const split: Hand = pitch < 60 ? 'left' : 'right'
  let early: TimedNote | undefined
  let late: TimedNote | undefined
  let sounding: TimedNote | undefined
  let same: TimedNote | undefined
  for (const n of timed) {
    if (n.pitch !== pitch) continue
    if (same === undefined || n.startS < same.startS) same = n
    if (n.startS > t) {
      if (n.startS - t <= EARLY_S && (early === undefined || n.startS < early.startS)) early = n
    } else if (t < n.endS && status.get(n.id) === 'hit') {
      sounding = n
    } else if (t - n.endS <= LATE_S && (late === undefined || n.endS > late.endS)) {
      late = n
    }
  }
  if (t < 0) return { kind: 'early', words: `You played ${name} before the song started.`, hand: (early ?? same)?.hand ?? split }
  if (sounding) return { kind: 'wrong', words: `You played ${name} again while it was still sounding.`, hand: sounding.hand }
  if (early) return { kind: 'early', words: `You played ${name} ${secondsWords(real(early.startS - t))} early.`, hand: early.hand }
  // Just after a note that was hit: Bar played the key again, which is not a late press of that note.
  if (late && status.get(late.id) === 'hit') return { kind: 'again', words: `You played ${name} again, just after it ended.`, hand: late.hand }
  if (late) return { kind: 'late', words: `You played ${name} ${secondsWords(real(t - late.startS))} late.`, hand: late.hand, late }
  let wanted: TimedNote | undefined
  let nearest = NEAR_S
  for (const n of timed) {
    const gap = t < n.startS ? n.startS - t : t > n.endS ? t - n.endS : 0
    if (gap > NEAR_S) continue
    // The nearest in time; for the same time, the nearest in pitch.
    if (wanted !== undefined && (gap > nearest || (gap === nearest && Math.abs(n.pitch - pitch) >= Math.abs(wanted.pitch - pitch)))) continue
    nearest = gap
    wanted = n
  }
  return {
    kind: 'wrong',
    words: wanted === undefined ? `You played ${name} where the song has no note.` : `You played ${name}; the song wanted ${noteName(wanted.pitch)} here.`,
    hand: wanted?.hand ?? split
  }
}

/**
 * The two lanes of a replay and the mistakes between them. Times are in real seconds at the run's tempo (the song's
 * seconds divided by the speed), so the replay moves the way the run did. Whether a hit was early or late is judged on
 * the song's own seconds, the way the run was scored. A key that is not a song note is drawn on the hand of the note it matches (or the one the song wanted), else on the side of the piano it was played on.
 * A detail that is missing or damaged gives lanes without played notes and no marks; this never throws.
 */
export function buildReplay(song: Song, detail: RunDetail | undefined, tempoPercent: number): Replay {
  const speed = isNumber(tempoPercent) && tempoPercent > 0 ? tempoPercent / 100 : 1
  const at = (songS: number): number => songS / speed
  const timed = songNotesInSeconds(song).notes
  const correct: LaneNote[] = timed.map((n) => {
    const lane: LaneNote = { id: n.id, pitch: n.pitch, hand: n.hand, startS: at(n.startS), endS: at(n.endS) }
    if (n.finger !== undefined) lane.finger = n.finger
    return lane
  })
  const byId = new Map(correct.map((n) => [n.id, n]))
  const played: LaneNote[] = []
  const marks: Mark[] = []
  const notes = detail !== undefined && Array.isArray(detail.notes) ? detail.notes : []
  const wrong = detail !== undefined && Array.isArray(detail.wrong) ? detail.wrong : []
  const status = new Map<string, string>()
  for (const entry of notes) if (typeof entry === 'object' && entry !== null) status.set(entry.id, entry.s)

  for (const entry of notes) {
    const target = typeof entry === 'object' && entry !== null ? byId.get(entry.id) : undefined
    if (!target) continue
    const name = noteName(target.pitch)
    if (entry.s === 'missed') {
      marks.push({ kind: 'missed', atS: target.startS, pitch: target.pitch, noteId: target.id, words: `You did not play ${name} here.` })
      continue
    }
    if (entry.s !== 'hit') continue
    const delta = isNumber(entry.d) ? entry.d : 0
    const shift = at(delta)
    played.push({ ...target, startS: target.startS + shift, endS: target.endS + shift })
    if (Math.abs(delta) > DEFAULT_ON_TIME_S) {
      const early = delta < 0
      marks.push({
        kind: early ? 'early' : 'late',
        atS: target.startS,
        pitch: target.pitch,
        noteId: target.id,
        words: `${name} was ${early ? 'early' : 'late'} by ${secondsWords(shift)}.`
      })
    }
  }

  // Missed notes that a late press has already taken over: they have their one late mark.
  const merged = new Set<string>()
  wrong.forEach((w, i) => {
    if (typeof w !== 'object' || w === null || !isNumber(w.p) || !isNumber(w.t)) return
    const startS = at(w.t)
    let said = wrongKeyMark(timed, status, w.p, w.t, at)
    // The note already has its one late mark: a further press of the key is the key played again.
    if (said.late !== undefined && merged.has(said.late.id)) {
      said = { kind: 'again', words: `You played ${noteName(w.p)} again.`, hand: said.hand }
    }
    const press: LaneNote = { id: `wrong-${i}`, pitch: w.p, hand: said.hand, startS, endS: startS + WRONG_NOTE_S, press: said.kind }
    if (said.kind === 'wrong') press.wrong = true
    played.push(press)
    // A press too late for a note that was missed is that note's one mark: late, and not also missed.
    const target = said.late
    const missedAt = target !== undefined && status.get(target.id) === 'missed' ? marks.findIndex((m) => m.kind === 'missed' && m.noteId === target.id) : -1
    if (target !== undefined && missedAt >= 0) {
      marks.splice(missedAt, 1)
      merged.add(target.id)
      marks.push({ kind: 'late', atS: startS, pitch: w.p, noteId: target.id, words: `${noteName(w.p)} was ${secondsWords(at(w.t - target.startS))} late, too late to count.` })
      return
    }
    marks.push({ kind: said.kind, atS: startS, pitch: w.p, words: said.words })
  })

  played.sort((a, b) => a.startS - b.startS || a.pitch - b.pitch)
  marks.sort((a, b) => a.atS - b.atS || a.pitch - b.pitch)
  let durationS = 0
  for (const n of correct) durationS = Math.max(durationS, n.endS)
  for (const n of played) durationS = Math.max(durationS, n.endS)
  return { lanes: { correct, played }, marks, durationS }
}

/** The marks counted in one sentence, e.g. "3 notes missed, 2 late, 1 wrong key." */
export function summaryWords(marks: readonly Mark[]): string {
  const count = (kind: Mark['kind']): number => marks.filter((m) => m.kind === kind).length
  const missed = count('missed')
  const early = count('early')
  const late = count('late')
  const again = count('again')
  const wrong = count('wrong')
  const parts: string[] = []
  if (missed > 0) parts.push(`${missed} ${missed === 1 ? 'note' : 'notes'} missed`)
  if (early > 0) parts.push(`${early} early`)
  if (late > 0) parts.push(`${late} late`)
  if (again > 0) parts.push(`${again} played again`)
  if (wrong > 0) parts.push(`${wrong} wrong ${wrong === 1 ? 'key' : 'keys'}`)
  return parts.length === 0 ? 'No mistakes.' : `${parts.join(', ')}.`
}
