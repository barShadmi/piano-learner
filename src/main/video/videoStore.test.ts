import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isVideoId } from '../../shared/video'
import { cleanFolder, createVideoStore } from './videoStore'

const FOLDER = join('/data', 'videos')

describe('videoStore', () => {
  it('gives a random id for a path and finds the path again', () => {
    const store = createVideoStore(FOLDER)
    const id = store.add(join('/home', 'bar', 'clip.mp4'))
    expect(isVideoId(id)).toBe(true)
    expect(id).not.toContain('clip')
    expect(store.get(id)).toBe(join('/home', 'bar', 'clip.mp4'))
  })

  it('gives a different id each time, even for the same path', () => {
    const store = createVideoStore(FOLDER)
    const path = join('/home', 'bar', 'clip.mp4')
    expect(store.add(path)).not.toBe(store.add(path))
  })

  it('knows nothing about an id it never gave', () => {
    const store = createVideoStore(FOLDER)
    expect(store.get('9d8c7b6a-1111-4222-8333-444455556666')).toBeUndefined()
    expect(store.get('/etc/passwd')).toBeUndefined()
    expect(store.get(undefined)).toBeUndefined()
  })

  it('accepts a downloaded file only inside the video folder', () => {
    const store = createVideoStore(FOLDER)
    const inside = store.addDownload(join(FOLDER, 'abc123.mp4'))
    expect(inside && store.get(inside)).toBe(join(FOLDER, 'abc123.mp4'))
    expect(store.addDownload(join('/data', 'videos-other', 'x.mp4'))).toBeUndefined()
    expect(store.addDownload(join(FOLDER, '..', 'secret.mp4'))).toBeUndefined()
    expect(store.addDownload('relative.mp4')).toBeUndefined()
    expect(store.addDownload(42)).toBeUndefined()
  })

  it('refuses a downloaded file that is not one of the video types', () => {
    const store = createVideoStore(FOLDER)
    expect(store.addDownload(join(FOLDER, 'abc.exe'))).toBeUndefined()
    expect(store.addDownload(join(FOLDER, 'abc.mp4.part'))).toBeUndefined()
    expect(store.addDownload(join(FOLDER, 'abc'))).toBeUndefined()
    expect(store.addDownload(join(FOLDER, 'ABC.MP4'))).toBeDefined()
  })

  it('remembers where each video came from, for the saved song', () => {
    const store = createVideoStore(FOLDER)
    const picked = store.add(join('/home', 'bar', 'clip.mp4'), { fileName: 'clip.mp4' })
    const downloaded = store.addDownload(join(FOLDER, 'abc.mp4'), { url: 'https://youtu.be/abc' })
    expect(store.sourceOf(picked)).toEqual({ fileName: 'clip.mp4' })
    expect(downloaded && store.sourceOf(downloaded)).toEqual({ url: 'https://youtu.be/abc' })
    expect(store.sourceOf('9d8c7b6a-1111-4222-8333-444455556666')).toBeUndefined()
  })

  it('discard deletes a downloaded file and forgets the id, but never a file Bar picked', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'video-store-'))
    try {
      const videos = join(dir, 'videos')
      mkdirSync(videos)
      const mine = join(dir, 'mine.mp4')
      const downloaded = join(videos, 'abc.mp4')
      writeFileSync(mine, 'x')
      writeFileSync(downloaded, 'x')
      const store = createVideoStore(videos)
      const pickedId = store.add(mine, { fileName: 'mine.mp4' })
      const downloadId = store.addDownload(downloaded, { url: 'https://youtu.be/abc' }) as string
      await store.discard(pickedId)
      await store.discard(downloadId)
      expect(existsSync(mine)).toBe(true)
      expect(existsSync(downloaded)).toBe(false)
      expect(store.get(downloadId)).toBeUndefined()
      await expect(store.discard(downloadId)).resolves.toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps a downloaded file until the last id that uses it is discarded', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'video-store-'))
    try {
      const videos = join(dir, 'videos')
      mkdirSync(videos)
      const downloaded = join(videos, 'abc.mp4')
      writeFileSync(downloaded, 'x')
      const store = createVideoStore(videos)
      const first = store.addDownload(downloaded, { url: 'https://youtu.be/abc' }) as string
      const second = store.addDownload(downloaded, { url: 'https://youtu.be/abc' }) as string
      expect(second).not.toBe(first)
      await store.discard(first)
      await store.discard(first) // a repeat must not count twice
      expect(existsSync(downloaded)).toBe(true)
      expect(store.get(second)).toBe(downloaded)
      await store.discard(second)
      expect(existsSync(downloaded)).toBe(false)
      // A later download of the same name starts fresh and is deleted by its own discard.
      writeFileSync(downloaded, 'y')
      const third = store.addDownload(downloaded) as string
      await store.discard(third)
      expect(existsSync(downloaded)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('cleanFolder', () => {
  it('removes everything left in the folder, and does nothing when it is missing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'video-clean-'))
    try {
      mkdirSync(join(dir, 'sub'))
      writeFileSync(join(dir, 'a.mp4'), 'x')
      writeFileSync(join(dir, 'b.mp4.part'), 'x')
      writeFileSync(join(dir, 'sub', 'c.jpg'), 'x')
      await cleanFolder(dir)
      expect(readdirSync(dir)).toEqual([])
      await expect(cleanFolder(join(dir, 'nope'))).resolves.toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
