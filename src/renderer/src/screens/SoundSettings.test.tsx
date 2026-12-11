// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsSetReply, SoundSettings as Settings } from '../../../shared/settings'
import SoundSettings from './SoundSettings'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const saved: Settings = { backend: 'wasapi-exclusive', bufferFrames: 128, volume: 0.8, pianoSpeakers: false }
const state = { phase: 'on', piano: 'ready' } as never

type Pending = { settings: Settings; resolve: (reply: SettingsSetReply) => void }

let root: Root
let host: HTMLElement
let sets: Pending[]
let volumes: number[]

beforeEach(() => {
  vi.useFakeTimers()
  sets = []
  volumes = []
  ;(window as unknown as { pianoLearner: unknown }).pianoLearner = {
    settings: {
      get: () => Promise.resolve(saved),
      set: (settings: Settings) => new Promise<SettingsSetReply>((resolve) => sets.push({ settings, resolve }))
    },
    audio: {
      listOutputs: () => Promise.resolve({ ok: true, outputs: [] }),
      setVolume: (volume: number) => {
        volumes.push(volume)
        return Promise.resolve({ ok: true })
      }
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

async function show() {
  await act(async () => {
    root.render(<SoundSettings onState={() => undefined} />)
  })
}

const slider = () => host.querySelector<HTMLInputElement>('#sound-volume') as HTMLInputElement

function drag(percent: number) {
  const input = slider()
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, String(percent))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function pickBuffer(frames: number) {
  const select = host.querySelector<HTMLSelectElement>('#sound-buffer') as HTMLSelectElement
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
    setter?.call(select, String(frames))
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

const EXCLUSIVE_NOTE =
  'Other apps like Netflix or YouTube cannot use this output while PianoLearner is in front. When you switch to another window, PianoLearner lets go of it. To watch while you practise, choose Shared with other apps.'

describe('SoundSettings exclusive note', () => {
  it('says other apps cannot use the output when Fastest (exclusive) is chosen', async () => {
    await show()
    await act(async () => {})
    expect(host.textContent).toContain(EXCLUSIVE_NOTE)
  })

  it('says it for ASIO too', async () => {
    saved.backend = 'asio'
    try {
      await show()
      await act(async () => {})
      expect(host.textContent).toContain(EXCLUSIVE_NOTE)
    } finally {
      saved.backend = 'wasapi-exclusive'
    }
  })

  it('does not say it for Shared with other apps', async () => {
    saved.backend = 'wasapi-shared'
    try {
      await show()
      await act(async () => {})
      expect(host.textContent).not.toContain('Netflix')
    } finally {
      saved.backend = 'wasapi-exclusive'
    }
  })
})

describe('SoundSettings volume', () => {
  it('shows On or Off in words next to the speakers switch, without changing its name', async () => {
    await show()
    await act(async () => {})
    const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]') as HTMLInputElement
    // The whole row is the label, so the click target is the row and not only the small switch.
    const row = box.closest('label') as HTMLElement
    expect(row).not.toBeNull()
    expect(row.className).toContain('row')
    const word = row.querySelector('[data-switch-word]') as HTMLElement
    expect(word.textContent).toBe('Off')
    expect(word.getAttribute('aria-hidden')).toBe('true')
    // The word is hidden from assistive tech, so the name stays the label text only.
    expect(row.querySelector('[data-switch-label]')?.textContent).toBe("Let the piano's own speakers play too")
    expect(host.querySelector(`label[for="${box.id}"]`)).toBeNull()
  })

  it('turns the speakers on when the row (not only the switch) is pressed', async () => {
    await show()
    await act(async () => {})
    const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]') as HTMLInputElement
    expect(box.checked).toBe(false)
    await act(async () => {
      ;(box.closest('label')?.querySelector('[data-switch-label]') as HTMLElement).click()
    })
    expect(sets.at(-1)?.settings.pianoSpeakers).toBe(true)
  })

  it('keeps the slider where it is when a save reply arrives during a volume move', async () => {
    await show()
    await pickBuffer(256)
    drag(30)
    await act(async () => {
      sets[0].resolve({ ok: true, settings: { ...saved, bufferFrames: 256 }, state })
    })
    expect(slider().value).toBe('30')
    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    expect(sets[1].settings.volume).toBeCloseTo(0.3)
    expect(sets[1].settings.bufferFrames).toBe(256)
  })

  it('puts the engine volume back to the confirmed one when a save fails', async () => {
    await show()
    await pickBuffer(256)
    drag(30)
    expect(volumes).toEqual([0.3])
    await act(async () => {
      sets[0].resolve({ ok: false, error: 'Nope.' })
    })
    expect(volumes[volumes.length - 1]).toBe(0.8)
    expect(slider().value).toBe('80')
  })

  it('saves a waiting volume move at once when the screen closes', async () => {
    await show()
    drag(30)
    expect(sets.length).toBe(0)
    act(() => root.unmount())
    expect(sets.length).toBe(1)
    expect(sets[0].settings.volume).toBeCloseTo(0.3)
    root = createRoot(host)
    vi.advanceTimersByTime(1000)
    expect(sets.length).toBe(1)
  })
})
