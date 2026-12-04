import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createVideoKeep, MAX_KEPT_FRAMES } from './videoKeep'

const SCAN = '6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6'
let folder: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'video-keep-'))
  mkdirSync(join(folder, SCAN))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const NOTES = [{ pitch: 60, startS: 1, endS: 2, hand: 'right' as const }]
const FRAME = { data: new Uint8Array([0xff, 0xd8, 0xff]), width: 640, height: 360, scale: 0.5 }

describe('videoKeep: the notes and choices of a video song', () => {
  it('writes them next to the draft and reads them back', async () => {
    const keep = createVideoKeep(folder)
    expect(await keep.saveInfo(SCAN, { notes: NOTES, startS: 2, bpm: 100, settings: {} })).toBe(true)
    expect(await keep.read(SCAN)).toEqual({ notes: NOTES, startS: 2, bpm: 100, settings: {} })
  })

  it('merges new choices over the old, and keeps the notes', async () => {
    const keep = createVideoKeep(folder)
    await keep.saveInfo(SCAN, { notes: NOTES, startS: 2, bpm: 100, settings: {} })
    expect(await keep.saveSettings(SCAN, { settings: { bpm: 200 }, startS: 1.5, bpm: 200 })).toBe(true)
    expect(await keep.read(SCAN)).toEqual({ notes: NOTES, startS: 1.5, bpm: 200, settings: { bpm: 200 } })
  })

  it('has nothing for a scan without them, a scan that is not there, or an id that is not an id', async () => {
    const keep = createVideoKeep(folder)
    expect(await keep.read(SCAN)).toBeNull()
    expect(await keep.read('9d8c7b6a-1111-4222-8333-444455556666')).toBeNull()
    expect(await keep.read('../x')).toBeNull()
    expect(await keep.saveInfo('../x', { notes: NOTES, startS: 0, bpm: 100, settings: {} })).toBe(false)
    expect(await keep.saveSettings('9d8c7b6a-1111-4222-8333-444455556666', { settings: {}, startS: 0, bpm: 100 })).toBe(false)
  })

  it('treats a broken file as nothing', async () => {
    writeFileSync(join(folder, SCAN, 'video-notes.json'), '{nope')
    expect(await createVideoKeep(folder).read(SCAN)).toBeNull()
  })
})

describe('videoKeep: the pictures that were looked at', () => {
  it('keeps a picture by its time and gives it back with its size', async () => {
    const keep = createVideoKeep(folder)
    await keep.cacheFrame(SCAN, 12.3456, FRAME)
    expect(await keep.readFrame(SCAN, 12.3456)).toEqual(FRAME)
    expect(await keep.readFrame(SCAN, 12.5)).toBeUndefined()
  })

  it('stops keeping more after the limit, so a long song cannot fill the disk', async () => {
    const keep = createVideoKeep(folder)
    for (let i = 0; i < MAX_KEPT_FRAMES + 5; i++) await keep.cacheFrame(SCAN, i, FRAME)
    expect(readdirSync(join(folder, SCAN, 'video-frames'))).toHaveLength(MAX_KEPT_FRAMES)
    expect(await keep.readFrame(SCAN, MAX_KEPT_FRAMES + 2)).toBeUndefined()
  })

  it('deletes the notes and every picture with the draft', async () => {
    const keep = createVideoKeep(folder)
    await keep.saveInfo(SCAN, { notes: NOTES, startS: 2, bpm: 100, settings: {} })
    await keep.cacheFrame(SCAN, 3, FRAME)
    await keep.discard(SCAN)
    expect(existsSync(join(folder, SCAN, 'video-notes.json'))).toBe(false)
    expect(existsSync(join(folder, SCAN, 'video-frames'))).toBe(false)
    expect(await keep.readFrame(SCAN, 3)).toBeUndefined()
    // Nothing there, or not an id: harmless.
    await keep.discard(SCAN)
    await keep.discard('../x')
  })

  it('keeps no picture once the scan was discarded, even one that was being made', async () => {
    const keep = createVideoKeep(folder)
    await keep.discard(SCAN)
    await keep.cacheFrame(SCAN, 4, FRAME)
    expect(existsSync(join(folder, SCAN, 'video-frames'))).toBe(false)
    expect(await keep.readFrame(SCAN, 4)).toBeUndefined()
  })

  it('does not read a kept picture that is bigger than the limit', async () => {
    const keep = createVideoKeep(folder)
    mkdirSync(join(folder, SCAN, 'video-frames'))
    writeFileSync(join(folder, SCAN, 'video-frames', '5000_640x360_0.5.jpg'), Buffer.alloc(2 * 1024 * 1024 + 1))
    expect(await keep.readFrame(SCAN, 5)).toBeUndefined()
  })

  it('refuses a picture for an id that is not an id', async () => {
    const keep = createVideoKeep(folder)
    await keep.cacheFrame('../x', 1, FRAME)
    expect(await keep.readFrame('../x', 1)).toBeUndefined()
  })
})
