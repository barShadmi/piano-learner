import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launch } from './helpers'

type Bridge = { pianoLearner: { history: { addRun(run: unknown): Promise<number | undefined> } } }

test('the Progress screen opens from the library and shows saved runs as a card, a trend and a table', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    // Two runs of the sample song, saved through the real bridge. They are stamped now, so both fall on today.
    const saved = await window.evaluate(async () => {
      const bridge = (globalThis as unknown as Bridge).pianoLearner.history
      const score = (pitchPercent: number) => ({ mode: 'watch', total: 10, hit: pitchPercent / 10, pitchPercent, timingPercent: 70 })
      const first = await bridge.addRun({ songId: 'canon-opening', mode: 'watch', hands: 'both', tempoPercent: 100, score: score(60) })
      const second = await bridge.addRun({ songId: 'canon-opening', mode: 'watch', hands: 'both', tempoPercent: 100, score: score(90) })
      return [first, second]
    })
    expect(saved).toEqual([expect.any(Number), expect.any(Number)])

    const link = window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Progress', exact: true })
    await link.click()

    await expect(window.getByRole('heading', { name: 'Your progress', level: 1 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Your progress', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Your progress · PianoLearner')

    await expect(window.getByText('You practised on 1 of the last 7 days: 2 runs.')).toBeVisible()
    const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { level: 2 }) })
    await expect(card).toHaveCount(1)
    await expect(card.getByRole('heading', { level: 2, name: 'Canon in D (opening)' })).toBeVisible()
    // One day only, so there is no trend yet.
    await expect(card).toContainText('Not enough days yet to see a trend.')
    await expect(card).toContainText('Best: 90% notes right at 100% speed')
    await expect(card.getByRole('heading', { level: 3, name: 'Play along, both hands' })).toBeVisible()
    await expect(card.getByRole('img')).toBeVisible()

    // The numbers start hidden and open on demand.
    await expect(card.getByRole('table')).toBeHidden()
    await card.getByText('Show the numbers').click()
    const table = card.getByRole('table')
    await expect(table).toBeVisible()
    const cells = table.locator('tbody tr').first().locator('th, td')
    await expect(cells).toHaveText([/\d/, '100%', '2', '90%', '70%'])

    // Hit areas are at least 44 px tall.
    // The way back to the songs is the sidebar's Your Songs row.
    const back = window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Your Songs/ })
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(43.9)
    expect((await card.getByText('Hide the numbers').boundingBox())!.height).toBeGreaterThanOrEqual(43.9)

    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      await expect(card.getByRole('img')).toBeVisible()
    }

    await back.click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('the Progress screen says there are no runs yet, with a way back to the songs', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Progress', exact: true }).click()
    await expect(window.getByText('No runs yet. Play a song to the end in Play along or Learn and it shows up here.')).toBeVisible()
    // With nothing to show the page has one text link back to the songs.
    await expect(window.getByRole('main').getByRole('link')).toHaveCount(1)
    await window.getByRole('main').getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})

