import { describe, expect, it } from 'vitest'
import { createAudioController, type Engine, type MidiEngine } from './audioController'
import type { MidiEvent, MidiStatus, StartConfig, StartResult } from '../shared/audio'
import type { SoundSettings } from '../shared/settings'
import type { PianoEngine, LatencyEngine, SongEngine } from './audioController'
import type { ClickEvent, SongEvent } from '../shared/audio'
import type { LatencySummary } from '../shared/latency'

const goodResult: StartResult = {
  backend: 'wasapi-exclusive',
  deviceName: 'Headphones',
  sampleRate: 48000,
  bufferFrames: 128,
  outputLatencyMs: 2.7
}

function fakeEngine(over: Partial<Engine> = {}): Engine & { toneCalls: number; stopCalls: number } {
  const engine = {
    toneCalls: 0,
    stopCalls: 0,
    start: async () => goodResult,
    stop() {
      engine.stopCalls++
    },
    playTestTone() {
      engine.toneCalls++
    },
    listOutputs: async () => [],
    status: () => ({
      running: true,
      failed: false,
      sampleRate: 48000,
      bufferFrames: 128,
      callbacks: 1,
      underruns: 0,
      measuredLatencyMs: 0
    }),
    ...over
  }
  return engine
}

describe('createAudioController', () => {
  it('begins off', () => {
    const c = createAudioController({ engine: fakeEngine() })
    expect(c.state()).toEqual({ phase: 'off', piano: 'loading' })
  })

  it('is starting while the engine opens, then on with the result', async () => {
    let release: (r: StartResult) => void = () => {}
    const c = createAudioController({
      engine: fakeEngine({ start: () => new Promise<StartResult>((r) => (release = r)) })
    })
    const pending = c.start({})
    expect(c.state().phase).toBe('starting')
    release(goodResult)
    expect(await pending).toEqual({ phase: 'on', result: goodResult, piano: 'loading' })
    expect(c.state()).toEqual({ phase: 'on', result: goodResult, piano: 'loading' })
  })

  it('is failed with the reason when the engine rejects', async () => {
    const c = createAudioController({
      engine: fakeEngine({ start: async () => Promise.reject(new Error('No sound card found.')) })
    })
    expect(await c.start({})).toEqual({
      phase: 'failed',
      error: 'No sound card found.',
      piano: 'loading'
    })
  })

  it('is failed with the load error when the engine is missing', async () => {
    const c = createAudioController({ loadError: 'The sound engine file is missing.' })
    expect(await c.start({})).toMatchObject({
      phase: 'failed',
      error: 'The sound engine file is missing.'
    })
  })

  it('does not start a second time while one is opening', async () => {
    let starts = 0
    let release: (r: StartResult) => void = () => {}
    const c = createAudioController({
      engine: fakeEngine({
        start: () => {
          starts++
          return new Promise<StartResult>((r) => (release = r))
        }
      })
    })
    const first = c.start({})
    const second = await c.start({})
    expect(second.phase).toBe('starting')
    expect(starts).toBe(1)
    release(goodResult)
    await first
  })

  it('can try again after a failure', async () => {
    let attempt = 0
    const c = createAudioController({
      engine: fakeEngine({
        start: async () => {
          attempt++
          if (attempt === 1) throw new Error('Device busy.')
          return goodResult
        }
      })
    })
    expect((await c.start({})).phase).toBe('failed')
    expect((await c.start({})).phase).toBe('on')
  })

  it('plays the test tone only when sound is on', async () => {
    const engine = fakeEngine()
    const c = createAudioController({ engine })
    expect(c.testTone({})).toEqual({ ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' })
    expect(engine.toneCalls).toBe(0)
    await c.start({})
    expect(c.testTone({})).toEqual({ ok: true })
    expect(engine.toneCalls).toBe(1)
  })

  it('turns an engine error from the tone into a plain reply', async () => {
    const c = createAudioController({
      engine: fakeEngine({
        playTestTone: () => {
          throw new Error('Sound is not running.')
        }
      })
    })
    await c.start({})
    expect(c.testTone({})).toEqual({ ok: false, error: 'Sound is not running.' })
  })

  it('stops the engine and goes off', async () => {
    const engine = fakeEngine()
    const c = createAudioController({ engine })
    await c.start({})
    c.stop()
    expect(engine.stopCalls).toBe(1)
    expect(c.state()).toEqual({ phase: 'off', piano: 'loading' })
  })

  it('does not throw when stopping without an engine', () => {
    const c = createAudioController({ loadError: 'x' })
    expect(() => c.stop()).not.toThrow()
  })

  it('answers list and status with replies, never by throwing', async () => {
    const none = createAudioController({ loadError: 'No engine.' })
    expect(await none.listOutputs()).toEqual({ ok: false, error: 'No engine.' })
    expect(none.status()).toEqual({ ok: false, error: 'No engine.' })

    const c = createAudioController({
      engine: fakeEngine({
        listOutputs: async () => Promise.reject(new Error('Could not list.')),
        status: () => {
          throw new Error('Broken.')
        }
      })
    })
    expect(await c.listOutputs()).toEqual({ ok: false, error: 'Could not list.' })
    expect(c.status()).toEqual({ ok: false, error: 'Broken.' })
  })
})

const idle: MidiStatus = {
  connected: false,
  events: 0,
  droppedSound: 0,
  droppedScreen: 0,
  localControl: 'unknown'
}

function fakeMidi(over: Partial<MidiEngine> = {}) {
  const midi = {
    started: 0,
    stopped: 0,
    reconnects: 0,
    callback: undefined as undefined | ((events: MidiEvent[]) => void),
    startMidi() {
      midi.started++
    },
    stopMidi() {
      midi.stopped++
      midi.callback = undefined
    },
    reconnectMidi() {
      midi.reconnects++
    },
    midiStatus: (): MidiStatus => idle,
    onMidiEvent(cb: (events: MidiEvent[]) => void) {
      midi.callback = cb
    },
    ...over
  }
  return midi
}

const keyDown: MidiEvent = { kind: 'on', note: 60, velocity: 64, timeUs: 10 }

describe('createAudioController piano (MIDI)', () => {
  it('answers the piano status from the engine', () => {
    const c = createAudioController({ engine: { ...fakeEngine(), ...fakeMidi() } })
    expect(c.midiStatus()).toEqual({ ok: true, status: idle })
  })

  it('says the piano part is missing when the engine has none', () => {
    const c = createAudioController({ engine: fakeEngine() })
    expect(c.midiStatus()).toEqual({ ok: false, error: expect.any(String) })
    expect(c.reconnectMidi()).toEqual({ ok: false, error: expect.any(String) })
    expect(() => c.startMidi(() => {})).not.toThrow()
    expect(() => c.stopMidi()).not.toThrow()
  })

  it('starts the piano and sends each batch of key events to the caller, in order', () => {
    const midi = fakeMidi()
    const c = createAudioController({ engine: { ...fakeEngine(), ...midi } })
    const received: MidiEvent[] = []
    c.startMidi((batch) => received.push(...batch))
    expect(midi.started).toBe(1)
    const up: MidiEvent = { kind: 'off', note: 60, velocity: 0, timeUs: 20 }
    midi.callback?.([keyDown, up])
    expect(received).toEqual([keyDown, up])
  })

  it('never lets an error from the caller reach the piano side', () => {
    const midi = fakeMidi()
    const c = createAudioController({ engine: { ...fakeEngine(), ...midi } })
    c.startMidi(() => {
      throw new Error('Screen gone.')
    })
    expect(() => midi.callback?.([keyDown])).not.toThrow()
  })

  it('stops the piano and lets go of the callback', () => {
    const midi = fakeMidi()
    const c = createAudioController({ engine: { ...fakeEngine(), ...midi } })
    c.startMidi(() => {})
    c.stopMidi()
    expect(midi.stopped).toBe(1)
    expect(midi.callback).toBeUndefined()
  })

  it('passes on whether the piano speakers are off, as the engine reports it', () => {
    const off: MidiStatus = { ...idle, connected: true, portName: 'P-121', localControl: 'off' }
    const c = createAudioController({ engine: { ...fakeEngine(), ...fakeMidi({ midiStatus: () => off }) } })
    expect(c.midiStatus()).toEqual({ ok: true, status: off })
  })

  it('says unknown when an older engine does not report Local Control', () => {
    const older = { connected: true, portName: 'P-121', events: 0, droppedSound: 0, droppedScreen: 0 } as MidiStatus
    const c = createAudioController({ engine: { ...fakeEngine(), ...fakeMidi({ midiStatus: () => older }) } })
    expect(c.midiStatus()).toEqual({ ok: true, status: { ...older, localControl: 'unknown' } })
  })

  it('asks the engine to reconnect and says ok', () => {
    const midi = fakeMidi()
    const c = createAudioController({ engine: { ...fakeEngine(), ...midi } })
    expect(c.reconnectMidi()).toEqual({ ok: true })
    expect(midi.reconnects).toBe(1)
  })

  it('turns an error from the piano side into a plain reply', () => {
    const c = createAudioController({
      engine: {
        ...fakeEngine(),
        ...fakeMidi({
          midiStatus: () => {
            throw new Error('Broken.')
          }
        })
      }
    })
    expect(c.midiStatus()).toEqual({ ok: false, error: 'Broken.' })
  })
})

function fakePiano(over: Partial<PianoEngine> = {}) {
  const piano = {
    folders: [] as string[],
    loadPiano: async (folder: string) => {
      piano.folders.push(folder)
      return { samples: 120, seconds: 1.5 }
    },
    ...over
  }
  return piano
}

describe('createAudioController piano sound', () => {
  it('says loading until the piano sound has loaded, then ready', async () => {
    let release: () => void = () => {}
    const piano = fakePiano({
      loadPiano: () =>
        new Promise((resolve) => {
          release = () => resolve({ samples: 120, seconds: 1 })
        })
    })
    const c = createAudioController({ engine: { ...fakeEngine(), ...piano } })
    const pending = c.loadPiano('/songs/piano')
    expect(c.state().piano).toBe('loading')
    release()
    await pending
    expect(c.state()).toEqual({ phase: 'off', piano: 'ready' })
  })

  it('loads from the folder it is given', async () => {
    const piano = fakePiano()
    const c = createAudioController({ engine: { ...fakeEngine(), ...piano } })
    await c.loadPiano('/songs/piano')
    expect(piano.folders).toEqual(['/songs/piano'])
  })

  it('is failed with the reason when loading fails, and sound is not affected', async () => {
    const piano = fakePiano({ loadPiano: async () => Promise.reject(new Error('No piano sounds found.')) })
    const c = createAudioController({ engine: { ...fakeEngine(), ...piano } })
    await c.start({})
    await c.loadPiano('/nowhere')
    expect(c.state()).toEqual({
      phase: 'on',
      result: goodResult,
      piano: 'failed',
      pianoError: 'No piano sounds found.'
    })
  })

  it('keeps the piano answer when sound starts or stops afterwards', async () => {
    const c = createAudioController({ engine: { ...fakeEngine(), ...fakePiano() } })
    await c.loadPiano('/p')
    expect(await c.start({})).toMatchObject({ phase: 'on', piano: 'ready' })
    c.stop()
    expect(c.state()).toEqual({ phase: 'off', piano: 'ready' })
  })

  it('asks the engine once when told twice while loading', async () => {
    let release: () => void = () => {}
    let calls = 0
    const piano = fakePiano({
      loadPiano: () => {
        calls++
        return new Promise((resolve) => {
          release = () => resolve({ samples: 120, seconds: 1 })
        })
      }
    })
    const c = createAudioController({ engine: { ...fakeEngine(), ...piano } })
    const first = c.loadPiano('/p')
    const second = c.loadPiano('/p')
    release()
    await Promise.all([first, second])
    expect(calls).toBe(1)
    expect(c.state().piano).toBe('ready')
  })

  it('says plainly that the piano sound is missing when the engine is old', async () => {
    const c = createAudioController({ engine: fakeEngine() })
    await c.loadPiano('/p')
    expect(c.state()).toMatchObject({ piano: 'failed', pianoError: expect.stringMatching(/\.$/) })
  })

  it('says failed when there is no engine at all', async () => {
    const c = createAudioController({ loadError: 'The sound engine file is missing.' })
    expect(c.state().piano).toBe('failed')
    await expect(c.loadPiano('/p')).resolves.toBeUndefined()
    expect(c.state().pianoError).toMatch(/\.$/)
  })
})

const summary: LatencySummary = {
  count: 20,
  medianMs: 4.2,
  p95Ms: 5.1,
  maxMs: 6,
  outputMs: 2.7,
  bufferFrames: 128,
  sampleRate: 48000,
  backend: 'wasapi-exclusive',
  underruns: 0
}

function fakeLatency(over: Partial<LatencyEngine> = {}) {
  const latency = {
    clears: 0,
    summaryCalls: 0,
    latencySummary: (): LatencySummary => {
      latency.summaryCalls++
      return summary
    },
    clearLatency() {
      latency.clears++
    },
    ...over
  }
  return latency
}

describe('createAudioController delay test', () => {
  it('answers the delay summary from the engine', () => {
    const c = createAudioController({ engine: { ...fakeEngine(), ...fakeLatency() } })
    expect(c.latencySummary()).toEqual({ ok: true, summary: summary })
  })

  it('says the delay part is missing when the engine has none', () => {
    const c = createAudioController({ engine: fakeEngine() })
    expect(c.latencySummary()).toEqual({ ok: false, error: expect.any(String) })
    expect(c.clearLatency()).toEqual({ ok: false, error: expect.any(String) })
  })

  it('refuses a summary with a number that is not a number, in plain words', () => {
    const c = createAudioController({
      engine: { ...fakeEngine(), ...fakeLatency({ latencySummary: () => ({ ...summary, p95Ms: Number.NaN }) }) }
    })
    expect(c.latencySummary()).toEqual({ ok: false, error: 'The delay numbers could not be read.' })
  })

  it('turns an error from the engine into a plain reply', () => {
    const c = createAudioController({
      engine: {
        ...fakeEngine(),
        ...fakeLatency({
          latencySummary: () => {
            throw new Error('Broken.')
          }
        })
      }
    })
    expect(c.latencySummary()).toEqual({ ok: false, error: 'Broken.' })
  })

  it('clears the remembered delays when the engine is asked to', () => {
    const latency = fakeLatency()
    const c = createAudioController({ engine: { ...fakeEngine(), ...latency } })
    expect(c.clearLatency()).toEqual({ ok: true })
    expect(latency.clears).toBe(1)
  })

  it('clears the remembered delays before and after every start, so no report mixes two settings', async () => {
    const order: string[] = []
    const engine = {
      ...fakeEngine({
        start: async () => {
          order.push('start')
          return goodResult
        }
      }),
      ...fakeLatency({
        clearLatency() {
          order.push('clear')
        }
      })
    }
    const c = createAudioController({ engine })
    await c.start({})
    expect(order).toEqual(['clear', 'start', 'clear'])
  })

  it('clears the remembered delays after a start that fails too', async () => {
    const order: string[] = []
    const engine = {
      ...fakeEngine({
        start: async () => {
          order.push('start')
          throw new Error('Device busy.')
        }
      }),
      ...fakeLatency({
        clearLatency() {
          order.push('clear')
        }
      })
    }
    const c = createAudioController({ engine })
    expect((await c.start({})).phase).toBe('failed')
    expect(order).toEqual(['clear', 'start', 'clear'])
  })

  it('still starts sound when the delay part is missing', async () => {
    const c = createAudioController({ engine: fakeEngine() })
    expect(await c.start({})).toMatchObject({ phase: 'on' })
  })

  it('builds the report text and JSON from the summary, saved at the given time', () => {
    const now = new Date('2026-11-27T13:50:00.000Z')
    const c = createAudioController({ engine: { ...fakeEngine(), ...fakeLatency() } })
    const report = c.latencyReport(now)
    expect(report).toEqual({ ok: true, text: expect.any(String), json: expect.any(String) })
    if (!report.ok) throw new Error('expected a report')
    expect(report.text).toContain('Typical key: about 4.2 ms.')
    expect(JSON.parse(report.json)).toMatchObject({ savedAt: '2026-11-27T13:50:00.000Z', verdict: 'good' })
  })

  it('does not write a report when there is no delay part', () => {
    const c = createAudioController({ engine: fakeEngine() })
    expect(c.latencyReport(new Date())).toEqual({ ok: false, error: expect.any(String) })
  })
})

const saved: SoundSettings = {
  backend: 'wasapi-exclusive',
  bufferFrames: 128,
  volume: 0.8,
  pianoSpeakers: false
}

// An engine that records each start call and each mixer call.
function fakeMixEngine(over: Partial<Engine> = {}) {
  const calls: Array<{ name: string; args?: unknown }> = []
  const engine = {
    calls,
    starts: [] as Array<StartConfig | undefined>,
    volumes: [] as number[],
    speakerOff: [] as boolean[],
    ...fakeEngine({
      start: async (config?: StartConfig) => {
        engine.starts.push(config)
        calls.push({ name: 'start', args: config })
        return goodResult
      },
      ...over
    }),
    setVolume(volume: number) {
      engine.volumes.push(volume)
      calls.push({ name: 'setVolume', args: volume })
    },
    setLocalControlOff(off: boolean) {
      engine.speakerOff.push(off)
      calls.push({ name: 'setLocalControlOff', args: off })
    }
  }
  return engine
}

describe('createAudioController settings', () => {
  it('starts sound with the chosen output, mode and buffer the first time', async () => {
    const engine = fakeMixEngine({ listOutputs: async () => [output('Headphones')] })
    const c = createAudioController({ engine })
    const state = await c.applySettings({ ...saved, deviceId: 'Headphones', bufferFrames: 256 })
    expect(state.phase).toBe('on')
    expect(engine.starts).toEqual([{ deviceId: 'Headphones', backend: 'wasapi-exclusive', bufferFrames: 256 }])
  })

  it('does not restart when only the volume or the piano speakers change', async () => {
    const engine = fakeMixEngine()
    const c = createAudioController({ engine })
    await c.applySettings(saved)
    await c.applySettings({ ...saved, volume: 0.3, pianoSpeakers: true })
    expect(engine.starts.length).toBe(1)
  })

  it('restarts when the buffer size changes, with the new buffer', async () => {
    const engine = fakeMixEngine()
    const c = createAudioController({ engine })
    await c.applySettings(saved)
    await c.applySettings({ ...saved, bufferFrames: 512 })
    expect(engine.starts.length).toBe(2)
    expect(engine.starts[1]).toEqual({ backend: 'wasapi-exclusive', bufferFrames: 512 })
  })

  it('restarts when the output device changes', async () => {
    const engine = fakeMixEngine({ listOutputs: async () => [output('A'), output('B')] })
    const c = createAudioController({ engine })
    await c.applySettings({ ...saved, deviceId: 'A' })
    await c.applySettings({ ...saved, deviceId: 'B' })
    expect(engine.starts.length).toBe(2)
  })

  it('restarts when the mode changes', async () => {
    const engine = fakeMixEngine()
    const c = createAudioController({ engine })
    await c.applySettings(saved)
    await c.applySettings({ ...saved, backend: 'wasapi-shared' })
    expect(engine.starts.length).toBe(2)
  })

  it('clears the remembered delays before and after a restart from settings', async () => {
    const order: string[] = []
    const engine = {
      ...fakeMixEngine(),
      ...fakeLatency({
        clearLatency() {
          order.push('clear')
        }
      })
    }
    engine.start = async () => {
      order.push('start')
      return goodResult
    }
    const c = createAudioController({ engine })
    await c.applySettings(saved)
    expect(order).toEqual(['clear', 'start', 'clear'])
  })

  it('tries to start again when the last start failed, even with the same settings', async () => {
    let attempt = 0
    const engine = fakeMixEngine({
      start: async () => {
        attempt++
        if (attempt === 1) throw new Error('Device busy.')
        return goodResult
      }
    })
    const c = createAudioController({ engine })
    expect((await c.applySettings(saved)).phase).toBe('failed')
    expect((await c.applySettings(saved)).phase).toBe('on')
  })

  it('a retry after a failure starts again with the saved buffer, even when the settings are the same', async () => {
    let attempt = 0
    const engine = fakeMixEngine({
      start: async (config?: StartConfig) => {
        engine.starts.push(config)
        attempt++
        if (attempt === 1) throw new Error('Device busy.')
        return goodResult
      }
    })
    const c = createAudioController({ engine })
    expect((await c.applySettings({ ...saved, bufferFrames: 256 })).phase).toBe('failed')
    expect((await c.retry({ ...saved, bufferFrames: 256 })).phase).toBe('on')
    expect(engine.starts.map((config) => config?.bufferFrames)).toEqual([256, 256])
  })

  it('a retry starts sound again even when it is already on a fallback mode', async () => {
    const engine = fakeMixEngine({
      start: async (config?: StartConfig) => {
        engine.starts.push(config)
        return { ...goodResult, backend: 'wasapi-shared', fallbackReason: 'Exclusive mode is busy.' }
      }
    })
    const c = createAudioController({ engine })
    await c.applySettings(saved)
    await c.retry(saved)
    expect(engine.starts.length).toBe(2)
    expect(engine.starts[1]?.backend).toBe('wasapi-exclusive')
  })

  it('applies the volume once sound is on', async () => {
    const engine = fakeMixEngine()
    const c = createAudioController({ engine })
    await c.applySettings({ ...saved, volume: 0.35 })
    expect(engine.volumes).toEqual([0.35])
  })

  it('turns the piano speakers on by switching Local Control off, and back again', async () => {
    const engine = fakeMixEngine()
    const c = createAudioController({ engine })
    await c.applySettings({ ...saved, pianoSpeakers: true })
    expect(engine.speakerOff).toEqual([false])
    await c.applySettings({ ...saved, pianoSpeakers: false })
    expect(engine.speakerOff).toEqual([false, true])
  })

  it('applies the volume and speakers at once, with no restart, through the setters', () => {
    const engine = fakeMixEngine()
    const c = createAudioController({ engine })
    c.setVolume(0.6)
    c.setPianoSpeakers(true)
    expect(engine.volumes).toEqual([0.6])
    expect(engine.speakerOff).toEqual([false])
    expect(engine.starts.length).toBe(0)
  })

  it('does nothing and does not throw when the engine has no mixer part', async () => {
    const c = createAudioController({ engine: fakeEngine() })
    expect(() => c.setVolume(0.5)).not.toThrow()
    expect(() => c.setPianoSpeakers(true)).not.toThrow()
    expect((await c.applySettings(saved)).phase).toBe('on')
  })

  it('turns an error from the mixer into a log line, not a throw', () => {
    const engine = fakeMixEngine()
    engine.setVolume = () => {
      throw new Error('Broken.')
    }
    const c = createAudioController({ engine })
    expect(() => c.setVolume(0.5)).not.toThrow()
  })
})

function output(id: string) {
  return { id, name: id, isDefault: false, backend: 'wasapi-exclusive' }
}

// Lets pending promise callbacks run.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('createAudioController settings that change while a start is opening', () => {
  it('keeps the newest settings and restarts once more so the final sound matches them', async () => {
    const starts: StartConfig[] = []
    const releases: Array<(r: StartResult) => void> = []
    const engine = fakeMixEngine({
      start: (config?: StartConfig) => {
        starts.push(config ?? {})
        return new Promise<StartResult>((r) => releases.push(r))
      }
    })
    const c = createAudioController({ engine })
    const first = c.applySettings(saved)
    await settle()
    const second = c.applySettings({ ...saved, bufferFrames: 256, volume: 0.2 })
    releases[0]({ ...goodResult, bufferFrames: 128 })
    await settle()
    expect(starts.length).toBe(2)
    expect(starts[1]).toEqual({ backend: 'wasapi-exclusive', bufferFrames: 256 })
    releases[1]({ ...goodResult, bufferFrames: 256 })
    const [, final] = await Promise.all([first, second])
    expect(final.phase).toBe('on')
    expect(final.result?.bufferFrames).toBe(256)
    expect(engine.volumes).toEqual([0.2])
  })

  it('a retry queued behind a running pass never replays old settings over a newer change', async () => {
    const listReleases: Array<(o: ReturnType<typeof output>[]) => void> = []
    const engine = fakeMixEngine({
      listOutputs: () => new Promise((r) => listReleases.push(r))
    })
    const c = createAudioController({ engine })
    const withDevice = { ...saved, deviceId: 'A' }
    const first = c.applySettings(withDevice)
    await settle()
    const retried = c.retry(withDevice)
    const newer = c.applySettings({ ...withDevice, bufferFrames: 256 })
    for (let i = 0; i < 10; i++) {
      while (listReleases.length) listReleases.shift()?.([output('A')])
      await settle()
    }
    await Promise.all([first, retried, newer])
    expect(engine.starts[engine.starts.length - 1]?.bufferFrames).toBe(256)
  })

  it('does not restart again when the newest settings match what is already running', async () => {
    const starts: StartConfig[] = []
    const releases: Array<(r: StartResult) => void> = []
    const engine = fakeMixEngine({
      start: (config?: StartConfig) => {
        starts.push(config ?? {})
        return new Promise<StartResult>((r) => releases.push(r))
      }
    })
    const c = createAudioController({ engine })
    const first = c.applySettings(saved)
    await settle()
    void c.applySettings({ ...saved, volume: 0.1 })
    releases[0](goodResult)
    await first
    expect(starts.length).toBe(1)
    expect(engine.volumes).toEqual([0.1])
  })
})

