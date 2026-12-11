import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { launch } from './helpers'

// The whole video import with the real Python helper: the demo video is drawn by helper/tests/make_demo_video.py,
// then the test uses the screens the way Bar does (keys on the edge handles, a key range choice, clicks on the picture),
// reads the notes, checks the review and saves. Skipped on a dev PC without PIANOLEARNER_PYTHON (a Python with OpenCV), but fails in CI.
// VIDEO_SHOTS=<folder> also saves screenshots of every screen in both themes and two window sizes.
const python = process.env['PIANOLEARNER_PYTHON']
const shots = process.env['VIDEO_SHOTS']
const SIZES: Array<[number, number]> = [
  [1280, 800],
  [1920, 1080]
]

interface Demo {
  calibration: {
    keyboard: { left: number; right: number; top: number; bottom: number }
    firstPitch: number
    lastPitch: number
    hands: { right: number[]; left: number[] }
  }
  song: Array<[number, number, number, string]>
  beat: number
}

const WHITE = new Set([0, 2, 4, 5, 7, 9, 11])

// The middle x (in video pixels) of a white key of the demo keyboard.
function whiteKeyX(demo: Demo, pitch: number): number {
  const { keyboard, firstPitch, lastPitch } = demo.calibration
  let whites = 0
  let before = 0
  for (let p = firstPitch; p <= lastPitch; p++) {
    if (!WHITE.has(p % 12)) continue
    if (p < pitch) before++
    whites++
  }
  const width = (keyboard.right - keyboard.left) / whites
  return keyboard.left + (before + 0.5) * width
}

// Saves the screen in light and dark at each size when VIDEO_SHOTS is set. Window and theme are put back after.
async function shoot(app: Awaited<ReturnType<typeof launch>>, window: Page, name: string): Promise<void> {
  if (!shots) return
  for (const [w, h] of SIZES) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), [w, h])
    for (const theme of ['light', 'dark'] as const) {
      await window.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      await window.waitForTimeout(150)
      await window.screenshot({ path: path.join(shots, `${name}-${w}x${h}-${theme}.png`) })
    }
  }
  await window.evaluate(() => {
    document.documentElement.dataset.theme = 'light'
  })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
}

