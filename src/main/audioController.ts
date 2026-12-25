import {
  reportJson,
  reportText,
  type LatencyClearReply,
  type LatencyReply,
  type LatencyReportReply,
  type LatencySummary
} from '../shared/latency'
import type { SoundSettings } from '../shared/settings'
import { startConfigFor } from '../shared/settings'
import type {
  AudioState,
  ClickEvent,
  ClickReply,
  EngineStatus,
  ListOutputsReply,
  MidiEvent,
  MidiReconnectReply,
  MidiStatus,
  MidiStatusReply,
  OutputDevice,
  PianoSound,
  SongEvent,
  SongLoop,
  SongPositionReply,
  SongReply,
  StartConfig,
  StartResult,
  StatusReply,
  TestToneReply,
  ToneArgs
} from '../shared/audio'

// The part of the native addon that the controller uses.
export type Engine = {
  start(config?: StartConfig): Promise<StartResult>
  stop(): void
  playTestTone(frequencyHz?: number, seconds?: number): void
  listOutputs(): Promise<OutputDevice[]>
  status(): EngineStatus
}

// The piano part of the native addon. It is optional: an older addon without it still
// lets sound work, and the Sound screen says the piano part is missing.
export type MidiEngine = {
  startMidi(): void
  stopMidi(): void
  reconnectMidi(): void
  // Older addons do not report localControl; the controller then says 'unknown'.
  midiStatus(): Omit<MidiStatus, 'localControl'> & { localControl?: MidiStatus['localControl'] }
  onMidiEvent(callback: (events: MidiEvent[]) => void): void
}

// The piano sound part of the native addon. Also optional.
export type PianoEngine = {
  loadPiano(folder: string): Promise<{ samples: number; seconds: number }>
}

// The delay part of the native addon. Also optional: an older addon has none.
export type LatencyEngine = {
  latencySummary(): LatencySummary
  clearLatency(): void
}

// The volume and piano speaker part of the native addon. Also optional: an older addon has none.
export type MixEngine = {
  setVolume(volume: number): void
  setLocalControlOff(off: boolean): void
}

// The song player part of the native addon. Also optional. The sound of a song is made by the engine.
export type SongEngine = {
  playSong(events: SongEvent[], fromMs: number, loopStartMs?: number, loopEndMs?: number): void
  stopSong(): void
  songPosition(): number | null
}

// The count-in and metronome part of the native addon. Also optional: an older addon has none.
export type ClickEngine = {
  playClicks(events: ClickEvent[]): void
  stopClicks(): void
}

export type FullEngine = Engine &
  Partial<MidiEngine> &
  Partial<PianoEngine> &
  Partial<LatencyEngine> &
  Partial<MixEngine> &
  Partial<SongEngine> &
  Partial<ClickEngine>

const missingOutputNote = 'Your saved sound output was not found, so the default output is used.'
const delayMissing = 'The delay part of the sound engine is not available.'
const delayUnreadable = 'The delay numbers could not be read.'

// Checks the numbers from the engine before the screen sees them.
function isLatencySummary(value: unknown): value is LatencySummary {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  const numbers = ['count', 'medianMs', 'p95Ms', 'maxMs', 'outputMs', 'bufferFrames', 'sampleRate', 'underruns']
  return typeof v['backend'] === 'string' && numbers.every((key) => typeof v[key] === 'number' && Number.isFinite(v[key]))
}

