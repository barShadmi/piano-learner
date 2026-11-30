import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { Midi } from '@tonejs/midi'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

// Each launch gets its own profile folder so parallel or repeated runs never share state.
// A test that must keep state across two launches passes the same folder to both, and removes it itself.
// `extraEnv` adds variables for the app (used only by the import tests, which skip the file dialog).
function launch(sharedUserData?: string, extraEnv?: Record<string, string>): ReturnType<typeof electron.launch> {
  const userData = sharedUserData ?? fs.mkdtempSync(path.join(os.tmpdir(), 'pl-'))
  const launched = electron.launch({
    args: ['.', '--no-sandbox', `--user-data-dir=${userData}`],
    env: { ...(process.env as Record<string, string>), ...extraEnv }
  })
  if (sharedUserData !== undefined) return launched
  // Remove the profile folder once the app has closed (or failed to start).
  const cleanup = (): void => fs.rmSync(userData, { recursive: true, force: true })
  void launched.then((app) => app.once('close', cleanup), cleanup)
  return launched
}

test('the app opens to the Your songs screen', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    expect(await window.title()).toBe('Your songs · PianoLearner')
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the Import file button is on and reachable by keyboard', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    const importButton = window.getByRole('button', { name: 'Import file' })
    await expect(importButton).toBeVisible()
    await expect(importButton).not.toHaveAttribute('aria-disabled', 'true')

    await expect(window.getByRole('button', { name: 'Import file' })).toBeVisible()
    await expect.poll(() => window.evaluate(() => document.hasFocus())).toBe(true)
    await window.keyboard.press('Tab')
    await expect(importButton).toBeFocused()
  } finally {
    await app.close()
  }
})

test('the window is locked down: no Node, no new windows, only the safe bridge', async () => {
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')

    const result = await page.evaluate(async () => ({
      require: typeof (globalThis as { require?: unknown }).require,
      process: typeof (globalThis as { process?: unknown }).process,
      opened: window.open('https://example.com'),
      midi: await navigator.requestMIDIAccess().then(
        () => 'granted',
        () => 'denied'
      ),
      bridge: Object.keys(
        (window as unknown as { pianoLearner: Record<string, unknown> }).pianoLearner
      ).sort()
    }))

    expect(result.require).toBe('undefined')
    expect(result.process).toBe('undefined')
    expect(result.opened).toBeNull()
    expect(result.midi).toBe('denied')
    expect(result.bridge).toEqual([
      'audio',
      'latency',
      'midi',
      'scanner',
      'scans',
      'settings',
      'simplify',
      'song',
      'songs',
      'version'
    ])

    await page.evaluate(() => {
      location.href = 'https://example.com'
    })
    await page.waitForTimeout(500)
    expect(page.url().startsWith('file:')).toBe(true)
  } finally {
    await app.close()
  }
})

