import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import { connectFakePiano, launch, openSettings, pinFullSpeed } from './helpers'

// The two hands over the keyboard in Play. Screenshots are taken only when ANIMATED_HANDS_SHOTS names a folder.
test('the hands follow the song in Play along, the switch hides them, and they look right in light and dark', async () => {
  test.setTimeout(90_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()

    // The switch is on to begin with, at least 44 px, and the strip is there but empty until a run.
    await openSettings(window)
    const toggle = window.getByRole('checkbox', { name: 'Show hands' })
    await expect(toggle).toBeChecked()
    const box = await toggle.locator('xpath=..').boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    const strip = window.locator('[data-hands]')
    await expect(strip).toHaveCount(1)
    await expect(strip).toHaveAttribute('aria-hidden', 'true')
    await expect(window.locator('[data-hands] [data-hand]')).toHaveCount(0)

    await window.getByRole('radio', { name: 'Play along', exact: true }).click()
    // The sample starts with the left hand; the right hand comes in a little later.
    await expect(window.locator('[data-hands] [data-hand="left"]')).toHaveCount(1)
    await expect(window.locator('[data-hands] [data-hand="right"]')).toHaveCount(1, { timeout: 15_000 })
    // Five fingers per hand, each with its number.
    await expect(window.locator('[data-hands] [data-hand="right"] [data-finger]')).toHaveCount(5)
    await expect(window.locator('[data-hands] [data-hand="right"] [data-finger="3"] text')).toHaveText('3')
    // The strip is drawn on the keys: it fills the keyboard board, and the falling notes area keeps its height.
    const stripBox = (await strip.boundingBox())!
    const keys = (await window.getByRole('img', { name: 'Piano keyboard' }).boundingBox())!
    expect(Math.abs(stripBox.x - keys.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(stripBox.width - keys.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(stripBox.y - keys.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(stripBox.height - keys.height)).toBeLessThanOrEqual(1)
    const lane = async (): Promise<number> => (await window.locator('[data-frames]').boundingBox())!.height
    const withHands = await lane()
    // A hand moves with the song: the right thumb is not at the same place for ever.
    const thumbX = async (): Promise<string> => (await window.locator('[data-hands] [data-hand="right"] [data-finger="1"]').getAttribute('data-pitch')) ?? ''
    const first = await thumbX()
    await expect.poll(thumbX, { timeout: 15_000 }).not.toBe(first)

    const shots = process.env['ANIMATED_HANDS_SHOTS']
    if (shots !== undefined) {
      fs.mkdirSync(shots, { recursive: true })
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        await window.waitForTimeout(500)
        await window.screenshot({ path: `${shots}/animated-hands-${theme}.png` })
      }
    }

    // The sheet alone has no hands and no switch; Notes + sheet has them on the keys and the music is not covered.
    const layoutRadio = (name: string) =>
      window.getByRole('radiogroup', { name: 'Show' }).locator('label').filter({ has: window.getByText(name, { exact: true }) }).locator('input')
    await layoutRadio('Sheet').check({ force: true })
    await expect(window.locator('[data-hands]')).toHaveCount(0)
    await openSettings(window)
    await expect(window.getByRole('checkbox', { name: 'Show hands' })).toHaveCount(0)
    await layoutRadio('Notes + sheet').check({ force: true })
    await expect(window.locator('[data-hands]')).toHaveCount(1)
    const both = (await window.locator('[data-hands]').boundingBox())!
    // The sheet is above the falling notes, which are above the keys: the hands start at the keys, below both.
    const framesBox = (await window.locator('[data-frames]').boundingBox())!
    expect(both.y).toBeGreaterThanOrEqual(framesBox.y + framesBox.height - 1)
    if (shots !== undefined) {
      await window.waitForTimeout(500)
      await window.screenshot({ path: `${shots}/animated-hands-both.png` })
    }
    await layoutRadio('Falling notes').check({ force: true })
    await expect.poll(lane).toBe(withHands)

    // Off: the strip is gone and the choice is kept for the next visit.
    await openSettings(window)
    await toggle.uncheck({ force: true })
    await expect(strip).toHaveCount(0)
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await openSettings(window)
    await expect(window.getByRole('checkbox', { name: 'Show hands' })).not.toBeChecked()
    await expect(window.locator('[data-hands]')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
