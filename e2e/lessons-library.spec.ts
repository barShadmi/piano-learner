import { expect, test, type Locator } from '@playwright/test'
import { Midi } from '@tonejs/midi'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LESSONS } from '../src/shared/lessons'
import { chooseAdd, launch, songRows, TINY_PNG } from './helpers'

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

    // The Lessons row of the sidebar says how many are done (none yet).
    const lessonsLink = window.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Lessons/ })
    await expect(lessonsLink).toContainText(`0 / ${LESSONS.length}`)
    await lessonsLink.click()
    await expect(window.getByRole('heading', { name: 'Beginner lessons', level: 1 })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Beginner lessons', level: 1 })).toBeFocused()
    expect(await window.title()).toBe('Beginner lessons · PianoLearner')

    // Nothing is done yet: Middle C says Start, and the first lesson gets the filled button.
    const middleC = window
      .getByRole('listitem')
      .filter({ has: window.getByRole('heading', { name: 'Middle C', exact: true }) })
    await expect(middleC).not.toContainText('Done')
    await expect(window.getByRole('link', { name: 'Start Middle C', exact: true })).toHaveClass(/^button$/)
    await shoot('lessons')

    await window.getByRole('link', { name: 'Start Middle C', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Middle C', level: 1 })).toBeVisible()
    await expect(window.getByText('Step 1 of 4', { exact: true })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Sit and shape your hands', level: 2 })).toBeVisible()

    // Steps 1 and 2 have nothing to play, so Next is on.
    await window.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Find middle C', level: 2 })).toBeVisible()
    await window.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(window.getByText('Step 3 of 4', { exact: true })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Play middle C', level: 2 })).toBeFocused()

    // Step 3 waits for the key on the piano. With no piano, Skip this step is the way on.
    await expect(window.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()
    await expect(window.getByRole('status').filter({ hasText: '0 of 1 played' })).toBeVisible()
    await shoot('lesson-play')
    await window.getByRole('button', { name: 'Skip this step', exact: true }).click()

    await expect(window.getByText('Step 4 of 4', { exact: true })).toBeVisible()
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

    await chooseAdd(window, 'Import file')
    await expect(window.getByRole('status').filter({ hasText: 'Added “E2E Tune”.' })).toBeVisible({
      timeout: 20_000
    })

    // The sample is always first, and the new song is in the list with a Play link.
    const row = songRows(window).filter({ hasText: 'E2E Tune' })
    await expect(row).toBeVisible()
    await expect(window.getByRole('link', { name: 'Play E2E Tune', exact: true })).toBeVisible()
    await expect(window.getByRole('link', { name: 'Play Canon in D (opening)', exact: true })).toBeVisible()
    await expect(songRows(window).first()).toContainText('Canon in D (opening)')
    await expect(songRows(window).first()).toContainText('Sample')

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

    await chooseAdd(window, 'Import file')
    await expect(
      window.getByRole('status').filter({ hasText: 'This kind of file cannot be imported yet.' })
    ).toBeVisible({ timeout: 20_000 })
    await expect(songRows(window)).toHaveCount(1)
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
    seedSong(userData, {
      id: FULL,
      title: 'Cradle Song',
      composer: 'Anna Lee',
      level: 'full',
      groupId: FULL,
      source: MIDI
    })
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
      await expect(songRows(window)).toHaveCount(4)
      const family = songRows(window).filter({ hasText: 'Cradle Song' })
      await expect(family).toHaveCount(1)
      await expect(family).toContainText('Anna Lee')
      await expect(family).toContainText('Imported')
      await expect(family).toContainText('72 notes')
      const levels = window.getByRole('radiogroup', { name: 'Level of Cradle Song' })
      await expect(levels.getByRole('radio')).toHaveText(['Melody', 'Melody and bass', 'Full'])
      // The simplest level is chosen first. Choosing Full changes where Play goes.
      await expect(levels.getByRole('radio', { name: 'Melody', exact: true })).toBeChecked()
      await levels.getByRole('radio', { name: 'Full' }).click()
      await expect(window.getByRole('link', { name: 'Play Cradle Song, Full', exact: true })).toHaveAttribute('href', `#/play/${FULL}`)
      await levels.getByRole('radio', { name: 'Melody', exact: true }).click()
      await expect(songRows(window).filter({ hasText: 'Scanned Page' })).toContainText('Scanned')
      await expect(songRows(window).filter({ hasText: 'Imported Tune' })).toContainText('Imported')

      // After a practice run the Library offers to carry on with that song, on the same hand.
      await window.evaluate(
        async ([songId]) => {
          const bridge = (globalThis as unknown as { pianoLearner: { history: { addRun(run: unknown): Promise<number | undefined> } } }).pianoLearner.history
          await bridge.addRun({
            songId,
            mode: 'learn',
            hands: 'right',
            tempoPercent: 75,
            score: { mode: 'learn', total: 10, hit: 10, pitchPercent: 92, tempoPercent: 75 }
          })
        },
        [MELODY]
      )
      await window.reload()
      const resume = window.getByRole('region', { name: 'Continue practising' })
      await expect(resume).toContainText('Cradle Song (Melody)')
      await expect(resume).toContainText('75% speed · 92% right first time')
      await expect(resume.getByRole('link')).toHaveAttribute('href', `#/play/${MELODY}?hands=right&mode=learn`)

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
      await window.getByRole('button', { name: 'More actions for Cradle Song' }).click()
      await window.getByRole('menuitem', { name: 'Remove Cradle Song' }).click()
      await expect(window.getByText('Remove this song and its simpler versions?')).toBeVisible()
      await window.getByRole('button', { name: 'Yes, remove Cradle Song' }).click()
      await expect(window.getByRole('status').filter({ hasText: 'Removed “Cradle Song”.' })).toBeVisible()
      await expect(songRows(window).filter({ hasText: 'Cradle Song' })).toHaveCount(0)
      await expect(songRows(window).filter({ hasText: 'Scanned Page' })).toBeVisible()
      await expect(songRows(window)).toHaveCount(3)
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

// Opens the "..." menu of an unfinished scan and presses Remove.
async function removeScan(item: Locator): Promise<void> {
  await item.getByRole('button', { name: /^More actions for scan / }).click()
  await item.getByRole('menuitem', { name: /^Remove scan / }).click()
}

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
    fs.writeFileSync(
      path.join(scans, READ_ONE, 'lines.json'),
      JSON.stringify({ pages: [[{ x: 0, y: 0, width: 1, height: 1 }]] })
    )
    fs.writeFileSync(path.join(scans, READ_ONE, 'scan-result.json'), '{}')
    seedSong(userData, {
      id: '8b2f1d3e-4c5a-4b6c-9d7e-0f1a2b3c4d60',
      title: 'Cradle Song',
      groupId: '8b2f1d3e-4c5a-4b6c-9d7e-0f1a2b3c4d60'
    })

    const app = await launch(userData)
    try {
      const window = await app.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await window.setViewportSize({ width: 1280, height: 800 })

      const section = window.getByRole('region', { name: 'Not finished yet' })
      await expect(section).toBeVisible()
      const items = section.getByRole('listitem')
      await expect(items).toHaveCount(2)
      await expect(items.filter({ hasText: '2 pages' })).toContainText('Next: check the notes')
      await expect(items.filter({ hasText: '1 page' }).filter({ hasNotText: '2 pages' })).toContainText(
        'Next: find the lines'
      )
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
      await removeScan(pagesItem)
      await expect(
        window.getByText('Remove this scan? Its pages and everything read from it are deleted.')
      ).toBeVisible()
      await pagesItem.getByRole('button', { name: /^Keep scan / }).click()
      await expect(items).toHaveCount(2)
      expect(fs.existsSync(path.join(scans, PAGES_ONLY))).toBe(true)

      // Yes deletes the folder.
      await removeScan(pagesItem)
      await pagesItem.getByRole('button', { name: /^Yes, remove scan / }).click()
      await expect(items).toHaveCount(1)
      await expect(window.getByRole('status').filter({ hasText: 'Removed “Scan from' })).toBeVisible()
      await expect.poll(() => fs.existsSync(path.join(scans, PAGES_ONLY))).toBe(false)
      expect(fs.existsSync(path.join(scans, READ_ONE))).toBe(true)

      // Removing the last one takes the section away.
      await removeScan(items.first())
      await items
        .first()
        .getByRole('button', { name: /^Yes, remove scan / })
        .click()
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

// B7: on every step of every lesson, the Next (or Finish lesson) button and Skip are on screen at 1280x800
// without scrolling. The lesson keyboard shows about two octaves, so the page stays short.
test('Every lesson step has its Next button above the fold at 1280x800', async () => {
  const app = await launch()
  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    const shots = process.env['LESSON_SHOTS']
    // LESSON_SHOTS also takes the lessons list and every step at 1920x1080, in both themes.
    for (const [width, height] of shots
      ? [
          [1280, 800],
          [1920, 1080]
        ]
      : [[1280, 800]]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => {
          BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1])
        },
        [width, height]
      )
      if (shots) {
        await window.evaluate(() => {
          location.hash = '#/lessons'
        })
        await expect(window.getByRole('heading', { name: 'Beginner lessons', level: 1 })).toBeVisible()
        for (const theme of ['light', 'dark'] as const) {
          await window.evaluate((t) => {
            document.documentElement.dataset.theme = t
          }, theme)
          await window.screenshot({
            path: path.join(shots, `lessons-list-${width}x${height}-${theme}.png`)
          })
        }
      }
      for (const lesson of LESSONS) {
        await window.evaluate((id) => {
          location.hash = `#/lessons/${id}`
        }, lesson.id)
        for (let i = 0; i < lesson.steps.length; i++) {
          const last = i === lesson.steps.length - 1
          await expect(
            window.getByText(`Step ${i + 1} of ${lesson.steps.length}`, {
              exact: true
            })
          ).toBeVisible()
          const primary = window.getByRole('button', {
            name: last ? 'Finish lesson' : 'Next',
            exact: true
          })
          const fits = async (name: string, button: typeof primary): Promise<void> => {
            const box = (await button.boundingBox())!
            const height = await window.evaluate(() => globalThis.innerHeight)
            // 24 px to spare, so a wider font (Segoe UI) still fits.
            expect(box.y + box.height, `${lesson.id} step ${i + 1}: ${name} bottom`).toBeLessThanOrEqual(height - 24)
            expect(box.y, `${lesson.id} step ${i + 1}: ${name} top`).toBeGreaterThanOrEqual(0)
          }
          if (shots) {
            const size = await window.evaluate(() => `${globalThis.innerWidth}x${globalThis.innerHeight}`)
            for (const theme of ['light', 'dark'] as const) {
              await window.evaluate((t) => {
                document.documentElement.dataset.theme = t
              }, theme)
              await window.screenshot({
                path: path.join(shots, `lesson-${lesson.id}-${i + 1}-${size}-${theme}.png`)
              })
            }
          }
          await fits('Next', primary)
          const skip = window.getByRole('button', {
            name: 'Skip this step',
            exact: true
          })
          if (lesson.steps[i].play) await fits('Skip', skip)
          if (!last) {
            await (lesson.steps[i].play ? skip : primary).click()
          }
        }
      }
    }
  } finally {
    await app.close()
  }
})
