import { expect, test } from '@playwright/test'
import { launch } from './helpers'

// No piano and no sound device (this container has neither): Listen still lights, the notes fall silently, and
// nothing is counted.
test('Listen with the sound off stays pressed and shows no Missed count', async () => {
  test.setTimeout(60_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()

    // Make sure the sound is off whatever this PC has: the main process answers the sound check as off.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('audio:state')
      ipcMain.handle('audio:state', () => ({ phase: 'off' }))
    })
    const listen = window.getByRole('radio', { name: /Listen$/ })
    await listen.click()
    await expect(window.getByText('Sound is off. Press Open Sound & Delay to turn it on.')).toBeVisible()
    await expect(listen).toHaveAttribute('aria-checked', 'true')
    await expect(window.getByRole('radio', { name: /Play along$/ })).toHaveAttribute('aria-checked', 'false')
    // Wait until the song has really moved on (the falling notes redraw every frame), so the checks below see a song that is running.
    const song = window.locator('[data-frames]')
    const frames = async (): Promise<number> => Number(await song.getAttribute('data-frames'))
    const before = await frames()
    await expect.poll(async () => (await frames()) - before, { timeout: 5000 }).toBeGreaterThanOrEqual(30)
    await expect(window.getByText(/Missed/)).toHaveCount(0)
    await expect(window.getByText(/No keys were played/)).toHaveCount(0)
    await expect(window.getByRole('link', { name: 'Open Sound & Delay' })).toBeVisible()
  } finally {
    await app.close()
  }
})
