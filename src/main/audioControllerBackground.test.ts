import { describe, expect, it } from 'vitest'
import { createAudioController, type FullEngine } from './audioController'
import type { StartConfig, StartResult } from '../shared/audio'
import type { SoundSettings } from '../shared/settings'

// The sound output is a whole device in exclusive and ASIO modes, so the controller lets go of it
// while the app window is in the background and takes it back when the window is in front again.

function result(backend: string): StartResult {
  return { backend, deviceName: 'Headphones', sampleRate: 48000, bufferFrames: 128, outputLatencyMs: 2.7 }
}

function fakeEngine() {
  const starts: StartConfig[] = []
  let clears = 0
  let stops = 0
  const engine: FullEngine = {
    start: async (config) => {
      starts.push(config ?? {})
      return result(config?.backend ?? 'wasapi-shared')
    },
    stop() {
      stops++
    },
    playTestTone() {},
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
    clearLatency() {
      clears++
    }
  }
  return {
    engine,
    starts,
    stops: () => stops,
    clears: () => clears
  }
}

const settings = (over: Partial<SoundSettings> = {}): SoundSettings => ({
  backend: 'wasapi-exclusive',
  bufferFrames: 128,
  volume: 0.8,
  pianoSpeakers: false,
  ...over
})

async function running(over: Partial<SoundSettings> = {}) {
  const fake = fakeEngine()
  const c = createAudioController({ engine: fake.engine })
  await c.applySettings(settings(over))
  return { fake, c }
}

