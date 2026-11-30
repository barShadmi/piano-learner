// Tracks which song notes are sounding, so the keyboard only redraws when that set changes.
// update() is safe to call every frame: once its arrays are big enough it does not allocate.
import type { Finger, Hand } from '../../../shared/song/types'
import type { NoteTiming, TimedNotes } from '../../../shared/timedNotes'
import { startedBy, visibleFrom } from './visible'

export class SoundingTracker {
  private current: NoteTiming[] = []
  private next: NoteTiming[] = []

  constructor(private readonly timed: TimedNotes) {}

  /** Looks at time nowS. Returns true when the set of sounding notes is not the same as last time. */
  update(nowS: number): boolean {
    const { notes } = this.timed
    const to = startedBy(this.timed, nowS)
    const next = this.next
    next.length = 0
    for (let i = visibleFrom(this.timed, nowS); i < to; i++) {
      const n = notes[i]
      if (n.endS > nowS && n.pitch >= 21 && n.pitch <= 108) next.push(n)
    }
    const cur = this.current
    let same = cur.length === next.length
    for (let i = 0; same && i < next.length; i++) if (cur[i] !== next[i]) same = false
    this.current = next
    this.next = cur
    return !same
  }

  /**
   * The sounding pitches and their hands as of the last update. Allocates: call it only after a change.
   * When two hands share a pitch, the hand that is not faded wins, so the key stays lit; otherwise the first note wins.
   */
  byPitch(fadedHand?: Hand): Map<number, Hand> {
    const map = new Map<number, Hand>()
    for (const n of this.current) {
      const have = map.get(n.pitch)
      if (have === undefined || (have === fadedHand && n.hand !== fadedHand)) map.set(n.pitch, n.hand)
    }
    return map
  }

  /**
   * The finger of each sounding pitch that has one: the first note of the pitch that has a finger.
   * Notes of the faded hand are skipped when the other hand sounds the pitch. Allocates: call it only after a change.
   */
  fingerByPitch(fadedHand?: Hand): Map<number, Finger> {
    const map = new Map<number, Finger>()
    const shown = this.byPitch(fadedHand)
    for (const n of this.current) {
      if (n.finger === undefined || map.has(n.pitch)) continue
      if (n.hand !== shown.get(n.pitch)) continue
      map.set(n.pitch, n.finger)
    }
    return map
  }
}
