import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch } from './helpers'

test('the Sound screen opens from the library, says sound state, and goes back', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await expect(window.getByRole('button', { name: 'Add a song' })).toBeVisible()
    await expect.poll(() => window.evaluate(() => document.hasFocus())).toBe(true)
    // The heading in the toolbar has the focus. The sidebar comes before the toolbar in reading order, so Shift+Tab goes
    // back through the sidebar button, then the Appearance choice (one stop for the whole group), then the last
    // sidebar row, Sound & Delay.
    await window.keyboard.press('Shift+Tab')
    await expect(window.getByRole('button', { name: 'Hide sidebar' })).toBeFocused()
    await window.keyboard.press('Shift+Tab')
    await expect(window.getByRole('radiogroup', { name: 'Appearance' }).first().getByRole('radio', { checked: true })).toBeFocused()
    await window.keyboard.press('Shift+Tab')
    const soundLink = window.getByRole('link', { name: /^Sound & Delay/ })
    await expect(soundLink).toBeFocused()
    await window.keyboard.press('Enter')

    await expect(window.getByRole('heading', { name: 'Sound & Delay', level: 1 })).toBeVisible()
    // A route change sets the window title and moves focus to the screen's h1.
    await expect(window.getByRole('heading', { name: 'Sound & Delay', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Sound & Delay · PianoLearner')
    // This container has no sound card, so sound ends up "could not start" (not a crash).
    // On a machine with sound it ends up "on". Either way it leaves "Starting".
    await expect(window.getByText(/^Sound (could not start\.|is on[:.])/)).toBeVisible({
      timeout: 20_000
    })

    // The piano sound loads on its own, even with no sound card to play it on.
    await expect(window.getByText('Piano sound: ready', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(
      window.getByText('Piano sound: Salamander Grand Piano by Alexander Holm (CC BY 3.0).')
    ).toBeVisible()

    // This container has no MIDI ports, so the piano shows as not found.
    await expect(window.getByText('No piano found.', { exact: true })).toBeVisible({ timeout: 10_000 })
    await expect(
      window.getByText('Check that the piano is on and the USB cable is plugged in.', { exact: true })
    ).toBeVisible()
    await expect(window.getByRole('button', { name: 'Reconnect piano' })).toBeVisible()

    const play = window.getByRole('button', { name: 'Play test sound' })
    await expect(play).toBeVisible()
    if (await window.getByRole('button', { name: 'Try again' }).isVisible()) {
      await expect(play).toHaveAttribute('aria-disabled', 'true')
      await expect(window.getByText('Reason:')).toBeVisible()
    }

    // The way back is the sidebar's Your Songs row; the page has no second link to the songs.
    await expect(window.getByRole('link', { name: 'Back to your songs' })).toHaveCount(0)
    await window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Your Songs/ }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the Delay test opens from Sound, says there is no piano, and saves a report', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await window.getByRole('link', { name: /^Sound & Delay/ }).click()
    await window.getByRole('link', { name: 'Test the delay' }).click()

    await expect(window.getByRole('heading', { name: 'Delay test', level: 1 })).toBeVisible()
    // This container has no MIDI ports, so the test asks for the piano first.
    await expect(window.getByText('Connect the piano to run the test.')).toBeVisible({ timeout: 10_000 })
    await expect(window.getByRole('button', { name: 'Reconnect piano' })).toBeVisible()
    await expect(window.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    await expect(window.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '20')
    // No key has been timed yet, so Start over and Save report are off and say why.
    await expect(window.getByRole('button', { name: 'Start over' })).toHaveAttribute('aria-disabled', 'true')
    await expect(window.getByRole('button', { name: 'Save report' })).toHaveAttribute('aria-disabled', 'true')
    await expect(window.getByText('Play a key first.', { exact: true })).toBeVisible()
    // The hint sits in the card, on the same row as Save report (not in a line under the card).
    const hintBox = (await window.getByText('Play a key first.', { exact: true }).boundingBox())!
    const saveBox = (await window.getByRole('button', { name: 'Save report' }).boundingBox())!
    expect(Math.abs(hintBox.y + hintBox.height / 2 - (saveBox.y + saveBox.height / 2)), 'the hint is beside Save report').toBeLessThan(saveBox.height)
    expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(saveBox.x + saveBox.width)

    const saved = await window.evaluate(async () => {
      const latency = (
        window as unknown as {
          pianoLearner: { latency: Record<string, () => Promise<unknown>> }
        }
      ).pianoLearner.latency
      return { keys: Object.keys(latency).sort(), save: (await latency.save()) as { ok: boolean; path?: string } }
    })
    expect(saved.keys).toEqual(['clear', 'save', 'showFile', 'summary'])
    expect(saved.save.ok).toBe(true)

    // The report lands in the app's own user data folder, under fixed names.
    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    expect(saved.save.path).toBe(path.join(userData, 'latency-report.txt'))
    expect(fs.existsSync(saved.save.path ?? '')).toBe(true)
    expect(fs.readFileSync(saved.save.path ?? '', 'utf8')).toContain('PianoLearner delay test')
    expect(fs.existsSync(path.join(userData, 'latency-report.json'))).toBe(true)

    await window.getByRole('link', { name: 'Back to Sound & Delay' }).click()
    await expect(window.getByRole('heading', { name: 'Sound & Delay', level: 1 })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the sound questions are answered through the bridge and bad input is refused', async () => {
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')

    const result = await page.evaluate(async () => {
      const audio = (
        window as unknown as { pianoLearner: { audio: Record<string, (x?: unknown) => Promise<unknown>> } }
      ).pianoLearner.audio
      return {
        keys: Object.keys(audio).sort(),
        badStart: await audio.start({ bufferFrames: 1 }),
        badTone: await audio.testTone({ frequencyHz: -5 }),
        goodVolume: await audio.setVolume(0.5),
        badVolume: await audio.setVolume(2)
      }
    })
    expect(result.keys).toEqual(['listOutputs', 'setVolume', 'start', 'state', 'status', 'testTone'])
    expect(result.badStart).toMatchObject({ phase: 'failed' })
    expect(result.badTone).toMatchObject({ ok: false })
    expect(result.goodVolume).toEqual({ ok: true })
    expect(result.badVolume).toMatchObject({ ok: false })

    const piano = await page.evaluate(async () => {
      const midi = (window as unknown as { pianoLearner: { midi: Record<string, unknown> } }).pianoLearner
        .midi
      return { keys: Object.keys(midi).sort(), status: await (midi.status as () => Promise<unknown>)() }
    })
    expect(piano.keys).toEqual(['onEvents', 'reconnect', 'status'])
    expect(piano.status).toMatchObject({ ok: true, status: { connected: false } })
  } finally {
    await app.close()
  }
})

test('the sound settings are labelled, save at once, and are kept after a restart', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-settings-'))
  try {
    const first = await launch(userData)
    try {
      const window = await first.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await window.getByRole('link', { name: /^Sound & Delay/ }).click()
      await expect(window.getByRole('heading', { name: 'Sound & Delay', level: 1 })).toBeVisible()

      for (const label of ['Output', 'Mode', 'Buffer', 'Volume']) {
        await expect(window.getByLabel(label, { exact: true })).toBeVisible()
      }
      await expect(window.getByLabel("Let the piano's own speakers play too", { exact: true })).not.toBeChecked()

      const buffer = window.getByLabel('Buffer', { exact: true })
      await expect(buffer).toHaveValue('128')
      await buffer.selectOption('256')
      await expect(window.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
    } finally {
      await first.close()
    }

    const second = await launch(userData)
    try {
      const window = await second.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await window.getByRole('link', { name: /^Sound & Delay/ }).click()
      await expect(window.getByLabel('Buffer', { exact: true })).toHaveValue('256')
    } finally {
      await second.close()
    }
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})
