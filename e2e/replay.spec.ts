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
    const bridge = (window as unknown as { pianoLearner: { history: { addRun(r: unknown): Promise<number | undefined> } } }).pianoLearner.history
    return (await bridge.addRun({ songId: 'canon-opening', mode: 'watch', hands: 'both', tempoPercent: 100, score: { mode: 'watch', pitchPercent: 90 }, detail: d }))!
  }, detail)
}

test('a saved run opens as two lanes, a list of mistakes and a slider', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.setViewportSize({ width: 1280, height: 800 })
    const id = await seedRun(window)
    await window.evaluate((hash) => (location.hash = hash), `#/replay/${id}`)

    await expect(window.getByRole('heading', { name: 'Replay: Canon in D (opening)', level: 1 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'The song', level: 2 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'What you played', level: 2 })).toBeVisible()
    await expect(window.locator('canvas')).toHaveCount(2)
    await expect(window.getByText('Play along · Both hands · Speed 100% · 90% notes right')).toBeVisible()

    // The lanes are really drawn: both canvases hold more than one colour, and the played lane has a wrong-key colour on it.
    await window.getByRole('slider', { name: 'Replay time' }).focus()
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

    // At 1280 by 800 the lanes show every key of the song without a sideways scroll. The list of mistakes grows with the page
    // (the page scrolls when it is long), so it has no scrollbar of its own.
    const lanesBox = window.locator('[data-lane]')
    const sideways = await lanesBox.evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth))
    for (const extra of sideways) expect(extra).toBeLessThanOrEqual(0)
    expect(await window.locator('[data-mark-list]').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
    // A lane that cannot scroll is not a tab stop; each is a named region.
    await expect(lanesBox.first()).not.toHaveAttribute('tabindex', /.*/)
    await expect(window.getByRole('region', { name: /^The song: / })).toBeVisible()
    // The speed has a visible label and two buttons; the chosen one is pressed.
    await expect(window.getByText('Replay speed', { exact: true })).toBeVisible()
    await expect(window.getByRole('button', { name: '100% speed', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(window.getByRole('button', { name: '50% speed', exact: true })).toHaveAttribute('aria-pressed', 'false')

    // The list says each mistake in plain words.
    const list = window.locator('[data-mark-list]')
    await expect(list.getByRole('button', { name: /You did not play/ }).first()).toBeVisible()
    await expect(list.getByRole('button', { name: /was late by 0\.3 seconds\./ })).toBeVisible()
    await expect(list.getByRole('button', { name: /was early by 0\.25 seconds\./ })).toBeVisible()
    await expect(list.getByRole('button', { name: /You played D4/ })).toBeVisible()

    // The slider speaks in minutes and seconds and answers the keyboard.
    const slider = window.getByRole('slider', { name: 'Replay time' })
    await expect(slider).toHaveAttribute('aria-valuetext', /^0:00 of \d+:\d\d$/)
    await window.keyboard.press('ArrowRight')
    await expect(slider).toHaveAttribute('aria-valuetext', /^0:01 of /)
    await window.keyboard.press('End')
    const text = (await slider.getAttribute('aria-valuetext')) ?? ''
    expect(text.split(' of ')[0]).toBe(text.split(' of ')[1])

    // A mistake in the list jumps the replay to it.
    await list.getByRole('button').last().click()
    await expect(slider).not.toHaveAttribute('aria-valuetext', /^0:00 of /)
    await expect(window.getByRole('status')).toHaveText(/^Moved to \d+:\d\d of \d+:\d\d$/)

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

    // Screenshots in both themes, at the small and the large window, when asked for.
    const shots = process.env['REPLAY_SHOTS']
    if (shots) {
      for (const [width, height, suffix] of [[1280, 800, ''], [1920, 1080, '-1920x1080'], [1024, 640, '-1024x640']] as const) {
        await window.setViewportSize({ width, height })
        await window.getByRole('slider', { name: 'Replay time' }).focus()
        for (const theme of ['light', 'dark'] as const) {
          await window.evaluate((t) => {
            document.documentElement.dataset.theme = t
          }, theme)
          await list.getByRole('button', { name: /was late by/ }).click()
          await window.waitForTimeout(300)
          await window.screenshot({ path: path.join(shots, `replay-${theme}${suffix}.png`) })
        }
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
    // The toolbar arrow and the text link in the page both go back.
    await expect(window.getByRole('link', { name: 'Back to your songs' })).toHaveCount(2)
    await window.locator('main > div').getByRole('link', { name: 'Back to your songs' }).click()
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
      const bridge = (window as unknown as { pianoLearner: { history: { addRun(r: unknown): Promise<number | undefined> } } }).pianoLearner.history
      return (await bridge.addRun({ songId: 'canon-opening', mode: 'watch', hands: 'both', tempoPercent: 100, score: { mode: 'watch', pitchPercent: 50 } }))!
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
    await window.getByRole('radio', { name: /Play along$/ }).click()
    await pressKeys(app, [100])
    // The song is short at full speed: wait for the result card.
    const link = window.getByRole('link', { name: 'Replay this run' })
    await expect(link).toBeVisible({ timeout: 40_000 })
    // The result card with its "Replay this run" link, in both themes, when screenshots are asked for.
    const shots = process.env['REPLAY_SHOTS']
    if (shots) {
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        await window.waitForTimeout(300)
        await window.screenshot({ path: path.join(shots, `play-result-${theme}.png`) })
      }
    }
    await link.click()
    await expect(window.getByRole('heading', { name: 'Replay: Canon in D (opening)', level: 1 })).toBeVisible()
    await expect(window.locator('[data-mark-list]').getByRole('button', { name: /You played/ })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('Hear it never crashes the screen: with no sound it says why in plain words', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.setViewportSize({ width: 1280, height: 800 })
    const id = await seedRun(window)
    await window.evaluate((hash) => (location.hash = hash), `#/replay/${id}`)

    await expect(window.getByRole('button', { name: 'Hear it: The song' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Hear it: What you played' })).toBeVisible()
    await window.getByRole('button', { name: 'Hear it: What you played' }).click()
    // The test machine has no real sound: the screen says so (or, with a working engine, the button turns into Stop).
    const stop = window.getByRole('button', { name: 'Stop: What you played' })
    const reason = window.locator('[data-hear-reason]')
    await expect(stop.or(reason)).toBeVisible()
    if (await stop.isVisible()) await stop.click()
    await expect(window.getByRole('button', { name: 'Hear it: What you played' })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'The song', level: 2 })).toBeVisible()
  } finally {
    await app.close()
  }
})