function reason(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

// Keeps the last start result or error so the Sound screen can ask for it at any time.
// It never throws to its callers: every answer is data. It does no sound work itself.
export function createAudioController(
  source: { engine?: FullEngine; loadError?: string },
  options: { restartBackoffMs?: number[]; healthCheckMs?: number } = {}
) {
  const restartBackoffMs = options.restartBackoffMs ?? [500, 1000, 2000]
  const healthCheckMs = options.healthCheckMs ?? 1000
  const engine = source.engine
  const missing = source.loadError ?? 'The sound engine is not available.'
  const midiMissing = 'The piano part of the sound engine is not available.'
  const pianoMissing = 'The piano sound is not part of this sound engine.'
  // The sound output and the piano sound are separate: one can fail without the other.
  let current: Omit<AudioState, 'piano' | 'pianoError'> = { phase: 'off' }
  let piano: PianoSound = engine ? 'loading' : 'failed'
  let pianoError: string | undefined = engine ? undefined : missing
  let pianoLoading: Promise<void> | undefined
  // The start settings of the sound that is running now (set only when a start worked).
  let runningConfig: StartConfig | undefined
  // The start that is opening now, if any. Settings wait for it to settle.
  let pendingStart: Promise<AudioState> | undefined
  // The newest settings Bar wants, and the pass that is working towards them (if any).
  let wanted: SoundSettings | undefined
  let applying: Promise<AudioState> | undefined
  // Set by retry: the next settle step starts sound even when the running sound matches. Read once, then cleared.
  let forceRestart = false
  // Set when the saved output was not found and the default output is used. Cleared by the next settings change.
  let settingsNote: string | undefined

  // True while the launch waits for the piano sound before it opens the output. The screen
  // then says sound is starting, not off.
  let launching = false

  // True while the app window is not in front (blurred, minimised or hidden).
  let background = false
  // True while the output is let go on purpose because of that. The settings pass does not open
  // an output that takes a whole device while the window is in the background.
  let suspended = false
  // The start settings the output had when it was let go, for a resume with no saved settings.
  let resumeConfig: StartConfig | undefined

  const view = (): AudioState => {
    const shown = launching && current.phase === 'off' ? { phase: 'starting' as const } : current
    const withNote = settingsNote ? { ...shown, settingsNote } : shown
    const base = suspended && current.phase === 'off' ? { ...withNote, pausedInBackground: true } : withNote
    return pianoError ? { ...base, piano, pianoError } : { ...base, piano }
  }

  // Forgets the remembered key timings. Never throws.
  const forgetDelays = (): void => {
    if (!engine || typeof engine.clearLatency !== 'function' || keepDelays) return
    try {
      engine.clearLatency()
    } catch (error) {
      console.error('The delay numbers could not be cleared:', error)
    }
  }

  const latencySummary = (): LatencyReply => {
    if (!engine || typeof engine.latencySummary !== 'function') return { ok: false, error: delayMissing }
    try {
      const summary = engine.latencySummary()
      return isLatencySummary(summary) ? { ok: true, summary } : { ok: false, error: delayUnreadable }
    } catch (error) {
      return { ok: false, error: reason(error, delayUnreadable) }
    }
  }

  // Opens the sound output through the one start path. Clears the delays before and after.
  // A call while a start is opening returns that start's answer; the settings pass runs again after it.
  const start = (config: StartConfig): Promise<AudioState> => {
    // Only when nothing runs, or the running output is a whole-device one too: an explicit start that
    // would replace a shared output opens normally.
    const runningWhole = current.phase !== 'on' || takesWholeDevice(current.result?.backend)
    if (background && takesWholeDevice(config.backend) && current.phase !== 'starting' && runningWhole) {
      // In the background an output that takes the whole device stays closed; it opens when the window is back.
      if (current.phase === 'on') releaseOutput()
      else current = { phase: 'off' }
      resumeConfig = config
      suspended = true
      return Promise.resolve(view())
    }
    if (current.phase === 'starting') return Promise.resolve(view())
    if (!engine) {
      current = { phase: 'failed', error: missing }
      return Promise.resolve(view())
    }
    current = { phase: 'starting' }
    runningConfig = undefined
    // A new start means new settings, so the old key timings must not mix in. The engine can
    // keep unread timings from the old session, so forget again once the start has settled.
    forgetDelays()
    const run = openSound(config)
    pendingStart = run
    void run.then(() => {
      if (pendingStart === run) pendingStart = undefined
    })
    return run
  }

  const openSound = async (config: StartConfig): Promise<AudioState> => {
    try {
      current = { phase: 'on', result: await engine!.start(config) }
      runningConfig = config
    } catch (error) {
      current = { phase: 'failed', error: reason(error, 'Sound could not start.') }
    }
    forgetDelays()
    return view()
  }

  // The output the saved settings name, or the default when that output is not listed.
  // Returns the note to show when it falls back. If the outputs cannot be listed, the saved one is tried.
  const configFor = async (settings: SoundSettings): Promise<{ config: StartConfig; note?: string }> => {
    const config = startConfigFor(settings)
    if (config.deviceId === undefined || !engine || typeof engine.listOutputs !== 'function') return { config }
    let outputs: OutputDevice[]
    try {
      outputs = await engine.listOutputs()
    } catch {
      return { config }
    }
    if (outputs.some((output) => output.id === config.deviceId)) return { config }
    const fallback: StartConfig = { backend: config.backend, bufferFrames: config.bufferFrames }
    return { config: fallback, note: missingOutputNote }
  }

  // Works towards the newest wanted settings until a finished start matches them. Only the
  // latest settings count: a change during a start means one more start, not a queue.
  const settlePass = async (): Promise<AudioState> => {
    let target: SoundSettings
    for (;;) {
      target = wanted as SoundSettings
      const { config, note } = await configFor(target)
      if (pendingStart) await pendingStart
      if (target !== wanted) continue
      settingsNote = note
      const force = forceRestart
      forceRestart = false
      if (background && takesWholeDevice(config.backend)) {
        // The window is in the background: keep the device free for other apps. It opens when the window is back.
        if (current.phase === 'on') releaseOutput()
        else current = { phase: 'off' }
        suspended = true
      } else if (force || current.phase !== 'on' || !sameStart(runningConfig, config)) {
        suspended = false
        await start(config)
      }
      if (target === wanted && !forceRestart) break
    }
    setVolume(target.volume)
    setPianoSpeakers(target.pianoSpeakers)
    return view()
  }

  // Sets the volume on the engine. Never throws; it does not restart anything.
  const setVolume = (volume: number): void => {
    if (!engine || typeof engine.setVolume !== 'function') return
    try {
      engine.setVolume(volume)
    } catch (error) {
      console.error('The volume could not be set:', error)
    }
  }

  // Piano speakers on means Local Control off is false. Never throws.
  const setPianoSpeakers = (on: boolean): void => {
    if (!engine || typeof engine.setLocalControlOff !== 'function') return
    try {
      engine.setLocalControlOff(!on)
    } catch (error) {
      console.error('The piano speakers could not be set:', error)
    }
  }

  // Applies the saved settings. Sound restarts only when the output, mode or buffer differ from
  // the running sound (or no sound is on). Volume and the piano speakers apply once it settles.
  // Settings sent while a start is opening are not lost: the newest ones are applied after it.
  const applySettings = (next: SoundSettings): Promise<AudioState> => {
    wanted = next
    if (applying) return applying
    applying = settlePass().finally(() => {
      applying = undefined
    })
    return applying
  }

  // Restarts that happened since the output was last seen healthy for a while.
  let restarts = 0
  let healthyChecks = 0
  let checking = false
  // True during an automatic restart: the delay numbers are kept, not cleared.
  let keepDelays = false
  const phaseNow = (): AudioState['phase'] => current.phase

  const stalled = (): boolean => {
    try {
      return engine!.status().failed
    } catch {
      return false
    }
  }

  const stalledReason =
    'The sound device stopped responding. Press Try again, or set Mode to Shared with other apps.'

  // When the engine says the device stalled or failed while sound is on, restarts the output
  // through the normal settings path (so it uses the settings Bar has now): up to 3 tries with a
  // growing wait. If the device still stalls after the last try, the failure is shown (with Try
  // again). The delay numbers are kept. Never throws.
  const checkHealth = async (): Promise<void> => {
    if (checking || !engine || current.phase !== 'on' || pendingStart || applying || !runningConfig) return
    if (!stalled()) {
      if (++healthyChecks >= 5) restarts = 0
      return
    }
    healthyChecks = 0
    checking = true
    try {
      const lastConfig = runningConfig
      let failedByRestart = false
      while (restarts < restartBackoffMs.length) {
        const wait = restartBackoffMs[restarts] ?? 0
        restarts++
        await new Promise<void>((resolve) => setTimeout(resolve, wait))
        // Someone else took over during the wait (Mode change, Try again, stop): leave it to them.
        const phase = phaseNow()
        const stillOurs = phase === 'on' ? stalled() : failedByRestart && phase === 'failed'
        if (applying || pendingStart || !stillOurs) return
        keepDelays = true
        try {
          if (wanted) {
            forceRestart = true
            await applySettings(wanted)
          } else {
            await start(lastConfig)
          }
        } finally {
          keepDelays = false
        }
        const after = phaseNow()
        if (after === 'on' && !stalled()) return
        failedByRestart = after === 'failed' // a failed restart shows its own reason; try again
        if (after !== 'on' && after !== 'failed') return
      }
      if (phaseNow() === 'on' && stalled()) {
        current = { phase: 'failed', error: stalledReason }
        runningConfig = undefined
      }
    } finally {
      checking = false
    }
  }

  const songMissing = 'The song player of the sound engine is not available.'
  const clicksMissing = 'The click part of the sound engine is not available.'

  // Closes the sound output only. The piano (MIDI) watcher is a separate part of the engine and keeps running.
  const releaseOutput = (): void => {
    if (!engine) return
    stopSong()
    try {
      engine.stop()
    } catch (error) {
      console.error('Sound did not stop cleanly:', error)
    }
    current = { phase: 'off' }
    runningConfig = undefined
  }

  const songPlaying = (): boolean => {
    if (!engine || typeof engine.songPosition !== 'function') return false
    try {
      return engine.songPosition() !== null
    } catch {
      return false
    }
  }

  const settled = async (): Promise<void> => {
    for (;;) {
      const busy = applying ?? pendingStart
      if (!busy) return
      await busy.catch(() => undefined)
    }
  }

  // The window left the front: let go of an output that takes the whole device, so other apps can use it.
  const suspendOutput = async (): Promise<void> => {
    await settled()
    if (!background || current.phase !== 'on' || !takesWholeDevice(current.result?.backend)) return
    // A song that plays is the thing in use: keep the output. It is let go on the next blur with no song.
    if (songPlaying()) return
    resumeConfig = runningConfig
    releaseOutput()
    suspended = true
  }

  // The window is back in front: open the output again with the saved settings, through the normal settings path.
  const resumeOutput = async (): Promise<void> => {
    await settled()
    if (!suspended || background) return
    suspended = false
    const before = resumeConfig
    // The same output again is the same session to Bar, so his delay numbers stay (checked once it settles).
    keepDelays = true
    try {
      if (wanted) {
        forceRestart = true
        await applySettings(wanted)
      } else if (resumeConfig) {
        await start(resumeConfig)
      }
    } finally {
      keepDelays = false
    }
    // Settings changed during the wait: the old numbers belong to another output, so forget them.
    if (before === undefined || !sameStart(before, runningConfig ?? {})) forgetDelays()
  }

  // Stops the song and releases its notes. Never throws; nothing playing is not an error.
  const stopSong = (): SongReply => {
    if (!engine || typeof engine.stopSong !== 'function') return { ok: true }
    try {
      engine.stopSong()
    } catch (error) {
      console.error('The song did not stop cleanly:', error)
    }
    return { ok: true }
  }

  // Stops the clicks. Never throws; nothing playing is not an error.
  const stopClicks = (): ClickReply => {
    if (!engine || typeof engine.stopClicks !== 'function') return { ok: true }
    try {
      engine.stopClicks()
    } catch (error) {
      console.error('The clicks did not stop cleanly:', error)
    }
    return { ok: true }
  }

  return {
    state(): AudioState {
      return view()
    },

    // Loads the piano sound from `folder`. It never throws and never touches the sound output:
    // if it fails, the simple tone keeps playing. A second call while loading waits for the first.
    loadPiano(folder: string): Promise<void> {
      if (pianoLoading) return pianoLoading
      if (!engine) return Promise.resolve()
      if (typeof engine.loadPiano !== 'function') {
        piano = 'failed'
        pianoError = pianoMissing
        return Promise.resolve()
      }
      piano = 'loading'
      pianoError = undefined
      pianoLoading = engine.loadPiano(folder).then(
        () => {
          piano = 'ready'
          pianoLoading = undefined
        },
        (error: unknown) => {
          piano = 'failed'
          pianoError = reason(error, 'The piano sound could not load.')
          pianoLoading = undefined
        }
      )
      return pianoLoading
    },

    start,

    applySettings,

    setLaunching(on: boolean): void {
      launching = on
    },

    checkHealth,

    // Looks at the output now and then, and restarts it if the device stalled.
    // Returns a function that stops the looking.
    watchHealth(): () => void {
      const timer = setInterval(() => void checkHealth(), healthCheckMs)
      return () => clearInterval(timer)
    },

    // Try again: starts sound with these settings even when they match the running sound
    // (a failed start, or a fallback mode). While a pass is running it only asks that pass for a
    // start: the pass already works towards the newest settings, which must not be replaced by older ones.
    retry(next: SoundSettings): Promise<AudioState> {
      forceRestart = true
      if (applying) return applying
      return applySettings(next)
    },

    setVolume,
    setPianoSpeakers,

    // Tells the controller whether the app window is in the background. In the modes that take the
    // whole device the output is let go while it is, and opened again when the window is back.
    async setBackground(on: boolean): Promise<void> {
      background = on
      if (!engine) return
      await (on ? suspendOutput() : resumeOutput())
    },

    stop(): void {
      if (!engine) return
      releaseOutput()
      suspended = false
    },

    testTone(args: ToneArgs): TestToneReply {
      if (!engine || current.phase !== 'on') return { ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' }
      try {
        engine.playTestTone(args.frequencyHz, args.seconds)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: reason(error, 'The test sound could not play.') }
      }
    },

    async listOutputs(): Promise<ListOutputsReply> {
      if (!engine) return { ok: false, error: missing }
      try {
        return { ok: true, outputs: await engine.listOutputs() }
      } catch (error) {
        return { ok: false, error: reason(error, 'The sound outputs could not be listed.') }
      }
    },

    status(): StatusReply {
      if (!engine) return { ok: false, error: missing }
      try {
        return { ok: true, status: engine.status() }
      } catch (error) {
        return { ok: false, error: reason(error, 'The sound status could not be read.') }
      }
    },

    // Starts the piano watcher and sends each batch of key events to `onBatch`.
    // The callback runs on the main process; a throw in `onBatch` is caught here.
    startMidi(onBatch: (events: MidiEvent[]) => void): void {
      if (!engine || typeof engine.startMidi !== 'function' || typeof engine.onMidiEvent !== 'function') return
      try {
        engine.startMidi()
        engine.onMidiEvent((events) => {
          try {
            onBatch(events)
          } catch (error) {
            console.error('A piano event could not be passed on:', error)
          }
        })
      } catch (error) {
        console.error('The piano could not be started:', error)
      }
    },

    stopMidi(): void {
      if (!engine || typeof engine.stopMidi !== 'function') return
      try {
        engine.stopMidi()
      } catch (error) {
        console.error('The piano did not stop cleanly:', error)
      }
    },

    midiStatus(): MidiStatusReply {
      if (!engine || typeof engine.midiStatus !== 'function') return { ok: false, error: midiMissing }
      try {
        const status = engine.midiStatus()
        return { ok: true, status: { ...status, localControl: status.localControl ?? 'unknown' } }
      } catch (error) {
        return { ok: false, error: reason(error, 'The piano status could not be read.') }
      }
    },

    reconnectMidi(): MidiReconnectReply {
      if (!engine || typeof engine.reconnectMidi !== 'function') return { ok: false, error: midiMissing }
      try {
        engine.reconnectMidi()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: reason(error, 'The piano could not be reconnected.') }
      }
    },

    // Listen mode. The engine plays the song; these only start it, stop it and read where it is.
    // The events were checked in the main process before they got here.
    playSong(events: SongEvent[], fromMs: number, loop?: SongLoop): SongReply {
      if (!engine || current.phase !== 'on') return { ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' }
      if (typeof engine.playSong !== 'function') return { ok: false, error: songMissing }
      try {
        engine.playSong(events, fromMs, loop?.startMs, loop?.endMs)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: reason(error, 'The song could not start.') }
      }
    },

    stopSong,

    // Count-in and metronome clicks. The engine makes the clicks; these only start and stop them.
    // The events were checked in the main process before they got here.
    playClicks(events: ClickEvent[]): ClickReply {
      if (!engine || current.phase !== 'on') return { ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' }
      if (typeof engine.playClicks !== 'function') return { ok: false, error: clicksMissing }
      try {
        engine.playClicks(events)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: reason(error, 'The clicks could not start.') }
      }
    },

    stopClicks,

    // Where the song is, in ms, or null when none plays.
    songPosition(): SongPositionReply {
      if (!engine) return { ok: false, error: missing }
      if (typeof engine.songPosition !== 'function') return { ok: false, error: songMissing }
      try {
        const positionMs = engine.songPosition()
        if (positionMs === null || (typeof positionMs === 'number' && Number.isFinite(positionMs))) {
          return { ok: true, positionMs }
        }
        return { ok: false, error: 'The song position could not be read.' }
      } catch (error) {
        return { ok: false, error: reason(error, 'The song position could not be read.') }
      }
    },

    // The delay test: the numbers so far, and a way to forget them.
    latencySummary,

    clearLatency(): LatencyClearReply {
      if (!engine || typeof engine.clearLatency !== 'function') return { ok: false, error: delayMissing }
      try {
        engine.clearLatency()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: reason(error, 'The delay numbers could not be cleared.') }
      }
    },

    // The report text and JSON for the numbers now. Writing the files is the main process's job.
    latencyReport(now: Date): LatencyReportReply {
      const result = latencySummary()
      if (!result.ok) return result
      return { ok: true, text: reportText(result.summary, now), json: reportJson(result.summary, now) }
    }
  }
}

// Exclusive and ASIO outputs take the whole sound device, so no other app can use it meanwhile.
function takesWholeDevice(backend: string | undefined): boolean {
  return backend === 'wasapi-exclusive' || backend === 'asio'
}

// Two start configs are the same sound when output, mode and buffer match.
function sameStart(a: StartConfig | undefined, b: StartConfig): boolean {
  return a !== undefined && a.deviceId === b.deviceId && a.backend === b.backend && a.bufferFrames === b.bufferFrames
}

export type AudioController = ReturnType<typeof createAudioController>