describe('letting go of the output in the background', () => {
  it('lets go of an exclusive output when the window goes to the background', async () => {
    const { fake, c } = await running()
    await c.setBackground(true)
    expect(fake.stops()).toBe(1)
    expect(c.state()).toMatchObject({ phase: 'off', pausedInBackground: true })
  })

  it('lets go of an ASIO output when the window goes to the background', async () => {
    const { fake, c } = await running({ backend: 'asio' })
    await c.setBackground(true)
    expect(fake.stops()).toBe(1)
    expect(c.state()).toMatchObject({ phase: 'off', pausedInBackground: true })
  })

  it.each(['wasapi-shared', 'cpal'] as const)('never lets go of a %s output', async (backend) => {
    const { fake, c } = await running({ backend })
    await c.setBackground(true)
    expect(fake.stops()).toBe(0)
    expect(c.state().phase).toBe('on')
    expect(c.state().pausedInBackground).toBeUndefined()
  })

  it('does not let go of an exclusive request that fell back to a shared output', async () => {
    const fake = fakeEngine()
    fake.engine.start = async (config) => {
      fake.starts.push(config ?? {})
      return { ...result('wasapi-shared'), fallbackReason: 'busy' }
    }
    const c = createAudioController({ engine: fake.engine })
    await c.applySettings(settings())
    await c.setBackground(true)
    expect(fake.stops()).toBe(0)
    expect(c.state().phase).toBe('on')
  })

  it('opens the output again with the saved settings when the window comes back', async () => {
    const { fake, c } = await running({ bufferFrames: 256 })
    await c.setBackground(true)
    await c.setBackground(false)
    expect(fake.starts).toEqual([
      { backend: 'wasapi-exclusive', bufferFrames: 256 },
      { backend: 'wasapi-exclusive', bufferFrames: 256 }
    ])
    expect(c.state().phase).toBe('on')
    expect(c.state().pausedInBackground).toBeUndefined()
  })

  it('keeps the delay numbers across the pause', async () => {
    const { fake, c } = await running()
    const before = fake.clears()
    await c.setBackground(true)
    await c.setBackground(false)
    expect(fake.clears()).toBe(before)
  })

  it('does nothing when the window comes back and nothing was let go', async () => {
    const { fake, c } = await running({ backend: 'wasapi-shared' })
    await c.setBackground(false)
    expect(fake.starts).toHaveLength(1)
  })

  it('applies a change made during the pause once, when the window comes back', async () => {
    const { fake, c } = await running()
    await c.setBackground(true)
    await c.applySettings(settings({ bufferFrames: 512, volume: 0.5 }))
    // Still in the background: the output stays closed.
    expect(fake.starts).toHaveLength(1)
    expect(c.state()).toMatchObject({ phase: 'off', pausedInBackground: true })
    await c.setBackground(false)
    expect(fake.starts).toHaveLength(2)
    expect(fake.starts[1]).toEqual({ backend: 'wasapi-exclusive', bufferFrames: 512 })
  })

  it('opens at once when the mode changed to shared during the pause, and does not open twice on return', async () => {
    const { fake, c } = await running()
    await c.setBackground(true)
    await c.applySettings(settings({ backend: 'wasapi-shared' }))
    expect(fake.starts).toHaveLength(2)
    expect(c.state().phase).toBe('on')
    expect(c.state().pausedInBackground).toBeUndefined()
    await c.setBackground(false)
    expect(fake.starts).toHaveLength(2)
  })

  it('lets go when the mode changes from shared to exclusive while in the background', async () => {
    const { fake, c } = await running({ backend: 'wasapi-shared' })
    await c.setBackground(true)
    await c.applySettings(settings({ backend: 'wasapi-exclusive' }))
    expect(fake.starts).toHaveLength(1)
    expect(fake.stops()).toBe(1)
    expect(c.state()).toMatchObject({ phase: 'off', pausedInBackground: true })
    await c.setBackground(false)
    expect(fake.starts).toHaveLength(2)
    expect(fake.starts[1]).toEqual({ backend: 'wasapi-exclusive', bufferFrames: 128 })
  })

  it('waits for an output that is opening, then lets go of it', async () => {
    const fake = fakeEngine()
    let release: () => void = () => {}
    fake.engine.start = (config) =>
      new Promise<StartResult>((resolve) => {
        fake.starts.push(config ?? {})
        release = () => resolve(result('wasapi-exclusive'))
      })
    const c = createAudioController({ engine: fake.engine })
    const applying = c.applySettings(settings())
    await Promise.resolve()
    const background = c.setBackground(true)
    expect(fake.stops()).toBe(0)
    release()
    await applying
    await background
    expect(fake.stops()).toBe(1)
    expect(c.state()).toMatchObject({ phase: 'off', pausedInBackground: true })
  })

  it('does not let go if the window came back before the opening finished', async () => {
    const fake = fakeEngine()
    let release: () => void = () => {}
    fake.engine.start = (config) =>
      new Promise<StartResult>((resolve) => {
        fake.starts.push(config ?? {})
        release = () => resolve(result('wasapi-exclusive'))
      })
    const c = createAudioController({ engine: fake.engine })
    const applying = c.applySettings(settings())
    await Promise.resolve()
    const background = c.setBackground(true)
    const foreground = c.setBackground(false)
    release()
    await applying
    await background
    await foreground
    expect(fake.stops()).toBe(0)
    expect(fake.starts).toHaveLength(1)
    expect(c.state().phase).toBe('on')
  })

  it('a stalled-output restart does not open the device while in the background', async () => {
    const { fake, c } = await running()
    await c.setBackground(true)
    await c.checkHealth()
    expect(fake.starts).toHaveLength(1)
  })

  it('keeps the output on blur while a song plays, and lets go on a blur after it stopped', async () => {
    const { fake, c } = await running()
    let position: number | null = 1200
    fake.engine.songPosition = () => position
    await c.setBackground(true)
    expect(fake.stops()).toBe(0)
    expect(c.state().phase).toBe('on')
    position = null
    await c.setBackground(false)
    await c.setBackground(true)
    expect(fake.stops()).toBe(1)
    expect(c.state()).toMatchObject({ phase: 'off', pausedInBackground: true })
  })

  it('does not open an exclusive output for an explicit start while in the background, and opens it on focus', async () => {
    const { fake, c } = await running()
    await c.setBackground(true)
    const state = await c.start({ backend: 'asio', bufferFrames: 128 })
    expect(state).toMatchObject({ phase: 'off', pausedInBackground: true })
    expect(fake.starts).toHaveLength(1)
    await c.setBackground(false)
    expect(fake.starts).toHaveLength(2)
    expect(c.state().phase).toBe('on')
  })

  it('an explicit ASIO start in the background does not pause a shared output', async () => {
    const { fake, c } = await running({ backend: 'wasapi-shared' })
    await c.setBackground(true)
    await c.start({ backend: 'asio', bufferFrames: 128 })
    expect(fake.starts).toHaveLength(2)
    expect(c.state().pausedInBackground).toBeUndefined()
    await c.setBackground(false)
    expect(fake.starts).toHaveLength(2)
  })

  it('forgets the delay numbers when the buffer changes during the reopen after focus', async () => {
    const { fake, c } = await running()
    await c.setBackground(true)
    const releases: (() => void)[] = []
    fake.engine.start = (config) =>
      new Promise<StartResult>((resolve) => {
        fake.starts.push(config ?? {})
        releases.push(() => resolve(result('wasapi-exclusive')))
      })
    const before = fake.clears()
    const back = c.setBackground(false)
    await new Promise((r) => setTimeout(r, 0))
    expect(releases).toHaveLength(1)
    const change = c.applySettings(settings({ bufferFrames: 512 }))
    releases[0]()
    await new Promise((r) => setTimeout(r, 0))
    releases[1]()
    await change
    await back
    expect(fake.starts.at(-1)).toEqual({ backend: 'wasapi-exclusive', bufferFrames: 512 })
    expect(fake.clears()).toBeGreaterThan(before)
  })
})
