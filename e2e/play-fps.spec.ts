import { expect, test } from '@playwright/test'
import { Midi } from '@tonejs/midi'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch, connectFakePiano, chooseAdd } from './helpers'

// The falling notes keep up their frame rate: data-fps (written twice a second by the canvas wrapper) stays at 55 or more
// while Learn's lead-in moves the notes, in the falling-notes layout and in Notes + sheet. A machine without a GPU
// (CI, a container under xvfb) can set FPS_MIN lower; the default is 55. Every sample must reach it, not only the median.
// FRAME_GAP_MAX is the longest allowed gap between two frames (data-max-frame-ms, the worst gap of each 500 ms), in ms.
const FPS_MIN = Number(process.env.FPS_MIN ?? 55)
const FRAME_GAP_MAX = Number(process.env.FRAME_GAP_MAX ?? 50)
// The boundary case alone has looser bounds (FRAME_GAP_BOUNDARY_MAX, FPS_MIN_BOUNDARY). The real guarantees are the SheetView
// unit tests: the cursor tick never renders, and a window boundary or a loop restart is a swap. What is left here is the
// idle render: one OSMD render of the next bars, one 80 to 110 ms task that cannot be split, about once per 8 bars of a song
// over 24 bars (bars 20 and 28 of this 40-bar song). It costs 3 to 6 frames. The steady cases above keep FRAME_GAP_MAX and FPS_MIN.
const FPS_MIN_BOUNDARY = Number(process.env.FPS_MIN_BOUNDARY ?? 50)
const FRAME_GAP_BOUNDARY_MAX = Number(process.env.FRAME_GAP_BOUNDARY_MAX ?? 150)

for (const layoutName of ['Falling notes', 'Notes + sheet']) {
  test(`Frame rate: data-fps stays at ${FPS_MIN} or more in Learn, layout "${layoutName}"`, async () => {
    test.setTimeout(90_000)
    const app = await launch()
    try {
      const window = await app.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await connectFakePiano(app)
      await window.setViewportSize({ width: 1280, height: 720 })
      await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
      await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
      await window.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: layoutName }).check({ force: true })
      if (layoutName === 'Notes + sheet') await expect(window.locator('[data-sheet="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
      await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

      // A new song starts at half speed, so Learn's lead-in (the notes falling to the first note) lasts about 4 s.
      const wrap = window.locator('[data-frames]')
      const frames = async (): Promise<number> => Number(await wrap.getAttribute('data-frames'))
      const before = await frames()
      await window.getByRole('radio', { name: 'Learn', exact: true }).click()
      await expect.poll(async () => (await frames()) - before, { timeout: 5000 }).toBeGreaterThan(0)
      // Real time must pass: data-fps counts the frames of the last second, so let a full second of moving notes in first.
      await window.waitForTimeout(1300)
      const samples: number[] = []
      const gaps: number[] = []
      for (let i = 0; i < 4; i++) {
        samples.push(Number(await wrap.getAttribute('data-fps')))
        gaps.push(Number(await wrap.getAttribute('data-max-frame-ms')))
        await window.waitForTimeout(500)
      }
      console.log(`frame rate (${layoutName}): data-fps samples=${samples.join(',')} min=${FPS_MIN}; data-max-frame-ms=${gaps.join(',')} max=${FRAME_GAP_MAX}`)
      expect(Math.min(...samples)).toBeGreaterThanOrEqual(FPS_MIN)
      expect(Math.max(...gaps)).toBeLessThanOrEqual(FRAME_GAP_MAX)
    } finally {
      await app.close()
    }
  })
}

// A song of 40 bars (more than 24: the sheet draws it in windows of bars) in Notes + sheet: the frame rate and the longest
// frame gap hold across the bar-window boundary (the cursor passes bar 8). The sheet draws the next windows before the song
// runs, so the boundary is only a swap; FRAME_GAP_BOUNDARY_MAX allows for the one idle render a long song still makes while playing.
test(`Frame rate: every sample stays at ${FPS_MIN_BOUNDARY} or more and no gap passes ${FRAME_GAP_BOUNDARY_MAX} ms across a sheet window boundary`, async () => {
  test.setTimeout(120_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const midi = new Midi()
  // 400 beats a minute: a bar lasts 0.6 s (1.2 s at the half speed a new song starts at), so bar 8 comes after about 10 s.
  midi.header.tempos.push({ bpm: 400, ticks: 0 })
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: [4, 4] })
  const track = midi.addTrack()
  track.name = 'Long song for frames'
  for (let beat = 0; beat < 160; beat++) track.addNote({ midi: 60 + (beat % 5), ticks: beat * midi.header.ppq, durationTicks: midi.header.ppq / 2 })
  const midiFile = path.join(fixtures, 'frames.mid')
  fs.writeFileSync(midiFile, Buffer.from(midi.toArray()))
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_IMPORT: midiFile })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await window.setViewportSize({ width: 1280, height: 720 })
    await chooseAdd(window, 'Import file')
    await expect(window.getByRole('status').filter({ hasText: 'Added' })).toBeVisible({ timeout: 20_000 })
    await window.getByRole('link', { name: 'Play Long song for frames', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await window.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Notes + sheet' }).check({ force: true })
    // Ready once the first window is drawn; the long song may already have drawn the windows ahead (more svg), which is fine.
    await expect(window.locator('[data-sheet="ready"] svg').first()).toBeAttached({ timeout: 15_000 })
    const wrap = window.locator('[data-frames]')
    // The first host is the one on screen until the sheet swaps in the next window.
    const swapped = (): Promise<boolean> =>
      window.evaluate(() => document.querySelector('[data-sheet] > div')?.hasAttribute('data-spare') ?? false)
    expect(await swapped()).toBe(false)
    // The next two windows are drawn into the hidden hosts while the song is not yet running.
    await expect
      .poll(() => window.evaluate(() => document.querySelectorAll('[data-sheet] > div[data-spare] svg').length), { timeout: 20_000 })
      .toBeGreaterThanOrEqual(2)
    await window.getByRole('radio', { name: 'Play along', exact: true }).click()
    const samples: number[] = []
    const gaps: number[] = []
    const started = Date.now()
    let after = 0
    while (Date.now() - started < 60_000 && after < 6) {
      await window.waitForTimeout(250)
      samples.push(Number(await wrap.getAttribute('data-fps')))
      gaps.push(Number(await wrap.getAttribute('data-max-frame-ms')))
      if (await swapped()) after++
    }
    expect(after, 'the sheet passed a window boundary').toBeGreaterThan(0)
    // The first second has no full window of frames yet.
    const usable = samples.slice(5)
    const usableGaps = gaps.slice(5)
    console.log(`frame rate across a window boundary: data-fps samples=${usable.join(',')}; data-max-frame-ms=${usableGaps.join(',')}`)
    expect(Math.min(...usable)).toBeGreaterThanOrEqual(FPS_MIN_BOUNDARY)
    expect(Math.max(...usableGaps)).toBeLessThanOrEqual(FRAME_GAP_BOUNDARY_MAX)
    // After the swap a new drawing (here a theme change) still goes into the visible host: the sheet is not blank.
    await window.getByRole('button', { name: 'Pause' }).click()
    await window.evaluate(() => {
      document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    })
    await expect
      .poll(
        () =>
          window.evaluate(
            () => document.querySelector('[data-sheet="ready"] > div:not([data-spare]) svg')?.getBoundingClientRect().height ?? 0
          ),
        { timeout: 15_000 }
      )
      .toBeGreaterThan(0)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})