describe('createAudioController saved output that is gone', () => {
  it('starts on the default output and says so when the saved output is not listed', async () => {
    const engine = fakeMixEngine({ listOutputs: async () => [output('Speakers')] })
    const c = createAudioController({ engine })
    const state = await c.applySettings({ ...saved, deviceId: 'Gone (USB)' })
    expect(engine.starts).toEqual([{ backend: 'wasapi-exclusive', bufferFrames: 128 }])
    expect(state.phase).toBe('on')
    expect(state.settingsNote).toBe('Your saved sound output was not found, so the default output is used.')
  })

  it('starts on the saved output with no note when it is listed', async () => {
    const engine = fakeMixEngine({ listOutputs: async () => [output('Gone (USB)')] })
    const c = createAudioController({ engine })
    const state = await c.applySettings({ ...saved, deviceId: 'Gone (USB)' })
    expect(engine.starts).toEqual([{ deviceId: 'Gone (USB)', backend: 'wasapi-exclusive', bufferFrames: 128 }])
    expect(state).not.toHaveProperty('settingsNote')
  })

  it('shows the note once: the next settings change without the missing output clears it', async () => {
    let listed = [output('Speakers')]
    const engine = fakeMixEngine({ listOutputs: async () => listed })
    const c = createAudioController({ engine })
    await c.applySettings({ ...saved, deviceId: 'Gone (USB)' })
    listed = [output('Gone (USB)')]
    const state = await c.applySettings({ ...saved, deviceId: 'Gone (USB)', volume: 0.5 })
    expect(state).not.toHaveProperty('settingsNote')
  })

  it('starts with the saved output when the outputs cannot be listed', async () => {
    const engine = fakeMixEngine({ listOutputs: async () => Promise.reject(new Error('Busy.')) })
    const c = createAudioController({ engine })
    await c.applySettings({ ...saved, deviceId: 'Gone (USB)' })
    expect(engine.starts).toEqual([{ deviceId: 'Gone (USB)', backend: 'wasapi-exclusive', bufferFrames: 128 }])
  })
})

