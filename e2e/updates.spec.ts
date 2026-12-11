import { expect, test } from '@playwright/test'
import path from 'node:path'
import { launch } from './helpers'

test('the Updates box on the Sound screen says updates are checked in the installed app, and shows its buttons when installed', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: /^Sound & Delay/ }).click()
    await expect(window.getByRole('heading', { name: 'Updates', level: 2 })).toBeVisible()
    // Not packaged here: only the sentence, no buttons.
    await expect(window.getByText('Updates are checked in the installed app.')).toBeVisible()
    await expect(window.getByRole('button', { name: 'Check for updates' })).toHaveCount(0)

    // Pretend to be the installed app with a version ready, to see the buttons.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('updates:status')
      ipcMain.handle('updates:status', () => ({ status: { state: 'ready', version: '0.2.0' }, packaged: true }))
    })
    await window.reload()
    await window.waitForLoadState('domcontentloaded')
    const box = window.locator('section', { has: window.getByRole('heading', { name: 'Updates', level: 2 }) })
    await expect(box.getByText('Version 0.2.0 is ready. Restart to use it.')).toBeVisible()
    const restart = box.getByRole('button', { name: 'Restart and update' })
    await expect(restart).toBeVisible()
    for (const button of [restart, box.getByRole('button', { name: 'Check for updates' })]) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(43.9)
    }
    const shots = process.env['UPDATES_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await box.screenshot({ path: path.join(shots, `updates-${theme}.png`) })
    }
  } finally {
    await app.close()
  }
})
