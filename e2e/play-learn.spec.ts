import { expect, test } from '@playwright/test'
import { Midi } from '@tonejs/midi'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch, connectFakePiano, pinFullSpeed, pressKeys, releaseKeys } from './helpers'

test('the Play screen opens from the library, shows 88 keys, and goes back by keyboard', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()

    await expect(window.getByRole('img', { name: 'Piano keyboard' })).toBeVisible()
    await expect(window.locator('[data-note]')).toHaveCount(88)
    await expect(window.getByText('No keys down.')).toBeVisible()
    // Few live regions: the piano line and the main status line, nothing else.
    expect(await window.locator('[role="status"]').count()).toBeLessThanOrEqual(2)

    // Keyboard only: the way back is the first Tab stop (it is at the left of the title line). The Practice group
    // follows: Slower, Faster, the step-up box, then Hands, Loop and Fingers: 7 stops in the header in all.
    const back = window.getByRole('link', { name: 'Back to your songs' })
    // Start the keyboard walk at the title, so where the library link used to be does not matter: Back is just before it.
    await window.getByRole('heading', { level: 1 }).evaluate((el) => {
      el.tabIndex = -1
      el.focus()
    })
    await window.keyboard.press('Shift+Tab')
    await expect(back).toBeFocused()
    await expect(back).not.toHaveClass(/button-secondary/)
    for (const name of ['Slower', 'Faster', 'Speed up after 2 clean runs', 'Hands', 'Loop', 'Fingers']) {
      await window.keyboard.press('Tab')
      await expect(window.getByRole('group', { name: 'Practice' }).getByRole(name === 'Speed up after 2 clean runs' ? 'checkbox' : 'button', { name: new RegExp(`^${name}`) })).toBeFocused()
    }
    await back.focus()
    await window.keyboard.press('Enter')
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the falling notes run, pause, reset, and look right in light and dark', async () => {
  test.setTimeout(60_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    // Open, leave and open again: the view starts cleanly a second time.
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()
    await expect(window.getByText('The falling notes could not start on this PC.')).toHaveCount(0)

    const notes = window.locator('[data-frames]')
    const frames = async (): Promise<number> => Number(await notes.getAttribute('data-frames'))
    // The canvas is there and the view is drawing.
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect.poll(frames, { timeout: 15_000 }).toBeGreaterThan(0)

    // Not started: the picture is not redrawn (render on demand).
    const idle = await frames()
    // Real time must pass: "nothing is redrawn" has no event to wait for.
    await window.waitForTimeout(1000)
    expect(await frames()).toBe(idle)

    // The canvas is exactly as wide as the keyboard.
    const widths = await window.evaluate(() => ({
      canvas: document.querySelector('[data-frames] canvas')?.getBoundingClientRect().width,
      keyboard: document.querySelector('[role="img"]')?.getBoundingClientRect().width
    }))
    expect(widths.canvas).toBe(widths.keyboard)

    await window.getByRole('button', { name: 'Play along', exact: true }).click()
    const before = await frames()
    // At least 30 frames a second: 45 new frames within 1.5 s of drawing, polled because
    // the count is only written twice a second.
    await expect.poll(async () => (await frames()) - before, { timeout: 3000 }).toBeGreaterThanOrEqual(45)
    // data-fps is written twice a second: poll until it shows a real value.
    await expect.poll(async () => Number(await notes.getAttribute('data-fps')), { timeout: 5000 }).toBeGreaterThanOrEqual(30)
    const fps = Number(await notes.getAttribute('data-fps'))
    console.log(`falling notes: data-fps=${fps}`)
    expect(fps).toBeGreaterThanOrEqual(30)

    // Pause stops the song clock: the lit keys stop changing and the frames stop growing.
    await window.getByRole('button', { name: 'Pause' }).click()
    const lit = async (): Promise<string> =>
      window.evaluate(() =>
        Array.from(document.querySelectorAll('[data-note]'))
          .filter((e) => ['right', 'left'].includes(e.getAttribute('data-state') ?? ''))
          .map((e) => `${e.getAttribute('data-note') ?? ''}${e.getAttribute('data-state') ?? ''}`)
          .join(',')
      )
    const pausedLit = await lit()
    // Real time must pass: "the frames stop growing" has no event to wait for. The first wait lets a frame in flight finish.
    await window.waitForTimeout(800)
    const pausedFrames = await frames()
    await window.waitForTimeout(800)
    expect(await lit()).toBe(pausedLit)
    expect(await frames()).toBe(pausedFrames)

    // Restart song: nothing is lit (the song begins 2 s before its first note).
    await window.getByRole('button', { name: 'Restart song' }).click()
    await expect.poll(lit).toBe('')

    // Screenshots 4 s into the song, in both themes.
    const shots = process.env['FALLING_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      await window.getByRole('button', { name: 'Restart song' }).click()
      await window.getByRole('button', { name: 'Play along', exact: true }).click()
      await expect.poll(async () => (await lit()) !== '', { timeout: 15_000 }).toBe(true)
      // Real time must pass: the picture is meant to be taken a little way into the song.
      if (shots) await window.waitForTimeout(2000)
      if (shots) await window.screenshot({ path: path.join(shots, `falling-${theme}.png`) })
      await window.getByRole('button', { name: 'Pause' }).click()
    }
  } finally {
    await app.close()
  }
})