// Screenshots only (PROGRESS_SHOTS=dir): about 7 days of mixed runs of the sample song saved through history.addRun (the main
// process clock is moved for each save, so the runs land on different days), then Progress at 1280x800 and 1920x1080 in light
// and dark, with the numbers closed and open. Nothing is saved when PROGRESS_SHOTS is not set.
test('Progress screenshots: a week of mixed runs, light and dark, numbers closed and open', async () => {
  test.skip(process.env['PROGRESS_SHOTS'] === undefined, 'screenshots only: set PROGRESS_SHOTS to a folder')
  test.setTimeout(180_000)
  const shots = process.env['PROGRESS_SHOTS'] ?? ''
  fs.mkdirSync(shots, { recursive: true })
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    // [days ago, mode, hands, speed, right %, on time %, runs that day]
    const plan: [number, string, string, number, number, number | undefined, number][] = [
      [6, 'watch', 'both', 60, 60, 55, 2],
      [5, 'watch', 'both', 60, 72, 62, 1],
      [4, 'watch', 'both', 80, 64, 58, 2],
      [3, 'learn', 'both', 80, 85, undefined, 1],
      [3, 'watch', 'right', 100, 70, 66, 1],
      [2, 'watch', 'both', 80, 78, 70, 2],
      [2, 'learn', 'both', 100, 90, undefined, 1],
      [1, 'watch', 'both', 100, 74, 68, 1],
      [0, 'watch', 'both', 100, 86, 80, 2],
      [0, 'learn', 'both', 100, 96, undefined, 1]
    ]
    // Moves the main process clock (where the database stamps each run), and puts it back at the end.
    const setClock = (at: number | undefined): Promise<void> =>
      app.evaluate((_, value) => {
        const g = globalThis as unknown as { __realNow?: () => number; __fakeNow?: number }
        if (g.__realNow === undefined) {
          g.__realNow = Date.now
          Date.now = () => g.__fakeNow ?? g.__realNow!()
        }
        g.__fakeNow = value
      }, at)
    const now = Date.now()
    for (const [daysAgo, mode, hands, speed, pitch, timing, runs] of plan) {
      for (let i = 0; i < runs; i += 1) {
        await setClock(now - daysAgo * 86_400_000 - (runs - i) * 60_000 - 3_600_000)
        const right = i === runs - 1 ? pitch : Math.max(10, pitch - 12)
        const saved = await window.evaluate(
          async (run) => (globalThis as unknown as Bridge).pianoLearner.history.addRun(run),
          {
            songId: 'canon-opening',
            mode,
            hands,
            tempoPercent: speed,
            score: {
              mode,
              total: 20,
              hit: Math.round(right / 5),
              pitchPercent: right,
              tempoPercent: speed,
              ...(timing === undefined ? {} : { timingPercent: i === runs - 1 ? timing : Math.max(10, timing - 10) })
            }
          }
        )
        expect(saved).toEqual(expect.any(Number))
      }
    }
    await setClock(undefined)

    await window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Progress', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Your progress', level: 1 })).toBeVisible()
    await expect(window.getByRole('heading', { level: 3 })).toHaveCount(3)

    for (const [w, h] of [
      [1280, 800],
      [1920, 1080]
    ] as const) {
      await app.evaluate(({ BrowserWindow }, [cw, ch]) => BrowserWindow.getAllWindows()[0].setContentSize(cw, ch), [w, h])
      // Real time must pass: the layout settles after a resize and there is no event for it.
      await window.waitForTimeout(800)
      for (const theme of ['light', 'dark'] as const) {
        await window.evaluate((t) => {
          document.documentElement.dataset.theme = t
        }, theme)
        for (const open of [false, true]) {
          await window.evaluate((o) => {
            document.querySelectorAll('details').forEach((details) => { details.open = o })
          }, open)
          await window.waitForTimeout(300)
          // The whole page, so every card is in the picture even when it scrolls.
          await window.screenshot({ path: path.join(shots, `progress-with-runs-${theme}-${w}x${h}-${open ? 'table-open' : 'table-closed'}.png`), fullPage: true })
        }
      }
    }
  } finally {
    await app.close()
  }
})

test('"Replay your last run" on a Progress card opens that run in Replay, and the way back returns to Progress', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate(async () => {
      const bridge = (globalThis as unknown as Bridge).pianoLearner.history
      const score = { mode: 'watch', total: 10, hit: 9, pitchPercent: 90, timingPercent: 70 }
      await bridge.addRun({ songId: 'canon-opening', mode: 'watch', hands: 'both', tempoPercent: 100, score, detail: { notes: [], wrong: [] } })
    })
    await window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Progress', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Your progress', level: 1 })).toBeVisible()

    const link = window.getByRole('link', { name: 'Replay your last run: Canon in D (opening), Play along, both hands' })
    await expect(link).toBeVisible()
    // The card is still rising in (a transform), so measure the layout height, not the drawn one.
    expect(await link.evaluate((el) => (el as HTMLElement).offsetHeight)).toBeGreaterThanOrEqual(43.9)
    await link.click()

    await expect(window.getByRole('heading', { name: 'Replay: Canon in D (opening)', level: 1 })).toBeVisible()
    await window.getByRole('link', { name: 'Back to your progress' }).click()
    await expect(window.getByRole('heading', { name: 'Your progress', level: 1 })).toBeVisible()
  } finally {
    await app.close()
  }
})