test('a demo video is marked, read, reviewed and saved with the real helper', async () => {
  // In CI a missing Python is a failure, not a skip.
  if (process.env['CI']) expect(python, 'PIANOLEARNER_PYTHON must be set in CI').toBeTruthy()
  test.skip(!python, 'set PIANOLEARNER_PYTHON to a Python with OpenCV')
  test.setTimeout(180_000)
  if (shots) fs.mkdirSync(shots, { recursive: true })
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-video-'))
  const videoFile = path.join(work, 'demo.mp4')
  const demo = JSON.parse(
    execFileSync(python as string, [path.join(process.cwd(), 'helper', 'tests', 'make_demo_video.py'), videoFile], { encoding: 'utf8' })
  ) as Demo
  const cal = demo.calibration
  expect(cal.keyboard).toEqual({ left: 20, right: 1260, top: 300, bottom: 360 })

  // The app is closed and opened again in the middle of the test, so both launches share one profile folder.
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-video-profile-'))
  const env = { PIANO_LEARNER_E2E: '1', PIANO_LEARNER_E2E_VIDEO: videoFile, PIANOLEARNER_PYTHON: python as string }
  let app = await launch(userData, env)
  try {
    let window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    // VIDEO_WIDE_FONT=1 runs the whole test with a wider fallback font and a little letter spacing (a PC without the usual font),
    // injected as a style tag so tokens.css stays as it is. The layout must hold with it too.
    if (process.env['VIDEO_WIDE_FONT']) {
      await window.addStyleTag({ content: '* { font-family: "DejaVu Sans", Verdana, sans-serif !important; letter-spacing: 0.02em; }' })
    }

    // 1. The start screen, then the file button (the test hook answers instead of the dialog).
    await window.evaluate(() => {
      location.hash = '#/video'
    })
    await expect(window.getByRole('heading', { name: 'Import video', level: 1 })).toBeVisible()
    await shoot(app, window, '1-start')
    // A link that is not YouTube shows the link problem under the field.
    await window.getByRole('textbox', { name: 'YouTube link' }).fill('https://example.com/video')
    await window.getByRole('button', { name: 'Get video' }).click()
    await expect(window.locator('#video-link-error')).toBeVisible()
    await shoot(app, window, '1-start-link-error')
    await window.getByRole('textbox', { name: 'YouTube link' }).fill('')
    await window.getByRole('button', { name: 'Choose a video file' }).click()

    // 2. The marking screen: the picture comes from the real helper.
    await expect(window.getByRole('heading', { name: 'Mark the keys', level: 1 })).toBeVisible({ timeout: 30_000 })
    await expect(window.getByRole('slider', { name: 'Keyboard left edge' })).toBeVisible()
    await expect(window.getByRole('slider', { name: 'Keyboard left edge' })).toHaveAttribute('aria-valuemax', '1280', { timeout: 30_000 })
    // The box starts as the bottom fifth of the picture.
    const slider = (name: string) => window.getByRole('slider', { name })
    await expect(slider('Keyboard top edge')).toHaveAttribute('aria-valuenow', '288')
    await shoot(app, window, '2-calibrate-before')
    // A handle with the keyboard focus shows its ring.
    // Focus it with the keyboard (an arrow key and back), so the picture shows the focus ring and not just a script focus.
    await slider('Keyboard left edge').focus()
    await window.keyboard.press('ArrowRight')
    await window.keyboard.press('ArrowLeft')
    await expect(slider('Keyboard left edge')).toHaveAttribute('aria-valuenow', '0')
    await shoot(app, window, '2-handle-focus')

    // The zoom on the keys: a keyboard toggle that makes the picture three times as wide inside a scrolling window,
    // with the handles still working. It is switched off again before the box is marked.
    const zoom = window.getByLabel('Zoom in on the keys')
    await zoom.focus()
    await window.keyboard.press('Space')
    await expect(zoom).toBeChecked()
    const zoomWindow = window.locator('[data-zoom-window]')
    await expect(zoomWindow).toBeVisible()
    const zoomedStage = (await window.locator('[data-stage]').boundingBox())!
    const zoomedView = (await zoomWindow.boundingBox())!
    expect(zoomedStage.width, 'the zoomed picture is wider than its window').toBeGreaterThan(zoomedView.width * 2)
    expect(zoomedView.height, 'the zoom window is a strip of the picture').toBeLessThan(zoomedStage.height)
    await shoot(app, window, '2-zoom')
    // At each size the zoom window shows the keyboard region: the top and bottom handles can be brought inside it
    // (by scrolling the window if the box is taller than it) and then lie inside the window rectangle.
    for (const [zw, zh] of [
      [1280, 800],
      [1920, 1080],
      [1024, 640]
    ] as const) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), [zw, zh])
      await window.waitForTimeout(500)
      for (const name of ['Keyboard top edge', 'Keyboard bottom edge']) {
        await slider(name).evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
        const viewRect = (await zoomWindow.boundingBox())!
        const hb = (await slider(name).boundingBox())!
        const where = `${name} at ${zw}x${zh}`
        expect(hb.x, `${where} is inside the zoom window (left)`).toBeGreaterThanOrEqual(viewRect.x)
        expect(hb.x + hb.width, `${where} is inside the zoom window (right)`).toBeLessThanOrEqual(viewRect.x + viewRect.width + 1)
        expect(hb.y, `${where} is inside the zoom window (top)`).toBeGreaterThanOrEqual(viewRect.y)
        expect(hb.y + hb.height, `${where} is inside the zoom window (bottom)`).toBeLessThanOrEqual(viewRect.y + viewRect.height + 1)
      }
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    await window.waitForTimeout(300)
    await slider('Keyboard top edge').focus()
    await window.keyboard.press('ArrowDown')
    await expect(slider('Keyboard top edge')).toHaveAttribute('aria-valuenow', '289')
    await window.keyboard.press('ArrowUp')
    await expect(slider('Keyboard top edge')).toHaveAttribute('aria-valuenow', '288')
    await zoom.focus()
    await window.keyboard.press('Space')
    await expect(zoom).not.toBeChecked()
    await expect(zoomWindow).toHaveCount(0)

    // 3. Mark the box with the arrow keys (Shift moves 10 pixels): left 0 -> 20, right 1280 -> 1260, top 288 -> 300.
    const press = async (name: string, key: string, times: number): Promise<void> => {
      const handle = slider(name)
      await handle.focus()
      for (let i = 0; i < times; i++) await handle.press(key)
    }
    await press('Keyboard left edge', 'Shift+ArrowRight', 2)
    await press('Keyboard right edge', 'Shift+ArrowLeft', 2)
    await press('Keyboard top edge', 'Shift+ArrowDown', 1)
    await press('Keyboard top edge', 'ArrowDown', 2)
    await expect(slider('Keyboard left edge')).toHaveAttribute('aria-valuenow', String(cal.keyboard.left))
    await expect(slider('Keyboard right edge')).toHaveAttribute('aria-valuenow', String(cal.keyboard.right))
    await expect(slider('Keyboard top edge')).toHaveAttribute('aria-valuenow', String(cal.keyboard.top))
    await expect(slider('Keyboard bottom edge')).toHaveAttribute('aria-valuenow', String(cal.keyboard.bottom))

    // The key range: the 61 key choice is 36 to 96, the range of the demo.
    await window.getByLabel('61 keys').check()
    await expect(window.getByLabel('Lowest key')).toHaveValue('C2')
    await expect(window.getByLabel('Highest key')).toHaveValue('C7')

    // The colours: press the hand button, then click a falling note of that hand on the picture. At 20% of the video
    // (2.2 s) the right hand E5 (pitch 76) is falling and a long left hand C3 (pitch 48) is on its way.
    const overlay = window.locator('canvas[aria-hidden="true"]')
    const clickPicture = async (vx: number, vy: number): Promise<void> => {
      const rect = (await overlay.boundingBox())!
      // The picture is 1280 x 360 and the canvas keeps that ratio, so a video pixel is rect.width / 1280 on the page.
      await window.mouse.click(rect.x + (vx / 1280) * rect.width, rect.y + (vy / 360) * rect.height)
    }
    await window.getByRole('button', { name: 'Pick the right hand colour' }).click()
    // Picking mode: the pressed button, the cross and the words.
    await shoot(app, window, '3-picking')
    await clickPicture(whiteKeyX(demo, 76), 240)
    await expect(window.getByRole('status').filter({ hasText: 'Right hand colour picked.' })).toBeVisible()
    // The left hand is picked with the keys: the cross starts in the middle of the width, over the keyboard line / 2.
    await window.getByRole('button', { name: 'Pick the left hand colour' }).click()
    const cross = window.locator('[data-cross]')
    await expect(cross).toBeFocused()
    const wantX = Math.round(whiteKeyX(demo, 48))
    const wantY = 150
    const at = async (name: string): Promise<number> => Number(await cross.getAttribute(name))
    while ((await at('data-x')) - wantX >= 10) await window.keyboard.press('Shift+ArrowLeft')
    while (wantX - (await at('data-x')) >= 10) await window.keyboard.press('Shift+ArrowRight')
    while ((await at('data-x')) > wantX) await window.keyboard.press('ArrowLeft')
    while ((await at('data-x')) < wantX) await window.keyboard.press('ArrowRight')
    while ((await at('data-y')) > wantY) await window.keyboard.press('ArrowUp')
    while ((await at('data-y')) < wantY) await window.keyboard.press('ArrowDown')
    await window.keyboard.press('Enter')
    await expect(window.getByRole('status').filter({ hasText: 'Left hand colour picked.' })).toBeVisible()
    // Both swatches show their word and a colour close to the hand colour the demo used (the video is compressed).
    const near = (css: string, want: number[]): boolean => {
      const got = (/\d+/g.exec(css) ? css.match(/\d+/g)! : []).map(Number)
      return got.length === 3 && got.every((v, i) => Math.abs(v - want[i]) <= 40)
    }
    for (const hand of ['right', 'left'] as const) {
      const swatch = window.locator(`[data-hand="${hand}"]`).filter({ hasText: hand === 'right' ? 'Right' : 'Left' }).first()
      await expect(swatch).not.toContainText('not picked yet')
      const css = await swatch.locator('span').first().evaluate((el) => (el as HTMLElement).style.background)
      expect(near(css, cal.hands[hand]), `${hand} swatch ${css} should be near ${cal.hands[hand]}`).toBe(true)
    }
    // A custom range (B1 to C7) goes in the always visible fields; the layout is then measured with it.
    await window.getByLabel('Lowest key').fill('B1')
    await expect(window.getByLabel('Lowest key')).toHaveValue('B1')
    // The open help never covers the sentence about a wrong key range: the sentence comes first and the help flows below it.
    await window.getByLabel('Lowest key').fill('zz')
    const problem = window.getByText('Type the lowest and highest key like A0 and C8')
    await expect(problem).toBeVisible()
    await window.getByText('How to choose the keys').click()
    const help = window.getByText('Most videos show all 88 keys.')
    await expect(help).toBeVisible()
    const helpBox = (await help.boundingBox())!
    const problemBox = (await problem.boundingBox())!
    // The problem sentence comes first in the page; the open help flows below it and never covers it.
    expect(problemBox.y + problemBox.height, 'the problem sentence ends above the help').toBeLessThanOrEqual(helpBox.y)
    await window.getByText('How to choose the keys').click()
    await window.getByLabel('Lowest key').fill('B1')
    await expect(problem).toHaveCount(0)

    // At each size and zoom: the layout is right, the controls are reachable (scrolling where the window is too small), and the
    // Tab key never leaves a control hidden under the sticky bar of the "Read the notes" button.
    for (const [w, h, zoom] of [
      [1280, 800, 1],
      [1280, 800, 1.1],
      [1024, 640, 1],
      [1024, 640, 1.1]
    ] as const) {
      await app.evaluate(
        ({ BrowserWindow }, size) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.setContentSize(size[0], size[1])
          win.webContents.setZoomFactor(size[2])
        },
        [w, h, zoom]
      )
      await window.waitForTimeout(300)
      const viewport = await window.evaluate(() => ({ w: self.innerWidth, h: self.innerHeight }))
      // Nothing sticks out to the side at this zoom.
      expect(
        await window.evaluate(() => document.documentElement.scrollWidth <= self.innerWidth),
        `${w}x${h} zoom ${zoom}: the page is not wider than the window`
      ).toBe(true)
      if (shots) {
        // A page screenshot would reset the zoom; the window's own picture keeps it.
        const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'))
        fs.writeFileSync(path.join(shots, `3-layout-${w}x${h}-zoom${zoom}.png`), Buffer.from(png, 'base64'))
      }
      const names = [
        'Keyboard left edge',
        'Keyboard right edge',
        'Keyboard top edge',
        'Keyboard bottom edge'
      ]
      const targets: Array<[string, Locator]> = [
        ...names.map((name) => [name, slider(name)] as [string, Locator]),
        ['First note', window.getByLabel('Lowest key')],
        ['This is a right hand note', window.getByRole('button', { name: 'Pick the right hand colour' })],
        ['This is a left hand note', window.getByRole('button', { name: 'Pick the left hand colour' })],
        ['Left swatch', window.locator('[data-hand="left"]')],
        ['Read the notes', window.getByRole('button', { name: 'Read the notes' })]
      ]
      // The layout follows the room the shell leaves the screen (a container query), not the window: with the sidebar
      // open a window under 900 + 256 px wide gets the stacked layout (picture above the controls).
      const layout = await window.evaluate(() => {
        const grid = document.querySelector('main > div[class*="layout"]') as HTMLElement
        const main = document.querySelector('main') as HTMLElement
        return {
          columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          mainTop: getComputedStyle(main).paddingTop,
          container: document.querySelector('main')!.parentElement!.clientWidth
        }
      })
      const stacked = layout.container < 900
      expect(layout.columns, `${w}x${h} zoom ${zoom}: content ${layout.container} px wide is ${stacked ? 'stacked' : 'two columns'}`).toBe(stacked ? 1 : 2)
      // The short-window rules win over the base rules (they used to sit before them and never applied): 8 px (--space-2).
      if (viewport.h <= 820) expect(layout.mainTop, `${w}x${h} zoom ${zoom}: the short-window padding applies`).toBe('8px')
      // The picture is wide enough to read the C labels, in both layouts.
      const picture = (await window.locator('canvas[role="img"]').boundingBox())!
      console.log(`${w}x${h} zoom ${zoom}: ${stacked ? 'stacked' : 'two columns'}, content ${layout.container}, picture ${Math.round(picture.width)}x${Math.round(picture.height)}`)
      expect(picture.width, `${w}x${h} zoom ${zoom}: the picture is at least 480 px wide`).toBeGreaterThanOrEqual(480)
      const report = `${w}x${h} zoom ${zoom}: viewport ${viewport.w}x${viewport.h}`
      // At 1280x800 everything fits without scrolling. In a smaller room the page scrolls, but the button that goes on
      // stays in view at the bottom edge (it is sticky), and every other control can be scrolled to.
      const fitsWithoutScrolling = w === 1280 && h === 800 && zoom === 1
      for (const [name, target] of targets) {
        await window.evaluate(() => globalThis.scrollTo(0, 0))
        const here = await target.boundingBox()
        const mustBeInView = fitsWithoutScrolling || name === 'Read the notes'
        if (!mustBeInView && here && here.y + here.height > viewport.h) await target.scrollIntoViewIfNeeded()
        const b = await target.boundingBox()
        expect(b, `${name} at ${report}`).not.toBeNull()
        expect(b!.height, `${name} has a real height: ${report}`).toBeGreaterThan(0)
        expect(b!.y, `${name} is below the top edge: ${report}`).toBeGreaterThanOrEqual(0)
        // With margin: the sticky bar keeps 8 px (--space-2) clear of the bottom edge.
        expect(b!.y + b!.height, `${name} is above the bottom edge: ${report}`).toBeLessThanOrEqual(viewport.h - (name === 'Read the notes' ? 8 : 0))
        expect(b!.x + b!.width, `${name} is inside the width: ${report}`).toBeLessThanOrEqual(viewport.w)
      }
      await window.evaluate(() => globalThis.scrollTo(0, 0))

      // Tab through every control of the screen: each focused control is fully inside the window and not covered by the bar.
      // Start on the sidebar button in the toolbar: the next Tab stops are the controls of the screen, in order.
      await window.getByRole('button', { name: /sidebar$/ }).focus()
      const seen: string[] = []
      for (let i = 0; i < 80; i++) {
        await window.keyboard.press('Tab')
        const at = await window.evaluate(() => {
          const el = document.activeElement as HTMLElement | null
          if (!el || el === document.body) return undefined
          const bar = document.querySelector('[class*="readBar"]')?.getBoundingClientRect()
          const r = el.getBoundingClientRect()
          return {
            name: el.getAttribute('aria-label') ?? el.id ?? el.textContent?.slice(0, 30) ?? el.tagName,
            inMain: !!el.closest('main'),
            inBar: !!el.closest('[class*="readBar"]'),
            top: r.top,
            bottom: r.bottom,
            bar: bar ? { top: bar.top, bottom: bar.bottom } : undefined
          }
        })
        if (!at || !at.inMain) {
          if (seen.length > 0) break
          continue
        }
        seen.push(at.name)
        if (at.inBar) continue
        const where = `${w}x${h} zoom ${zoom}: Tab stop ${seen.length} (${at.name})`
        expect(at.top, `${where} is inside the window (top)`).toBeGreaterThanOrEqual(0)
        expect(at.bottom, `${where} is inside the window (bottom)`).toBeLessThanOrEqual(viewport.h)
        if (at.bar) expect(at.bottom, `${where} is not under the Read the notes bar`).toBeLessThanOrEqual(at.bar.top + 0.5)
      }
      console.log(`${w}x${h} zoom ${zoom}: tab stops ${seen.join(" | ")}`)
      expect(seen.length, `${w}x${h} zoom ${zoom}: Tab reached the controls`).toBeGreaterThan(8)
      await window.evaluate(() => globalThis.scrollTo(0, 0))
    }
    // Back to the 61 key choice for the scan.
    await window.getByLabel('61 keys').check()
    await expect(window.getByLabel('Lowest key')).toHaveValue('C2')
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.webContents.setZoomFactor(1)
      win.setContentSize(1280, 800)
    })
    await shoot(app, window, '3-calibrate-after')

    // 4. Read the notes. The progress is best effort: the demo is short.
    await window.getByRole('button', { name: 'Read the notes' }).click()
    if (shots) {
      // The scan may be quick: take the pictures one after the other while the bar is still on the screen.
      const bar = window.getByRole('progressbar', { name: 'Reading the notes' })
      const caught = await bar.waitFor({ state: 'visible', timeout: 3000 }).then(
        () => true,
        () => false
      )
      if (caught) {
        const snap = async (name: string): Promise<void> => {
          await window.screenshot({ path: path.join(shots, name) }).catch(() => undefined)
        }
        await snap('4-scan-progress-1280x800-light.png')
        await window.evaluate(() => {
          document.documentElement.dataset.theme = 'dark'
        })
        await snap('4-scan-progress-1280x800-dark.png')
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1920, 1080))
        await snap('4-scan-progress-1920x1080-dark.png')
        await window.evaluate(() => {
          document.documentElement.dataset.theme = 'light'
        })
        await snap('4-scan-progress-1920x1080-light.png')
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
      }
    }
    await expect(window.getByRole('heading', { name: 'Check the notes', level: 1 })).toBeVisible({ timeout: 90_000 })

    // 5. The review shows the song read from the video: 15 notes, and no sheet picture.
    await expect(window.getByRole('heading', { name: 'The notes the app read from the video' })).toBeVisible()
    await expect(window.getByRole('link', { name: 'Back to your songs' })).toBeVisible()
    await expect(window.getByRole('link', { name: 'Back to reading' })).toHaveCount(0)
    await expect(window.locator('[data-chip]')).toHaveCount(demo.song.length)
    await expect(window.getByLabel('Title')).toHaveValue('demo')
    // The picture of the video, with the names of the C keys laid over it.
    await expect(window.locator('img[alt^="The video at"]')).toBeVisible({ timeout: 30_000 })
    await expect(window.locator('[data-key-label]').first()).toBeVisible()
    const keyNames = await window.locator('[data-key-label]').allTextContents()
    expect(keyNames, 'the demo keyboard goes from C2 to C7').toEqual(['C2', 'C3', 'C4', 'C5', 'C6', 'C7'])
    // The names sit over the keyboard strip of the picture (the bottom of the picture), inside the picture.
    const pictureBox = (await window.locator('img[alt^="The video at"]').boundingBox())!
    const labelBox = (await window.locator('[data-key-label]').first().boundingBox())!
    expect(labelBox.y, 'the key names are over the lower part of the picture').toBeGreaterThan(pictureBox.y + pictureBox.height * 0.6)
    expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(pictureBox.x + pictureBox.width)
    // Picture a bit earlier and later move the picture in time, and say so.
    // A function, because the window is a new one after the app was opened again.
    const statusLine = (): Locator => window.getByRole('group', { name: 'Move the picture in time' }).locator('+ p[role="status"]')
    await window.getByRole('button', { name: 'Picture a bit later' }).click()
    await expect(statusLine()).toHaveText('The picture is now 1 beat later than the start of the line.')
    await window.getByRole('button', { name: 'Back to the start of the line' }).click()
    await expect(statusLine()).toHaveText('The picture is at the start of the line again.')
    await expect(window.getByRole('button', { name: 'Picture a bit earlier' }), 'focus moves on when the button goes').toBeFocused()
    await shoot(app, window, '5-review')

    // 6. The app is closed and opened again: the unfinished song is in the library, and its picture is still there
    // (the picture is kept with the draft, the video is not needed).
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await expect(window.getByRole('heading', { name: 'Not finished yet' })).toBeVisible()
    await expect(window.getByRole('link', { name: /^Carry on with demo/ })).toBeVisible()
    await shoot(app, window, '6-library-unfinished')
    await app.close()
    app = await launch(userData, env)
    window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    await window.getByRole('link', { name: /^Carry on with demo/ }).click()
    await expect(window.getByRole('heading', { name: 'Check the notes', level: 1 })).toBeVisible()
    await expect(window.locator('[data-chip]')).toHaveCount(demo.song.length)
    await expect(window.locator('img[alt^="The video at"]'), 'the picture is kept after the app was closed').toBeVisible({ timeout: 30_000 })
    await expect(window.locator('[data-key-label]')).toHaveCount(6)
    await shoot(app, window, '6-review-after-restart')

    // 7. Song settings: the app's guess, note lengths twice as long, and the way back to the guess; undo; and the choice is kept.
    const settings = window.locator('[aria-labelledby="song-settings-title"]')
    await expect(settings.locator('summary')).toContainText('Song settings: ')
    // The box is closed unless the app has something to ask: open it.
    const openBox = async (): Promise<void> => {
      if ((await settings.locator('details').getAttribute('open')) === null) await settings.locator('summary').click()
    }
    await openBox()
    const speed = settings.getByRole('group', { name: 'Note lengths', exact: true }).locator('p')
    const said = settings.getByRole('status')
    const guessBpm = Number(/\((\d+) beats a minute/.exec((await speed.textContent()) ?? '')![1])
    expect(guessBpm).toBeGreaterThanOrEqual(20)
    await expect(settings.getByRole('button', { name: "Use the app's guess" })).toHaveAttribute('aria-disabled', 'true')
    await shoot(app, window, '7-song-settings')
    await settings.getByRole('button', { name: 'Make notes twice as long' }).click()
    await expect(speed).toHaveText(new RegExp(`\\(${guessBpm * 2} beats a minute`))
    await expect(said).toHaveText('Notes are now twice as long.')
    // The bars are twice as long in beats, so the notes now fill more lines: the list shows one line at a time.
    expect(await window.locator('[data-chip]').count()).toBeLessThan(demo.song.length)
    await expect(window.getByRole('navigation', { name: 'Lines' }).getByRole('button')).not.toHaveCount(1)
    await shoot(app, window, '7-song-settings-doubled')
    await window.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(speed).toHaveText(new RegExp(`\\(${guessBpm} beats a minute`))
    await window.getByRole('button', { name: 'Redo', exact: true }).click()
    await expect(speed).toHaveText(new RegExp(`\\(${guessBpm * 2} beats a minute`))
    // Bar lengths and the key can be changed with the keyboard: a list is a native control.
    await settings.getByRole('button', { name: '3 beats (3/4)' }).click()
    await expect(settings.getByRole('button', { name: '3 beats (3/4)' })).toHaveAttribute('aria-pressed', 'true')
    await settings.getByRole('button', { name: "Use the app's guess" }).click()
    await expect(said).toHaveText("Using the app's guess again.")
    await expect(speed).toHaveText(new RegExp(`\\(${guessBpm} beats a minute`))
    await expect(settings.getByRole('button', { name: '4 beats (4/4)' })).toHaveAttribute('aria-pressed', 'true')
    await settings.getByRole('button', { name: 'Make notes twice as long' }).click()
    await expect(speed).toHaveText(new RegExp(`\\(${guessBpm * 2} beats a minute`))
    // The choice is kept: leave the review and come back.
    await window.getByRole('link', { name: 'Back to your songs' }).click()
    await window.getByRole('link', { name: /^Carry on with demo/ }).click()
    await expect(window.getByRole('heading', { name: 'Check the notes', level: 1 })).toBeVisible()
    await openBox()
    await expect(settings.getByRole('group', { name: 'Note lengths', exact: true }).locator('p')).toHaveText(new RegExp(`\\(${guessBpm * 2} beats a minute`))
    await expect(settings.getByRole('button', { name: "Use the app's guess" })).not.toHaveAttribute('aria-disabled', 'true')

    // 8. Give it a name and save: the song is in the library, the unfinished scan is gone, and its Play screen
    // gives the advice for a song read from a video.
    await window.getByLabel('Title').fill('Video demo tune')
    await window.getByRole('button', { name: 'Save to your songs' }).first().click()
    await expect(window.getByRole('heading', { name: 'Your songs', level: 1 })).toBeVisible({ timeout: 20_000 })
    await expect(window.getByRole('link', { name: 'Play Video demo tune', exact: true })).toBeVisible()
    await expect(window.getByRole('heading', { name: 'Not finished yet' })).toHaveCount(0)
    await shoot(app, window, '8-library-saved')
    await window.getByRole('link', { name: 'Play Video demo tune', exact: true }).click()
    await expect(window.getByText('New song from a video: choose Hands: Right, then press Learn. It starts slow, at 50%.')).toBeVisible()
    await shoot(app, window, '8-play-advice')
    // Nothing of the draft is left on disk once the song is saved.
    const scansDir = path.join(userData, 'scans')
    for (const scan of fs.readdirSync(scansDir)) {
      expect(fs.existsSync(path.join(scansDir, scan, 'video-notes.json')), 'the kept notes go with the draft').toBe(false)
      expect(fs.existsSync(path.join(scansDir, scan, 'video-frames')), 'the kept pictures go with the draft').toBe(false)
    }
  } finally {
    await app.close()
    fs.rmSync(work, { recursive: true, force: true })
    fs.rmSync(userData, { recursive: true, force: true })
  }
})
