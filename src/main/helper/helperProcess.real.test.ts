import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createHelper } from './helperProcess'

const python = process.env.PIANOLEARNER_PYTHON
const script = path.resolve(__dirname, '../../../helper/main.py')

// Runs the real helper/main.py. Skipped unless PIANOLEARNER_PYTHON is set and the script exists.
describe.skipIf(!python || !existsSync(script))('helper with the real Python program', () => {
  it('answers ping and version, reports an unknown command, and stops', async () => {
    const helper = createHelper({ pythonPath: python as string, scriptPath: script })
    try {
      const pong = (await helper.request('ping', {}, { timeoutMs: 20_000 })) as { pong: boolean }
      expect(pong.pong).toBe(true)
      await expect(helper.request('version', {})).resolves.toEqual({ helper: 1 })
      await expect(helper.request('no-such-command', {})).rejects.toThrow()
      expect(helper.isRunning()).toBe(true)
    } finally {
      await helper.stop()
    }
    expect(helper.isRunning()).toBe(false)
  }, 30_000)
})
