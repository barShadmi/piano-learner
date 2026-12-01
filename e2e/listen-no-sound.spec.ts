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
    const listen = window.getByRole('button', { name: /Listen$/ })
    await listen.click()
    await expect(window.getByText('Sound is off. Press Open Sound to turn it on.')).toBeVisible()
    await expect(listen).toHaveAttribute('aria-pressed', 'true')
    await expect(window.getByRole('button', { name: /Play along$/ })).toHaveAttribute('aria-pressed', 'false')
    await window.waitForTimeout(1500)
    await expect(window.getByText(/Missed/)).toHaveCount(0)
    await expect(window.getByText(/No keys were played/)).toHaveCount(0)
    await expect(window.getByRole('link', { name: 'Open Sound' })).toBeVisible()
  } finally {
    await app.close()
  }
})
