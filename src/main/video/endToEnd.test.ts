import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { songFromVideoNotes } from '../../shared/videoSong'
import { checkCalibration, type VideoNote } from '../../shared/video'
import { createHelper } from '../helper/helperProcess'

const python = process.env.PIANOLEARNER_PYTHON
const helperDir = path.resolve(__dirname, '../../../helper')
const script = path.join(helperDir, 'main.py')

// The whole video path with the real Python helper: a demo video of a known song is drawn, the helper reads the notes,
// and the tempo and bars are found. Skipped on a dev PC without PIANOLEARNER_PYTHON, but never in CI: there the test below fails when it is missing.
describe.runIf(Boolean(process.env.CI))('the real helper in CI', () => {
  it('is set up, so the video tests are not silently skipped', () => {
    expect(python, 'PIANOLEARNER_PYTHON must be set in CI').toBeTruthy()
    expect(existsSync(script)).toBe(true)
  })
})

describe.skipIf(!python || !existsSync(script))('a video of a known song, read by the real helper', () => {
  it('gives back the same notes, hands and tempo', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'pl-video-'))
    const file = path.join(folder, 'demo.mp4')
    const made = JSON.parse(
      execFileSync(python as string, ['-I', '-B', path.join(helperDir, 'tests', 'make_demo_video.py'), file], { encoding: 'utf8' })
    ) as { calibration: unknown; song: Array<[number, number, number, 'left' | 'right']> }
    const helper = createHelper({ pythonPath: python as string, scriptPath: script })
    try {
      const calibration = checkCalibration(made.calibration)
      expect(calibration).toBeDefined()
      const result = (await helper.request('scan', { path: file, calibration }, { timeoutMs: 120_000 })) as { notes: VideoNote[] }
      expect(result.notes).toHaveLength(made.song.length)
      const built = songFromVideoNotes(result.notes, { title: 'Demo', source: { kind: 'video', fileName: 'demo.mp4' } })
      expect(built.bpm).toBe(100)
      const found = built.song.notes.map((n) => `${n.pitch}:${n.hand}:${n.start}:${n.duration}`).sort()
      const truth = made.song.map(([pitch, start, length, hand]) => `${pitch}:${hand}:${start}:${length}`).sort()
      expect(found).toEqual(truth)
      for (const n of built.song.notes) expect(n.confidence, `note ${n.pitch} at beat ${n.start}`).toBe(1)
      expect(built.quality).toBeGreaterThan(0.5)
    } finally {
      await helper.stop()
      rmSync(folder, { recursive: true, force: true })
    }
  }, 180_000)
})