function fakeSong(over: Partial<SongEngine> = {}) {
  const song = {
    played: [] as Array<{ events: SongEvent[]; fromMs: number }>,
    args: [] as unknown[][],
    stops: 0,
    position: null as number | null,
    playSong(events: SongEvent[], fromMs: number, ...rest: unknown[]) {
      song.played.push({ events, fromMs })
      song.args.push([events, fromMs, ...rest])
    },
    stopSong() {
      song.stops++
    },
    songPosition: (): number | null => song.position,
    ...over
  }
  return song
}

const songEvents: SongEvent[] = [
  { timeMs: 0, note: 60, velocity: 80, on: true },
  { timeMs: 500, note: 60, velocity: 0, on: false }
]

describe('createAudioController song player', () => {
  it('hands the events and the start point to the engine once sound is on', async () => {
    const song = fakeSong()
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    await c.start({})
    expect(c.playSong(songEvents, 250)).toEqual({ ok: true })
    expect(song.played).toEqual([{ events: songEvents, fromMs: 250 }])
  })

  it('hands a loop to the engine as its start and end', async () => {
    const song = fakeSong()
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    await c.start({})
    expect(c.playSong(songEvents, 250, { startMs: 100, endMs: 400 })).toEqual({ ok: true })
    expect(song.args).toEqual([[songEvents, 250, 100, 400]])
  })

  it('hands no loop to the engine when none is given', async () => {
    const song = fakeSong()
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    await c.start({})
    c.playSong(songEvents, 250)
    expect(song.args).toEqual([[songEvents, 250, undefined, undefined]])
  })

  it('says sound is not on yet instead of playing into nothing', () => {
    const song = fakeSong()
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    expect(c.playSong(songEvents, 0)).toEqual({ ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' })
    expect(song.played).toEqual([])
  })

  it('turns an engine refusal into its plain reason and never throws', async () => {
    const song = fakeSong({
      playSong() {
        throw new Error('Every song note must be a piano key, 21 to 108.')
      }
    })
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    await c.start({})
    expect(c.playSong(songEvents, 0)).toEqual({ ok: false, error: 'Every song note must be a piano key, 21 to 108.' })
  })

  it('says the song player is missing when the engine has none', async () => {
    const c = createAudioController({ engine: fakeEngine() })
    await c.start({})
    expect(c.playSong(songEvents, 0)).toEqual({ ok: false, error: expect.stringContaining('song') })
    expect(c.songPosition()).toEqual({ ok: false, error: expect.stringContaining('song') })
    expect(c.stopSong()).toEqual({ ok: true })
  })

  it('says the sound engine is missing when there is none', () => {
    const c = createAudioController({ loadError: 'No engine here.' })
    expect(c.playSong(songEvents, 0)).toEqual({ ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' })
    expect(c.songPosition()).toEqual({ ok: false, error: 'No engine here.' })
    expect(c.stopSong()).toEqual({ ok: true })
  })

  it('stops the song, and a throw while stopping does not escape', () => {
    const song = fakeSong()
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    expect(c.stopSong()).toEqual({ ok: true })
    expect(song.stops).toBe(1)
    const bad = fakeSong({
      stopSong() {
        throw new Error('boom')
      }
    })
    const d = createAudioController({ engine: { ...fakeEngine(), ...bad } })
    expect(() => d.stopSong()).not.toThrow()
  })

  it('reports the song position, with null when no song plays', () => {
    const song = fakeSong()
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    expect(c.songPosition()).toEqual({ ok: true, positionMs: null })
    song.position = 1234.5
    expect(c.songPosition()).toEqual({ ok: true, positionMs: 1234.5 })
  })

  it('refuses a position that is not a number or null', () => {
    const song = fakeSong({ songPosition: () => 'soon' as unknown as number })
    const c = createAudioController({ engine: { ...fakeEngine(), ...song } })
    expect(c.songPosition()).toEqual({ ok: false, error: expect.any(String) })
  })

  it('stops the song before it stops the sound', async () => {
    const order: string[] = []
    const song = fakeSong({ stopSong: () => void order.push('song') })
    const engine = { ...fakeEngine({ stop: () => void order.push('engine') }), ...song }
    const c = createAudioController({ engine })
    c.stop()
    expect(order).toEqual(['song', 'engine'])
  })
})

function fakeClicks(over: Partial<{ playClicks: (events: ClickEvent[]) => void; stopClicks: () => void }> = {}) {
  const clicks = {
    played: [] as ClickEvent[][],
    stops: 0,
    playClicks(events: ClickEvent[]) {
      clicks.played.push(events)
    },
    stopClicks() {
      clicks.stops++
    },
    ...over
  }
  return clicks
}

const clickEvents: ClickEvent[] = [
  { timeMs: 0, accent: true },
  { timeMs: 500, accent: false }
]

describe('createAudioController click track', () => {
  it('hands the clicks to the engine once sound is on', async () => {
    const clicks = fakeClicks()
    const c = createAudioController({ engine: { ...fakeEngine(), ...clicks } })
    await c.start({})
    expect(c.playClicks(clickEvents)).toEqual({ ok: true })
    expect(clicks.played).toEqual([clickEvents])
  })

  it('says sound is not on yet instead of clicking into nothing', () => {
    const clicks = fakeClicks()
    const c = createAudioController({ engine: { ...fakeEngine(), ...clicks } })
    expect(c.playClicks(clickEvents)).toEqual({ ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' })
    expect(clicks.played).toEqual([])
  })

  it('turns an engine refusal into its plain reason and never throws', async () => {
    const clicks = fakeClicks({
      playClicks() {
        throw new Error('Too many clicks.')
      }
    })
    const c = createAudioController({ engine: { ...fakeEngine(), ...clicks } })
    await c.start({})
    expect(c.playClicks(clickEvents)).toEqual({ ok: false, error: 'Too many clicks.' })
  })

  it('says the click part is missing when the engine file is too old to have it', async () => {
    const c = createAudioController({ engine: fakeEngine() })
    await c.start({})
    expect(c.playClicks(clickEvents)).toEqual({ ok: false, error: expect.stringContaining('click') })
    expect(c.stopClicks()).toEqual({ ok: true })
  })

  it('says the sound engine is missing when there is none', () => {
    const c = createAudioController({ loadError: 'No engine here.' })
    expect(c.playClicks(clickEvents)).toEqual({ ok: false, error: 'Sound is off. Press Open Sound & Delay to turn it on.' })
    expect(c.stopClicks()).toEqual({ ok: true })
  })

  it('stops the clicks, and a throw while stopping does not escape', () => {
    const clicks = fakeClicks()
    const c = createAudioController({ engine: { ...fakeEngine(), ...clicks } })
    expect(c.stopClicks()).toEqual({ ok: true })
    expect(clicks.stops).toBe(1)
    const bad = fakeClicks({
      stopClicks() {
        throw new Error('boom')
      }
    })
    const d = createAudioController({ engine: { ...fakeEngine(), ...bad } })
    expect(() => d.stopClicks()).not.toThrow()
  })
})
