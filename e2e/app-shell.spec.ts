import { expect, test } from '@playwright/test'
import { launch } from './helpers'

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

test('the Add menu is reachable by keyboard and offers Import file first', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    const add = window.getByRole('button', { name: 'Add a song' })
    await expect(add).toBeVisible()
    await expect(add).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(() => window.evaluate(() => document.hasFocus())).toBe(true)
    // The page heading has the focus on load, and it is in the toolbar: the next Tab stop is the + button.
    await window.keyboard.press('Tab')
    await expect(add).toBeFocused()
    await window.keyboard.press('Enter')
    await expect(add).toHaveAttribute('aria-expanded', 'true')
    await expect(window.getByRole('menuitem', { name: 'Import file' })).toBeFocused()
    await expect(window.getByRole('menuitem')).toHaveText(['Import file', 'Scan sheet music', 'Import video'])
    await window.keyboard.press('Escape')
    await expect(window.getByRole('menu')).toHaveCount(0)
    await expect(add).toBeFocused()
  } finally {
    await app.close()
  }
})

test('the sidebar lists the places, marks the current one, and the toolbar button folds it away', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    const nav = window.getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('link')).toHaveCount(7)
    await expect(nav.getByRole('link', { name: /^All Songs/ })).toHaveAttribute('aria-current', 'page')
    for (const link of await nav.getByRole('link').all()) {
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    const toggle = window.getByRole('button', { name: 'Sidebar' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(nav).toHaveCount(0)
    // A folded sidebar stays folded on the next screen.
    await window.evaluate(() => {
      location.hash = '#/lessons'
    })
    await expect(window.getByRole('heading', { name: 'Beginner lessons', level: 1 })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Sidebar' })).toHaveAttribute('aria-expanded', 'false')
    await window.getByRole('button', { name: 'Sidebar' }).click()
    await window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Progress/ }).click()
    await expect(window.getByRole('heading', { name: 'Your progress', level: 1 })).toBeFocused()
    await expect(window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Progress/ })).toHaveAttribute('aria-current', 'page')
  } finally {
    await app.close()
  }
})

test('Play, Lesson and Replay keep the full width: no sidebar', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    for (const hash of ['#/play', '#/lessons/middle-c', '#/replay']) {
      await window.evaluate((h) => {
        location.hash = h
      }, hash)
      await expect(window.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(window.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
    }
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
      'history',
      'latency',
      'midi',
      'scanner',
      'scans',
      'settings',
      'simplify',
      'song',
      'songs',
      'storage',
      'updates',
      'version',
      'video'
    ])

    await page.evaluate(() => {
      location.href = 'https://example.com'
    })
    // Real time must pass: a blocked navigation gives no event to wait for, so give it a moment to (wrongly) happen.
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
