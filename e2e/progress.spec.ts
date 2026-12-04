import { expect, test } from '@playwright/test'
import { launch } from './helpers'

type Bridge = { pianoLearner: { history: { addRun(run: unknown): Promise<boolean> } } }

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
    expect(saved).toEqual([true, true])

    const link = window.getByRole('link', { name: 'Progress', exact: true })
    await expect(link).toHaveClass(/button-secondary/)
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
    await expect(card).toContainText('Best: 90% right')
    await expect(card.getByRole('img')).toBeVisible()

    // The numbers start hidden and open on demand.
    await expect(card.getByRole('table')).toBeHidden()
    await card.getByText('Show the numbers').click()
    const table = card.getByRole('table')
    await expect(table).toBeVisible()
    const cells = table.locator('tbody tr').first().locator('th, td')
    await expect(cells).toHaveText([/\d/, '2', '90%', '70%'])

    // Hit areas are at least 44 px tall.
    const back = window.getByRole('link', { name: 'Back to your songs' })
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect((await card.getByText('Show the numbers').boundingBox())!.height).toBeGreaterThanOrEqual(44)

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
    await window.getByRole('link', { name: 'Progress', exact: true }).click()
    await expect(window.getByText('No runs yet. Play a song in Play along or Learn and your runs show up here.')).toBeVisible()
    await window.getByRole('link', { name: 'Go to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs' })).toBeVisible()
  } finally {
    await app.close()
  }
})