test('the sheet view draws the song with a cursor that moves, and the switch goes back to falling notes', async () => {
  test.setTimeout(60_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    // The page must not complain (a Content-Security-Policy block shows up here).
    const complaints: string[] = []
    window.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') complaints.push(m.text())
    })
    window.on('pageerror', (e) => complaints.push(e.message))

    await window.setViewportSize({ width: 1280, height: 800 })
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    // The switch is a radio group: Falling notes is on, and both choices are at least 44 px.
    const group = window.getByRole('radiogroup', { name: 'Show' })
    await expect(group.getByRole('radio', { name: 'Falling notes' })).toBeChecked()
    for (const label of await group.locator('label').all()) {
      expect((await label.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
    }

    await group.getByRole('radio', { name: 'Sheet', exact: true }).click()
    await expect(window.locator('[data-frames]')).toHaveCount(0)
    await expect(window.locator('[data-sheet="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
    // Note heads are drawn, and the loading message is gone.
    expect(await window.locator('[data-sheet] svg path').count()).toBeGreaterThan(50)
    await expect(window.getByText('Drawing the music...')).toHaveCount(0)
    await expect(window.getByText('The music could not be drawn.')).toHaveCount(0)
    // The hand legend names the staves, not the colours, while the sheet is shown.
    await expect(window.getByText('Top staff = right, bottom = left')).toBeVisible()
    await expect(window.getByText('Blue = right (R)', { exact: false })).toHaveCount(0)
    // The keyboard stays under the sheet.
    await expect(window.locator('[role="img"]')).toHaveCount(1)

    const cursor = window.locator('img[id^="cursorImg"]')
    await expect(cursor).toHaveCount(1)
    const place = async (): Promise<string> =>
      cursor.evaluate((el) => `${(el as HTMLElement).style.left}|${(el as HTMLElement).style.top}`)
    const first = await place()

    // The ink follows the theme and the cursor is visible in both.
    const shots = process.env['SHEET_SHOTS']
    const ink = (): Promise<string> =>
      window.evaluate(() => {
        const path = document.querySelector('[data-sheet] svg path[fill]:not([fill="none"])')
        return path ? getComputedStyle(path).fill : 'none found'
      })
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    await expect.poll(ink).toBe('rgb(28, 27, 25)')
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    await expect.poll(ink).toBe('rgb(240, 239, 235)')
    // The theme change draws the sheet again: wait for it to be ready.
    await expect(window.locator('[data-sheet="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
    await expect(cursor).toHaveCount(1)

    await window.getByRole('button', { name: 'Play along', exact: true }).click()
    await expect.poll(place, { timeout: 15_000 }).not.toBe(first)
    const moved = await place()
    await window.getByRole('button', { name: 'Pause' }).click()

    // Restart song puts the cursor back on its first position.
    await window.getByRole('button', { name: 'Restart song' }).click()
    await expect.poll(place).toBe(first)

    if (shots) {
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        await expect(window.locator('[data-sheet="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
        await window.getByRole('button', { name: 'Restart song' }).click()
        await window.getByRole('button', { name: 'Play along', exact: true }).click()
        await expect.poll(place, { timeout: 15_000 }).not.toBe(first)
        await window.getByRole('button', { name: 'Pause' }).click()
        await window.screenshot({ path: path.join(shots, `sheet-${theme}.png`) })
      }
    }
    expect(moved).not.toBe(first)

    // Back to the falling notes.
    await group.getByRole('radio', { name: 'Falling notes' }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(window.locator('[data-sheet]')).toHaveCount(0)
    await expect(window.getByText('Blue = right (R)', { exact: false })).toBeVisible()
    // The only message allowed is Pixi saying this PC has no WebGPU (it then uses WebGL).
    expect(complaints.filter((c) => !c.includes('No available adapters'))).toEqual([])
  } finally {
    await app.close()
  }
})

test('Layouts: Both shows the sheet above the falling notes, Learn works in it, and the choice is remembered', async () => {
  test.setTimeout(120_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.setViewportSize({ width: 1280, height: 720 })
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    // The Show radios are in the order Falling notes, Sheet, Both.
    const group = window.getByRole('radiogroup', { name: 'Show' })
    expect((await group.locator('label').allTextContents()).map((t) => t.trim())).toEqual(['Falling notes', 'Sheet', 'Notes + sheet'])

    // From Falling notes, two arrow keys reach Both.
    await group.getByRole('radio', { name: 'Falling notes' }).focus()
    await window.keyboard.press('ArrowRight')
    await window.keyboard.press('ArrowRight')
    await expect(group.getByRole('radio', { name: 'Notes + sheet' })).toBeChecked()

    // The sheet and the falling notes are both drawn, and only one falling-notes canvas exists.
    await expect(window.locator('[data-sheet="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    // The sheet sits above the falling notes; the keyboard sits below both.
    const boxOf = async (selector: string): Promise<{ x: number; y: number; width: number; height: number }> => {
      const b = await window.locator(selector).boundingBox()
      if (!b) throw new Error(`${selector} has no box`)
      return b
    }
    const sheetBox = await boxOf('[data-sheet]')
    const fallingBox = await boxOf('[data-frames]')
    const keyBox = await boxOf('[data-note="60"]')
    expect(sheetBox.y).toBeLessThan(fallingBox.y)
    expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(fallingBox.y + 2)
    expect(keyBox.y).toBeGreaterThanOrEqual(fallingBox.y + fallingBox.height - 2)
    // The falling notes keep at least 120 px in Both at this window.
    expect(fallingBox.height).toBeGreaterThanOrEqual(120)

    // Learn waits at the first note (D3), and the lit key shows its hand and finger.
    await window.getByRole('button', { name: 'Learn', exact: true }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3 (' })).toBeVisible({ timeout: 10_000 })
    const litKey = window.locator('[data-note="50"]')
    await expect(litKey).toHaveAttribute('data-state', 'left')
    expect(((await litKey.textContent()) ?? '').trim()).toMatch(/^L[1-5]$/)

    const shots = process.env['LAYOUT_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `layout-both-${theme}.png`) })
    }

    // The sheet strip is at least one grand-staff system tall when the window allows it; the falling notes keep 128 px and the
    // keyboard stays. Under 800 px tall a one-line hint sits under the strip and the strip scrolls. Screenshots in LAYOUT_SHOTS.
    const HINT = 'Notes + sheet works best in a taller window.'
    for (const [w, h] of [
      [1280, 800],
      [1024, 640]
    ] as const) {
      await window.setViewportSize({ width: w, height: h })
      let sizes = { strip: 0, system: 0, falling: 0, keyBottom: 0, scrolls: false, inner: 0 }
      await expect
        .poll(
          async () => {
            sizes = await window.evaluate(() => {
              const sheet = document.querySelector('[data-sheet]') as HTMLElement
              const strip = sheet.parentElement as HTMLElement
              return {
                strip: strip.getBoundingClientRect().height,
                system: parseFloat(getComputedStyle(strip).getPropertyValue('--sheet-system')),
                falling: document.querySelector('[data-frames]')!.getBoundingClientRect().height,
                keyBottom: document.querySelector('[data-note="60"]')!.getBoundingClientRect().bottom,
                scrolls: sheet.scrollHeight > sheet.clientHeight + 1,
                inner: self.innerHeight
              }
            })
            return sizes.inner === h && sizes.system > 0
          },
          { timeout: 10_000 }
        )
        .toBe(true)
      expect(sizes.falling).toBeGreaterThanOrEqual(128)
      expect(sizes.keyBottom).toBeLessThanOrEqual(h)
      expect(sizes.scrolls).toBe(true)
      if (h >= 800) {
        expect(sizes.strip).toBeGreaterThanOrEqual(sizes.system)
        await expect(window.getByText(HINT)).toHaveCount(0)
      } else {
        await expect(window.getByText(HINT)).toBeVisible()
      }
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        if (shots) await window.screenshot({ path: path.join(shots, `layout-both-${w}x${h}-${theme}.png`) })
      }
    }

    // Back to the songs, then open the song again: Both is still chosen.
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(window.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Notes + sheet' })).toBeChecked()
  } finally {
    await app.close()
  }
})

test('Listen asks for the song to be heard; with no sound it says why and the falling notes still run', async () => {
  test.setTimeout(60_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()

    await expect(window.getByRole('button', { name: 'Listen', exact: true })).toBeVisible()
    const frames = async (): Promise<number> =>
      Number(await window.locator('[data-frames]').getAttribute('data-frames'))
    await expect.poll(frames, { timeout: 15_000 }).toBeGreaterThan(0)

    // Before any press: nothing is playing, so Pause is off and nothing is pressed.
    await expect(window.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-disabled', 'true')
    await expect(window.getByRole('button', { name: 'Listen', exact: true })).toHaveAttribute('aria-pressed', 'false')

    // This container has no sound card, so the engine is not on and the song cannot be heard.
    await window.getByRole('button', { name: 'Listen', exact: true }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Sound is off. Press Open Sound to turn it on.' })).toBeVisible({
      timeout: 10_000
    })
    await expect(window.getByRole('link', { name: 'Open Sound' })).toHaveAttribute('href', '#/sound')
    // The song runs without sound: Watch shows as the mode that is on and Pause works.
    await expect(window.getByRole('button', { name: 'Play along', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(window.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-disabled', 'false')

    // The notes keep falling without sound.
    const before = await frames()
    await expect.poll(frames, { timeout: 3000 }).toBeGreaterThan(before)

    // Leaving the screen works while the song is on.
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('Watch checks the keys against the song: a check on a hit, a cross on a wrong key, a status line, and nothing before Watch', async () => {
  test.setTimeout(90_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    const matchLine = window.locator('[data-match-line]').filter({ hasText: /Right \d+/ })

    // Nothing is playing yet: keys are not checked and no mark or counts are shown.
    await pressKeys(app, [50, 40])
    // Real time must pass: "nothing is marked" has no event to wait for.
    await window.waitForTimeout(300)
    await expect(window.locator('[data-mark]')).toHaveCount(0)
    await expect(matchLine).toHaveCount(0)

    // The buttons are at least 44 px high.
    for (const name of ['Play along', 'Pause', 'Restart song']) {
      const box = await window.getByRole('button', { name }).boundingBox()
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    }

    const shots = process.env['MATCH_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      await window.getByRole('button', { name: 'Restart song' }).click()
      await window.getByRole('button', { name: 'Play along', exact: true }).click()
      // The song starts 2 s before its first note (a left-hand D3, note 50, at song time 0): wait until that key is lit.
      // The fake piano keeps keys held, and a held key shows as pressed, not lit: let go first, as a real piano would.
      await releaseKeys(app, [50, 40])
      // The key stays lit only for the note's length, so check on every frame (expect's own polling is slower).
      await window.waitForFunction(() => document.querySelector('[data-note="50"][data-state="left"]') !== null, null, {
        polling: 'raf',
        timeout: 10_000
      })
      await pressKeys(app, [50, 40])
      // The container's piano poll lets held keys go every 2 s, so look at once.
      await expect(window.locator('[data-mark-note="50"][data-mark="hit"]')).toHaveText('✓')
      await expect(window.locator('[data-mark-note="40"][data-mark="wrong"]')).toHaveText('✗')
      if (shots) await window.screenshot({ path: path.join(shots, `match-${theme}.png`) })
      await expect(window.locator('[data-match-line]').filter({ hasText: /^Right 1 · Missed \d+ · Wrong keys 1$/ })).toBeVisible({
        timeout: 3000
      })
      // The marks go after about a second.
      await expect(window.locator('[data-mark]')).toHaveCount(0, { timeout: 3000 })
      await window.getByRole('button', { name: 'Pause' }).click()
    }

    // Restart song forgets the counts.
    await window.getByRole('button', { name: 'Restart song' }).click()
    await expect(matchLine).toHaveCount(0)
  } finally {
    await app.close()
  }
})

// Learn: the song stops at each note and waits. The sample's first note is a left-hand D3 (note 50) at song time 0,
// and the next note is A3 (note 57), so the waiting line names D3 first, then A3.
test('Learn waits for the keys: the song holds at a note, a wrong key does not release it, and the right key moves it on', async () => {
  test.setTimeout(90_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const matchLine = window.locator('[data-match-line]').filter({ hasText: /Right \d+/ })

    // The Learn button is at least 44 px high and is off until pressed.
    const learnButton = window.getByRole('button', { name: 'Learn', exact: true })
    await expect(learnButton).toHaveAttribute('aria-pressed', 'false')
    const learnBox = await learnButton.boundingBox()
    expect(learnBox?.height ?? 0).toBeGreaterThanOrEqual(44)

    await learnButton.click()
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
    // The song starts with its 2 s lead-in, then stops at the first note and names its key.
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3 (' })).toBeVisible({ timeout: 10_000 })

    // The song does not move on: the same text is still there after a second.
    // Real time must pass: "the song does not move on" has no event to wait for.
    await window.waitForTimeout(1000)
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3 (' })).toBeVisible()

    const shots = process.env['LEARN_SHOTS']
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'learn-light.png') })

    // A wrong key does not release the song: it is counted and the waiting line stays.
    await pressKeys(app, [40])
    await expect(window.locator('[data-match-line]').filter({ hasText: /^Right 0 · Missed 0 · Wrong keys 1$/ })).toBeVisible({
      timeout: 3000
    })
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3 (' })).toBeVisible()

    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'learn-dark.png') })

    // The right key moves the song on: the hit is counted and the waiting line changes to the next note (A3).
    await pressKeys(app, [50])
    await expect(window.locator('[data-match-line]').filter({ hasText: /^Right 1 · Missed 0 · Wrong keys 1$/ })).toBeVisible({
      timeout: 3000
    })
    await expect(waitLine).toHaveText(/^Waiting for you: A3 \(/, { timeout: 5000 })

    // Restart song clears the counts and the waiting line.
    await window.getByRole('button', { name: 'Restart song' }).click()
    await expect(matchLine).toHaveCount(0)
    await expect(waitLine).toHaveCount(0)
  } finally {
    await app.close()
  }
})

// Tempo: Slower and Faster change the speed. At 50% the 2 s lead-in takes about 4 s, so Learn's first stop comes later.
test('Tempo: Slower and Faster change the label, Learn holds longer at 50%, Faster works while it waits, the tempo and the step-up box are remembered', async () => {
  test.setTimeout(120_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    const tempoValue = window.getByRole('group', { name: 'Speed' }).getByText(/^Speed \d+%$/)
    const slowerButton = window.getByRole('button', { name: /^Slower/ })
    const fasterButton = window.getByRole('button', { name: /^Faster/ })
    const stepUp = window.getByRole('checkbox', { name: 'Speed up after 2 clean runs', exact: true })
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const learnButton = window.getByRole('button', { name: 'Learn', exact: true })

    // A new song starts at 100%, Faster is off at the top, and the step-up box is on by default.
    await expect(tempoValue).toHaveText('Speed 100%')
    await expect(fasterButton).toHaveAttribute('aria-disabled', 'true')
    await expect(stepUp).toBeChecked()

    // The buttons are at least 44 px high.
    for (const button of [slowerButton, fasterButton]) {
      const box = await button.boundingBox()
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    }

    // Slower takes 100% to 90%, and Faster takes it back to 100%.
    await slowerButton.click()
    await expect(tempoValue).toHaveText('Speed 90%')
    await fasterButton.click()
    await expect(tempoValue).toHaveText('Speed 100%')
    await expect(fasterButton).toHaveAttribute('aria-disabled', 'true')

    // Slower again, one step at a time, down to 50%.
    for (const label of ['Speed 90%', 'Speed 80%', 'Speed 70%', 'Speed 60%', 'Speed 50%']) {
      await slowerButton.click()
      await expect(tempoValue).toHaveText(label)
    }

    // At 50% the first stop comes after the 4 s lead-in: nothing after 3 s, and the line is there within 10 s.
    // A 3 s lead-in or less would mean two thirds speed or faster, so this proves the speed is slower than about two thirds.
    // The page itself stamps the click and the moment the line appears (same clock, no test-process delay).
    await window.evaluate(() => {
      const w = window as unknown as { learnClickAt?: number; firstStopAt?: number }
      w.learnClickAt = undefined
      w.firstStopAt = undefined
      document.addEventListener('click', () => (w.learnClickAt ??= performance.now()), { capture: true, once: true })
      new MutationObserver(() => {
        const line = Array.from(document.querySelectorAll('[role="status"]')).find(
          (el) => el.textContent?.startsWith('Waiting for you: D3 (')
        )
        if (line && w.firstStopAt === undefined) w.firstStopAt = performance.now()
      }).observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    await learnButton.click()
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
    await expect(waitLine).toHaveText(/^Waiting for you: D3 \(/, { timeout: 10_000 })
    const lead = await window.evaluate(() => {
      const w = window as unknown as { learnClickAt?: number; firstStopAt?: number }
      return (w.firstStopAt ?? NaN) - (w.learnClickAt ?? NaN)
    })
    // About 4000 ms at 50%; a lead-in of 3000 ms or less would mean the song was not slowed.
    expect(lead).toBeGreaterThan(3000)

    // Faster while Learn waits: the label goes to 60% and the song is still held at D3.
    await fasterButton.click()
    await expect(tempoValue).toHaveText('Speed 60%')
    await expect(waitLine).toHaveText(/^Waiting for you: D3 \(/)

    const shots = process.env['TEMPO_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `tempo-${theme}.png`) })
    }

    // Faster keeps working while held: 60% to 100% in four more presses, and the song is still held at D3.
    for (const label of ['Speed 70%', 'Speed 80%', 'Speed 90%', 'Speed 100%']) {
      await fasterButton.click()
      await expect(tempoValue).toHaveText(label)
    }
    await expect(waitLine).toHaveText(/^Waiting for you: D3 \(/)

    // Release D3 and time the gap to the next stop (A3). The page stamps the key arriving and the moment the A3 line
    // appears, both on the page's own clock, so the test process and the message pipe add no delay.
    // A 100% gap is about 310 ms and a 50% gap about 610 ms, so anything under 520 ms means the new speed took effect.
    await window.evaluate(() => {
      const w = window as unknown as { nextStopAt?: number; releasedAt?: number }
      w.nextStopAt = undefined
      w.releasedAt = undefined
      const bridge = (window as unknown as { pianoLearner: { midi: { onEvents: (cb: (e: Array<{ kind: string; note: number }>) => void) => void } } })
        .pianoLearner.midi
      bridge.onEvents((events) => {
        if (w.releasedAt === undefined && events.some((e) => e.kind === 'on' && e.note === 50)) w.releasedAt = performance.now()
      })
      new MutationObserver(() => {
        const line = Array.from(document.querySelectorAll('[role="status"]')).find(
          (el) => el.textContent?.startsWith('Waiting for you: A3 (')
        )
        if (line && w.nextStopAt === undefined) w.nextStopAt = performance.now()
      }).observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    await pressKeys(app, [50])
    await expect(waitLine).toHaveText(/^Waiting for you: A3 \(/, { timeout: 5000 })
    const stamps = await window.evaluate(() => {
      const w = window as unknown as { nextStopAt?: number; releasedAt?: number }
      return { stopAt: w.nextStopAt, releasedAt: w.releasedAt }
    })
    expect(stamps.stopAt).toBeDefined()
    expect(stamps.releasedAt).toBeDefined()
    expect((stamps.stopAt ?? Infinity) - (stamps.releasedAt ?? 0)).toBeLessThan(520)

    // Leaving Play and opening the song again remembers 100% and the box (still on).
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(tempoValue).toHaveText('Speed 100%')
    await expect(stepUp).toBeChecked()

    // Switched off, the step-up box stays off after leaving and coming back.
    await stepUp.uncheck()
    await expect(stepUp).not.toBeChecked()
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(stepUp).not.toBeChecked()
    await expect(tempoValue).toHaveText('Speed 100%')
  } finally {
    await app.close()
  }
})

// Reads "Waiting for you: D3 and F♯3." into MIDI numbers, using the app's numbering (C4 is 60).
function pitchesOf(line: string): number[] {
  const BASE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  const body = line.replace(/^Waiting for you: /, '').replace(/\.$/, '').replace(/ \([^)]*\)/g, '')
  return body.split(/, | and /).map((name) => {
    const m = /^([A-G])([♯#b♭]?)(-?\d+)$/.exec(name)
    if (!m) throw new Error(`Cannot read the note name "${name}"`)
    const acc = m[2] === '♯' || m[2] === '#' ? 1 : m[2] === '' ? 0 : -1
    return (Number(m[3]) + 1) * 12 + (BASE[m[1] ?? ''] ?? 0) + acc
  })
}

// Step-up: two good Learn runs in a row at 60% (at least 90% hit, at most a tenth wrong) move the next run up one step.
test('Tempo: two good Learn runs in a row step up the tempo', async () => {
  test.setTimeout(300_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    const tempoValue = window.getByRole('group', { name: 'Speed' }).getByText(/^Speed \d+%$/)
    const slowerButton = window.getByRole('button', { name: /^Slower/ })
    const learnButton = window.getByRole('button', { name: 'Learn', exact: true })
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const finishedLine = window.getByRole('status').filter({ hasText: /72 right notes and 0 wrong keys\./ })

    // Slower four times: 100% to 60%.
    for (const label of ['Speed 90%', 'Speed 80%', 'Speed 70%', 'Speed 60%']) {
      await slowerButton.click()
      await expect(tempoValue).toHaveText(label)
    }

    // Each time a stop names its keys, press them. Wait for the line to change (or the run to end) before the next stop.
    const waiting = async (): Promise<string | undefined> =>
      (await waitLine.count()) > 0 ? ((await waitLine.first().textContent()) ?? undefined) : undefined
    const learnWholeSong = async (): Promise<void> => {
      await learnButton.click()
      await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
      for (let stop = 0; stop < 200 && (await finishedLine.count()) === 0; stop++) {
        await expect
          .poll(async () => (await finishedLine.count()) > 0 || (await waiting()) !== undefined, { timeout: 60_000 })
          .toBe(true)
        const text = await waiting()
        if (text === undefined) break
        await pressKeys(app, pitchesOf(text))
        await expect
          .poll(async () => (await finishedLine.count()) > 0 || (await waiting()) !== text, { timeout: 10_000 })
          .toBe(true)
      }
      await expect(finishedLine).toBeVisible({ timeout: 30_000 })
    }

    // The first clean run only asks for one more at the same speed: the tempo stays at 60%.
    await learnWholeSong()
    await expect(finishedLine).toContainText('Clean run. Once more at 60% speed to step up.')
    await expect(window.getByText('Nice run. Next time', { exact: false })).toHaveCount(0)
    await expect(tempoValue).toHaveText('Speed 60%')

    // The second clean run in a row steps the next run one step faster and the line says so.
    await learnWholeSong()
    await expect(finishedLine).toContainText('Nice run. Next time: 70% speed.')
    await expect(tempoValue).toHaveText('Speed 70%')
  } finally {
    await app.close()
  }
})

// Score: Right hand only is 8 notes, so the run is short. Bar plays all 8 right, and the finished line gives the score.
// The first run is the best, so it says New best. Leaving and running to the end again gives the same score: the
// best line keeps the old best and never says New best again.
test('Score: a finished Learn run says how many notes were right, remembers the best, and says New best only once', async () => {
  test.setTimeout(180_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    // Hands: Right, chosen from the menu (the radio does not close the menu; Escape does).
    const handsButton = window.getByRole('button', { name: /^Hands: / })
    await handsButton.click()
    await window.getByRole('radio', { name: 'Right hand' }).click()
    await expect(window.getByRole('button', { name: 'Hands: Right', exact: true })).toBeVisible()
    await window.keyboard.press('Escape')
    await expect(window.getByRole('radiogroup', { name: 'Practice' })).toHaveCount(0)

    const area = (): Promise<number> =>
      window.locator('[data-frames]').evaluate((el) => el.getBoundingClientRect().height)
    const areaBefore = await area()
    const learnButton = window.getByRole('button', { name: 'Learn', exact: true })
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const finishedLine = window.getByRole('status').filter({ hasText: /Song finished\./ })
    const bestLine = window.getByRole('status').filter({ hasText: /(New best|Best Learn run)/ })
    const finishedText =
      '8 right notes and 0 wrong keys.'

    // Learn, then press each right-hand key as its stop names it, until the run ends.
    const playRunToEnd = async (): Promise<void> => {
      await learnButton.click()
      await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
      const waiting = async (): Promise<string | undefined> =>
        (await waitLine.count()) > 0 ? ((await waitLine.first().textContent()) ?? undefined) : undefined
      for (let stop = 0; stop < 40 && (await finishedLine.count()) === 0; stop++) {
        await expect
          .poll(async () => (await finishedLine.count()) > 0 || (await waiting()) !== undefined, { timeout: 30_000 })
          .toBe(true)
        const text = await waiting()
        if (text === undefined) break
        await pressKeys(app, pitchesOf(text))
        await expect
          .poll(async () => (await finishedLine.count()) > 0 || (await waiting()) !== text, { timeout: 10_000 })
          .toBe(true)
      }
      await expect(finishedLine).toBeVisible({ timeout: 30_000 })
    }

    await playRunToEnd()
    // The first run is the best so far: the score says so, at 100% (the default tempo).
    await expect(finishedLine).toContainText(finishedText)
    await expect(bestLine).toContainText('New best (right hand only)! 100% right first time, at 100% speed.')
    // The reward block: the big percent, a star next to New best (not colour alone), the timing note, a next step,
    // no stale keys-down text, and the Learn button still lit.
    await expect(window.locator('[data-score-percent]')).toHaveText('100%')
    await expect(finishedLine).toContainText('Learn waits for you, so timing is not scored.')
    await expect(finishedLine).toContainText('Try the left hand.')
    await expect(window.locator('[aria-hidden="true"]').filter({ hasText: '★' })).toHaveCount(1)
    await expect(window.getByText(/Keys down|No keys down/)).toHaveCount(0)
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
    await expect(window.getByRole('button', { name: 'Listen', exact: true })).toHaveAttribute('aria-pressed', 'false')

    // The reward takes no room in any layout: the status row, the legend and the falling area are exactly as
    // tall and as high with the result as after Restart song (no result). Also at the smallest window and at +10% zoom.
    expect(await area()).toBe(areaBefore)
    const shots = process.env['SCORE_SHOTS']
    const layoutRadio = (name: string) =>
      window.getByRole('radiogroup', { name: 'Show' }).locator('label').filter({ has: window.getByText(name, { exact: true }) }).locator('input')
    const rowHeight = (): Promise<number> =>
      window.getByRole('radiogroup', { name: 'Show' }).evaluate((el) => el.parentElement!.getBoundingClientRect().height)
    const legendTop = (): Promise<number> => window.locator('#play-legend').evaluate((el) => el.getBoundingClientRect().top)
    const frames = async (): Promise<number> =>
      (await window.locator('[data-frames]').count()) > 0 ? await area() : 0
    const measure = async (): Promise<{ row: number; legend: number; frames: number }> => {
      // The layout settles after a resize or a layout change: read until two reads in a row agree.
      let last = ''
      await expect
        .poll(
          async () => {
            const now = JSON.stringify({ row: await rowHeight(), legend: await legendTop(), frames: await frames() })
            const same = now === last
            last = now
            return same
          },
          { timeout: 10_000 }
        )
        .toBe(true)
      return JSON.parse(last) as { row: number; legend: number; frames: number }
    }
    const setWindow = async (w: number, h: number, zoom: number): Promise<void> => {
      await app.evaluate(
        ({ BrowserWindow }, [cw, ch, z]) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.setContentSize(cw, ch)
          win.webContents.setZoomFactor(z)
        },
        [w, h, zoom]
      )
      await measure()
    }
    const layouts = [
      ['Falling notes', 'falling'],
      ['Sheet', 'sheet'],
      ['Notes + sheet', 'both']
    ] as const
    let firstWindow = true
    for (const [w, h, zoom, tag] of [
      [1024, 640, 1, '1024x640'],
      [1280, 800, 1, '1280x800'],
      [1280, 800, 1.1, '1280x800-zoom110']
    ] as const) {
      if (!firstWindow) await playRunToEnd()
      firstWindow = false
      await setWindow(w, h, zoom)
      const withResult = new Map<string, { row: number; legend: number; frames: number }>()
      for (const [layoutName, layoutTag] of layouts) {
        await layoutRadio(layoutName).check({ force: true })
        // The result is still there after the layout change (the finished state is not reset by it).
        await expect(window.locator('[data-score-percent]')).toHaveText('100%')
        withResult.set(layoutName, await measure())
        if (layoutName === 'Falling notes') {
          // The card sits over the lanes, inside the falling area, and ignores the pointer.
          const card = (await window.locator('[data-result-card]').boundingBox())!
          const lanes = (await window.locator('[data-frames]').boundingBox())!
          expect(card.y).toBeGreaterThanOrEqual(lanes.y)
          expect(card.y + card.height).toBeLessThanOrEqual(lanes.y + lanes.height)
          expect(card.x).toBeGreaterThanOrEqual(lanes.x)
          expect(card.x + card.width).toBeLessThanOrEqual(lanes.x + lanes.width)
          expect(await window.locator('[data-result-card]').evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none')
          // It fades in (opacity transition); the global reduced-motion rule shortens that to 1 ms.
          expect(await window.locator('[data-result-card]').evaluate((el) => getComputedStyle(el).transitionProperty)).toBe('opacity')
          expect(await window.locator('[data-result-row]').count()).toBe(0)
        } else {
          // The compact row: no card over the music, two small lines inside the row's height.
          expect(await window.locator('[data-result-card]').count()).toBe(0)
          const rowBox = (await window.locator('[data-result-row]').boundingBox())!
          expect(rowBox.height).toBeLessThanOrEqual(44)
        }
        if (shots) {
          for (const theme of ['light', 'dark'] as const) {
            await window.evaluate((t) => {
              document.documentElement.dataset.theme = t
            }, theme)
            await window.screenshot({ path: path.join(shots, `score-${tag}-${layoutTag}-${theme}.png`) })
          }
          await window.evaluate(() => {
            delete document.documentElement.dataset.theme
          })
        }
      }
      // Restart song: no result. In every layout the row, legend and falling area keep their size and place.
      await window.getByRole('button', { name: 'Restart song', exact: true }).click()
      await expect(window.locator('[data-score-percent]')).toHaveCount(0)
      for (const [layoutName, layoutTag] of layouts) {
        await layoutRadio(layoutName).check({ force: true })
        const idle = await measure()
        expect(idle).toEqual(withResult.get(layoutName))
        if (layoutName === 'Falling notes') expect(idle.frames).toBeGreaterThanOrEqual(240)
        console.log(`${tag} ${layoutTag}: row ${idle.row}, legend top ${idle.legend}, falling area ${idle.frames}`)
      }
    }
    await layoutRadio('Falling notes').check({ force: true })
    await setWindow(1280, 720, 1)
    await playRunToEnd()

    // Leave, open the song again, and run to the end: the same score, now only the best line.
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(window.getByRole('button', { name: 'Hands: Right', exact: true })).toBeVisible()
    await playRunToEnd()
    await expect(finishedLine).toContainText(finishedText)
    await expect(bestLine).toContainText('Best Learn run, right hand only: 100% right first time, at 100% speed.')
    await expect(window.getByText('New best')).toHaveCount(0)
    // The next-step button changes the hand: it goes away with the result, and keyboard focus moves to the Hands button.
    await window.getByRole('button', { name: 'Try the left hand at 50% speed', exact: true }).click()
    await expect.poll(() => window.evaluate(() => document.activeElement?.textContent ?? '')).toContain('Hands: Left')
  } finally {
    await app.close()
  }
})

// Run feedback: a Learn run with one wrong key names the bar with the most slips and offers "Loop these bars". The result,
// the new line and the button take no room in any layout (the falling area, the status row and the legend keep their
// place at 1024x640), and the button sets the loop and starts Learn again.
test('Run feedback: the slip bars are named, the Loop these bars button fits in every layout and starts the loop', async () => {
  test.setTimeout(180_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setContentSize(1024, 640)
    })
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await window.getByRole('button', { name: /^Hands: / }).click()
    await window.getByRole('radio', { name: 'Right hand' }).click()
    await window.keyboard.press('Escape')

    const area = (): Promise<number> => window.locator('[data-frames]').evaluate((el) => el.getBoundingClientRect().height)
    const rowHeight = (): Promise<number> =>
      window.getByRole('radiogroup', { name: 'Show' }).evaluate((el) => el.parentElement!.getBoundingClientRect().height)
    const layoutRadio = (name: string) =>
      window.getByRole('radiogroup', { name: 'Show' }).locator('label').filter({ has: window.getByText(name, { exact: true }) }).locator('input')
    await expect.poll(area, { timeout: 10_000 }).toBeGreaterThanOrEqual(240)
    const areaBefore = await area()
    const rowBefore = await rowHeight()
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const finishedLine = window.getByRole('status').filter({ hasText: /Song finished\./ })
    await window.getByRole('button', { name: 'Learn', exact: true }).click()
    let wrongSent = false
    for (let stop = 0; stop < 40 && (await finishedLine.count()) === 0; stop++) {
      await expect.poll(async () => (await finishedLine.count()) > 0 || (await waitLine.count()) > 0, { timeout: 30_000 }).toBe(true)
      if ((await waitLine.count()) === 0) break
      const text = (await waitLine.first().textContent()) ?? ''
      if (!wrongSent) {
        // A key nobody asked for (the top C), then the right keys.
        wrongSent = true
        await pressKeys(app, [108])
        await releaseKeys(app, [108])
      }
      await pressKeys(app, pitchesOf(text))
      await expect
        .poll(async () => (await finishedLine.count()) > 0 || ((await waitLine.count()) > 0 && (await waitLine.first().textContent()) !== text), { timeout: 10_000 })
        .toBe(true)
    }
    await expect(finishedLine).toBeVisible({ timeout: 30_000 })
    await expect(finishedLine).toContainText('8 right notes and 1 wrong key.')
    await expect(finishedLine).toContainText(/Most slips in bar \d+/)
    await expect(finishedLine).not.toContainText('Clean run.')

    const button = window.getByRole('button', { name: /^Loop bars? \d+/ })
    for (const name of ['Falling notes', 'Sheet', 'Notes + sheet']) {
      await layoutRadio(name).check({ force: true })
      await expect(button).toBeVisible()
      const box = (await button.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      // The result takes no room: the status row keeps its height and the falling area its size.
      await expect.poll(rowHeight, { timeout: 10_000 }).toBe(rowBefore)
      if (name === 'Falling notes') {
        expect(await area()).toBe(areaBefore)
        const lanes = (await window.locator('[data-frames]').boundingBox())!
        expect(box.y).toBeGreaterThanOrEqual(lanes.y)
        expect(box.y + box.height).toBeLessThanOrEqual(lanes.y + lanes.height)
        expect(box.x + box.width).toBeLessThanOrEqual(lanes.x + lanes.width)
        const card = (await window.locator('[data-result-card]').boundingBox())!
        expect(card.y).toBeGreaterThanOrEqual(lanes.y)
        expect(card.y + card.height).toBeLessThanOrEqual(box.y)
      } else {
        // In the row the button is a whole 44 px control inside the row, and the text beside it is not cut by it.
        const body = (await window.locator('[data-result-row]').boundingBox())!
        expect(body.height).toBeLessThanOrEqual(44)
        expect(body.x + body.width).toBeLessThanOrEqual(box.x + 1)
      }
    }
    await layoutRadio('Falling notes').check({ force: true })

    // The button sets the loop to those bars and Learn starts again.
    const slipsText = (await finishedLine.first().textContent()) ?? ''
    const bars = /Most slips in bars? (\d+)(?: and (\d+))?[. ]/.exec(slipsText)!
    await button.click()
    const saved = await window.evaluate(() => JSON.parse(localStorage.getItem('loop:canon-opening') ?? 'null') as unknown)
    expect(saved).toEqual({ on: true, fromBar: Number(bars[1]), toBar: Number(bars[2] ?? bars[1]) })
    await expect(window.getByRole('button', { name: 'Learn', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(window.locator('[data-result-card]')).toHaveCount(0)
    await expect(button).toHaveCount(0)
    // Keyboard focus moved to the Loop button in the header (the clicked button went away with the result).
    await expect.poll(() => window.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')).toMatch(/^Loop: \d/)
  } finally {
    await app.close()
  }
})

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
    await window.getByRole('button', { name: /^Hands: / }).click()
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

    // Learn with 2 wrong keys (the top C and the B below it), at stops 1 and 4, then the right keys.
    const learnRun = async (): Promise<void> => {
      await window.getByRole('button', { name: 'Restart song', exact: true }).click()
      await window.getByRole('button', { name: 'Learn', exact: true }).click()
      for (let stop = 0; stop < 40 && (await finishedLine.count()) === 0; stop++) {
        await expect.poll(async () => (await finishedLine.count()) > 0 || (await waitLine.count()) > 0, { timeout: 30_000 }).toBe(true)
        if ((await waitLine.count()) === 0) break
        const text = (await waitLine.first().textContent()) ?? ''
        if (stop === 1 || stop === 4) {
          await pressKeys(app, [stop === 1 ? 108 : 107])
          await releaseKeys(app, [stop === 1 ? 108 : 107])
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
      await window.getByRole('button', { name: 'Play along', exact: true }).click()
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
      // A Play along run has no slips, so it has no Loop bars button; a Learn run with slips always has one.
      if (withLoop) await expect(loopButton).toBeVisible()
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        await window.waitForTimeout(300)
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

// Hands: Right makes Learn wait only for the right hand. The sample (100 bpm) has 8 right-hand notes, the first F♯5 (78)
// at song time 9.6 s (beat 16) and the last at 18.0 s (beat 30). A left-hand note sounds at each of those times, so
// that is the key that is not asked. With Right chosen the song starts 2 s before the first right-hand note,
// not 2 s before the left hand's opening, so the first wait comes after about 2 s.
test('Hands: Right asks only for the right hand in Learn, a left-hand key is not wrong, and the choice is remembered', async () => {
  test.setTimeout(120_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    const handsButton = window.getByRole('button', { name: /^Hands: / })
    await expect(window.getByRole('button', { name: 'Hands: Both', exact: true })).toBeVisible()
    const box = await handsButton.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)

    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const matchLine = window.locator('[data-match-line]').filter({ hasText: /Right \d+/ })
    const learnButton = window.getByRole('button', { name: 'Learn', exact: true })
    const readWait = async (): Promise<string | undefined> =>
      (await waitLine.count()) > 0 ? ((await waitLine.first().textContent()) ?? undefined) : undefined

    // With both hands, Learn goes through the left hand's opening. At the step where the right hand's F♯5 comes in,
    // the line names the left-hand key too: more keys than the one key Right asks for below.
    await learnButton.click()
    let bothStep: string | undefined
    for (let stop = 0; stop < 120 && bothStep === undefined; stop++) {
      await expect.poll(async () => (await readWait()) !== undefined, { timeout: 20_000 }).toBe(true)
      const text = await readWait()
      if (text === undefined) continue
      if (pitchesOf(text).includes(78)) {
        bothStep = text
        break
      }
      await pressKeys(app, pitchesOf(text))
      await expect.poll(async () => (await readWait()) !== text, { timeout: 10_000 }).toBe(true)
      // The fake piano reports connected, so nothing clears held keys for us: let go once the step is done.
      await releaseKeys(app, pitchesOf(text))
    }
    expect(bothStep).toBeDefined()
    const bothCount = pitchesOf(bothStep ?? '').length
    expect(bothCount).toBeGreaterThan(1)
    await window.getByRole('button', { name: 'Restart song' }).click()
    await expect(waitLine).toHaveCount(0)

    // Keyboard only: Enter opens the menu, Tab reaches the checked choice, and the arrow key picks Right hand.
    await handsButton.focus()
    await window.keyboard.press('Enter')
    await expect(handsButton).toHaveAttribute('aria-expanded', 'true')
    await expect(window.getByRole('radiogroup', { name: 'Practice' })).toBeVisible()
    // With both hands there is no other hand to choose about.
    await expect(window.getByRole('radiogroup', { name: 'Other hand in Listen' })).toHaveCount(0)
    await window.keyboard.press('Tab')
    await expect(window.getByRole('radio', { name: 'Both hands' })).toBeFocused()
    await window.keyboard.press('ArrowRight')
    await expect(window.getByRole('radio', { name: 'Right hand' })).toBeChecked()
    await expect(window.getByRole('button', { name: 'Hands: Right', exact: true })).toBeVisible()
    // Only one hand is chosen, so the other-hand choice is shown.
    await expect(window.getByRole('radiogroup', { name: 'Other hand in Listen' })).toBeVisible()

    const shots = process.env['HANDS_SHOTS']
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'hands-light.png') })

    // Escape closes the panel and gives the focus back to the button.
    await window.keyboard.press('Escape')
    await expect(window.getByRole('radiogroup', { name: 'Practice' })).toHaveCount(0)
    await expect(handsButton).toBeFocused()

    await learnButton.click()
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
    // The song starts 2 s before the first right-hand note and waits there: one note (fewer than with Both), a right-hand note.
    await expect(waitLine).toHaveText(/^Waiting for you: F♯5 \(/, { timeout: 6_000 })
    expect(pitchesOf('Waiting for you: F♯5.').length).toBeLessThan(bothCount)

    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'hands-dark.png') })

    // A left-hand key that is sounding now and not asked of Bar is not a wrong key.
    await pressKeys(app, [50])
    // Real time must pass: "no wrong key is counted" has no event to wait for.
    await window.waitForTimeout(500)
    await expect(matchLine).toHaveText(/Wrong keys 0$/)
    // The fake piano keeps keys held (a real one lets go): let go, so the next key starts from nothing held.
    await releaseKeys(app, [50])

    // A key that neither hand has is a wrong key.
    await pressKeys(app, [100])
    await expect(matchLine).toHaveText('Right 0 · Missed 0 · Wrong keys 1', { timeout: 3000 })
    await expect(waitLine).toHaveText(/^Waiting for you: F♯5 \(/)
    await releaseKeys(app, [100])

    // The right-hand key moves the song on to the next right-hand note (E5).
    await pressKeys(app, [78])
    await expect(matchLine).toHaveText('Right 1 · Missed 0 · Wrong keys 1', { timeout: 3000 })
    await expect(waitLine).toHaveText(/^Waiting for you: E5 \(/, { timeout: 5000 })
    await releaseKeys(app, [78])

    // A second run to the end. At each stop a left-hand key sounding then is pressed first (not asked, not wrong),
    // then the right-hand key. It ends with all 8 right-hand notes hit and no wrong key.
    await window.getByRole('button', { name: 'Restart song' }).click()
    const sample = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'song', 'samples', 'canon-opening.json'), 'utf8')
    ) as { notes: Array<{ pitch: number; hand: string; start: number }> }
    const rightStarts = sample.notes.filter((n) => n.hand === 'right').map((n) => n.start)
    expect(rightStarts).toHaveLength(8)
    await learnButton.click()
    for (const start of rightStarts) {
      await expect(waitLine).toBeVisible({ timeout: 20_000 })
      const text = (await waitLine.first().textContent()) ?? ''
      const rightKeys = pitchesOf(text)
      expect(rightKeys).toHaveLength(1)
      const left = sample.notes.find((n) => n.hand === 'left' && n.start === start)
      expect(left).toBeDefined()
      await pressKeys(app, [left!.pitch])
      // Real time must pass: "no wrong key is counted" has no event to wait for.
      await window.waitForTimeout(250)
      await expect(matchLine).toHaveText(/Wrong keys 0$/)
      await expect(waitLine).toHaveText(text)
      await pressKeys(app, rightKeys)
      await expect.poll(async () => (await waitLine.count()) === 0 || (await waitLine.first().textContent()) !== text, { timeout: 10_000 }).toBe(true)
      // Let go of both keys once the stop has moved on, as a real piano would.
      await releaseKeys(app, [left!.pitch, ...rightKeys])
    }
    await expect(window.getByRole('status').filter({ hasText: /Song finished\./ })).toContainText('8 right notes and', { timeout: 20_000 })

    // Leaving Play and opening the song again remembers Hands: Right.
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(window.getByRole('button', { name: 'Hands: Right', exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})

// Loop: bars 1 and 2 of the sample are 16 left-hand notes (both hands are the default), the first D3 (50) at song time 0.
// Learn waits at each of them; after the 16th the section starts again and the song waits at D3 in pass 2.
test('Loop: the menu sets bars 1 to 2 from the keyboard, Learn plays the section again, and the range is remembered', async () => {
  test.setTimeout(120_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    // A new song has the loop off and the whole song chosen, and the button is at least 44 px high.
    const loopButton = window.getByRole('button', { name: 'Loop: off', exact: true })
    await expect(loopButton).toBeVisible()
    const box = await loopButton.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)

    // Keyboard only: Enter opens the menu, Tab reaches the switch, and Space turns the loop on.
    await loopButton.focus()
    await window.keyboard.press('Enter')
    await expect(loopButton).toHaveAttribute('aria-expanded', 'true')
    await window.keyboard.press('Tab')
    // The switch is named by its visible text: "Loop off" now, "Loop on" once it is turned on.
    const loopSwitch = window.getByRole('switch', { name: 'Loop off', exact: true })
    await expect(loopSwitch).toBeFocused()
    await window.keyboard.press('Space')
    await expect(window.getByRole('switch', { name: 'Loop on', exact: true })).toBeChecked()

    // From bar is already bar 1. To bar starts at bar 8 (the whole song), so its minus button is pressed six times to reach bar 2.
    const fromGroup = window.getByRole('group', { name: 'From bar', exact: true })
    const toGroup = window.getByRole('group', { name: 'To bar', exact: true })
    await expect(fromGroup.getByText(/^Bar \d+$/)).toHaveText('Bar 1')
    await expect(toGroup.getByText(/^Bar \d+$/)).toHaveText('Bar 8')
    const toPrevious = window.getByRole('button', { name: /^To bar: previous/ })
    for (const label of ['Bar 7', 'Bar 6', 'Bar 5', 'Bar 4', 'Bar 3', 'Bar 2']) {
      await toPrevious.press('Enter')
      await expect(toGroup.getByText(/^Bar \d+$/)).toHaveText(label)
    }
    await expect(fromGroup.getByText(/^Bar \d+$/)).toHaveText('Bar 1')

    // The button names the bars while the menu is open. The screenshot below shows the open menu in light colours.
    await expect(window.getByRole('button', { name: 'Loop: 1–2 (bars 1 to 2)', exact: true })).toContainText('Loop: 1–2')
    const shots = process.env['LOOP_SHOTS']
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'loop-light.png') })

    // A click on the hint (no control in it) keeps the menu open.
    await window.getByText('Repeats these bars. A bar is one measure.').click()
    await expect(window.getByRole('switch', { name: 'Loop on', exact: true })).toBeVisible()

    // Escape closes the menu and gives the focus back to the button.
    await window.keyboard.press('Escape')
    await expect(window.getByRole('switch')).toHaveCount(0)
    const loopNamed = window.getByRole('button', { name: 'Loop: 1–2 (bars 1 to 2)', exact: true })
    await expect(loopNamed).toBeFocused()
    await expect(loopNamed).toContainText('Loop: 1–2')
    await expect(window.locator('#play-legend')).toContainText('Looping bars 1 to 2')

    // Learn waits at each of the 16 notes of the section, and the pass number is not shown yet.
    const learnButton = window.getByRole('button', { name: 'Learn', exact: true })
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const readWait = async (): Promise<string | undefined> =>
      (await waitLine.count()) > 0 ? ((await waitLine.first().textContent()) ?? undefined) : undefined
    await learnButton.click()
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
    const steps: string[] = []
    for (let stop = 0; stop < 16; stop++) {
      await expect.poll(readWait, { timeout: 20_000 }).not.toBeUndefined()
      const text = (await readWait()) ?? ''
      steps.push(text)
      await pressKeys(app, pitchesOf(text))
      await expect.poll(async () => (await readWait()) !== text, { timeout: 10_000 }).toBe(true)
      await releaseKeys(app, pitchesOf(text))
    }

    // The first pass named D3 first. After the 16th note the second pass starts: its status says Round 2,
    // the song waits at D3 again, and no finished block is shown.
    expect(steps).toHaveLength(16)
    expect(steps[0]).toMatch(/^Waiting for you: D3 \(/)
    await expect(window.locator('[data-match-line]').filter({ hasText: /^Round 2 · / })).toBeVisible({ timeout: 10_000 })
    await expect(waitLine).toHaveText(/^Waiting for you: D3 \(/, { timeout: 10_000 })
    await expect(window.getByText(/Song finished|Right notes: /)).toHaveCount(0)

    // Round 2 really holds in the section: pressing D3 moves on to the section's second note (from the sample, not
    // a guess), so the clock went back to the section start and Learn waits there again.
    const sampleBar1 = (
      JSON.parse(
        fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'song', 'samples', 'canon-opening.json'), 'utf8')
      ) as { notes: Array<{ pitch: number; start: number }> }
    ).notes
      .filter((n) => n.start < 4)
      .sort((a, b) => a.start - b.start)
    const secondStep = sampleBar1[1]?.pitch
    expect(secondStep).toBeDefined()
    await pressKeys(app, [50])
    await expect.poll(async () => (await readWait()) ?? '', { timeout: 10_000 }).toMatch(/^Waiting for you: [A-G]/)
    await expect.poll(async () => (await readWait()) ?? '', { timeout: 10_000 }).not.toMatch(/^Waiting for you: D3 \(/)
    expect(pitchesOf((await readWait()) ?? '')).toEqual([secondStep])

    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'loop-dark.png') })

    // Leaving Play and opening the song again remembers Loop: 1–2.
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(window.getByRole('button', { name: 'Loop: 1–2 (bars 1 to 2)', exact: true })).toContainText('Loop: 1–2')
  } finally {
    await app.close()
  }
})

// Fingers: bar 1 of the sample is left-hand notes only, and its first note is D3 (pitch 50), so the first row reads "Note 1: D3" under the "Left hand" heading.
test('Fingers: the panel opens from the keyboard, shows a finger on each note of bar 1, a changed finger is remembered', async () => {
  test.setTimeout(120_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    // The Fingers button is at least 44 px high and starts closed.
    const fingersButton = window.getByRole('button', { name: 'Fingers', exact: true })
    await expect(fingersButton).toBeVisible()
    const box = await fingersButton.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    await expect(fingersButton).toHaveAttribute('aria-expanded', 'false')

    // Keyboard only: Enter opens the panel, and the first row has a finger that is not blank.
    await fingersButton.focus()
    await window.keyboard.press('Enter')
    await expect(fingersButton).toHaveAttribute('aria-expanded', 'true')
    const firstName = 'Left hand, bar 1, note 1, D3, finger'
    const first = window.getByRole('combobox', { name: firstName, exact: true })
    await expect(first).toBeVisible()
    const initial = await first.inputValue()
    expect(['1', '2', '3', '4', '5']).toContain(initial)
    // The hint says what the numbers mean, and a click on it keeps the panel open.
    await expect(window.getByText('Pick a finger for any note. The falling notes and the keyboard show your choice.')).toBeVisible()
    await window.getByText('Pick a finger for any note').click()
    await expect(first).toBeVisible()

    // Escape closes the panel and gives the focus back to the button.
    await window.keyboard.press('Escape')
    await expect(first).toHaveCount(0)
    await expect(fingersButton).toHaveAttribute('aria-expanded', 'false')
    await expect(fingersButton).toBeFocused()

    // Reopen with the keyboard and change the first note to another finger.
    await window.keyboard.press('Enter')
    await expect(first).toBeVisible()
    const others = ['1', '2', '3', '4', '5'].filter((f) => f !== initial)
    const changed = others[0]
    const again = others[1]
    await first.selectOption(changed)
    await expect(first).toHaveValue(changed)

    // Reset this bar's fingers puts the suggested finger back, the one the first row had before the change.
    await window.getByRole('button', { name: "Reset this bar's fingers", exact: true }).click()
    await expect(first).toHaveValue(initial)

    // Change it again. The choice is kept when Bar leaves Play and comes back.
    await first.selectOption(again)
    await expect(first).toHaveValue(again)
    const shots = process.env['FINGERS_SHOTS']
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'fingers-light.png') })
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'fingers-dark.png') })

    await window.keyboard.press('Escape')
    await expect(fingersButton).toBeFocused()
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await window.getByRole('button', { name: 'Fingers', exact: true }).click()
    await expect(window.getByRole('combobox', { name: firstName, exact: true })).toHaveValue(again)
  } finally {
    await app.close()
  }
})

// Zones: each hand's band starts over the lowest key that hand plays. The sample's lowest right-hand note is A4 (69)
// and its lowest left-hand note is D2 (38). Learn waits at D3 (50), a left-hand key, so its letter shows the finger.
test('Zones: the keyboard shows where each hand plays and the finger on the lit key', async () => {
  test.setTimeout(120_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    // Both zone bands are there, labelled R and L.
    const rightZone = window.locator('[data-zone="right"]')
    const leftZone = window.locator('[data-zone="left"]')
    await expect(rightZone).toHaveCount(1)
    await expect(leftZone).toHaveCount(1)
    await expect(rightZone).toHaveText('R')
    await expect(leftZone).toHaveText('L')

    // Each band's left edge sits over the lowest key of its hand, within 2 px.
    const leftEdgeOf = async (selector: string): Promise<number> => (await window.locator(selector).boundingBox())!.x
    expect(Math.abs((await leftEdgeOf('[data-zone="right"]')) - (await leftEdgeOf('[data-note="69"]')))).toBeLessThanOrEqual(2)
    expect(Math.abs((await leftEdgeOf('[data-zone="left"]')) - (await leftEdgeOf('[data-note="38"]')))).toBeLessThanOrEqual(2)

    // The one sentence that says where each hand plays is the keyboard's description.
    await expect(window.getByRole('img', { name: 'Piano keyboard' })).toHaveAccessibleDescription(
      'Right hand plays from A4 to F♯5. Left hand plays from D2 to F♯4.'
    )

    // Learn waits at D3. The lit key's letter is the hand and the finger, and the finger is the one the Fingers panel shows.
    await window.getByRole('button', { name: 'Learn', exact: true }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3 (' })).toBeVisible({ timeout: 10_000 })
    const litKey = window.locator('[data-note="50"]')
    await expect(litKey).toHaveAttribute('data-state', 'left')
    const letter = ((await litKey.textContent()) ?? '').trim()
    expect(letter).toMatch(/^L[1-5]$/)
    // The falling-note label is drawn on a canvas, so read the finger from the Fingers panel for that note.
    await window.getByRole('button', { name: 'Fingers', exact: true }).click()
    const panelFinger = window.getByRole('combobox', { name: 'Left hand, bar 1, note 1, D3, finger', exact: true })
    await expect(panelFinger).toHaveValue(letter.slice(1))
    await window.keyboard.press('Escape')
    await expect(panelFinger).toHaveCount(0)

    const shots = process.env['ZONES_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `zones-${theme}.png`) })
      // The chip letters are at least 12 px and fit inside their chip. The R band is filled with its hand colour at about 30%
      // over the key (the L band keeps its dashed edge, the R band its solid one: colour is not the only signal).
      const chip = await window.locator('[data-zone="right"] > span').evaluate((el) => {
        const cs = getComputedStyle(el)
        const band = getComputedStyle(el.parentElement!)
        return {
          size: parseFloat(cs.fontSize),
          clipped: el.scrollHeight > el.clientHeight,
          fill: band.backgroundColor,
          rightEdge: band.borderTopStyle,
          leftEdge: getComputedStyle(document.querySelector('[data-zone="left"]')!).borderTopStyle
        }
      })
      expect(chip.size).toBeGreaterThanOrEqual(12)
      expect(chip.clipped).toBe(false)
      expect([chip.rightEdge, chip.leftEdge]).toEqual(['solid', 'dashed'])
      const alpha = Number(/\/\s*([\d.]+)\)/.exec(chip.fill)?.[1] ?? /rgba\([^)]*,\s*([\d.]+)\)/.exec(chip.fill)?.[1] ?? 1)
      expect(alpha).toBeGreaterThanOrEqual(0.25)
      expect(alpha).toBeLessThanOrEqual(0.4)
    }

    // Restart, then Hands: Right, by keyboard as in the Hands test. The left-hand zone goes; the right-hand zone stays.
    await window.getByRole('button', { name: 'Restart song' }).click()
    const handsButton = window.getByRole('button', { name: /^Hands: / })
    await handsButton.focus()
    await window.keyboard.press('Enter')
    await window.keyboard.press('Tab')
    await window.keyboard.press('ArrowRight')
    await expect(window.getByRole('radio', { name: 'Right hand' })).toBeChecked()
    await expect(window.getByRole('button', { name: 'Hands: Right', exact: true })).toBeVisible()
    await window.keyboard.press('Escape')
    await expect(leftZone).toHaveCount(0)
    await expect(rightZone).toHaveCount(1)
    await expect(window.getByRole('img', { name: 'Piano keyboard' })).toHaveAccessibleDescription('Right hand plays from A4 to F♯5.')
  } finally {
    await app.close()
  }
})

// The sample starts 2 s before its first note, so Listen begins in the lead-in: the engine start waits 2 s.
test('Watch during Listen silences it: a waiting start is cancelled and no sound message appears', async () => {
  test.setTimeout(60_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()

    // This container has no sound card, so the engine is off. Watch right after Listen cancels the pending
    // start, so the engine's answer is ignored and no sound message stays.
    await window.getByRole('button', { name: 'Listen', exact: true }).click()
    await window.getByRole('button', { name: 'Play along', exact: true }).click()

    // It never says "Playing with sound." (the sound is off), and nothing is reported after Watch.
    await expect(window.getByRole('status').filter({ hasText: 'Playing with sound.' })).toHaveCount(0)
    // Real time must pass: a message that must NOT appear has no event to wait for (the engine answers within a second or two).
    await window.waitForTimeout(3000)
    await expect(window.getByRole('status').filter({ hasText: 'Sound is off. Press Open Sound to turn it on.' })).toHaveCount(0)
    await expect(window.getByRole('link', { name: 'Open Sound' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('Watch clears the sound message that Listen showed', async () => {
  test.setTimeout(60_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon in D (opening)', level: 1 })).toBeVisible()

    await window.getByRole('button', { name: 'Listen', exact: true }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Sound is off. Press Open Sound to turn it on.' })).toBeVisible({
      timeout: 10_000
    })
    await window.getByRole('button', { name: 'Play along', exact: true }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Sound is off. Press Open Sound to turn it on.' })).toHaveCount(0)
    await expect(window.getByRole('link', { name: 'Open Sound' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

// A title of about 150 characters, for the smallest-window test.
const LONG_TITLE =
  'A very long song title that goes on and on to see that the heading wraps over two lines and is never cut, and the falling notes keep their room on a small window'

test('at the smallest window the falling notes area is at least 250 px tall', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const midi = new Midi()
  const track = midi.addTrack()
  track.name = LONG_TITLE
  track.addNote({ midi: 60, time: 0, duration: 1 })
  const midiFile = path.join(fixtures, 'long.mid')
  fs.writeFileSync(midiFile, Buffer.from(midi.toArray()))
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_IMPORT: midiFile })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setContentSize(1024, 640)
    })
    await window.getByRole('button', { name: 'Import file' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Added' })).toBeVisible({ timeout: 20_000 })
    await window.getByRole('link', { name: `Play ${LONG_TITLE}`, exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    // The layout settles once the window is resized: wait for the falling area to reach its height.
    await expect
      .poll(() => window.locator('[data-frames]').evaluate((el) => el.getBoundingClientRect().height), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(250)
    // The long title wraps (it may take two lines) and is never cut: all of it is inside the heading box.
    const heading = window.getByRole('heading', { level: 1 })
    await expect(heading).toHaveText(LONG_TITLE)
    const cut = await heading.evaluate((el) => el.scrollHeight > el.clientHeight + 1 || getComputedStyle(el).textOverflow === 'ellipsis')
    expect(cut).toBe(false)
    // The back link is a quiet 44 px control on one line, at the left of the title.
    const back = await window.getByRole('link', { name: 'Back to your songs' }).boundingBox()
    expect(back!.height).toBeGreaterThanOrEqual(44)
    expect(back!.height).toBeLessThan(56)
    const headBox = await heading.boundingBox()
    expect(back!.x).toBeLessThan(headBox!.x)
    const area = (): Promise<number> =>
      window.locator('[data-frames]').evaluate((el) => el.getBoundingClientRect().height)
    const idle = await area()
    expect(idle).toBeGreaterThanOrEqual(250)
    // A failed Listen shows its reason and the Open Sound link: the area must not move.
    await window.getByRole('button', { name: 'Listen', exact: true }).click()
    await expect(window.getByRole('link', { name: 'Open Sound' })).toBeVisible({ timeout: 10_000 })
    expect(await area()).toBe(idle)
    // A long engine message (69 characters) still fits on its one row.
    await window
      .getByRole('status')
      .filter({ hasText: 'Sound is off. Press Open Sound to turn it on.' })
      .evaluate((el) => {
        el.textContent = 'Your saved sound output was not found, so the default output is used.'
      })
    expect(await area()).toBe(idle)
    // The hint stays visible.
    await expect(window.getByText('Listen: hear the song. Play along: song silent, you play. Learn: waits for you.')).toBeVisible()
    console.log(`falling area with long title: idle ${idle}`)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// B8: on a smaller window, also at +1 zoom (a CSS width of about 917 px at 1100x640), the Practice controls and the
// song buttons each stay on one row, so they do not push the falling notes down. The long title is the worst case.
test('at 1100x640 and +1 zoom the Practice controls and the song buttons each stay on one row', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const midi = new Midi()
  const track = midi.addTrack()
  track.name = LONG_TITLE
  track.addNote({ midi: 60, time: 0, duration: 1 })
  const midiFile = path.join(fixtures, 'long.mid')
  fs.writeFileSync(midiFile, Buffer.from(midi.toArray()))
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_IMPORT: midiFile })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('button', { name: 'Import file' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Added' })).toBeVisible({ timeout: 20_000 })
    await window.getByRole('link', { name: `Play ${LONG_TITLE}`, exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    const rows = (): Promise<{ practice: number; songs: number }> =>
      window.evaluate(() => {
        const tops = (buttons: Element[]): number => new Set(buttons.map((e) => Math.round(e.getBoundingClientRect().top))).size
        // The song buttons are the Listen button's row: Listen, Play along, Learn, Pause and Restart song.
        const strip = document.querySelector('button[aria-pressed]')!.parentElement!
        return {
          practice: tops(Array.from(document.querySelectorAll('[aria-label="Practice"] button'))),
          songs: tops(Array.from(strip.querySelectorAll('button')))
        }
      })
    for (const [w, h, zoom] of [
      [1100, 640, 1],
      [1100, 640, 0.5],
      [1280, 720, 1]
    ] as const) {
      await app.evaluate(
        ({ BrowserWindow }, [cw, ch, z]) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.setContentSize(cw, ch)
          win.webContents.setZoomLevel(z)
        },
        [w, h, zoom]
      )
      await expect.poll(rows, { message: `${w}x${h} zoom ${zoom}`, timeout: 10_000 }).toEqual({ practice: 1, songs: 1 })
    }
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// The Hands and Loop panels sit under their own button (Fingers docks to the stage's right edge), never wider than 360 px, and end above the keyboard
// (so the keys and the zone chips stay visible). A window resize moves them with it. Screenshots: FINGERS_SHOTS, HANDS_SHOTS, LOOP_SHOTS.
test('Menu panels stay above the keyboard and under their button at 1280x800 and 1024x640, and follow a resize', async () => {
  test.setTimeout(180_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    const setSize = async (w: number, h: number): Promise<void> => {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), [w, h])
      await expect.poll(() => window.evaluate(() => globalThis.innerWidth)).toBe(w)
      await expect.poll(() => window.evaluate(() => globalThis.innerHeight)).toBe(h)
    }
    const menus = [
      { button: /^Fingers$/, panel: 'play-fingers-panel', shots: process.env['FINGERS_SHOTS'], name: 'fingers' },
      { button: /^Hands: /, panel: 'play-hands-panel', shots: process.env['HANDS_SHOTS'], name: 'hands' },
      { button: /^Loop: /, panel: 'play-loop-panel', shots: process.env['LOOP_SHOTS'], name: 'loop' }
    ]
    const check = async (menu: (typeof menus)[number], w: number, h: number): Promise<void> => {
      const button = window.getByRole('button', { name: menu.button })
      const b = (await button.boundingBox())!
      const panel = window.locator(`#${menu.panel}`)
      const p = (await panel.boundingBox())!
      const k = (await window.getByRole('img', { name: 'Piano keyboard' }).boundingBox())!
      expect(p.y + p.height).toBeLessThanOrEqual(k.y)
      expect(p.y).toBeGreaterThanOrEqual(b.y + b.height)
      expect(p.width).toBeLessThanOrEqual(360 + 1)
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x + p.width).toBeLessThanOrEqual(w)
      // Under its own button: it starts at the button's left edge, or ends at its right edge when it would not fit.
      // The Fingers panel docks to the right edge of the stage instead, so it leaves the lanes where notes fall clear.
      if (menu.name === 'fingers') {
        const stage = (await window.locator('[data-stage]').boundingBox())!
        expect(Math.abs(p.x + p.width - (stage.x + stage.width))).toBeLessThanOrEqual(1)
      } else {
        const underButton = Math.abs(p.x - b.x) <= 1 || Math.abs(p.x + p.width - (b.x + b.width)) <= 1 || p.x + p.width >= w - 24 - 1
        expect(underButton).toBe(true)
      }
      void h
    }
    for (const [w, h] of [
      [1280, 800],
      [1024, 640]
    ] as const) {
      await setSize(w, h)
      for (const menu of menus) {
        await window.getByRole('button', { name: menu.button }).click()
        await expect(window.locator(`#${menu.panel}`)).toBeVisible()
        await check(menu, w, h)
        if (menu.shots) {
          for (const theme of ['light', 'dark']) {
            await window.evaluate((t) => {
              document.documentElement.dataset.theme = t
            }, theme)
            await window.screenshot({ path: path.join(menu.shots, `${menu.name}-${w}x${h}-${theme}.png`) })
          }
        }
        await window.keyboard.press('Escape')
        await expect(window.locator(`#${menu.panel}`)).toHaveCount(0)
      }
    }
    // Resize with a panel open: it is measured again and still ends above the keyboard.
    await setSize(1280, 800)
    await window.getByRole('button', { name: 'Fingers', exact: true }).click()
    await check(menus[0], 1280, 800)
    await setSize(1024, 640)
    await check(menus[0], 1024, 640)
  } finally {
    await app.close()
  }
})

// G9: the Practice group has a quiet frame and a visible label, and the chosen layout looks like the chosen mode button.
test('the Practice group is framed and labelled, and the chosen layout is filled like the chosen mode', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setContentSize(1024, 640)
    })
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    const group = window.getByRole('group', { name: 'Practice' })
    const frame = await group.evaluate((el) => {
      const c = getComputedStyle(el)
      return { width: c.borderTopWidth, style: c.borderTopStyle, radius: c.borderTopLeftRadius }
    })
    expect(frame.width).toBe('1px')
    expect(frame.style).toBe('solid')
    expect(frame.radius).not.toBe('0px')
    const label = group.locator('[data-practice-label]')
    await expect(label).toHaveText('Practice')
    await expect(label).toBeVisible()
    const look = (selector: string): Promise<{ bg: string; fg: string }> =>
      window.locator(selector).first().evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, fg: getComputedStyle(el).color }))
    // Nothing runs, so Listen is the primary (accent) button.
    const mode = await look('button[aria-pressed]')
    const chosen = await look('input[name="play-view"]:checked + span')
    expect(chosen).toEqual(mode)
    const other = await look('input[name="play-view"]:not(:checked) + span')
    expect(other.bg).not.toBe(mode.bg)
    // A disabled radio never looks chosen.
    await window.locator('input[name="play-view"]:checked').evaluate((el) => {
      ;(el as HTMLInputElement).disabled = true
    })
    expect((await look('input[name="play-view"]:checked + span')).bg).not.toBe(mode.bg)
  } finally {
    await app.close()
  }
})

// The falling notes keep up their frame rate: data-fps (written twice a second by the canvas wrapper) stays at 55 or more
// while Learn's lead-in moves the notes, in the falling-notes layout and in Notes + sheet. A machine without a GPU
// (CI, a container under xvfb) can set FPS_MIN lower; the default is 55. Every sample must reach it, not only the median.
// FRAME_GAP_MAX is the longest allowed gap between two frames (data-max-frame-ms, the worst gap of each 500 ms), in ms.
const FPS_MIN = Number(process.env.FPS_MIN ?? 55)
const FRAME_GAP_MAX = Number(process.env.FRAME_GAP_MAX ?? 50)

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
      await window.getByRole('button', { name: 'Learn', exact: true }).click()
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
// runs, so the boundary is only a swap and the same bounds as everywhere else hold.
test(`Frame rate: every sample stays at ${FPS_MIN} or more and no gap passes ${FRAME_GAP_MAX} ms across a sheet window boundary`, async () => {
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
    await window.getByRole('button', { name: 'Import file' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Added' })).toBeVisible({ timeout: 20_000 })
    await window.getByRole('link', { name: 'Play Long song for frames', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await window.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Notes + sheet' }).check({ force: true })
    await expect(window.locator('[data-sheet="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
    const wrap = window.locator('[data-frames]')
    // The first host is the one on screen until the sheet swaps in the next window.
    const swapped = (): Promise<boolean> =>
      window.evaluate(() => document.querySelector('[data-sheet] > div')?.hasAttribute('data-spare') ?? false)
    expect(await swapped()).toBe(false)
    // The next two windows are drawn into the hidden hosts while the song is not yet running.
    await expect
      .poll(() => window.evaluate(() => document.querySelectorAll('[data-sheet] > div[data-spare] svg').length), { timeout: 20_000 })
      .toBeGreaterThanOrEqual(2)
    await window.getByRole('button', { name: 'Play along', exact: true }).click()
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
    expect(Math.min(...usable)).toBeGreaterThanOrEqual(FPS_MIN)
    expect(Math.max(...usableGaps)).toBeLessThanOrEqual(FRAME_GAP_MAX)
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
