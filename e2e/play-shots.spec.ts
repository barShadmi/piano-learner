import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launch, connectFakePiano, pinFullSpeed, pressKeys, releaseKeys, pitchesOf, openSettings } from './helpers'

// Screenshots only (SLIPS_SHOTS=dir): a Learn run with 2 wrong keys and a Play along run with poor timing, each with its
// result card (Falling notes) or result row (Notes + sheet) and its buttons visible, at 1024x640 and 1280x800 in light
// and dark, then whole-window shots at 110% zoom. Nothing is saved when SLIPS_SHOTS is not set.
test('Slips screenshots: result card and row with Loop bars at two window sizes, and the whole window at 110% zoom', async () => {
  test.skip(process.env['SLIPS_SHOTS'] === undefined, 'screenshots only: set SLIPS_SHOTS to a folder')
  test.setTimeout(420_000)
  const shots = process.env['SLIPS_SHOTS'] ?? ''
  fs.mkdirSync(shots, { recursive: true })
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await openSettings(window)
    await window.locator('#play-settings-panel').getByRole('button', { name: /^Hands: / }).click()
    await window.getByRole('radio', { name: 'Right hand' }).click()
    await window.keyboard.press('Escape')

    const layoutRadio = (name: string) =>
      window.getByRole('radiogroup', { name: 'Show' }).locator('label').filter({ has: window.getByText(name, { exact: true }) }).locator('input')
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const finishedLine = window.getByRole('status').filter({ hasText: /Song finished\./ })
    const setWindow = async (w: number, h: number, zoom: number): Promise<void> => {
      await app.evaluate(
        ({ BrowserWindow }, [cw, ch, z]) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.setContentSize(cw, ch)
          win.webContents.setZoomFactor(z)
        },
        [w, h, zoom]
      )
      // Real time must pass: the layout settles after a resize and there is no event for it.
      await window.waitForTimeout(800)
    }

    // Learn with 2 wrong keys (the top C and the B below it) at the same stop, so one bar has 2 slips and the card names it, then the right keys.
    const learnRun = async (): Promise<void> => {
      await window.getByRole('button', { name: 'Restart song', exact: true }).click()
      await window.getByRole('radio', { name: 'Learn', exact: true }).click()
      for (let stop = 0; stop < 40 && (await finishedLine.count()) === 0; stop++) {
        await expect.poll(async () => (await finishedLine.count()) > 0 || (await waitLine.count()) > 0, { timeout: 30_000 }).toBe(true)
        if ((await waitLine.count()) === 0) break
        const text = (await waitLine.first().textContent()) ?? ''
        if (stop === 1) {
          for (const wrong of [108, 107]) {
            await pressKeys(app, [wrong])
            await releaseKeys(app, [wrong])
          }
        }
        await pressKeys(app, pitchesOf(text))
        await expect
          .poll(async () => (await finishedLine.count()) > 0 || ((await waitLine.count()) > 0 && (await waitLine.first().textContent()) !== text), { timeout: 10_000 })
          .toBe(true)
        await releaseKeys(app, pitchesOf(text))
      }
      await expect(finishedLine).toBeVisible({ timeout: 30_000 })
      await expect(finishedLine).toContainText('2 wrong keys.')
    }
    // Play along with every key about 0.2 s after its note starts: inside the hit window, outside the on-time one.
    const lateRun = async (): Promise<void> => {
      await window.getByRole('button', { name: 'Restart song', exact: true }).click()
      await window.getByRole('radio', { name: 'Play along', exact: true }).click()
      // The tune repeats a pitch later on but never twice in a row, so "not the last key" finds the next note.
      let last = -1
      for (let i = 0; i < 8; i++) {
        const handle = await window.waitForFunction(
          (skip) => {
            const lit = Array.from(document.querySelectorAll('[data-note][data-state="right"]'))
              .map((e) => Number(e.getAttribute('data-note')))
              .find((n) => n !== skip)
            return lit ?? false
          },
          last,
          { polling: 'raf', timeout: 30_000 }
        )
        const note = (await handle.jsonValue()) as number
        last = note
        // Real time must pass: the key has to land about 0.2 s after its note starts, and no event reports that moment.
        await window.waitForTimeout(200)
        await pressKeys(app, [note])
        await releaseKeys(app, [note])
      }
      await expect(finishedLine).toBeVisible({ timeout: 30_000 })
      await expect(finishedLine).toContainText('On time')
    }
    const loopButton = window.getByRole('button', { name: /^Loop bars? \d+/ })
    const shoot = async (name: string, layoutName: string, layoutTag: string, withLoop: boolean, wholeWindow = false): Promise<void> => {
      await layoutRadio(layoutName).check({ force: true })
      if (layoutTag === 'falling') await expect(window.locator('[data-result-card]')).toBeVisible()
      else await expect(window.locator('[data-result-row]')).toBeVisible()
      // The short lines of the row (the long advice of a late Play along run included) are never cut.
      if (layoutTag !== 'falling') {
        expect(await window.locator('[data-result-row] [data-row-line]').evaluateAll((els) => els.some((el) => el.scrollWidth > el.clientWidth))).toBe(false)
      }
      // A Play along run has no slips, so it has no Loop bars button; a Learn run with slips always has one.
      if (withLoop) await expect(loopButton).toBeVisible()
      for (const theme of ['light', 'dark'] as const) {
        // The theme is set, then one animation frame later (when it is painted) the attribute is read back for the check.
        const applied = await window.evaluate(
          (t) =>
            new Promise<string | undefined>((resolve) => {
              document.documentElement.dataset.theme = t
              requestAnimationFrame(() => resolve(document.documentElement.dataset.theme))
            }),
          theme
        )
        expect(applied).toBe(theme)
        if (wholeWindow) {
          // page.screenshot at a zoom other than 100% cuts the page to its unzoomed size; the window's own capture is the whole window.
          const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'))
          fs.writeFileSync(path.join(shots, name.replace('THEME', theme)), Buffer.from(png, 'base64'))
        } else {
          await window.screenshot({ path: path.join(shots, name.replace('THEME', theme)) })
        }
      }
      await window.evaluate(() => {
        delete document.documentElement.dataset.theme
      })
    }
    const layouts = [
      ['Falling notes', 'falling'],
      ['Notes + sheet', 'both']
    ] as const

    for (const [w, h, tag] of [
      [1024, 640, '1024x640'],
      [1280, 800, '1280x800']
    ] as const) {
      await setWindow(w, h, 1)
      await learnRun()
      for (const [layoutName, layoutTag] of layouts) await shoot(`score-slips-${tag}-${layoutTag}-THEME.png`, layoutName, layoutTag, true)
      await layoutRadio('Falling notes').check({ force: true })
      await lateRun()
      for (const [layoutName, layoutTag] of layouts) await shoot(`score-late-${tag}-${layoutTag}-THEME.png`, layoutName, layoutTag, false)
      await layoutRadio('Falling notes').check({ force: true })
    }

    // Whole window at 110%: the full page, not cropped.
    await setWindow(1280, 800, 1.1)
    await learnRun()
    for (const [layoutName, layoutTag] of layouts) await shoot(`score-zoom110-full-${layoutTag}-THEME.png`, layoutName, layoutTag, true, true)
    await setWindow(1280, 800, 1)
  } finally {
    await app.close()
  }
})
