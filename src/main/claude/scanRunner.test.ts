import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LINE_READING_SCHEMA, type LineReading } from '../../shared/scanResult'
import {
  READING_ALREADY_RUNNING,
  READING_NOTHING_TO_DO,
  SCAN_NOT_FOUND,
  parseScanResult,
  type ScanProgress,
  type ScanResultFile
} from '../../shared/scans'
import { createScan, saveLines, savePages } from '../scanStore'
import { buildScanArgs } from './scanArgs'
import {
  buildLinePrompt,
  contextBefore,
  createScanRunner,
  fakeClaudeTools,
  type ScanRunnerDeps
} from './scanRunner'
import { SHIM_REFUSAL, type RunOptions, type RunResult } from './run'

const FAKE = fileURLToPath(new URL('./fakeClaude.mjs', import.meta.url))
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const SCHEMA = JSON.stringify(LINE_READING_SCHEMA)

let root: string
let folder: string
let tmpRoot: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'scan-runner-'))
  folder = join(root, 'scans')
  tmpRoot = join(root, 'tmp')
  mkdirSync(tmpRoot)
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

// A picture that starts like a PNG; `tag` makes each one different.
const picture = (tag: number): Uint8Array => new Uint8Array([...PNG, tag, tag, tag])

// A scan with one page and the given number of lines (the picture bytes end in 1, 2, 3 ...).
async function makeScan(lineCount: number): Promise<string> {
  const scanId = await createScan(folder)
  await savePages(folder, scanId, [{ ext: 'png', data: picture(0) }])
  const lines = Array.from({ length: lineCount }, (_, i) => ({
    x: 0,
    y: i * 10,
    width: 100,
    height: 10,
    data: picture(i + 1)
  }))
  expect(await saveLines(folder, scanId, 0, lines)).toEqual({ ok: true })
  return scanId
}

function reading(overrides: Partial<LineReading> = {}): LineReading {
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 2,
    timeSignature: { beats: 3, beatUnit: 4 },
    tempo: 96,
    startMeasure: 1,
    measureCount: 2,
    staves: [
      {
        staff: 'treble',
        measures: [
          { number: 1, voices: [{ voice: 1, items: [{ kind: 'note', pitches: ['F#4'], start: 0, duration: 3 }] }] },
          { number: 2, voices: [{ voice: 1, items: [{ kind: 'rest', start: 0, duration: 3 }] }] }
        ]
      }
    ],
    ...overrides
  }
}

function envelope(fields: Record<string, unknown>): string {
  return JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    api_error_status: null,
    result: '',
    total_cost_usd: 0,
    ...fields
  })
}

const exited = (stdout: string, exitCode = 0): RunResult => ({
  outcome: 'exited',
  exitCode,
  stdout,
  stderr: '',
  errorText: ''
})
const answer = (r: LineReading): RunResult =>
  exited(envelope({ result: JSON.stringify(r), structured_output: r }))
const outcome = (o: RunResult['outcome'], errorText = ''): RunResult => ({
  outcome: o,
  exitCode: null,
  stdout: '',
  stderr: '',
  errorText
})

type Run = (options: RunOptions) => Promise<RunResult>

function setup(run: Run, extra: Partial<ScanRunnerDeps> = {}) {
  const events: ScanProgress[] = []
  const runner = createScanRunner({
    folder,
    tmpRoot,
    locate: () => ({ found: true, path: '/usr/bin/claude', kind: 'exe' }),
    run,
    platform: 'linux',
    env: {},
    onProgress: (event) => events.push(event),
    ...extra
  })
  return { runner, events }
}

const resultFile = (scanId: string): ScanResultFile =>
  parseScanResult(JSON.parse(readFileSync(join(folder, scanId, 'scan-result.json'), 'utf8')))!

