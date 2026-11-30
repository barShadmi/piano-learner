// The song clock: tells the view which second of the song it is now.
// Pure TypeScript. The time source can be replaced in tests.

export interface SongClockOptions {
  /** Real time in milliseconds. Defaults to performance.now(). */
  now?: () => number
}

export class SongClock {
  private readonly now: () => number
  private playing = false
  private rate = 1
  /** Song position in seconds when the clock was last anchored. */
  private anchorSong = 0
  /** Real time in milliseconds when the clock was last anchored. */
  private anchorReal = 0
  /** The clock never reads past this song second (the next waiting step). Undefined: no limit. */
  private ceiling: number | undefined


  constructor(options: SongClockOptions = {}) {
    this.now = options.now ?? (() => performance.now())
  }

  /** 1 = normal speed. 0.5 = half speed. */
  get speed(): number {
    return this.rate
  }

  get isPlaying(): boolean {
    return this.playing
  }

  /** The song position in seconds right now. */
  nowSeconds(): number {
    if (!this.playing) return this.anchorSong
    const real = this.now()
    const at = this.anchorSong + ((real - this.anchorReal) / 1000) * this.rate
    if (this.ceiling !== undefined && at >= this.ceiling) {
      // Stuck at the ceiling: the time past it is dropped, so raising the ceiling goes on from here without a jump.
      this.anchorSong = this.ceiling
      this.anchorReal = real
      return this.ceiling
    }
    return at
  }

  /**
   * The clock cannot run past this second between two frames (wait-for-key sets it to the next waiting step).
   * Undefined removes the limit. A seek also removes it, because a jump is a new place.
   */
  setCeiling(seconds: number | undefined): void {
    this.ceiling = seconds
    if (seconds !== undefined) {
      // Read once so a position already past the new ceiling is pulled back to it.
      if (this.playing) this.nowSeconds()
      else if (this.anchorSong > seconds) this.anchorSong = seconds
    }
  }

  /** Start (or keep) playing. With a speed, the position is kept and the new speed is used. */
  play(speed?: number): void {
    if (speed !== undefined) {
      this.reanchor()
      this.rate = speed
    }
    if (this.playing) return
    this.anchorReal = this.now()
    this.playing = true
  }

  /** Change the speed without starting or stopping. A paused clock keeps it for the next play(). */
  setSpeed(speed: number): void {
    this.reanchor()
    this.rate = speed
  }

  /** Stop at the current position. */
  pause(): void {
    if (!this.playing) return
    this.anchorSong = this.nowSeconds()
    this.playing = false
  }

  /** Move to a position in seconds. Keeps playing if it was playing. */
  seek(seconds: number): void {
    this.ceiling = undefined
    this.anchorSong = seconds
    this.anchorReal = this.now()
  }

  // Store the current position so a speed change does not jump.
  private reanchor(): void {
    if (this.playing) {
      this.anchorSong = this.nowSeconds()
      this.anchorReal = this.now()
    }
  }
}