test('an unknown route shows a way back to Your songs', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate(() => {
      location.hash = '#/nope'
    })
    const back = window.getByRole('link', { name: 'Back to your songs' })
    await expect(back).toBeVisible()
    await back.click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the Sound screen opens from the library, says sound state, and goes back', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await expect(window.getByRole('button', { name: 'Import file' })).toBeVisible()
    await expect.poll(() => window.evaluate(() => document.hasFocus())).toBe(true)
    // Import file stays first in the Tab order; Scan sheet music is next, then the Sound link.
    await window.keyboard.press('Tab')
    await window.keyboard.press('Tab')
    await window.keyboard.press('Tab')
    const soundLink = window.getByRole('link', { name: 'Sound' })
    await expect(soundLink).toBeFocused()
    await window.keyboard.press('Enter')

    await expect(window.getByRole('heading', { name: 'Sound', level: 1 })).toBeVisible()
    // A route change sets the window title and moves focus to the screen's h1.
    await expect(window.getByRole('heading', { name: 'Sound', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Sound · PianoLearner')
    // This container has no sound card, so sound ends up "could not start" (not a crash).
    // On a machine with sound it ends up "on". Either way it leaves "Starting".
    await expect(window.getByText(/^Sound (could not start|is on)\./)).toBeVisible({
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

    // The way back is an outline link, so the filled buttons are the ones that do something.
    await expect(window.getByRole('link', { name: 'Back to your songs' })).toHaveClass(/button-secondary/)
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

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

    // Keyboard only: the Tempo control (Slower, Faster, the step-up box), the Hands, Loop and Fingers buttons come
    // before the way back in the header, so Back is the 7th Tab stop.
    for (let i = 0; i < 7; i++) await window.keyboard.press('Tab')
    const back = window.getByRole('link', { name: 'Back to your songs' })
    await expect(back).toBeFocused()
    await expect(back).toHaveClass(/button-secondary/)
    await window.keyboard.press('Enter')
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('Beginner lessons open from the library, Middle C goes through with Skip, and the list shows it done', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    const shots = process.env['LESSON_SHOTS']
    const shoot = async (name: string): Promise<void> => {
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        if (shots) await window.screenshot({ path: path.join(shots, `${name}-${theme}.png`) })
      }
    }

    // A new user with no songs sees the lessons link in the empty message too.
    const emptyMessage = window.locator('p', { hasText: 'New to the piano?' })
    await expect(emptyMessage.getByRole('link', { name: 'Beginner lessons', exact: true })).toHaveAttribute(
      'href',
      '#/lessons'
    )
    await shoot('library-lessons')

    // The library link is an outline button, after Scan sheet music and Sound.
    const lessonsLink = window.getByRole('link', { name: 'Beginner lessons', exact: true }).first()
    await expect(lessonsLink).toHaveClass(/button-secondary/)
    await lessonsLink.click()
    await expect(window.getByRole('heading', { name: 'Beginner lessons', level: 1 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Beginner lessons', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Beginner lessons · PianoLearner')

    // Nothing is done yet: Middle C says Start, and the first lesson gets the filled button.
    const middleC = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Middle C', exact: true }) })
    await expect(middleC).not.toContainText('Done')
    await expect(window.getByRole('link', { name: 'Start Middle C', exact: true })).toHaveClass(/^button$/)
    await shoot('lessons')

    await window.getByRole('link', { name: 'Start Middle C', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Middle C', level: 1 })).toBeVisible()
    await expect(window.getByText('Step 1 of 3', { exact: true })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Find middle C', level: 2 })).toBeVisible()

    // Step 1 has nothing to play, so Next is on.
    await window.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(window.getByText('Step 2 of 3', { exact: true })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Play middle C', level: 2 })).toBeFocused()

    // Step 2 waits for the key on the piano. With no piano, Skip this step is the way on.
    await expect(window.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()
    await expect(window.getByRole('status').filter({ hasText: '0 of 1 played' })).toBeVisible()
    await shoot('lesson-play')
    await window.getByRole('button', { name: 'Skip this step', exact: true }).click()

    await expect(window.getByText('Step 3 of 3', { exact: true })).toBeVisible()
    await window.getByRole('button', { name: 'Finish lesson', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Lesson done' })).toBeVisible()
    await expect(window.getByRole('link', { name: 'Next lesson', exact: true })).toHaveAttribute(
      'href',
      '#/lessons/finger-numbers'
    )
    await shoot('lesson-done')

    // Every link and button on these screens is at least 44 px tall.
    for (const control of [...(await window.getByRole('link').all()), ...(await window.getByRole('button').all())]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    await window.getByRole('link', { name: 'All lessons', exact: true }).click()
    await expect(middleC).toContainText('Done')
    await expect(window.getByRole('link', { name: 'Do again Middle C', exact: true })).toBeVisible()
    // Finger numbers is now the first lesson not done, so it gets the filled button.
    await expect(window.getByRole('link', { name: 'Start Finger numbers', exact: true })).toHaveClass(/^button$/)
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
    await window.waitForTimeout(700)
    const idle = await frames()
    await window.waitForTimeout(700)
    expect(await frames()).toBe(idle)

    // The canvas is exactly as wide as the keyboard.
    const widths = await window.evaluate(() => ({
      canvas: document.querySelector('[data-frames] canvas')?.getBoundingClientRect().width,
      keyboard: document.querySelector('[role="img"]')?.getBoundingClientRect().width
    }))
    expect(widths.canvas).toBe(widths.keyboard)

    await window.getByRole('button', { name: 'Play along (song silent)' }).click()
    const before = await frames()
    // At least 30 frames a second: 45 new frames within 1.5 s of drawing, polled because
    // the count is only written twice a second.
    await expect.poll(async () => (await frames()) - before, { timeout: 3000 }).toBeGreaterThanOrEqual(45)
    await window.waitForTimeout(600)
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
      await window.getByRole('button', { name: 'Play along (song silent)' }).click()
      await window.waitForTimeout(4000)
      await expect.poll(async () => (await lit()) !== '').toBe(true)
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
    await expect(window.getByText('Top staff = right hand · Bottom staff = left hand')).toBeVisible()
    await expect(window.getByText('Blue = right hand', { exact: false })).toHaveCount(0)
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

    await window.getByRole('button', { name: 'Play along (song silent)' }).click()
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
        await window.getByRole('button', { name: 'Play along (song silent)' }).click()
        await window.waitForTimeout(6000)
        await window.getByRole('button', { name: 'Pause' }).click()
        await window.screenshot({ path: path.join(shots, `sheet-${theme}.png`) })
      }
    }
    expect(moved).not.toBe(first)

    // Back to the falling notes.
    await group.getByRole('radio', { name: 'Falling notes' }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(window.locator('[data-sheet]')).toHaveCount(0)
    await expect(window.getByText('Blue = right hand', { exact: false })).toBeVisible()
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
    await window.getByRole('button', { name: 'Learn (wait for you)', exact: true }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3.' })).toBeVisible({ timeout: 10_000 })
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
    await expect(window.getByRole('button', { name: 'Play along (song silent)' })).toHaveAttribute('aria-pressed', 'true')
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

// The container has no MIDI port, so the piano check says "not connected". Learn and Play along need a piano, so these
// tests make the main process answer the piano check as a connected P-121. No sound is made.
async function connectFakePiano(app: Awaited<ReturnType<typeof electron.launch>>): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('midi:status')
    ipcMain.handle('midi:status', () => ({
      ok: true,
      status: { connected: true, portName: 'Yamaha P-121', events: 0, droppedSound: 0, droppedScreen: 0, localControl: 'off' }
    }))
  })
}

// A new song now starts at 50%. The tests below were written for full speed, so they save 100% for the sample first.
async function pinFullSpeed(window: Page): Promise<void> {
  await window.evaluate(() => localStorage.setItem('tempo:canon-opening', JSON.stringify({ percent: 100, auto: true })))
}

// Sends piano key presses to the window the way the main process does for a real piano. No sound is made.
async function pressKeys(app: Awaited<ReturnType<typeof electron.launch>>, notes: number[]): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, keys) => {
      const events = keys.map((note) => ({ kind: 'on', note, velocity: 80, timeUs: 0 }))
      BrowserWindow.getAllWindows()[0].webContents.send('midi:event', events)
    },
    notes
  )
}

// A real piano lets go of its keys. Without this, a key pressed in pass 1 stays down and passes its step in pass 2 by itself.
async function releaseKeys(app: Awaited<ReturnType<typeof electron.launch>>, notes: number[]): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, keys) => {
      const events = keys.map((note) => ({ kind: 'off', note, velocity: 0, timeUs: 0 }))
      BrowserWindow.getAllWindows()[0].webContents.send('midi:event', events)
    },
    notes
  )
}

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
    const matchLine = window.getByRole('status').filter({ hasText: /Right \d+|Finished/ })

    // Nothing is playing yet: keys are not checked and no mark or counts are shown.
    await pressKeys(app, [50, 40])
    await window.waitForTimeout(300)
    await expect(window.locator('[data-mark]')).toHaveCount(0)
    await expect(matchLine).toHaveCount(0)

    // The buttons are at least 44 px high.
    for (const name of ['Play along (song silent)', 'Pause', 'Restart song']) {
      const box = await window.getByRole('button', { name }).boundingBox()
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    }

    const shots = process.env['MATCH_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      await window.getByRole('button', { name: 'Restart song' }).click()
      await window.getByRole('button', { name: 'Play along (song silent)' }).click()
      const t0 = Date.now()
      // The song starts 2 s before its first note (a left-hand D3, note 50, at song time 0).
      await window.waitForTimeout(Math.max(0, 2000 - (Date.now() - t0)))
      await pressKeys(app, [50, 40])
      // The container's piano poll lets held keys go every 2 s, so look at once.
      await expect(window.locator('[data-mark-note="50"][data-mark="hit"]')).toHaveText('✓')
      await expect(window.locator('[data-mark-note="40"][data-mark="wrong"]')).toHaveText('✗')
      if (shots) await window.screenshot({ path: path.join(shots, `match-${theme}.png`) })
      await expect(window.getByRole('status').filter({ hasText: /^Right 1 · Missed \d+ · Wrong keys 1$/ })).toBeVisible({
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
    const matchLine = window.getByRole('status').filter({ hasText: /Right \d+|Finished/ })

    // The Learn button is at least 44 px high and is off until pressed.
    const learnButton = window.getByRole('button', { name: 'Learn (wait for you)', exact: true })
    await expect(learnButton).toHaveAttribute('aria-pressed', 'false')
    const learnBox = await learnButton.boundingBox()
    expect(learnBox?.height ?? 0).toBeGreaterThanOrEqual(44)

    await learnButton.click()
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
    // The song starts with its 2 s lead-in, then stops at the first note and names its key.
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3.' })).toBeVisible({ timeout: 10_000 })

    // The song does not move on: the same text is still there after a second.
    await window.waitForTimeout(1000)
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3.' })).toBeVisible()

    const shots = process.env['LEARN_SHOTS']
    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'learn-light.png') })

    // A wrong key does not release the song: it is counted and the waiting line stays.
    await pressKeys(app, [40])
    await expect(window.getByRole('status').filter({ hasText: /^Right 0 · Missed 0 · Wrong keys 1$/ })).toBeVisible({
      timeout: 3000
    })
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3.' })).toBeVisible()

    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'learn-dark.png') })

    // The right key moves the song on: the hit is counted and the waiting line changes to the next note (A3).
    await pressKeys(app, [50])
    await expect(window.getByRole('status').filter({ hasText: /^Right 1 · Missed 0 · Wrong keys 1$/ })).toBeVisible({
      timeout: 3000
    })
    await expect(waitLine).toHaveText('Waiting for you: A3.', { timeout: 5000 })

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

    const tempoValue = window.getByRole('group', { name: 'Tempo' }).getByRole('status')
    const slowerButton = window.getByRole('button', { name: 'Slower', exact: true })
    const fasterButton = window.getByRole('button', { name: 'Faster', exact: true })
    const stepUp = window.getByRole('checkbox', { name: 'Step up when it goes well', exact: true })
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const learnButton = window.getByRole('button', { name: 'Learn (wait for you)', exact: true })

    // A new song starts at 100%, Faster is off at the top, and the step-up box is on by default.
    await expect(tempoValue).toHaveText('Tempo 100%')
    await expect(fasterButton).toHaveAttribute('aria-disabled', 'true')
    await expect(stepUp).toBeChecked()

    // The buttons are at least 44 px high.
    for (const button of [slowerButton, fasterButton]) {
      const box = await button.boundingBox()
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    }

    // Slower takes 100% to 90%, and Faster takes it back to 100%.
    await slowerButton.click()
    await expect(tempoValue).toHaveText('Tempo 90%')
    await fasterButton.click()
    await expect(tempoValue).toHaveText('Tempo 100%')
    await expect(fasterButton).toHaveAttribute('aria-disabled', 'true')

    // Slower again, one step at a time, down to 50%.
    for (const label of ['Tempo 90%', 'Tempo 80%', 'Tempo 70%', 'Tempo 60%', 'Tempo 50%']) {
      await slowerButton.click()
      await expect(tempoValue).toHaveText(label)
    }

    // At 50% the first stop comes after the 4 s lead-in: nothing after 3 s, and the line is there within 10 s.
    // A 3 s lead-in or less would mean two thirds speed or faster, so this proves the speed is slower than about two thirds.
    await learnButton.click()
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')
    await window.waitForTimeout(3000)
    await expect(waitLine).toHaveCount(0)
    await expect(waitLine).toHaveText('Waiting for you: D3.', { timeout: 10_000 })

    // Faster while Learn waits: the label goes to 60% and the song is still held at D3.
    await fasterButton.click()
    await expect(tempoValue).toHaveText('Tempo 60%')
    await expect(waitLine).toHaveText('Waiting for you: D3.')

    const shots = process.env['TEMPO_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `tempo-${theme}.png`) })
    }

    // Faster keeps working while held: 60% to 100% in four more presses, and the song is still held at D3.
    for (const label of ['Tempo 70%', 'Tempo 80%', 'Tempo 90%', 'Tempo 100%']) {
      await fasterButton.click()
      await expect(tempoValue).toHaveText(label)
    }
    await expect(waitLine).toHaveText('Waiting for you: D3.')

    // Release D3 and time the gap to the next stop (A3). The page stamps the moment the A3 line appears.
    // A 100% gap is about 310 ms and a 50% gap about 610 ms, so anything under 520 ms means the new speed took effect.
    await window.evaluate(() => {
      const w = window as unknown as { nextStopAt?: number }
      w.nextStopAt = undefined
      new MutationObserver(() => {
        const line = Array.from(document.querySelectorAll('[role="status"]')).find(
          (el) => el.textContent === 'Waiting for you: A3.'
        )
        if (line && w.nextStopAt === undefined) w.nextStopAt = Date.now()
      }).observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    const releasedAt = Date.now()
    await pressKeys(app, [50])
    await expect(waitLine).toHaveText('Waiting for you: A3.', { timeout: 5000 })
    const stopAt = await window.evaluate(() => (window as unknown as { nextStopAt?: number }).nextStopAt)
    expect(stopAt).toBeDefined()
    expect((stopAt ?? Infinity) - releasedAt).toBeLessThan(520)

    // Leaving Play and opening the song again remembers 100% and the box (still on).
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(tempoValue).toHaveText('Tempo 100%')
    await expect(stepUp).toBeChecked()

    // Switched off, the step-up box stays off after leaving and coming back.
    await stepUp.uncheck()
    await expect(stepUp).not.toBeChecked()
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(stepUp).not.toBeChecked()
    await expect(tempoValue).toHaveText('Tempo 100%')
  } finally {
    await app.close()
  }
})

// Reads "Waiting for you: D3 and F♯3." into MIDI numbers, using the app's numbering (C4 is 60).
function pitchesOf(line: string): number[] {
  const BASE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  const body = line.replace(/^Waiting for you: /, '').replace(/\.$/, '')
  return body.split(/, | and /).map((name) => {
    const m = /^([A-G])([♯#b♭]?)(-?\d+)$/.exec(name)
    if (!m) throw new Error(`Cannot read the note name "${name}"`)
    const acc = m[2] === '♯' || m[2] === '#' ? 1 : m[2] === '' ? 0 : -1
    return (Number(m[3]) + 1) * 12 + (BASE[m[1] ?? ''] ?? 0) + acc
  })
}

// Step-up: a good Learn run at 60% (at least 90% hit, at most a tenth wrong) moves the next run up one step.
test('Tempo: a good Learn run steps up the tempo', async () => {
  test.setTimeout(300_000)
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await connectFakePiano(app)
    await pinFullSpeed(window)
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)

    const tempoValue = window.getByRole('group', { name: 'Tempo' }).getByRole('status')
    const slowerButton = window.getByRole('button', { name: 'Slower', exact: true })
    const learnButton = window.getByRole('button', { name: 'Learn (wait for you)', exact: true })
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const finishedLine = window.getByRole('status').filter({ hasText: /Finished\. Right notes: 72 of 72 \(100%\)\./ })
    const stepLine = window.getByRole('status').filter({ hasText: /^Nice run\. Next time: 70% speed\.$/ })

    // Slower four times: 100% to 60%.
    for (const label of ['Tempo 90%', 'Tempo 80%', 'Tempo 70%', 'Tempo 60%']) {
      await slowerButton.click()
      await expect(tempoValue).toHaveText(label)
    }

    await learnButton.click()
    await expect(learnButton).toHaveAttribute('aria-pressed', 'true')

    // Each time a stop names its keys, press them. Wait for the line to change (or the run to end) before the next stop.
    const waiting = async (): Promise<string | undefined> =>
      (await waitLine.count()) > 0 ? ((await waitLine.first().textContent()) ?? undefined) : undefined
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

    // The run went well, so the next run is one step faster and the line says so.
    await expect(finishedLine).toBeVisible({ timeout: 30_000 })
    await expect(stepLine).toBeVisible({ timeout: 10_000 })
    await expect(tempoValue).toHaveText('Tempo 70%')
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

    const learnButton = window.getByRole('button', { name: 'Learn (wait for you)', exact: true })
    const waitLine = window.getByRole('status').filter({ hasText: /^Waiting for you: / })
    const finishedLine = window.getByRole('status').filter({ hasText: /Finished\. Right notes/ })
    const bestLine = window.getByRole('status').filter({ hasText: /(New best|Best Learn run)/ })
    const finishedText =
      'Finished. Right notes: 8 of 8 (100%). Wrong keys: 0. Learn waits for you, so timing is not scored.'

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
    await expect(bestLine).toContainText('New best (right hand only)! 100% right, at 100% speed.')

    const shots = process.env['SCORE_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `score-${theme}.png`) })
    }

    // Leave, open the song again, and run to the end: the same score, now only the best line.
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
    await window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true }).click()
    await expect(window.locator('[data-frames] canvas')).toHaveCount(1)
    await expect(window.getByRole('button', { name: 'Hands: Right', exact: true })).toBeVisible()
    await playRunToEnd()
    await expect(finishedLine).toContainText(finishedText)
    await expect(bestLine).toContainText('Best Learn run, right hand only: 100% right, at 100% speed.')
    await expect(window.getByText('New best')).toHaveCount(0)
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
    const matchLine = window.getByRole('status').filter({ hasText: /Right \d+|Finished/ })
    const learnButton = window.getByRole('button', { name: 'Learn (wait for you)', exact: true })
    const readWait = async (): Promise<string | undefined> =>
      (await waitLine.count()) > 0 ? ((await waitLine.first().textContent()) ?? undefined) : undefined

    // With both hands, Learn goes through the left hand's opening. At the step where the right hand's F#5 comes in,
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
    await expect(waitLine).toHaveText('Waiting for you: F#5.', { timeout: 6_000 })
    expect(pitchesOf('Waiting for you: F#5.').length).toBeLessThan(bothCount)

    await window.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    if (shots) await window.screenshot({ path: path.join(shots, 'hands-dark.png') })

    // A left-hand key that is sounding now and not asked of Bar is not a wrong key.
    await pressKeys(app, [50])
    await window.waitForTimeout(500)
    await expect(matchLine).toHaveText(/Wrong keys 0$/)
    // The fake piano keeps keys held (a real one lets go): let go, so the next key starts from nothing held.
    await releaseKeys(app, [50])

    // A key that neither hand has is a wrong key.
    await pressKeys(app, [100])
    await expect(matchLine).toHaveText('Right 0 · Missed 0 · Wrong keys 1', { timeout: 3000 })
    await expect(waitLine).toHaveText('Waiting for you: F#5.')
    await releaseKeys(app, [100])

    // The right-hand key moves the song on to the next right-hand note (E5).
    await pressKeys(app, [78])
    await expect(matchLine).toHaveText('Right 1 · Missed 0 · Wrong keys 1', { timeout: 3000 })
    await expect(waitLine).toHaveText('Waiting for you: E5.', { timeout: 5000 })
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
      await window.waitForTimeout(250)
      await expect(matchLine).toHaveText(/Wrong keys 0$/)
      await expect(waitLine).toHaveText(text)
      await pressKeys(app, rightKeys)
      await expect.poll(async () => (await waitLine.count()) === 0 || (await waitLine.first().textContent()) !== text, { timeout: 10_000 }).toBe(true)
      // Let go of both keys once the stop has moved on, as a real piano would.
      await releaseKeys(app, [left!.pitch, ...rightKeys])
    }
    await expect(matchLine).toContainText('Finished. Right notes: 8 of 8 (100%).', { timeout: 20_000 })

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
    await expect(fromGroup.getByRole('status')).toHaveText('Bar 1')
    await expect(toGroup.getByRole('status')).toHaveText('Bar 8')
    const toPrevious = window.getByRole('button', { name: 'To bar: previous', exact: true })
    for (const label of ['Bar 7', 'Bar 6', 'Bar 5', 'Bar 4', 'Bar 3', 'Bar 2']) {
      await toPrevious.press('Enter')
      await expect(toGroup.getByRole('status')).toHaveText(label)
    }
    await expect(fromGroup.getByRole('status')).toHaveText('Bar 1')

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
    const learnButton = window.getByRole('button', { name: 'Learn (wait for you)', exact: true })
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
    // the song waits at D3 again, and no Finished line is shown.
    expect(steps).toHaveLength(16)
    expect(steps[0]).toBe('Waiting for you: D3.')
    await expect(window.getByRole('status').filter({ hasText: /^Round 2 · / })).toBeVisible({ timeout: 10_000 })
    await expect(waitLine).toHaveText('Waiting for you: D3.', { timeout: 10_000 })
    await expect(window.getByText(/Finished/)).toHaveCount(0)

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
    await expect.poll(async () => (await readWait()) ?? '', { timeout: 10_000 }).not.toBe('Waiting for you: D3.')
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

// Fingers: bar 1 of the sample is left-hand notes only, and its first note is D3 (pitch 50), so the first row is "Left hand D3, note 1".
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
    const firstName = 'Left hand D3, note 1, finger'
    const first = window.getByRole('combobox', { name: firstName, exact: true })
    await expect(first).toBeVisible()
    const initial = await first.inputValue()
    expect(['1', '2', '3', '4', '5']).toContain(initial)
    // The hint says what the numbers mean, and a click on it keeps the panel open.
    await expect(window.getByText('Finger numbers: 1 thumb, 2 index, 3 middle, 4 ring, 5 little. Changes follow on the keys.')).toBeVisible()
    await window.getByText('Finger numbers: 1 thumb').click()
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
    await window.getByRole('button', { name: 'Learn (wait for you)', exact: true }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Waiting for you: D3.' })).toBeVisible({ timeout: 10_000 })
    const litKey = window.locator('[data-note="50"]')
    await expect(litKey).toHaveAttribute('data-state', 'left')
    const letter = ((await litKey.textContent()) ?? '').trim()
    expect(letter).toMatch(/^L[1-5]$/)
    // The falling-note label is drawn on a canvas, so read the finger from the Fingers panel for that note.
    await window.getByRole('button', { name: 'Fingers', exact: true }).click()
    const panelFinger = window.getByRole('combobox', { name: 'Left hand D3, note 1, finger', exact: true })
    await expect(panelFinger).toHaveValue(letter.slice(1))
    await window.keyboard.press('Escape')
    await expect(panelFinger).toHaveCount(0)

    const shots = process.env['ZONES_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `zones-${theme}.png`) })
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
    await window.getByRole('button', { name: 'Play along (song silent)' }).click()

    // It never says "Playing with sound." (the sound is off), and nothing is reported after Watch.
    await expect(window.getByRole('status').filter({ hasText: 'Playing with sound.' })).toHaveCount(0)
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
    await window.getByRole('button', { name: 'Play along (song silent)' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Sound is off. Press Open Sound to turn it on.' })).toHaveCount(0)
    await expect(window.getByRole('link', { name: 'Open Sound' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('the Delay test opens from Sound, says there is no piano, and saves a report', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await window.getByRole('link', { name: 'Sound' }).click()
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

    await window.getByRole('link', { name: 'Back to Sound' }).click()
    await expect(window.getByRole('heading', { name: 'Sound', level: 1 })).toBeVisible()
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
      await window.getByRole('link', { name: 'Sound' }).click()
      await expect(window.getByRole('heading', { name: 'Sound', level: 1 })).toBeVisible()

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
      await window.getByRole('link', { name: 'Sound' }).click()
      await expect(window.getByLabel('Buffer', { exact: true })).toHaveValue('256')
    } finally {
      await second.close()
    }
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

// A small two-track MIDI file for the import test. The title comes from the track name.
function writeMidiFixture(dir: string): string {
  const midi = new Midi()
  const track = midi.addTrack()
  track.name = 'E2E Tune'
  for (let i = 0; i < 4; i++) {
    track.addNote({ midi: 60 + i * 2, time: i, duration: 0.9 })
  }
  const file = path.join(dir, 'e2e-tune.mid')
  fs.writeFileSync(file, Buffer.from(midi.toArray()))
  return file
}

test('Import file adds a MIDI song to the library, and it opens on Play', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const midiFile = writeMidiFixture(fixtures)
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_IMPORT: midiFile })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await window.getByRole('button', { name: 'Import file' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Added “E2E Tune”.' })).toBeVisible({
      timeout: 20_000
    })

    // The sample is always first, and the new song is in the list with a Play link.
    const row = window.getByRole('listitem').filter({ hasText: 'E2E Tune' })
    await expect(row).toBeVisible()
    await expect(window.getByRole('link', { name: 'Play E2E Tune', exact: true })).toBeVisible()
    await expect(window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true })).toBeVisible()
    await expect(window.getByRole('listitem').first()).toContainText('Canon in D (opening)')
    await expect(window.getByRole('listitem').first()).toContainText('Sample')

    // Screenshots of the library with the sample and one imported song, in both themes.
    const shots = process.env['LIBRARY_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `library-${theme}.png`) })
    }

    await row.getByRole('link', { name: 'Play E2E Tune', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'E2E Tune', level: 1 })).toBeVisible()
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

test('a file that cannot be imported says why in the library', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = path.join(fixtures, 'score.pdf')
  fs.writeFileSync(pdf, '%PDF-1.4 not a song')
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_IMPORT: pdf })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await window.getByRole('button', { name: 'Import file' }).click()
    await expect(
      window.getByRole('status').filter({ hasText: 'This kind of file cannot be imported yet.' })
    ).toBeVisible({ timeout: 20_000 })
    await expect(window.getByRole('listitem')).toHaveCount(1)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// Writes a song file straight into the songs folder of a profile, as an import would. Each song is the
// sample with its own id, title, source and level (a family is songs with one groupId).
const SAMPLE_SONG = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'src', 'shared', 'song', 'samples', 'canon-opening.json'), 'utf8')
) as Record<string, unknown>
function seedSong(userData: string, overrides: Record<string, unknown>): void {
  const songs = path.join(userData, 'songs')
  fs.mkdirSync(songs, { recursive: true })
  const song = { ...SAMPLE_SONG, ...overrides }
  fs.writeFileSync(path.join(songs, `${String(song['id'])}.json`), JSON.stringify(song))
}

test('a family of versions is one row with a button per level, opens a level, and removes as one', async () => {
  test.setTimeout(60_000)
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-library-'))
  const FULL = '7a1e0c2d-3b4f-4a5b-8c6d-9e0f1a2b3c40'
  const BASS = '7a1e0c2d-3b4f-4a5b-8c6d-9e0f1a2b3c41'
  const MELODY = '7a1e0c2d-3b4f-4a5b-8c6d-9e0f1a2b3c42'
  const SCANNED = '7a1e0c2d-3b4f-4a5b-8c6d-9e0f1a2b3c43'
  const IMPORTED = '7a1e0c2d-3b4f-4a5b-8c6d-9e0f1a2b3c44'
  try {
    // The family is imported from a MIDI file. The full version is the sample's notes (72 of them).
    const MIDI = { kind: 'midi', fileName: 'cradle.mid' }
    seedSong(userData, { id: FULL, title: 'Cradle Song', composer: 'Anna Lee', level: 'full', groupId: FULL, source: MIDI })
    seedSong(userData, { id: BASS, title: 'Cradle Song', level: 'melody-bass', groupId: FULL, source: MIDI })
    seedSong(userData, { id: MELODY, title: 'Cradle Song', level: 'melody', groupId: FULL, source: MIDI })
    seedSong(userData, {
      id: SCANNED,
      title: 'Scanned Page',
      source: { kind: 'sheet', fileName: 'page.pdf' },
      groupId: SCANNED
    })
    seedSong(userData, {
      id: IMPORTED,
      title: 'Imported Tune',
      source: { kind: 'midi', fileName: 'tune.mid' },
      groupId: IMPORTED
    })

    const app = await launch(userData)
    try {
      const window = await app.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await window.setViewportSize({ width: 1280, height: 800 })

      // The sample and three rows: the family is one row, not three.
      await expect(window.getByRole('listitem')).toHaveCount(4)
      const family = window.getByRole('listitem').filter({ hasText: 'Cradle Song' })
      await expect(family).toHaveCount(1)
      await expect(family).toContainText('Anna Lee')
      await expect(family).toContainText('Imported')
      await expect(family).toContainText('72 notes')
      const versions = window.getByRole('group', { name: 'Versions of Cradle Song' })
      await expect(versions.getByRole('link')).toHaveText(['Melody', 'Melody and bass', 'Full'])
      await expect(window.getByRole('listitem').filter({ hasText: 'Scanned Page' })).toContainText('Scanned')
      await expect(window.getByRole('listitem').filter({ hasText: 'Imported Tune' })).toContainText('Imported')

      // Screenshots of the library with the sample, a scanned song, an imported song and a family of three.
      const shots = process.env['LIBRARY_SHOTS']
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        if (shots) await window.screenshot({ path: path.join(shots, `library-families-${theme}.png`) })
      }

      // Melody opens that song on Play.
      await window.getByRole('link', { name: 'Play Cradle Song, Melody', exact: true }).click()
      await expect.poll(() => window.evaluate(() => location.hash)).toBe(`#/play/${MELODY}`)
      await expect(window.getByRole('heading', { name: 'Cradle Song', level: 1 })).toBeVisible()
      await window.getByRole('link', { name: 'Back to your songs' }).click()
      await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()

      // Remove the family: one confirmation that says so, then the whole family is gone.
      await window.getByRole('button', { name: 'Remove Cradle Song' }).click()
      await expect(window.getByText('Remove this song and its simpler versions?')).toBeVisible()
      await window.getByRole('button', { name: 'Yes, remove Cradle Song' }).click()
      await expect(window.getByRole('status').filter({ hasText: 'Removed “Cradle Song”.' })).toBeVisible()
      await expect(window.getByRole('listitem').filter({ hasText: 'Cradle Song' })).toHaveCount(0)
      await expect(window.getByRole('listitem').filter({ hasText: 'Scanned Page' })).toBeVisible()
      await expect(window.getByRole('listitem')).toHaveCount(3)
      expect(fs.readdirSync(path.join(userData, 'songs')).sort()).toEqual(
        [`${IMPORTED}.json`, `${SCANNED}.json`].sort()
      )
    } finally {
      await app.close()
    }
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

test('unfinished scans are listed, carried on, kept or removed, and a saved song takes its scan away', async () => {
  test.setTimeout(60_000)
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-unfinished-'))
  const PAGES_ONLY = '8b2f1d3e-4c5a-4b6c-9d7e-0f1a2b3c4d51'
  const READ_ONE = '8b2f1d3e-4c5a-4b6c-9d7e-0f1a2b3c4d52'
  const EMPTY = '8b2f1d3e-4c5a-4b6c-9d7e-0f1a2b3c4d53'
  try {
    // Two scans with pages (one has been read), and one folder with nothing in it, which is not listed.
    const scans = path.join(userData, 'scans')
    for (const id of [PAGES_ONLY, READ_ONE, EMPTY]) fs.mkdirSync(path.join(scans, id), { recursive: true })
    fs.writeFileSync(path.join(scans, PAGES_ONLY, 'page-001.png'), TINY_PNG)
    fs.writeFileSync(path.join(scans, READ_ONE, 'page-001.png'), TINY_PNG)
    fs.writeFileSync(path.join(scans, READ_ONE, 'page-002.png'), TINY_PNG)
    fs.writeFileSync(path.join(scans, READ_ONE, 'lines.json'), JSON.stringify({ pages: [[{ x: 0, y: 0, width: 1, height: 1 }]] }))
    fs.writeFileSync(path.join(scans, READ_ONE, 'scan-result.json'), '{}')
    seedSong(userData, { id: '8b2f1d3e-4c5a-4b6c-9d7e-0f1a2b3c4d60', title: 'Cradle Song', groupId: '8b2f1d3e-4c5a-4b6c-9d7e-0f1a2b3c4d60' })

    const app = await launch(userData)
    try {
      const window = await app.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await window.setViewportSize({ width: 1280, height: 800 })

      const section = window.getByRole('region', { name: 'Unfinished scans' })
      await expect(section).toBeVisible()
      const items = section.getByRole('listitem')
      await expect(items).toHaveCount(2)
      await expect(items.filter({ hasText: '2 pages' })).toContainText('Next: check the notes')
      await expect(items.filter({ hasText: '1 page' }).filter({ hasNotText: '2 pages' })).toContainText('Next: find the lines')
      await expect(items.first()).toContainText('Scan from')
      // The name carries the time, and the "Carry on" link is an outline link whose name says the pages and the step.
      await expect(items.first()).toContainText(/Scan from \d+ \w+ \d{4}, \d\d:\d\d/)
      const carryOn = items.first().getByRole('link', { name: /^Carry on with .*, \d+ pages?, Next: / })
      await expect(carryOn).toHaveClass(/button-secondary/)

      const shots = process.env['LIBRARY_SHOTS']
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        if (shots) await window.screenshot({ path: path.join(shots, `library-unfinished-${theme}.png`) })
      }
      for (const control of await section.getByRole('button').all()) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
      for (const control of await section.getByRole('link').all()) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }

      // Carry on opens the screen of the step the scan reached. The scan that was read goes to Read the music.
      const readItem = items.filter({ hasText: 'Next: check the notes' })
      await readItem.getByRole('link', { name: /^Carry on with / }).click()
      await expect.poll(() => window.evaluate(() => location.hash)).toBe(`#/scan/${READ_ONE}/read`)
      await expect(window.getByRole('heading', { name: 'Read the music', level: 1 })).toBeVisible()
      await window.evaluate(() => {
        location.hash = '#/'
      })
      await expect(section).toBeVisible()

      // Keep leaves the scan on disk.
      const pagesItem = items.filter({ hasText: 'Next: find the lines' })
      await pagesItem.getByRole('button', { name: /^Remove scan / }).click()
      await expect(window.getByText('Remove this scan? Its pages and everything read from it are deleted.')).toBeVisible()
      await pagesItem.getByRole('button', { name: /^Keep scan / }).click()
      await expect(items).toHaveCount(2)
      expect(fs.existsSync(path.join(scans, PAGES_ONLY))).toBe(true)

      // Yes deletes the folder.
      await pagesItem.getByRole('button', { name: /^Remove scan / }).click()
      await pagesItem.getByRole('button', { name: /^Yes, remove scan / }).click()
      await expect(items).toHaveCount(1)
      await expect(window.getByRole('status').filter({ hasText: 'Removed “Scan from' })).toBeVisible()
      await expect.poll(() => fs.existsSync(path.join(scans, PAGES_ONLY))).toBe(false)
      expect(fs.existsSync(path.join(scans, READ_ONE))).toBe(true)

      // Removing the last one takes the section away.
      await items.first().getByRole('button', { name: /^Remove scan / }).click()
      await items.first().getByRole('button', { name: /^Yes, remove scan / }).click()
      await expect(section).toHaveCount(0)
      await expect.poll(() => fs.existsSync(path.join(scans, READ_ONE))).toBe(false)
    } finally {
      await app.close()
    }
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

test('a song that is not in the library says so on Play, with a way back', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate(() => {
      location.hash = '#/play/6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
    })
    await expect(window.getByText('This song could not be found.')).toBeVisible()
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

// A title of about 150 characters, for the smallest-window test.
const LONG_TITLE =
  'A very long song title that goes on and on to see that the heading is cut to one line with an ellipsis and the falling notes keep their room on a small window'

test('at the smallest window the falling notes area is at least 240 px tall', async () => {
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
    await window.waitForTimeout(500)
    // The long title is cut to 1 line, the full title is in the title attribute, the back link stays on one line.
    const heading = window.getByRole('heading', { level: 1 })
    await expect(heading).toHaveAttribute('title', LONG_TITLE)
    const lines = await heading.evaluate((el) => {
      const lh = parseFloat(getComputedStyle(el).lineHeight)
      return Math.round(el.getBoundingClientRect().height / lh)
    })
    expect(lines).toBeLessThanOrEqual(1)
    const back = await window.getByRole('link', { name: 'Back to your songs' }).boundingBox()
    expect(back!.height).toBeLessThan(56)
    const area = (): Promise<number> =>
      window.locator('[data-frames]').evaluate((el) => el.getBoundingClientRect().height)
    const idle = await area()
    expect(idle).toBeGreaterThanOrEqual(240)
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
    await expect(window.getByText('Listen: hear the song. Play along: you play with the song, silent. Learn: waits for each key.')).toBeVisible()
    console.log(`falling area with long title: idle ${idle}`)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// A PDF built by hand with one empty page per size, for the scan tests.
function writePdfFixture(dir: string, name: string, sizes: Array<[number, number]>): string {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>']
  objects.push(`<< /Type /Pages /Kids [${sizes.map((_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${sizes.length} >>`)
  for (const [w, h] of sizes) objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] >>`)
  let text = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(text.length)
    text += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) text += `${String(offset).padStart(10, '0')} 00000 n \n`
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  const file = path.join(dir, name)
  fs.writeFileSync(file, text)
  return file
}

// A 1x1 PNG, used as a photo.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64'
)

test('the Scan screen opens from the library and goes back', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await expect(window.getByRole('heading', { name: 'Scan sheet music', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Scan sheet music · PianoLearner')
    await expect(window.getByRole('button', { name: 'Choose a file' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Remove page' })).toHaveCount(0)

    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('a PDF and a photo become pages in order, and Remove page takes one away', async () => {
  test.setTimeout(60_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = writePdfFixture(fixtures, 'score.pdf', [
    [300, 400],
    [300, 400]
  ])
  const photo = path.join(fixtures, 'photo.png')
  fs.writeFileSync(photo, TINY_PNG)
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: [pdf, photo].join(path.delimiter)
  })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()

    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 3', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(window.getByRole('button', { name: 'Remove page', exact: false })).toHaveCount(3)
    await expect(window.getByRole('button', { name: 'Choose another file' })).toBeVisible()
    // The pictures really loaded (the page picture and its blob address passed the CSP).
    const loaded = await window.locator('img').evaluateAll((imgs) =>
      imgs.map((img) => (img as HTMLImageElement).naturalWidth)
    )
    expect(loaded).toEqual([1800, 1800, 1])

    // The pages are files in the user data folder, in order: the PDF drawn as png, then the photo.
    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    expect(fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['page-001.png', 'page-002.png', 'page-003.png'])

    // Light and dark screenshots with pages shown.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `scan-${theme}.png`) })
    }

    // Every button is at least 44 px tall.
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    await window.getByRole('button', { name: 'Remove page 2' }).click()
    await expect(window.getByText('Page 3', { exact: true })).toHaveCount(0)
    await expect(window.getByText('Page 2', { exact: true })).toBeVisible()
    await expect(window.getByRole('status').filter({ hasText: 'Removed page 2.' })).toBeVisible()
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['page-001.png', 'page-002.png'])
    // The photo moved up to page 2.
    expect(fs.readFileSync(path.join(scans, scanId, 'page-002.png')).equals(TINY_PNG)).toBe(true)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

test('a PDF that cannot be opened says so and adds no pages', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = path.join(fixtures, 'broken.pdf')
  fs.writeFileSync(pdf, '%PDF-1.4 this is not really a pdf')
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: pdf })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'This PDF could not be opened.' })).toBeVisible({
      timeout: 20_000
    })
    await expect(window.getByRole('button', { name: 'Choose a file' })).toBeVisible()
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

test('the pdf.js decoders, fonts and character maps are shipped with the app and load from it', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    const sizes = await window.evaluate(async () => {
      const sizeOf = async (file: string): Promise<number> => {
        const response = await fetch(new URL(`./pdfjs/${file}`, document.baseURI).href)
        return response.ok ? (await response.arrayBuffer()).byteLength : -1
      }
      return [await sizeOf('wasm/jbig2.wasm'), await sizeOf('wasm/openjpeg.wasm'), await sizeOf('standard_fonts/FoxitSerif.pfb'), await sizeOf('cmaps/H.bcmap')]
    })
    for (const size of sizes) expect(size).toBeGreaterThan(0)
  } finally {
    await app.close()
  }
})

test('a broken PDF chosen with a photo keeps the photo and says why the PDF was left out', async () => {
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = path.join(fixtures, 'broken.pdf')
  fs.writeFileSync(pdf, '%PDF-1.4 this is not really a pdf')
  const photo = path.join(fixtures, 'photo.png')
  fs.writeFileSync(photo, TINY_PNG)
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: [pdf, photo].join(path.delimiter)
  })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(window.getByRole('status').filter({ hasText: 'This PDF could not be opened.' })).toBeVisible()
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// A one-page PDF whose only content is a 16x16 mid-grey JPEG 2000 picture (a scanned-score kind of picture).
const JPX_PDF_BASE64 =
  'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAxMDAgMTAwXSAvUmVzb3VyY2VzIDw8IC9YT2JqZWN0IDw8IC9JbTEgNSAwIFIgPj4gPj4gL0NvbnRlbnRzIDQgMCBSID4+CmVuZG9iago0IDAgb2JqCjw8IC9MZW5ndGggMzAgPj4Kc3RyZWFtCnEgMTAwIDAgMCAxMDAgMCAwIGNtIC9JbTEgRG8gUQplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL1hPYmplY3QgL1N1YnR5cGUgL0ltYWdlIC9XaWR0aCAxNiAvSGVpZ2h0IDE2IC9Db2xvclNwYWNlIC9EZXZpY2VHcmF5IC9CaXRzUGVyQ29tcG9uZW50IDggL0ZpbHRlciAvSlBYRGVjb2RlIC9MZW5ndGggMTM3ID4+CnN0cmVhbQr/T/9RACkAAAAAABAAAAAQAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAAEHAQH/UgAMAAAAAQAEBAQAAf9cABBAQEhIUEhIUEhIUEhIUP9kACUAAUNyZWF0ZWQgYnkgT3BlbkpQRUcgdmVyc2lvbiAyLjUuNP+QAAoAAAAAABMAAf+TgICAgID/2QplbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMTUgMDAwMDAgbiAKMDAwMDAwMDI0NSAwMDAwMCBuIAowMDAwMDAwMzI1IDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgNiAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYKNjI4CiUlRU9GCg=='

test('a PDF page holding a JPEG 2000 picture is drawn with the picture, not blank', async () => {
  test.setTimeout(60_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const pdf = path.join(fixtures, 'jpx.pdf')
  fs.writeFileSync(pdf, Buffer.from(JPX_PDF_BASE64, 'base64'))
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: pdf })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    // The middle of the page is the grey of the picture (128), not the white of a blank page.
    const centre = await window.locator('img').evaluate((img) => {
      const canvas = document.createElement('canvas')
      canvas.width = 20
      canvas.height = 20
      const context = canvas.getContext('2d')!
      context.drawImage(img as HTMLImageElement, 0, 0, 20, 20)
      return Array.from(context.getImageData(10, 10, 1, 1).data)
    })
    expect(centre).toEqual([128, 128, 128, 255])
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Clean up pages ----

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  let crc = 0xffffffff
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4)
  return out
}

// A grey PNG of a white page with groups of five ruled staff lines, turned clockwise by `tiltDegrees`.
function writeTiltedStaffPng(file: string, tiltDegrees: number): void {
  const width = 1000
  const height = 1300
  const rad = (tiltDegrees * Math.PI) / 180
  const sin = Math.sin(rad)
  const cos = Math.cos(rad)
  const raw = Buffer.alloc((width + 1) * height, 255)
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0
    for (let x = 0; x < width; x++) {
      // Where this pixel is on the flat page (the turn undone).
      const dx = x - width / 2
      const dy = y - height / 2
      const u = dx * cos + dy * sin
      const v = -dx * sin + dy * cos
      if (Math.abs(u) > 400) continue
      const along = v + 520
      if (along < 0 || along >= 1040) continue
      const inGroup = along % 260
      if (inGroup < 80 && inGroup % 20 < 3) raw[y * (width + 1) + 1 + x] = 40
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 0 // grey
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', header),
      pngChunk('IDAT', zlib.deflateSync(raw)),
      pngChunk('IEND', Buffer.alloc(0))
    ])
  )
}

test('Clean up pages straightens a tilted photo, and Use original and the tilt buttons work', async () => {
  test.setTimeout(120_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const photo = path.join(fixtures, 'tilted.png')
  writeTiltedStaffPng(photo, 3)
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: photo })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    // No page yet: no clean-up button.
    await expect(window.getByRole('link', { name: 'Clean up pages' })).toHaveCount(0)
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()

    await expect(window.getByRole('heading', { name: 'Clean up pages', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Clean up pages · PianoLearner')
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    expect(fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
    expect(window.url()).toContain(`#/scan/${scanId}/clean`)

    // How level the ruled lines are: the share of the lines' width that one picture row covers (about 1 when
    // flat, a few percent when tilted 3 degrees).
    const levelOf = (alt: string): Promise<number> =>
      window.getByAltText(alt).evaluate((node) => {
        const img = node as HTMLImageElement
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const context = canvas.getContext('2d')!
        context.drawImage(img, 0, 0)
        const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
        let first = width
        let last = 0
        const rows: number[] = new Array(height).fill(0)
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4] < 128) {
              rows[y]++
              first = Math.min(first, x)
              last = Math.max(last, x)
            }
          }
        }
        return Math.max(...rows) / Math.max(1, last - first + 1)
      })
    const original = await levelOf('Original of page 1')
    const cleaned = await levelOf('Cleaned page 1')
    expect(original).toBeLessThan(0.25)
    expect(cleaned).toBeGreaterThan(0.6)

    // The choice is said in words.
    await expect(window.getByText('Using: the cleaned page')).toBeVisible()

    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `clean-${theme}.png`) })
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // The tilt buttons change the cleaned picture (and save it again).
    const srcBefore = await window.getByAltText('Cleaned page 1').getAttribute('src')
    const bytesBefore = fs.readFileSync(path.join(scans, scanId, 'clean-001.png'))
    await window.getByRole('button', { name: 'Tilt right, page 1' }).click()
    await expect(window.getByText('Tilt: 0.5° to the right', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(window.getByRole('status').filter({ hasText: 'Page 1: Tilt: 0.5° to the right.' })).toBeVisible()
    expect(await window.getByAltText('Cleaned page 1').getAttribute('src')).not.toBe(srcBefore)
    expect(await levelOf('Cleaned page 1')).toBeLessThan(cleaned)
    expect(fs.readFileSync(path.join(scans, scanId, 'clean-001.png')).equals(bytesBefore)).toBe(false)
    await window.getByRole('button', { name: 'Tilt left, page 1' }).click()
    await expect(window.getByText('Tilt: automatic', { exact: true })).toBeVisible({ timeout: 60_000 })
    await window.getByRole('button', { name: 'Tilt left, page 1' }).click()
    await expect(window.getByText('Tilt: 0.5° to the left', { exact: true })).toBeVisible({ timeout: 60_000 })

    // Use original takes the cleaned file away; Use cleaned puts it back.
    await window.getByRole('button', { name: 'Use original, page 1' }).click()
    await expect(window.getByText('Using: the original photo')).toBeVisible()
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['original-001', 'page-001.png'])
    await window.getByRole('button', { name: 'Use cleaned, page 1' }).click()
    await expect(window.getByText('Using: the cleaned page')).toBeVisible()
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
    await window.getByRole('button', { name: 'Use original, page 1' }).click()
    await expect(window.getByText('Using: the original photo')).toBeVisible()

    // Done goes back to the Scan screen of the same scan, with its page.
    await window.getByRole('link', { name: 'Back to pages' }).click()
    await expect(window.getByRole('heading', { name: 'Scan sheet music', level: 1 })).toBeVisible()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible()
    await expect(window.getByRole('link', { name: 'Clean up pages' })).toBeVisible()
    // Bar chose the original: coming back does not clean the page again, and the choice is still shown.
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await expect(window.getByText('Using: the original photo')).toBeVisible()
    expect(fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['original-001', 'page-001.png'])
    // Use cleaned cleans it again and saves it.
    await window.getByRole('button', { name: 'Use cleaned, page 1' }).click()
    await expect(window.getByText('Using: the cleaned page')).toBeVisible({ timeout: 60_000 })
    await expect.poll(() => fs.readdirSync(path.join(scans, scanId)).sort()).toEqual(['clean-001.png', 'page-001.png'])
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Split into lines ----

// A grey PNG of a white page with two systems: each is five ruled lines with a bar line at the left and a few
// noteheads, so the app finds two lines of music.
function writeTwoSystemsPng(file: string): void {
  const width = 1000
  const height = 1300
  const raw = Buffer.alloc((width + 1) * height, 255)
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0 // each row starts with the "no filter" byte
  const dark = (x: number, y: number): void => {
    raw[y * (width + 1) + 1 + x] = 40
  }
  for (const top of [300, 800]) {
    for (let line = 0; line < 5; line++) {
      for (let x = 100; x < 900; x++) {
        dark(x, top + line * 16)
        dark(x, top + line * 16 + 1)
      }
    }
    for (let y = top; y <= top + 64; y++) {
      dark(100, y)
      dark(101, y)
      dark(899, y)
    }
    for (const x of [250, 400, 550, 700]) {
      for (let dy = -6; dy <= 6; dy++) for (let dx = -8; dx <= 8; dx++) dark(x + dx, top + 24 + dy)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 0
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', header),
      pngChunk('IDAT', zlib.deflateSync(raw)),
      pngChunk('IEND', Buffer.alloc(0))
    ])
  )
}

const pngHeight = (file: string): number => fs.readFileSync(file).readUInt32BE(20)

test('Split into lines finds the lines, lets Bar fix them, and keeps them', async () => {
  test.setTimeout(180_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const page = path.join(fixtures, 'two-systems.png')
  writeTwoSystemsPng(page)
  const app = await launch(undefined, { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_SCAN_FILES: page })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('link', { name: 'Find the lines' }).click()

    await expect(window.getByRole('heading', { name: 'Find the lines', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Find the lines · PianoLearner')
    const status = window.getByRole('status')
    await expect(status.filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({ timeout: 60_000 })
    const boxes = window.getByTestId('line-box')
    await expect(boxes).toHaveCount(2)
    await expect(window.getByRole('img', { name: 'Line 2 of page 1' })).toBeVisible()

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    const dir = path.join(scans, scanId)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).sort()).toEqual([
      'line-001-01.png',
      'line-001-02.png'
    ])
    expect(fs.existsSync(path.join(dir, 'lines.json'))).toBe(true)

    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `lines-${theme}.png`), fullPage: true })
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // The two boxes touch, so the edge between them is shared: line 1 grows by 8 px and line 2 shrinks by 8 px.
    const first = path.join(dir, 'line-001-01.png')
    const second = path.join(dir, 'line-001-02.png')
    const before = pngHeight(first)
    const beforeSecond = pngHeight(second)
    await window.getByRole('button', { name: 'Move bottom edge down, line 1, page 1' }).click()
    await expect(status.filter({ hasText: 'Moved the edge between line 1 and line 2 down.' })).toBeVisible()
    await expect.poll(() => pngHeight(first)).toBe(before + 8)
    expect(pngHeight(second)).toBe(beforeSecond - 8)

    // Remove line takes line 2 away, and its picture file.
    await window.getByRole('button', { name: 'Remove line, line 2, page 1' }).click()
    await expect(boxes).toHaveCount(1)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).sort()).toEqual(['line-001-01.png'])

    // Add a line puts a box in the biggest empty stretch.
    await window.getByRole('button', { name: 'Add a line' }).click()
    await expect(boxes).toHaveCount(2)
    await window.getByRole('button', { name: 'Add a line' }).click()
    await expect(boxes).toHaveCount(3)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).length).toBe(3)

    // Find the lines again brings back the two found lines.
    await window.getByRole('button', { name: 'Find the lines again' }).click()
    await expect(status.filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({ timeout: 60_000 })
    await expect(boxes).toHaveCount(2)
    await expect.poll(() => fs.readdirSync(dir).filter((n) => n.startsWith('line-')).length).toBe(2)
    expect(pngHeight(first)).toBe(before)

    // Leaving and coming back shows the saved lines without finding them again.
    const saved = fs.readFileSync(first)
    await window.getByRole('link', { name: 'Back to pages' }).click()
    await expect(window.getByRole('heading', { name: 'Scan sheet music', level: 1 })).toBeVisible()
    await window.evaluate((id) => {
      document.location.hash = `#/scan/${id}/lines`
    }, scanId)
    await expect(status.filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({ timeout: 60_000 })
    await expect(status.filter({ hasText: 'The page changed' })).toHaveCount(0)
    await expect(boxes).toHaveCount(2)
    expect(fs.readFileSync(first).equals(saved)).toBe(true)

    // Choosing the original page on the clean-up screen changes the picture, so the lines are found again.
    await window.evaluate((id) => {
      document.location.hash = `#/scan/${id}/clean`
    }, scanId)
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('button', { name: 'Use original, page 1' }).click()
    await expect(window.getByText('Using: the original photo')).toBeVisible()
    await window.getByRole('link', { name: 'Find the lines' }).click()
    await expect(
      window.getByRole('status').filter({ hasText: 'The page changed, so the lines were found again.' })
    ).toBeVisible({ timeout: 60_000 })
    await expect(boxes).toHaveCount(2)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Read the music ----

// The private folders the scanner makes for each call to Claude (they must never be left behind).
const privateFolders = (): string[] => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('pianolearner-line-'))

test('Read the music reads each line with the fake Claude, can stop, retry, and keeps the result', async () => {
  test.setTimeout(240_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const page = path.join(fixtures, 'two-systems.png')
  writeTwoSystemsPng(page)
  // The fake claude program does what this file says, read again at every call.
  const control = path.join(fixtures, 'control.json')
  const setControl = (value: Record<string, unknown>): void => fs.writeFileSync(control, JSON.stringify(value))
  setControl({})
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: page,
    PIANO_LEARNER_E2E_CLAUDE: path.join(process.cwd(), 'src', 'main', 'claude', 'fakeClaude.mjs'),
    FAKE_CLAUDE_CONTROL: control
  })
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('link', { name: 'Find the lines' }).click()
    const lineStatus = window.getByRole('status').filter({ hasText: 'Page 1 has 2 lines.' })
    await expect(lineStatus).toBeVisible({ timeout: 60_000 })

    // The lines screen links to the reading screen.
    await window.getByRole('link', { name: 'Next: read the music' }).click()
    await expect(window.getByRole('heading', { name: 'Read the music', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Read the music · PianoLearner')
    const status = window.getByRole('status')
    await expect(status.filter({ hasText: 'Claude Code is ready.' })).toBeVisible({ timeout: 60_000 })
    await expect(window.getByText('Reading uses your Claude plan. Each line takes about a minute. A 6-page song takes about 20 minutes. You can leave this screen open.')).toBeVisible()
    await expect(window.getByText('This scan has 2 lines.')).toBeVisible()
    const row = (n: number) => window.getByRole('listitem').filter({ hasText: `Page 1, line ${n}` })
    await expect(row(1)).toContainText('Waiting')
    await expect(row(2)).toContainText('Waiting')
    expect(await window.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('2')

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    const resultFile = path.join(scans, scanId, 'scan-result.json')
    const saved = (): { lines: Array<{ line: number; status: string }> } => JSON.parse(fs.readFileSync(resultFile, 'utf8'))

    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `read-${theme}.png`), fullPage: true })
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // Stop: the call that is going is killed, nothing is saved for that line, no private folder stays.
    // (Folders an earlier crashed run left are not counted: only the ones this run makes.)
    const before = new Set(privateFolders())
    const mine = (): string[] => privateFolders().filter((n) => !before.has(n))
    setControl({ delayMs: 60_000 })
    await window.getByRole('button', { name: 'Start reading' }).click()
    await expect(window.getByText('Reading line 1 of 2')).toBeVisible({ timeout: 30_000 })
    await expect(row(1)).toContainText('Reading')
    await expect(window.getByRole('button', { name: 'Start reading' })).toHaveAttribute('aria-disabled', 'true')
    await expect.poll(() => mine().length, { timeout: 30_000 }).toBe(1)
    await window.getByRole('button', { name: 'Stop' }).click()
    await expect(status.filter({ hasText: 'Reading was stopped. What was read is saved.' })).toBeVisible({
      timeout: 30_000
    })
    await expect(row(1)).toContainText('Waiting')
    expect(fs.existsSync(resultFile)).toBe(false)
    await expect.poll(() => mine()).toEqual([])

    // Line 2 fails (the fake fails the line that starts on measure 3): line 1 is Done, line 2 Failed with the reason.
    // Line 1 first comes back with a short bar; the second look is right, so no problem is shown for it.
    const callLog = path.join(fixtures, 'calls.log')
    setControl({ failMeasure: 3, shortBarFirst: true, callLog })
    await window.getByRole('button', { name: 'Start reading' }).click()
    await expect(status.filter({ hasText: 'Finished. 1 line could not be read.' })).toBeVisible({ timeout: 60_000 })
    await expect(row(1)).toContainText('Done')
    await expect(row(1)).not.toContainText('add up')
    expect(fs.readFileSync(callLog, 'utf8').trim().split('\n')).toEqual(['short', 'good'])
    expect(JSON.parse(fs.readFileSync(resultFile, 'utf8')).lines[0].problems).toBeUndefined()
    await expect(row(2)).toContainText('Failed:')
    await expect(window.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
    await expect(window.getByText('1 of 2 lines read, 1 could not be read')).toBeVisible()
    await expect(window.getByRole('button', { name: 'Start reading' })).toHaveCount(0)
    expect(saved().lines.map((l) => [l.line, l.status])).toEqual([
      [1, 'ok'],
      [2, 'failed']
    ])
    expect(mine()).toEqual([])
    // Line 1 is read, so the way on to checking the notes is already there.
    await expect(window.getByRole('link', { name: 'Next: check the notes' })).toBeVisible()

    // Try failed lines again reads only line 2, and it has an unsure note.
    setControl({})
    await window.getByRole('button', { name: 'Try failed lines again' }).click()
    await expect(status.filter({ hasText: 'All the lines are read.' })).toBeVisible({ timeout: 60_000 })
    await expect(row(2)).toContainText('Done. Notes to check: 1')
    await expect(window.getByRole('button', { name: 'Try failed lines again' })).toHaveCount(0)
    // Every line is read, so there is nothing left to start.
    await expect(window.getByRole('button', { name: 'Start reading' })).toHaveCount(0)
    expect(saved().lines.map((l) => [l.line, l.status])).toEqual([
      [1, 'ok'],
      [2, 'ok']
    ])

    // Leaving and coming back shows what was read, without reading again.
    await window.getByRole('link', { name: 'Back to the lines' }).click()
    await expect(window.getByRole('heading', { name: 'Find the lines', level: 1 })).toBeVisible()
    await window.getByRole('link', { name: 'Next: read the music' }).click()
    await expect(row(1)).toContainText('Done')
    await expect(row(2)).toContainText('Done. Notes to check: 1')
    expect(mine()).toEqual([])
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Check the notes ----

test('Review: Bar finds an unsure note, changes its pitch, undoes it, and saves the song to the library', async () => {
  test.setTimeout(240_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const page = path.join(fixtures, 'two-systems.png')
  writeTwoSystemsPng(page)
  const control = path.join(fixtures, 'control.json')
  fs.writeFileSync(control, JSON.stringify({}))
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_SCAN_FILES: page,
    PIANO_LEARNER_E2E_CLAUDE: path.join(process.cwd(), 'src', 'main', 'claude', 'fakeClaude.mjs'),
    FAKE_CLAUDE_CONTROL: control
  })
  try {
    const window = await app.firstWindow()
    await window.setViewportSize({ width: 1280, height: 800 }).catch(() => undefined)
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('link', { name: 'Scan sheet music' }).click()
    await window.getByRole('button', { name: 'Choose a file' }).click()
    await expect(window.getByText('Page 1', { exact: true })).toBeVisible({ timeout: 30_000 })
    await window.getByRole('link', { name: 'Clean up pages' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Your pages are ready.' })).toBeVisible({
      timeout: 90_000
    })
    await window.getByRole('link', { name: 'Find the lines' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Page 1 has 2 lines.' })).toBeVisible({
      timeout: 60_000
    })
    await window.getByRole('link', { name: 'Next: read the music' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'Claude Code is ready.' })).toBeVisible({ timeout: 60_000 })
    await expect(window.getByRole('link', { name: 'Next: check the notes' })).toHaveCount(0)
    await window.getByRole('button', { name: 'Start reading' }).click()
    await expect(window.getByRole('status').filter({ hasText: 'All the lines are read.' })).toBeVisible({
      timeout: 60_000
    })

    await window.getByRole('link', { name: 'Next: check the notes' }).click()
    await expect(window.getByRole('heading', { name: 'Check the notes', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Check the notes · PianoLearner')
    // Line 1 is shown with its picture; the fake read one unsure note, in line 2.
    await expect(window.getByRole('img', { name: 'Line 1 of page 1' })).toBeVisible()
    await expect(window.getByText('Notes to check: 1')).toBeVisible()
    await expect(window.getByRole('button', { name: 'Line 2 · 1 to check' })).toBeVisible()
    // The notes Claude Code read are drawn as a small staff under the picture, and every bar can be listened to.
    await expect(window.locator('[data-line-staff="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
    await expect(window.getByRole('button', { name: 'Listen to this bar, bar 1' })).toBeVisible()
    // Line 1 starts with bar 1: its number is written too (the staff engraver leaves the first bar of a piece bare).
    await expect(window.locator('[data-line-staff="ready"] svg text').filter({ hasText: /^1$/ })).toHaveCount(1)

    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const scans = path.join(userData, 'scans')
    const [scanId] = fs.readdirSync(scans)
    const draftFile = path.join(scans, scanId, 'review-draft.json')
    // The draft is saved on its own, a moment after it opens.
    await expect.poll(() => fs.existsSync(draftFile)).toBe(true)

    await window.getByRole('button', { name: 'Next note to check' }).click()
    await expect(window.getByRole('img', { name: 'Line 2 of page 1' })).toBeVisible()
    const unsure = window.getByRole('button', { name: 'F4, quarter note, right hand, to check' })
    await expect(unsure).toHaveAttribute('aria-pressed', 'true')
    await expect(unsure).toContainText('?')

    // Play the correct key: without a piano the button is off and the reason is shown next to it.
    const playKey = window.getByRole('button', { name: 'Play the correct key' })
    await expect(window.getByText('Connect your piano and turn it on to use this.')).toBeVisible()
    await expect(playKey).toHaveAttribute('aria-disabled', 'true')
    await expect(playKey).toHaveAttribute('aria-pressed', 'false')

    // The editor sticks to the top, and the page keeps room under it: a note reached with the arrow keys is never
    // hidden behind it.
    const editorBox = async (): Promise<{ y: number; height: number }> =>
      (await window.locator('[data-editor-slot]').boundingBox())!
    expect(await window.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop))).toBeGreaterThan(
      (await editorBox()).height
    )
    const lineChips = window.locator('button[data-chip]')
    await lineChips.first().click()
    for (let step = 0; step < (await lineChips.count()); step++) {
      const focused = window.locator('button[data-chip]:focus')
      await expect(focused).toHaveCount(1)
      const [chipBox, slot] = [(await focused.boundingBox())!, await editorBox()]
      expect(chipBox.y).toBeGreaterThanOrEqual(slot.y + slot.height - 1)
      await window.keyboard.press('ArrowRight')
    }
    await window.getByRole('button', { name: 'Next note to check' }).click()

    // The page is scrolled by the arrow keys above; the pictures are taken from the top.
    await window.evaluate(() => {
      document.documentElement.scrollTop = 0
    })
    // Light and dark screenshots, and every button is at least 44 px tall.
    const shots = process.env['SCAN_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) {
        // The staff is drawn again after a theme change; wait for it before taking the picture.
        await window.waitForTimeout(700)
        await expect(window.locator('[data-line-staff="ready"] svg')).toHaveCount(1, { timeout: 15_000 })
        await window.screenshot({ path: path.join(shots, `review-${theme}.png`), fullPage: true })
        // What the marks look like while a note sounds (set by hand: the test machine has no sound engine).
        await window.evaluate(() => {
          document.querySelector('button[data-chip][data-note-id]:not([data-unsure])')?.setAttribute('data-sounding', 'true')
          document.querySelector('section[data-bar]')?.setAttribute('data-sounding', 'true')
        })
        await window.screenshot({ path: path.join(shots, `review-sounding-${theme}.png`), fullPage: true })
        await window.evaluate(() => {
          document.querySelectorAll('[data-sounding]').forEach((el) => el.removeAttribute('data-sounding'))
        })
      }
    }
    for (const button of await window.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    // Change the pitch: the note is sure now. Undo gives the question mark back.
    await window.getByRole('button', { name: 'One key up' }).click()
    const changed = window.getByRole('button', { name: 'F#4, quarter note, right hand' })
    await expect(changed).toBeVisible()
    await expect(window.getByText('Notes to check: 0')).toBeVisible()
    await expect
      .poll(() => JSON.parse(fs.readFileSync(draftFile, 'utf8')).song.notes.some((n: { pitch: number }) => n.pitch === 66))
      .toBe(true)
    await window.getByRole('button', { name: 'Undo' }).click()
    await expect(unsure).toBeVisible()
    await expect(window.getByText('Notes to check: 1')).toBeVisible()
    await expect
      .poll(() => JSON.parse(fs.readFileSync(draftFile, 'utf8')).song.notes.some((n: { pitch: number }) => n.pitch === 66))
      .toBe(false)
    await window.keyboard.press('Control+y')
    await expect(changed).toBeVisible()

    // Leaving and coming back loses nothing.
    await window.getByRole('link', { name: 'Back to reading' }).click()
    await window.getByRole('link', { name: 'Next: check the notes' }).click()
    await window.getByRole('button', { name: 'Line 2' }).click()
    await expect(window.getByRole('button', { name: 'F#4, quarter note, right hand' })).toBeVisible()

    // Save to my songs puts the song in the library.
    await window.getByLabel('Title').fill('Screen test song')
    await window.getByLabel('Composer').fill('Bar')
    await window.getByRole('button', { name: 'Save to my songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs', level: 1 })).toBeVisible({ timeout: 30_000 })
    await expect(window.getByText('Screen test song')).toBeVisible()
    await expect(window.getByRole('link', { name: 'Play Screen test song' })).toBeVisible()
    // The song is saved, so its scan is no longer unfinished.
    await expect(window.getByRole('heading', { name: 'Unfinished scans' })).toHaveCount(0)
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- Simpler versions made by Claude ----

test('the main process makes the Melody and Melody and bass versions of a song with the fake Claude', async () => {
  test.setTimeout(120_000)
  const fixtures = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-fixture-'))
  const control = path.join(fixtures, 'control.json')
  const setControl = (value: Record<string, unknown>): void => fs.writeFileSync(control, JSON.stringify(value))
  setControl({ badAnswer: 'melody' })
  const app = await launch(undefined, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_CLAUDE: path.join(process.cwd(), 'src', 'main', 'claude', 'fakeClaude.mjs'),
    FAKE_CLAUDE_CONTROL: control
  })
  type Bridge = {
    pianoLearner: {
      simplify: {
        start(songId: string): Promise<unknown>
        status(): Promise<{ running: boolean }>
      }
      songs: { list(): Promise<Array<{ level: string }>> }
    }
  }
  try {
    const win = await app.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    // Seed the Canon sample as a full song in the library folder (the app reads songs by id on demand).
    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const songsDir = path.join(userData, 'songs')
    fs.mkdirSync(songsDir, { recursive: true })
    const id = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
    const sample = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'src', 'shared', 'song', 'samples', 'canon-opening.json'), 'utf8')
    )
    fs.writeFileSync(path.join(songsDir, `${id}.json`), JSON.stringify({ ...sample, id }))

    // The renderer can only give a song id: a path is refused.
    expect(await win.evaluate(() => (window as unknown as Bridge).pianoLearner.simplify.start('../../etc/passwd'))).toEqual({
      ok: false,
      error: 'This song could not be found.'
    })

    const levels = (): Promise<string[]> =>
      win.evaluate(async () => (await (window as unknown as Bridge).pianoLearner.songs.list()).map((s) => s.level).sort())

    // The fake refuses to give any notes for Melody, so Melody is skipped and Melody and bass is saved.
    expect(await win.evaluate((songId) => (window as unknown as Bridge).pianoLearner.simplify.start(songId), id)).toEqual({
      ok: true,
      levels: ['melody', 'melody-bass']
    })
    await expect
      .poll(async () => (await win.evaluate(() => (window as unknown as Bridge).pianoLearner.simplify.status())).running, { timeout: 60_000 })
      .toBe(false)
    expect(await levels()).toEqual(['full', 'melody-bass'])
    expect(await win.evaluate(() => (window as unknown as Bridge).pianoLearner.simplify.status())).toMatchObject({
      running: false,
      last: { songId: id, reason: 'failed' }
    })

    // Asking again makes only the missing level.
    setControl({})
    expect(await win.evaluate((songId) => (window as unknown as Bridge).pianoLearner.simplify.start(songId), id)).toEqual({
      ok: true,
      levels: ['melody']
    })
    await expect
      .poll(async () => (await win.evaluate(() => (window as unknown as Bridge).pianoLearner.simplify.status())).running, { timeout: 60_000 })
      .toBe(false)
    expect(await levels()).toEqual(['full', 'melody', 'melody-bass'])
    expect(await win.evaluate((songId) => (window as unknown as Bridge).pianoLearner.simplify.start(songId), id)).toEqual({
      ok: false,
      error: 'This song already has both simpler versions.'
    })
  } finally {
    await app.close()
    fs.rmSync(fixtures, { recursive: true, force: true })
  }
})

// ---- The Make simpler versions button on a library row (fake Claude) ----

const CANON_TEST_ID = '7a2b3c4d-1e2f-4a5b-8c9d-0e1f2a3b4c5d'

// A profile folder with one full Canon-like song in its songs folder, and the fake Claude's control file.
function seedCanonProfile(control: Record<string, unknown>): string {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-simplify-'))
  const songsDir = path.join(profile, 'songs')
  fs.mkdirSync(songsDir, { recursive: true })
  const sample = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'src', 'shared', 'song', 'samples', 'canon-opening.json'), 'utf8')
  )
  fs.writeFileSync(path.join(songsDir, `${CANON_TEST_ID}.json`), JSON.stringify({ ...sample, id: CANON_TEST_ID, title: 'Canon test song' }))
  fs.writeFileSync(path.join(profile, 'control.json'), JSON.stringify(control))
  return profile
}