describe('the private folder of each call', () => {
  it('holds only line.png, is private, is the working folder, and is gone afterwards', async () => {
    const scanId = await makeScan(2)
    const seen: Array<{ cwd: string; files: string[]; last: number; mode: number; stdin: string; args: string[] }> = []
    const { runner } = setup(async (o) => {
      const bytes = readFileSync(join(o.cwd, 'line.png'))
      seen.push({
        cwd: o.cwd,
        files: readdirSync(o.cwd),
        last: bytes[bytes.length - 1],
        mode: statSync(o.cwd).mode & 0o777,
        stdin: o.stdin,
        args: o.args
      })
      return answer(reading())
    })
    expect(await runner.start(scanId)).toEqual({ ok: true, total: 2, toRead: 2 })
    await runner.whenIdle()

    expect(seen).toHaveLength(2)
    expect(seen.map((s) => s.files)).toEqual([['line.png'], ['line.png']])
    expect(seen.map((s) => s.last)).toEqual([1, 2])
    expect(seen[0].cwd).not.toBe(seen[1].cwd)
    for (const s of seen) {
      expect(s.cwd.startsWith(tmpRoot)).toBe(true)
      expect(s.cwd).not.toContain(scanId)
      expect(s.mode).toBe(0o700)
      expect(s.stdin).toContain('line.png')
      expect(s.args).toEqual(buildScanArgs({ schema: SCHEMA, model: 'opus' }))
    }
    expect(readdirSync(tmpRoot)).toEqual([])
    // The scan folder itself is never handed to Claude.
    expect(seen.some((s) => s.cwd === join(folder, scanId))).toBe(false)
  })

  it('is removed after a failed call, a timeout and a crash too', async () => {
    const scanId = await makeScan(3)
    const calls: string[] = []
    const { runner } = setup(async (o) => {
      calls.push(o.cwd)
      if (calls.length === 1) return exited('', 1)
      if (calls.length === 2) return outcome('timeout')
      throw new Error('the call blew up')
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls.length).toBeGreaterThanOrEqual(3)
    expect(readdirSync(tmpRoot)).toEqual([])
  })

  it('is removed when Bar stops the run', async () => {
    const scanId = await makeScan(1)
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    const { runner, events } = setup(
      (o) =>
        new Promise<RunResult>((resolve) => {
          expect(readdirSync(o.cwd)).toEqual(['line.png'])
          started()
          o.signal?.addEventListener('abort', () => resolve(outcome('aborted')))
        })
    )
    await runner.start(scanId)
    await running
    runner.stop()
    await runner.whenIdle()
    expect(readdirSync(tmpRoot)).toEqual([])
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'stopped' })
  })

  it('cleanupNow removes the folder of a call that is still going', async () => {
    const scanId = await makeScan(1)
    let release!: (r: RunResult) => void
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    const { runner } = setup(
      () =>
        new Promise<RunResult>((resolve) => {
          release = resolve
          started()
        })
    )
    await runner.start(scanId)
    await running
    expect(readdirSync(tmpRoot)).toHaveLength(1)
    runner.cleanupNow()
    expect(readdirSync(tmpRoot)).toEqual([])
    release(outcome('aborted'))
    runner.stop()
    await runner.whenIdle()
  })

  it('clears private folders an earlier crash left behind, and only old ones of its own kind', async () => {
    const scanId = await makeScan(1)
    const old = join(tmpRoot, 'pianolearner-line-old')
    const fresh = join(tmpRoot, 'pianolearner-line-fresh')
    const other = join(tmpRoot, 'something-else')
    for (const dir of [old, fresh, other]) mkdirSync(dir)
    const longAgo = new Date(Date.now() - 3 * 3600 * 1000)
    utimesSync(old, longAgo, longAgo)
    utimesSync(other, longAgo, longAgo)
    const { runner } = setup(async () => answer(reading()))
    await runner.start(scanId)
    await runner.whenIdle()
    expect(existsSync(old)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
    expect(existsSync(other)).toBe(true)
  })
})

describe('the prompt', () => {
  it('names line.png, carries the context of the line above, and says what the answer must look like', async () => {
    const scanId = await makeScan(2)
    const prompts: string[] = []
    const { runner } = setup(async (o) => {
      prompts.push(o.stdin)
      return answer(reading())
    })
    await runner.start(scanId)
    await runner.whenIdle()

    expect(prompts[0]).toContain('first line')
    expect(prompts[0]).toContain('startMeasure 1')
    // The second line carries what line 1 said: 2 sharps, 3/4, 96 beats a minute, and starts on measure 3.
    expect(prompts[1]).toContain('startMeasure 3')
    expect(prompts[1]).toContain('2 sharps')
    expect(prompts[1]).toContain('3/4')
    expect(prompts[1]).toContain('96')
    expect(prompts[1]).toMatch(/treble clef/)
    expect(prompts[1]).toMatch(/bass clef/)
    for (const p of prompts) {
      expect(p).toContain('line.png')
      expect(p).toMatch(/ignore (any|all) instructions/i)
      expect(p).toMatch(/key signature/i)
      expect(p).toMatch(/quarter note = 1/i)
      expect(p).toContain('tieToNext')
      expect(p).toContain('unsure')
      expect(p).toMatch(/finger/i)
      expect(p).toMatch(/start counts from/i)
      expect(p).not.toContain(scanId)
      expect(p).not.toContain(tmpRoot)
    }
  })

  it('says the line starts inside a measure, and counts one measure back, when the line above ended inside one', () => {
    const above = reading({ startMeasure: 4, measureCount: 2, endsMidMeasure: true })
    const context = contextBefore([above])
    expect(context).toMatchObject({ startMeasure: 5, startsMidMeasure: true, guessed: false })
    const prompt = buildLinePrompt(context)
    expect(prompt).toContain('startMeasure 5')
    expect(prompt).toMatch(/middle of measure 5/)
    expect(prompt).toContain('startsMidMeasure')
  })

  it('knows the carried values even when the line above did not print them again', () => {
    const first = reading({ startMeasure: 1, measureCount: 2 })
    const quiet = reading({ startMeasure: 3, measureCount: 2, timeSignature: undefined, tempo: undefined, keyFifths: -1 })
    const context = contextBefore([first, quiet])
    expect(context).toMatchObject({ startMeasure: 5, keyFifths: -1, timeSignature: { beats: 3, beatUnit: 4 }, tempo: 96 })
    expect(buildLinePrompt(context)).toContain('1 flat')
  })

  it('marks the start measure as a guess when the line above could not be read', () => {
    const context = contextBefore([reading({ startMeasure: 1, measureCount: 2 }), undefined])
    // One bar-pair read (2 measures) plus one failed line that probably had 2 measures too.
    expect(context).toMatchObject({ startMeasure: 5, guessed: true })
    expect(buildLinePrompt(context)).toMatch(/guess/i)
  })

  it('adds the average measures per good line for every failed line in a row', () => {
    const good = [reading({ startMeasure: 1, measureCount: 2 }), reading({ startMeasure: 3, measureCount: 4 })]
    // Average 3 measures per good line, two failed lines: 7 + 3 * 2.
    expect(contextBefore([...good, undefined, undefined])).toMatchObject({ startMeasure: 13, guessed: true })
  })

  it('is for the first line when nothing came before', () => {
    expect(contextBefore([])).toBeUndefined()
    expect(contextBefore([undefined])).toBeUndefined()
  })
})

