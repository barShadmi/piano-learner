import { _electron as electron, expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch, songRows } from './helpers'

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
    const row = songRows(window).filter({ hasText: 'Canon test song' })
    await expect(row).toBeVisible()
    await expect(window.getByText('Simpler versions use your Claude plan')).toBeVisible()
    // The link-style button carries the full note as its description.
    await expect(row.getByRole('button', { name: 'Make simpler versions' })).toHaveAccessibleDescription(
      'Claude Code makes these from your song. It uses your Claude plan.'
    )
    await row.getByRole('button', { name: 'Make simpler versions' }).click()

    const versions = row.getByRole('radiogroup', { name: 'Level of Canon test song' })
    await expect(versions.getByRole('radio')).toHaveText(['Melody', 'Melody and bass', 'Full'], { timeout: 90_000 })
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

    await row.getByRole('link', { name: 'Play Canon test song, Melody', exact: true }).click()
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
    const row = songRows(window).filter({ hasText: 'Canon test song' })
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