function launchWithFakeClaude(profile: string): ReturnType<typeof electron.launch> {
  return launch(profile, {
    PIANO_LEARNER_E2E: '1',
    PIANO_LEARNER_E2E_CLAUDE: path.join(process.cwd(), 'src', 'main', 'claude', 'fakeClaude.mjs'),
    FAKE_CLAUDE_CONTROL: path.join(profile, 'control.json')
  })
}

test('Make simpler versions on a library row makes Melody and Melody and bass, and Melody opens', async () => {
  test.setTimeout(120_000)
  const profile = seedCanonProfile({})
  const app = await launchWithFakeClaude(profile)
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    const row = window.getByRole('listitem').filter({ hasText: 'Canon test song' })
    await expect(row).toBeVisible()
    await expect(row.getByText('Claude Code makes these from your song. It uses your Claude plan.')).toBeVisible()
    await row.getByRole('button', { name: 'Make simpler versions' }).click()

    const versions = row.getByRole('group', { name: 'Versions of Canon test song' })
    await expect(versions.getByRole('link')).toHaveText(['Melody', 'Melody and bass', 'Full'], { timeout: 90_000 })
    await expect(row.getByRole('button', { name: 'Make simpler versions' })).toHaveCount(0)
    await expect(row.getByRole('status')).toHaveText('The simpler versions are ready.')

    // Screenshots of the finished row, in both themes.
    const shots = process.env['SIMPLIFY_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `simplify-done-${theme}.png`) })
    }

    await versions.getByRole('link', { name: 'Play Canon test song, Melody', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Canon test song', level: 1 })).toBeVisible()
  } finally {
    await app.close()
    fs.rmSync(profile, { recursive: true, force: true })
  }
})

test('while Claude makes the simpler versions the row says so, and Stop ends it and keeps what was made', async () => {
  test.setTimeout(120_000)
  // The fake Claude never answers, so the run stays going until Stop.
  const profile = seedCanonProfile({ mode: 'hang' })
  const app = await launchWithFakeClaude(profile)
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    const row = window.getByRole('listitem').filter({ hasText: 'Canon test song' })
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: 'Make simpler versions' }).click()

    const status = row.getByRole('status')
    await expect(status).toContainText('Making the simpler versions…')
    await expect(row.getByRole('button', { name: 'Make simpler versions' })).toHaveCount(0)

    // Screenshots of the running row, in both themes.
    const shots = process.env['SIMPLIFY_SHOTS']
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      if (shots) await window.screenshot({ path: path.join(shots, `simplify-running-${theme}.png`) })
    }

    await row.getByRole('button', { name: 'Stop making', exact: true }).click()
    await expect(status).toHaveText('Stopped. What was already made is saved.', { timeout: 60_000 })
    await expect(row.getByRole('button', { name: 'Stop making', exact: true })).toHaveCount(0)
    await expect(row.getByRole('button', { name: 'Make simpler versions' })).toBeVisible()
  } finally {
    await app.close()
    fs.rmSync(profile, { recursive: true, force: true })
  }
})