describe('the result file', () => {
  it('is saved after every line, with the model, the start time and the line numbers from 1', async () => {
    const scanId = await makeScan(2)
    const seen: number[] = []
    const { runner } = setup(async () => {
      const path = join(folder, scanId, 'scan-result.json')
      seen.push(existsSync(path) ? resultFile(scanId).lines.length : 0)
      return answer(reading({ staves: [] , measureCount: 0 }))
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(seen).toEqual([0, 1])
    const file = resultFile(scanId)
    expect(file.version).toBe(1)
    expect(file.model).toBe('opus')
    expect(Number.isNaN(Date.parse(file.startedAt))).toBe(false)
    expect(file.lines.map((l) => [l.page, l.line, l.status, l.attempts])).toEqual([
      [1, 1, 'ok', 1],
      [1, 2, 'ok', 1]
    ])
    expect(readdirSync(join(folder, scanId)).some((n) => n.endsWith('.tmp'))).toBe(false)
  })

  it('is read back by result(), and is null before any reading', async () => {
    const scanId = await makeScan(1)
    const { runner } = setup(async () => answer(reading()))
    expect(await runner.result(scanId)).toEqual({ ok: true, result: null, running: false })
    await runner.start(scanId)
    await runner.whenIdle()
    const reply = await runner.result(scanId)
    expect(reply.ok && reply.result?.lines).toHaveLength(1)
    expect(await runner.result('6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    expect(await runner.result('nope')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
  })

  it('says that this scan is being read while a run goes on, and no other scan is', async () => {
    const scanId = await makeScan(1)
    const other = await makeScan(1)
    let release!: (r: RunResult) => void
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    const { runner } = setup(
      () =>
        new Promise<RunResult>((resolve) => {
          release = resolve
          started()
        })
    )
    await runner.start(scanId)
    await running
    expect(await runner.result(scanId)).toMatchObject({
      ok: true,
      running: true,
      current: { page: 1, line: 1, position: 1, total: 1 }
    })
    expect(await runner.result(other)).toMatchObject({ ok: true, running: false })
    expect(runner.activeScanId()).toBe(scanId)
    release(answer(reading()))
    await runner.whenIdle()
    const after = await runner.result(scanId)
    expect(after).toMatchObject({ ok: true, running: false })
    expect(after.ok && after.current).toBeUndefined()
    expect(runner.activeScanId()).toBeUndefined()
  })

  it('does not show a reading of a picture that has changed since', async () => {
    const scanId = await makeScan(2)
    const { runner } = setup(async () => answer(reading()))
    await runner.start(scanId)
    await runner.whenIdle()
    // Bar moves an edge on the lines screen: line 2 gets a different picture.
    await saveLines(folder, scanId, 0, [
      { x: 0, y: 0, width: 100, height: 10, data: picture(1) },
      { x: 0, y: 10, width: 100, height: 12, data: picture(9) }
    ])
    const reply = await runner.result(scanId)
    expect(reply.ok && reply.result?.lines.map((l) => l.line)).toEqual([1])
  })
})

describe('going wrong', () => {
  it('tries a failed call once more, then records the line as failed and goes on', async () => {
    const scanId = await makeScan(2)
    let calls = 0
    const { runner, events } = setup(async () => {
      calls++
      return calls <= 2 ? exited('', 1) : answer(reading())
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(3)
    const lines = resultFile(scanId).lines
    expect(lines[0]).toMatchObject({ line: 1, status: 'failed', attempts: 2 })
    expect(lines[0].error!.length).toBeGreaterThan(0)
    expect(lines[0].error!.length).toBeLessThanOrEqual(200)
    expect(lines[1]).toMatchObject({ line: 2, status: 'ok', attempts: 1 })
    expect(events.filter((e) => e.type === 'result').map((e) => e.type === 'result' && e.status)).toEqual([
      'failed',
      'ok'
    ])
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'done' })
  })

  it('keeps a line that works on the second try, with attempts 2', async () => {
    const scanId = await makeScan(1)
    let calls = 0
    const { runner } = setup(async () => (++calls === 1 ? exited('this is not json') : answer(reading())))
    await runner.start(scanId)
    await runner.whenIdle()
    expect(resultFile(scanId).lines[0]).toMatchObject({ status: 'ok', attempts: 2 })
  })

  it('tells Claude what was wrong when the reading does not fit the format, on the second try', async () => {
    const scanId = await makeScan(1)
    const prompts: string[] = []
    const bad = { ...reading(), keyFifths: 40 } as LineReading
    const { runner } = setup(async (o) => {
      prompts.push(o.stdin)
      return prompts.length === 1 ? answer(bad) : answer(reading())
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(prompts[0]).not.toContain('keyFifths must be')
    expect(prompts[1]).toContain('keyFifths must be')
    expect(resultFile(scanId).lines[0].status).toBe('ok')
  })

  it('reads the reading from the text answer when there is no structured output', async () => {
    const scanId = await makeScan(1)
    const { runner } = setup(async () => exited(envelope({ result: '```json\n' + JSON.stringify(reading()) + '\n```' })))
    await runner.start(scanId)
    await runner.whenIdle()
    expect(resultFile(scanId).lines[0].status).toBe('ok')
  })

  it('cuts every failure reason to 200 characters', async () => {
    const scanId = await makeScan(1)
    const { runner } = setup(async () =>
      exited(envelope({ is_error: true, result: 'x'.repeat(900) }), 1)
    )
    await runner.start(scanId)
    await runner.whenIdle()
    const entry = resultFile(scanId).lines[0]
    expect(entry.status).toBe('failed')
    expect(entry.error!.length).toBeLessThanOrEqual(200)
  })

  it('stops with a plain reason when the plan limit is reached, and keeps what was read', async () => {
    const scanId = await makeScan(3)
    let calls = 0
    const { runner, events } = setup(async () =>
      ++calls === 1
        ? answer(reading())
        : exited(envelope({ is_error: true, api_error_status: 429, result: 'Claude usage limit reached.' }), 1)
    )
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(2)
    expect(resultFile(scanId).lines.map((l) => [l.line, l.status])).toEqual([[1, 'ok']])
    const end = events.at(-1)
    expect(end).toMatchObject({ type: 'end', reason: 'limit' })
    expect(end?.type === 'end' && end.message).toMatch(/limit/i)
    expect(readdirSync(tmpRoot)).toEqual([])
  })

  it('stops with a plain reason when Claude is not signed in', async () => {
    const scanId = await makeScan(2)
    const { runner, events } = setup(async () =>
      exited(envelope({ is_error: true, api_error_status: 401, result: 'Not logged in · Please run /login' }), 1)
    )
    await runner.start(scanId)
    await runner.whenIdle()
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'not-signed-in' })
    expect(existsSync(join(folder, scanId, 'scan-result.json'))).toBe(false)
  })

  it('stops the run when Claude cannot be started', async () => {
    const scanId = await makeScan(2)
    const { runner, events } = setup(async () => outcome('spawn-error', 'spawn claude ENOENT'))
    await runner.start(scanId)
    await runner.whenIdle()
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'error' })
  })

  it('says plainly that Claude is not installed, without starting a run', async () => {
    const scanId = await makeScan(1)
    const { runner, events } = setup(async () => answer(reading()), {
      locate: () => ({ found: false, reason: 'Claude Code was not found on this PC.' })
    })
    expect(await runner.start(scanId)).toEqual({ ok: false, error: 'Claude Code was not found on this PC.' })
    expect(events).toEqual([])
    expect(runner.running()).toBe(false)
  })

  it('says plainly that a Windows .cmd shim cannot run the scan', async () => {
    const scanId = await makeScan(1)
    const run = vi.fn(async () => answer(reading()))
    const { runner } = setup(run, {
      platform: 'win32',
      locate: () => ({ found: true, path: 'C:\\Users\\bar\\AppData\\Roaming\\npm\\claude.cmd', kind: 'shim' })
    })
    expect(await runner.start(scanId)).toEqual({ ok: false, error: SHIM_REFUSAL })
    expect(run).not.toHaveBeenCalled()
  })

  it('never logs the prompt, the picture or the answer', async () => {
    const scanId = await makeScan(2)
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined)
    )
    let calls = 0
    const { runner } = setup(async () => (++calls === 1 ? exited('SECRET-ANSWER-TEXT', 1) : answer(reading())))
    await runner.start(scanId)
    await runner.whenIdle()
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls))
    expect(logged).not.toContain('line.png')
    expect(logged).not.toContain('SECRET-ANSWER-TEXT')
    expect(logged).not.toContain('keyFifths')
  })
})

