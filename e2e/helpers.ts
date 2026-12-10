import { _electron as electron, expect, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Each launch gets its own profile folder so parallel or repeated runs never share state.
// A test that must keep state across two launches passes the same folder to both, and removes it itself.
// `extraEnv` adds variables for the app (used only by the import tests, which skip the file dialog).
export function launch(sharedUserData?: string, extraEnv?: Record<string, string>): ReturnType<typeof electron.launch> {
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
// The container has no MIDI port, so the piano check says "not connected". Learn and Play along need a piano, so these
// tests make the main process answer the piano check as a connected P-121. No sound is made.
export async function connectFakePiano(app: Awaited<ReturnType<typeof electron.launch>>): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('midi:status')
    ipcMain.handle('midi:status', () => ({
      ok: true,
      status: { connected: true, portName: 'Yamaha P-121', events: 0, droppedSound: 0, droppedScreen: 0, localControl: 'off' }
    }))
  })
}
// A new song now starts at 50%. The tests below were written for full speed, so they save 100% for the sample first.
export async function pinFullSpeed(window: Page): Promise<void> {
  // The screens read their settings from a copy made at start, so save it to the database and reload to pick it up.
  await window.evaluate(() =>
    (window as unknown as { pianoLearner: { storage: { set(k: string, v: string): void } } }).pianoLearner.storage.set(
      'tempo:canon-opening',
      JSON.stringify({ percent: 100, auto: true })
    )
  )
  await window.reload()
  await window.waitForLoadState('domcontentloaded')
}
// Sends piano key presses to the window the way the main process does for a real piano. No sound is made.
export async function pressKeys(app: Awaited<ReturnType<typeof electron.launch>>, notes: number[]): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, keys) => {
      // Stamped like the engine does: a clock that only goes up (the screen judges each key by how late it arrives).
      const events = keys.map((note) => ({ kind: 'on', note, velocity: 80, timeUs: Math.round(performance.now() * 1000) }))
      BrowserWindow.getAllWindows()[0].webContents.send('midi:event', events)
    },
    notes
  )
}
// A real piano lets go of its keys. Without this, a key pressed in pass 1 stays down and passes its step in pass 2 by itself.
export async function releaseKeys(app: Awaited<ReturnType<typeof electron.launch>>, notes: number[]): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, keys) => {
      const events = keys.map((note) => ({ kind: 'off', note, velocity: 0, timeUs: Math.round(performance.now() * 1000) }))
      BrowserWindow.getAllWindows()[0].webContents.send('midi:event', events)
    },
    notes
  )
}
// A 1x1 PNG, used as a photo.
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64'
)
// Reads "Waiting for you: D3 and F♯3." into MIDI numbers, using the app's numbering (C4 is 60).
export function pitchesOf(line: string): number[] {
  const BASE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  // The status also holds a hidden spoken copy after the shown words: read only the shown ones.
  const body = (line.split(' Waiting for you: ')[0] ?? line).replace(/^Waiting for you: /, '').replace(/\.$/, '').replace(/ \([^)]*\)/g, '')
  return body.split(/, | and /).map((name) => {
    const m = /^([A-G])([♯#b♭]?)(-?\d+)$/.exec(name)
    if (!m) throw new Error(`Cannot read the note name "${name}"`)
    const acc = m[2] === '♯' || m[2] === '#' ? 1 : m[2] === '' ? 0 : -1
    return (Number(m[3]) + 1) * 12 + (BASE[m[1] ?? ''] ?? 0) + acc
  })
}

// The Library's "+" menu holds the three ways to add a song. Opens it and picks one.
export async function chooseAdd(window: Page, item: 'Import file' | 'Scan sheet music' | 'Import video'): Promise<void> {
  await window.getByRole('button', { name: 'Add a song' }).click()
  await window.getByRole('menuitem', { name: item }).click()
}

// The rows of the Library's song table. (The sidebar has list items too, so a bare listitem would count them.)
export function songRows(window: Page): Locator {
  return window.getByRole('list', { name: 'Songs' }).getByRole('listitem')
}

// Hands, Loop, Fingers, Show hands and the step-up box are in the Settings panel of the Play screen. Opens it (when it is closed).
export async function openSettings(window: Page): Promise<void> {
  const button = window.getByRole('button', { name: 'Settings', exact: true })
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  await expect(window.locator('#play-settings-panel')).toBeVisible()
}
