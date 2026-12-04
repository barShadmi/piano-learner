import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import type { RunDetail } from '../src/shared/history'
import type { Song } from '../src/shared/song'
import { songNotesInSeconds } from '../src/shared/songTime'
import { connectFakePiano, launch, pinFullSpeed, pressKeys } from './helpers'

const song = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/shared/song/samples/canon-opening.json'), 'utf8')) as Song
const timed = songNotesInSeconds(song).notes

// A run with one of each mistake, saved through the real preload bridge.
const detail: RunDetail = {
  notes: timed.map((n, i) =>
    i === 8 || i === 9 ? { id: n.id, s: 'missed' as const } : { id: n.id, s: 'hit' as const, d: i === 3 ? 0.3 : i === 5 ? -0.25 : 0.02 }
  ),
  wrong: [{ p: 62, t: timed[4]!.startS + 0.1 }, { p: 70, t: timed[12]!.startS }]
}

async function seedRun(window: Page): Promise<number> {
  return window.evaluate(async (d) => {
    const bridge = (window as unknown as { pianoLearner: { history: { addRun(r: unknown): Promise<boolean>; listRuns(s?: string, n?: number): Promise<{ id: number }[]> } } }).pianoLearner.history
    await bridge.addRun({ songId: 'canon-opening', mode: 'watch', hands: 'both', tempoPercent: 100, score: { mode: 'watch', pitchPercent: 90 }, detail: d })
    return (await bridge.listRuns('canon-opening', 1))[0]!.id
  }, detail)
}

test('a saved run opens as two lanes, a list of mistakes and a slider', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    const id = await seedRun(window)
    await window.evaluate((hash) => (location.hash = hash), `#/replay/${id}`)

    await expect(window.getByRole('heading', { name: 'Replay: Canon in D (opening)', level: 1 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'The song', level: 2 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'What you played', level: 2 })).toBeVisible()
    await expect(window.locator('canvas')).toHaveCount(2)
    await expect(window.getByText('Play along · Both hands · Speed 100% · 90% right')).toBeVisible()

    // The lanes are really drawn: both canvases hold more than one colour, and the played lane has a wrong-key colour on it.
    await window.getByRole('slider', { name: 'Time' }).focus()
    await window.keyboard.press('Home')
    const painted = await window.locator('canvas').evaluateAll((canvases) =>
      (canvases as HTMLCanvasElement[]).map((c) => {
        const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        const seen = new Set<number>()
        for (let i = 0; i < data.length; i += 4 * 97) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!)
        return seen.size
      })
    )
    for (const colours of painted) expect(colours).toBeGreaterThan(3)

    // The two lanes scroll sideways together.
    const lanesBox = window.locator('[data-lane]')
    const scrollable = await lanesBox.evaluateAll((els) => els.map((el) => el.scrollWidth > el.clientWidth))
    if (scrollable.every(Boolean)) {
      await lanesBox.first().evaluate((el) => (el.scrollLeft = 60))
      await expect.poll(() => lanesBox.last().evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
      expect(await lanesBox.last().evaluate((el) => el.scrollLeft)).toBe(await lanesBox.first().evaluate((el) => el.scrollLeft))
      await lanesBox.first().evaluate((el) => (el.scrollLeft = 0))
    }

    // The list says each mistake in plain words.
    const list = window.locator('[data-mark-list]')
    await expect(list.getByRole('button', { name: /You did not play/ }).first()).toBeVisible()
    await expect(list.getByRole('button', { name: /was late by 0\.3 s\./ })).toBeVisible()
    await expect(list.getByRole('button', { name: /was early by 0\.25 s\./ })).toBeVisible()
    await expect(list.getByRole('button', { name: /You played D4, the song had no D4 here\./ })).toBeVisible()

    // The slider speaks in minutes and seconds and answers the keyboard.
    const slider = window.getByRole('slider', { name: 'Time' })
    await expect(slider).toHaveAttribute('aria-valuetext', /^0:00 of \d+:\d\d$/)
    await window.keyboard.press('ArrowRight')
    await expect(slider).toHaveAttribute('aria-valuetext', /^0:01 of /)
    await window.keyboard.press('End')
    const text = (await slider.getAttribute('aria-valuetext')) ?? ''
    expect(text.split(' of ')[0]).toBe(text.split(' of ')[1])

    // A mistake in the list jumps the replay to it.
    await list.getByRole('button').last().click()
    await expect(slider).not.toHaveAttribute('aria-valuetext', /^0:00 of /)

    // Play moves the time; Pause stops it.
    await window.keyboard.press('Home')
    await window.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(window.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
    await expect(slider).not.toHaveAttribute('aria-valuetext', /^0:00 of /, { timeout: 5000 })
    await window.getByRole('button', { name: 'Pause', exact: true }).click()

    // Every control is at least 44 px tall.
    const small = await window.locator('main button, main a, main input[type="range"]').evaluateAll((els) =>
      els.map((el) => ({ name: el.textContent, h: el.getBoundingClientRect().height })).filter((e) => e.h < 43.5)
    )
    expect(small).toEqual([])

    // Screenshots in both themes when asked for.
    const shots = process.env['REPLAY_SHOTS']
    if (shots) {
      await window.setViewportSize({ width: 1280, height: 800 })
      await window.keyboard.press('Home')
      await window.getByRole('slider', { name: 'Time' }).focus()
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        await list.getByRole('button', { name: /was late by/ }).click()
        await window.waitForTimeout(300)
        await window.screenshot({ path: path.join(shots, `replay-${theme}.png`) })
      }
    }
  } finally {
    await app.close()
  }
})

test('an unknown run and a bad link say so in words, with a way back', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate(() => (location.hash = '#/replay/99999'))
    await expect(window.getByText('That run could not be found.')).toBeVisible()
    await window.evaluate(() => (location.hash = '#/replay/abc'))
    await expect(window.getByText('This replay link is not valid.')).toBeVisible()
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('a run saved before replays says so', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    const id = await window.evaluate(async () => {
      const bridge = (window as unknown as { pianoLearner: { history: { addRun(r: unknown): Promise<boolean>; listRuns(s?: string, n?: number): Promise<{ id: number }[]> } } }).pianoLearner.history
      await bridge.addRun({ songId: 'canon-opening', mode: 'watch', hands: 'both', tempoPercent: 100, score: { mode: 'watch', pitchPercent: 50 } })
      return (await bridge.listRuns('canon-opening', 1))[0]!.id
    })
    await window.evaluate((hash) => (location.hash = hash), `#/replay/${id}`)
    await expect(window.getByText('This run was saved before replays existed.')).toBeVisible()
    await expect(window.getByRole('slider')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('after a run on the Play screen the result card links to its replay', async () => {
  test.setTimeout(60_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()
    await window.getByRole('button', { name: /Play along$/ }).click()
    await pressKeys(app, [100])
    // The song is short at full speed: wait for the result card.
    const link = window.getByRole('link', { name: 'Replay this run' })
    await expect(link).toBeVisible({ timeout: 40_000 })
    await link.click()
    await expect(window.getByRole('heading', { name: 'Replay: Canon in D (opening)', level: 1 })).toBeVisible()
    await expect(window.locator('[data-mark-list]').getByRole('button', { name: /You played/ })).toBeVisible()
  } finally {
    await app.close()
  }
})
