import { expect, test } from '@playwright/test'
import { launch } from './helpers'

// Only the screens are checked here. The file picker is never opened, and nothing is downloaded.
test('the Video screen opens from the library with its two choices, and goes back', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    const importLink = window.getByRole('link', { name: 'Import video', exact: true })
    await expect(importLink).toHaveClass(/button-secondary/)
    const box = await importLink.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    await importLink.click()

    await expect(window.getByRole('heading', { name: 'Import video', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Import video · PianoLearner')
    await expect(window.getByRole('heading', { name: 'Paste a YouTube link', level: 2 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Choose a video file', level: 2 })).toBeVisible()
    await expect(window.getByRole('textbox', { name: 'YouTube link' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Get video' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Choose a video file' })).toBeVisible()

    // A link that is not YouTube is refused on the screen, with nothing sent anywhere.
    await window.getByRole('textbox', { name: 'YouTube link' }).fill('https://example.com/watch')
    await window.getByRole('button', { name: 'Get video' }).click()
    await expect(window.getByRole('alert').filter({ hasText: 'That link is not a YouTube video. Copy the link from a video page and try again.' })).toBeVisible()

    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Your songs', level: 1 })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('an unknown video address shows the not-found screen, a good one the marking screen', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate(() => {
      location.hash = '#/video/not-a-video'
    })
    await expect(window.getByRole('heading', { name: 'Screen not found', level: 1 })).toBeVisible()

    await window.evaluate(() => {
      location.hash = '#/video/0a1b2c3d-0000-4000-8000-0123456789ab'
    })
    await expect(window.getByRole('heading', { name: 'Mark the keyboard', level: 1 })).toBeVisible()
    // The video is not there, so the screen says so in plain words and offers the way back.
    await expect(window.getByRole('status')).toContainText('not available')
    await expect(window.getByRole('link', { name: 'Choose a video again' })).toBeVisible()
  } finally {
    await app.close()
  }
})