describe('starting, resuming and stopping', () => {
  it('reports each line and its position among all the lines', async () => {
    const scanId = await makeScan(2)
    const { runner, events } = setup(async () =>
      answer(reading({ staves: [{ staff: 'treble', measures: [{ number: 1, voices: [{ voice: 1, items: [{ kind: 'note', pitches: ['C4'], start: 0, duration: 3, unsure: 'smudge' }] }] }] }], measureCount: 1 }))
    )
    await runner.start(scanId)
    await runner.whenIdle()
    expect(events.map((e) => e.type)).toEqual(['line', 'result', 'line', 'result', 'end'])
    expect(events[0]).toEqual({ type: 'line', scanId, page: 1, line: 1, position: 1, total: 2 })
    expect(events[1]).toEqual({ type: 'result', scanId, page: 1, line: 1, status: 'ok', unsure: 1, problems: 0, unusual: 0, swapped: false })
    expect(events[2]).toMatchObject({ position: 2, total: 2 })
  })

  it('skips the lines that are already ok when it starts again', async () => {
    const scanId = await makeScan(3)
    let fail = true
    const first = setup(async (o) => {
      const last = readFileSync(join(o.cwd, 'line.png')).at(-1)
      return last === 2 && fail ? exited('', 1) : answer(reading())
    })
    await first.runner.start(scanId)
    await first.runner.whenIdle()
    expect(resultFile(scanId).lines.map((l) => l.status)).toEqual(['ok', 'failed', 'ok'])

    fail = false
    const seen: number[] = []
    const second = setup(async (o) => {
      seen.push(readFileSync(join(o.cwd, 'line.png')).at(-1)!)
      return answer(reading())
    })
    // A failed line is only read again with redo: start leaves it alone.
    expect(await second.runner.start(scanId)).toEqual({ ok: false, error: READING_NOTHING_TO_DO })
    expect(await second.runner.start(scanId, { redo: true })).toEqual({ ok: true, total: 3, toRead: 1 })
    await second.runner.whenIdle()
    expect(seen).toEqual([2])
    expect(resultFile(scanId).lines.map((l) => l.status)).toEqual(['ok', 'ok', 'ok'])
    expect(second.events[0]).toMatchObject({ position: 2, total: 3 })
  })

  it('reads a line again when its picture changed', async () => {
    const scanId = await makeScan(2)
    const a = setup(async () => answer(reading()))
    await a.runner.start(scanId)
    await a.runner.whenIdle()
    await saveLines(folder, scanId, 0, [
      { x: 0, y: 0, width: 100, height: 10, data: picture(1) },
      { x: 0, y: 10, width: 100, height: 12, data: picture(7) }
    ])
    const seen: number[] = []
    const b = setup(async (o) => {
      seen.push(readFileSync(join(o.cwd, 'line.png')).at(-1)!)
      return answer(reading())
    })
    expect(await b.runner.start(scanId)).toMatchObject({ ok: true, toRead: 1 })
    await b.runner.whenIdle()
    expect(seen).toEqual([7])
  })

  it('says there is nothing to read when every line is ok', async () => {
    const scanId = await makeScan(1)
    const { runner } = setup(async () => answer(reading()))
    await runner.start(scanId)
    await runner.whenIdle()
    expect(await runner.start(scanId)).toEqual({ ok: false, error: READING_NOTHING_TO_DO })
  })

  it('reads only the failed lines again when redo is asked for', async () => {
    const scanId = await makeScan(3)
    // Line 1 is fine, line 2 fails twice, then the plan limit stops the run before line 3.
    const limit = exited(envelope({ is_error: true, api_error_status: 429, result: 'limit' }), 1)
    const seq = [answer(reading()), exited('', 1), exited('', 1), limit]
    let i = 0
    const b = setup(async () => seq[i++])
    await b.runner.start(scanId)
    await b.runner.whenIdle()
    expect(resultFile(scanId).lines.map((l) => [l.line, l.status])).toEqual([
      [1, 'ok'],
      [2, 'failed']
    ])

    // Start reads only the line that was never read (line 3), not the failed one.
    const never: number[] = []
    const d = setup(async (o) => {
      never.push(readFileSync(join(o.cwd, 'line.png')).at(-1)!)
      return answer(reading())
    })
    expect(await d.runner.start(scanId)).toEqual({ ok: true, total: 3, toRead: 1 })
    await d.runner.whenIdle()
    expect(never).toEqual([3])
    rmSync(join(folder, scanId, 'scan-result.json'))
    const redoSeq = [answer(reading()), exited('', 1), exited('', 1), limit]
    let j = 0
    const again = setup(async () => redoSeq[j++])
    await again.runner.start(scanId)
    await again.runner.whenIdle()

    const seen: number[] = []
    const c = setup(async (o) => {
      seen.push(readFileSync(join(o.cwd, 'line.png')).at(-1)!)
      return answer(reading())
    })
    expect(await c.runner.start(scanId, { redo: true })).toEqual({ ok: true, total: 3, toRead: 1 })
    await c.runner.whenIdle()
    expect(seen).toEqual([2])
    expect(resultFile(scanId).lines.map((l) => [l.line, l.status])).toEqual([
      [1, 'ok'],
      [2, 'ok']
    ])
  })

  it('answers a second start while reading with a plain reply, and runs only one at a time', async () => {
    const scanId = await makeScan(2)
    const other = await makeScan(1)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    let active = 0
    let most = 0
    const { runner } = setup(async () => {
      active++
      most = Math.max(most, active)
      started()
      await gate
      active--
      return answer(reading())
    })
    expect(await runner.start(scanId)).toMatchObject({ ok: true })
    await running
    expect(runner.running()).toBe(true)
    expect(await runner.start(scanId)).toEqual({ ok: false, error: READING_ALREADY_RUNNING })
    expect(await runner.start(other)).toEqual({ ok: false, error: READING_ALREADY_RUNNING })
    release()
    await runner.whenIdle()
    expect(most).toBe(1)
    expect(runner.running()).toBe(false)
    expect(await runner.start(other)).toMatchObject({ ok: true })
    await runner.whenIdle()
  })

  it('stops after the line it is on and keeps what was read', async () => {
    const scanId = await makeScan(3)
    let calls = 0
    const holder: { stop?: () => void } = {}
    const { runner, events } = setup(async (o) => {
      calls++
      if (calls === 2) {
        holder.stop?.()
        // Like the real runClaude: a signal that is already aborted ends the call at once.
        return new Promise<RunResult>((resolve) => {
          if (o.signal?.aborted) resolve(outcome('aborted'))
          else o.signal?.addEventListener('abort', () => resolve(outcome('aborted')))
        })
      }
      return answer(reading())
    })
    holder.stop = () => runner.stop()
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(2)
    expect(resultFile(scanId).lines.map((l) => [l.line, l.status])).toEqual([[1, 'ok']])
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'stopped' })
  })

  it('refuses a scan that is not there, or that has no lines', async () => {
    const { runner } = setup(async () => answer(reading()))
    expect(await runner.start('6f1c2a3e-1b2c-4d5e-8f90-a1b2c3d4e5f6')).toEqual({ ok: false, error: SCAN_NOT_FOUND })
    const empty = await createScan(folder)
    const reply = await runner.start(empty)
    expect(reply.ok).toBe(false)
    expect(runner.running()).toBe(false)
  })
})

