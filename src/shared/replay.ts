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
  kind: 'missed' | 'early' | 'late' | 'wrong'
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
export const MARK_WORDS: Record<Mark['kind'], string> = { missed: 'Missed', early: 'Early', late: 'Late', wrong: 'Wrong key' }
/** The one shape for each kind: a dashed box (missed, drawn as a box and so not a character), a left arrow (early), a right arrow (late), a cross (wrong key). */
export const MARK_GLYPH: Record<Exclude<Mark['kind'], 'missed'>, string> = { early: '◂', late: '▸', wrong: '✕' }

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// A time in words: 0.15 seconds, 1 second.
const secondsWords = (s: number): string => {
  const value = Number(Math.abs(s).toFixed(2))
  return `${value} ${value === 1 ? 'second' : 'seconds'}`
}

/** What Bar's wrong key was, from the song's notes (in song seconds): early or late for a note of that pitch, else wrong. */
function wrongKeyMark(timed: readonly { pitch: number; hand: Hand; startS: number; endS: number }[], pitch: number, t: number): { kind: Mark['kind']; words: string } {
  const name = noteName(pitch)
  let early = false
  let late = false
  for (const n of timed) {
    if (n.pitch !== pitch) continue
    if (n.startS > t && n.startS - t <= EARLY_S) early = true
    else if (n.startS <= t && t - n.endS <= LATE_S) late = true
  }
  if (t < 0) return { kind: early ? 'early' : 'wrong', words: `You played ${name} before the song started.` }
  if (early) return { kind: 'early', words: `You played ${name} too early.` }
  if (late) return { kind: 'late', words: `You played ${name} too late.` }
  const hand: Hand = pitch < 60 ? 'left' : 'right'
  let wanted: { pitch: number } | undefined
  let nearest = NEAR_S
  for (const n of timed) {
    if (n.hand !== hand) continue
    const gap = t < n.startS ? n.startS - t : t > n.endS ? t - n.endS : 0
    if (gap <= nearest) {
      nearest = gap
      wanted = n
    }
  }
  return {
    kind: 'wrong',
    words: wanted === undefined ? `You played ${name} where the song has a rest.` : `You played ${name}; the song wanted ${noteName(wanted.pitch)} here.`
  }
}

/**
 * The two lanes of a replay and the mistakes between them. Times are in real seconds at the run's tempo (the song's
 * seconds divided by the speed), so the replay moves the way the run did. Whether a hit was early or late is judged on
 * the song's own seconds, the way the run was scored. A wrong key has no hand: it is drawn on the side of the piano it was played on.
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

  wrong.forEach((w, i) => {
    if (typeof w !== 'object' || w === null || !isNumber(w.p) || !isNumber(w.t)) return
    const startS = at(w.t)
    const said = wrongKeyMark(timed, w.p, w.t)
    const press: LaneNote = { id: `wrong-${i}`, pitch: w.p, hand: w.p < 60 ? 'left' : 'right', startS, endS: startS + WRONG_NOTE_S, press: said.kind }
    if (said.kind === 'wrong') press.wrong = true
    played.push(press)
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
  const wrong = count('wrong')
  const parts: string[] = []
  if (missed > 0) parts.push(`${missed} ${missed === 1 ? 'note' : 'notes'} missed`)
  if (early > 0) parts.push(`${early} early`)
  if (late > 0) parts.push(`${late} late`)
  if (wrong > 0) parts.push(`${wrong} wrong ${wrong === 1 ? 'key' : 'keys'}`)
  return parts.length === 0 ? 'No mistakes.' : `${parts.join(', ')}.`
}