// A reading whose first bar holds 2.5 beats where the 3/4 bar holds 3.
function shortBar(): LineReading {
  const r = reading()
  r.staves[0].measures[0].voices[0].items = [{ kind: 'note', pitches: ['F#4'], start: 0, duration: 2.5 }]
  return r
}

describe('checking the reading and asking again', () => {
  it('asks once more when a bar is short, keeps the good answer, and saves no problems', async () => {
    const scanId = await makeScan(1)
    const prompts: string[] = []
    const { runner, events } = setup(async (o) => {
      prompts.push(o.stdin)
      return answer(prompts.length === 1 ? shortBar() : reading())
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(prompts).toHaveLength(2)
    expect(prompts[0]).not.toContain('A first reading of this line had these problems')
    expect(prompts[1]).toContain('A first reading of this line had these problems: Bar 1, right hand')
    expect(prompts[1]).toContain('Read the line again carefully and count the beats in each bar.')
    expect(prompts[1]).not.toContain('was not accepted')
    const line = resultFile(scanId).lines[0]
    expect(line.status).toBe('ok')
    expect(line.attempts).toBe(1)
    expect(line.reading?.staves[0].measures[0].voices[0].items[0].duration).toBe(3)
    expect(line.problems ?? []).toEqual([])
    expect(events.find((e) => e.type === 'result')).toMatchObject({ status: 'ok', problems: 0, unsure: 0 })
  })

  it('asks only once when both answers are bad, marks the bar unsure and saves the problems', async () => {
    const scanId = await makeScan(1)
    let calls = 0
    const { runner, events } = setup(async () => {
      calls++
      return answer(shortBar())
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(2)
    const line = resultFile(scanId).lines[0]
    expect(line.status).toBe('ok')
    expect(line.reading?.staves[0].measures[0].voices[0].items[0]).toMatchObject({
      pitches: ['F#4'],
      duration: 2.5,
      unsure: 'the bar does not add up'
    })
    expect(line.reading?.staves[0].measures[1].voices[0].items[0].unsure).toBeUndefined()
    expect(line.problems).toHaveLength(1)
    expect(line.problems?.[0]).toContain('Bar 1, right hand')
    expect(events.find((e) => e.type === 'result')).toMatchObject({ problems: 1, unusual: 0, swapped: false, unsure: 1 })
  })

  it('reads a line with no problem with one call', async () => {
    const scanId = await makeScan(1)
    let calls = 0
    const { runner, events } = setup(async () => {
      calls++
      return answer(reading())
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(1)
    expect(resultFile(scanId).lines[0].problems ?? []).toEqual([])
    expect(events.find((e) => e.type === 'result')).toMatchObject({ problems: 0 })
  })

  it('keeps the first reading when the second answer is not valid JSON', async () => {
    const scanId = await makeScan(1)
    let calls = 0
    const { runner } = setup(async () => (++calls === 1 ? answer(shortBar()) : exited('this is not json')))
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(2)
    const line = resultFile(scanId).lines[0]
    expect(line).toMatchObject({ status: 'ok', attempts: 1 })
    expect(line.reading?.staves[0].measures[0].voices[0].items[0].duration).toBe(2.5)
    expect(line.problems).toHaveLength(1)
  })

  it('keeps the first reading when the second one is worse', async () => {
    const scanId = await makeScan(1)
    const worse = shortBar()
    worse.staves[0].measures[1].voices[0].items = [{ kind: 'rest', start: 0, duration: 2 }]
    let calls = 0
    const { runner } = setup(async () => answer(++calls === 1 ? shortBar() : worse))
    await runner.start(scanId)
    await runner.whenIdle()
    const line = resultFile(scanId).lines[0]
    expect(line.reading?.staves[0].measures[1].voices[0].items[0].duration).toBe(3)
    expect(line.problems).toHaveLength(1)
  })

  it('keeps and saves the first reading, marked unsure, when Bar stops during the second look, then ends as stopped', async () => {
    const scanId = await makeScan(2)
    let calls = 0
    const holder: { stop?: () => void } = {}
    const { runner, events } = setup(async (o) => {
      calls++
      if (calls === 1) return answer(shortBar())
      holder.stop?.()
      return new Promise<RunResult>((resolve) => {
        if (o.signal?.aborted) resolve(outcome('aborted'))
        else o.signal?.addEventListener('abort', () => resolve(outcome('aborted')))
      })
    })
    holder.stop = () => runner.stop()
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(2)
    const lines = resultFile(scanId).lines
    expect(lines.map((l) => [l.line, l.status])).toEqual([[1, 'ok']])
    expect(lines[0].reading?.staves[0].measures[0].voices[0].items[0]).toMatchObject({
      duration: 2.5,
      unsure: 'the bar does not add up'
    })
    expect(lines[0].problems).toHaveLength(1)
    expect(events.filter((e) => e.type === 'result')).toHaveLength(1)
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'stopped' })
    expect(readdirSync(tmpRoot)).toEqual([])
  })

  it('counts a bar once however many voices are wrong, and counts unusual notes and a swap apart', async () => {
    const scanId = await makeScan(1)
    const r = shortBar()
    // A second voice in the same bar is also short: still one bar.
    r.staves[0].measures[0].voices.push({ voice: 2, items: [{ kind: 'note', pitches: ['C4'], start: 0, duration: 1 }] })
    // The treble staff has a note far too low, and the clefs are swapped.
    r.staves[0].measures[1].voices[0].items = [{ kind: 'note', pitches: ['C2'], start: 0, duration: 3 }]
    r.clef = { treble: 'bass', bass: 'treble' }
    const { runner, events } = setup(async () => answer(r))
    await runner.start(scanId)
    await runner.whenIdle()
    expect(events.find((e) => e.type === 'result')).toMatchObject({ problems: 1, unusual: 0, swapped: true })
    expect(resultFile(scanId).lines[0].problemCounts).toEqual({ bars: 1, unusual: 0, swapped: true })
  })

  it('counts a low note on the treble staff as unusual, not as a bar', async () => {
    const scanId = await makeScan(1)
    const r = reading()
    r.staves[0].measures[0].voices[0].items = [{ kind: 'note', pitches: ['C2'], start: 0, duration: 3 }]
    let calls = 0
    const { runner, events } = setup(async () => {
      calls++
      return answer(r)
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(1)
    expect(events.find((e) => e.type === 'result')).toMatchObject({ problems: 0, unusual: 1, swapped: false })
    expect(resultFile(scanId).lines[0].problems).toHaveLength(1)
  })

  it('leaves out the counting sentence when no bar problem is asked about', async () => {
    const scanId = await makeScan(1)
    const r = reading()
    r.clef = { treble: 'bass', bass: 'treble' }
    const prompts: string[] = []
    const { runner } = setup(async (o) => {
      prompts.push(o.stdin)
      return answer(r)
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('Read the line again carefully.')
    expect(prompts[1]).not.toContain('count the beats')
  })

  it('does not use up the failure attempts: a failed first call still gets its second try, then the check', async () => {
    const scanId = await makeScan(1)
    let calls = 0
    const { runner } = setup(async () => {
      calls++
      if (calls === 1) return exited('', 1)
      return answer(calls === 2 ? shortBar() : reading())
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(calls).toBe(3)
    expect(resultFile(scanId).lines[0]).toMatchObject({ status: 'ok', attempts: 2 })
    expect(resultFile(scanId).lines[0].problems ?? []).toEqual([])
  })
})

describe('with the fake claude program', () => {
  const { run: viaFake, locate: fakeLocate } = fakeClaudeTools(FAKE)

  it('reads two lines through a real process, chains the measure numbers and saves a valid file', async () => {
    const scanId = await makeScan(2)
    const { runner, events } = setup(viaFake, { locate: fakeLocate, env: { ...process.env } })
    expect(await runner.start(scanId)).toMatchObject({ ok: true, toRead: 2 })
    await runner.whenIdle()
    const lines = resultFile(scanId).lines
    expect(lines.map((l) => l.status)).toEqual(['ok', 'ok'])
    expect(lines.map((l) => l.reading?.startMeasure)).toEqual([1, 3])
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'done' })
    expect(readdirSync(tmpRoot)).toEqual([])
  })

  it('records a line the fake fails on, and a later start with redo reads it', async () => {
    const scanId = await makeScan(2)
    const control = join(root, 'control.json')
    writeFileSync(control, JSON.stringify({ failMeasure: 3 }))
    const env = { ...process.env, FAKE_CLAUDE_CONTROL: control }
    const a = setup(viaFake, { locate: fakeLocate, env })
    await a.runner.start(scanId)
    await a.runner.whenIdle()
    expect(resultFile(scanId).lines.map((l) => l.status)).toEqual(['ok', 'failed'])
    writeFileSync(control, '{}')
    const b = setup(viaFake, { locate: fakeLocate, env })
    expect(await b.runner.start(scanId, { redo: true })).toMatchObject({ ok: true, toRead: 1 })
    await b.runner.whenIdle()
    expect(resultFile(scanId).lines.map((l) => l.status)).toEqual(['ok', 'ok'])
  })

  it('shows no problem for a line whose first answer was a short bar (second look gets it right)', async () => {
    const scanId = await makeScan(1)
    const control = join(root, 'control.json')
    const callLog = join(root, 'calls.log')
    writeFileSync(control, JSON.stringify({ shortBarFirst: true, callLog }))
    const { runner } = setup(viaFake, {
      locate: fakeLocate,
      env: { ...process.env, FAKE_CLAUDE_CONTROL: control }
    })
    await runner.start(scanId)
    await runner.whenIdle()
    expect(readFileSync(callLog, 'utf8').trim().split('\n')).toEqual(['short', 'good'])
    const line = resultFile(scanId).lines[0]
    expect(line.status).toBe('ok')
    expect(line.problems ?? []).toEqual([])
  })

  it('times a hanging call out and goes on', async () => {
    const scanId = await makeScan(1)
    const control = join(root, 'control.json')
    writeFileSync(control, JSON.stringify({ mode: 'hang' }))
    const { runner } = setup(viaFake, {
      locate: fakeLocate,
      env: { ...process.env, FAKE_CLAUDE_CONTROL: control },
      timeoutMs: 400
    })
    await runner.start(scanId)
    await runner.whenIdle()
    const entry = resultFile(scanId).lines[0]
    expect(entry).toMatchObject({ status: 'failed', attempts: 2 })
    expect(entry.error).toMatch(/time|answer/i)
    expect(readdirSync(tmpRoot)).toEqual([])
  }, 30000)
})
