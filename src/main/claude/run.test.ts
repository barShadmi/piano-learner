import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildSpawnPlan,
  cleanEnvironment,
  killTreeCommand,
  parseEnvelope,
  runClaude
} from './run'

const FAKE = fileURLToPath(new URL('./fakeClaude.mjs', import.meta.url))
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'run-claude-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function call(stdin: string, extra: Record<string, unknown> = {}) {
  return runClaude({
    command: process.execPath,
    args: [FAKE],
    stdin,
    cwd: dir,
    timeoutMs: 10000,
    ...extra
  })
}

// A killed process that is waiting to be cleaned up (a zombie) counts as gone.
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch {
    return false
  }
  try {
    return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'))
  } catch {
    return true
  }
}

describe('runClaude', () => {
  it('sends the prompt on stdin and collects the answer', async () => {
    const r = await call('read line-001-01.png')
    expect(r.outcome).toBe('exited')
    expect(r.exitCode).toBe(0)
    expect(parseEnvelope(r.stdout).ok).toBe(true)
  })

  it('reports a nonzero exit with the output it had', async () => {
    const r = await call('read fail.png')
    expect(r.outcome).toBe('exited')
    expect(r.exitCode).toBe(1)
    expect(r.errorText).toBe('fake claude failed on purpose')
  })

  it('keeps only the first 200 characters of an error', async () => {
    const r = await runClaude({
      command: process.execPath,
      args: ['-e', "process.stderr.write('e'.repeat(500)); process.exit(2)"],
      stdin: '',
      cwd: dir,
      timeoutMs: 10000
    })
    expect(r.errorText.length).toBe(200)
  })

  it('kills the process and its child when the time is up', async () => {
    const pidFile = join(dir, 'pids.json')
    const r = await call('hang', { timeoutMs: 700, env: { ...process.env, FAKE_CLAUDE_PIDFILE: pidFile } })
    expect(r.outcome).toBe('timeout')
    const pids = JSON.parse(readFileSync(pidFile, 'utf8')) as { self: number; child: number }
    await new Promise((res) => setTimeout(res, 300))
    expect(alive(pids.self)).toBe(false)
    expect(alive(pids.child)).toBe(false)
  })

  it('stops when the abort signal fires', async () => {
    const ctl = new AbortController()
    setTimeout(() => ctl.abort(), 400)
    const r = await call('hang', { signal: ctl.signal })
    expect(r.outcome).toBe('aborted')
  })

  it('does not start at all when already aborted', async () => {
    const ctl = new AbortController()
    ctl.abort()
    const r = await call('read line-001-01.png', { signal: ctl.signal })
    expect(r.outcome).toBe('aborted')
    expect(r.stdout).toBe('')
  })

  it('stops a run that prints more than 5 MB', async () => {
    const r = await call('huge')
    expect(r.outcome).toBe('too-large')
    expect(r.stdout.length).toBeLessThanOrEqual(5 * 1024 * 1024)
  })

  it('reports a program that cannot start', async () => {
    const r = await runClaude({
      command: join(dir, 'missing-claude'),
      args: [],
      stdin: '',
      cwd: dir,
      timeoutMs: 5000
    })
    expect(r.outcome).toBe('spawn-error')
    expect(r.errorText).toMatch(/ENOENT/)
  })

  it('refuses to start a .cmd file directly', async () => {
    const r = await runClaude({
      command: 'C:\\npm\\claude.cmd',
      args: [],
      stdin: '',
      cwd: dir,
      timeoutMs: 5000
    })
    expect(r.outcome).toBe('spawn-error')
    expect(r.errorText).toMatch(/shim/)
  })

  it('never lets an API key or similar variable reach the program', async () => {
    const r = await call('envcheck', {
      env: {
        ...process.env,
        ANTHROPIC_API_KEY: 'sk-test-1',
        ANTHROPIC_AUTH_TOKEN: 'tok',
        OPENAI_API_KEY: 'sk-test-2',
        MY_SECRET_KEY: 'x'
      }
    })
    const env = parseEnvelope(r.stdout)
    expect(env.ok).toBe(true)
    if (env.ok) expect(JSON.parse(env.result)).toEqual([])
  })
})

describe('cleanEnvironment', () => {
  it('removes key-like and routing variables and keeps the rest', () => {
    const out = cleanEnvironment({
      PATH: '/bin',
      HOME: '/home/bar',
      ANTHROPIC_API_KEY: 'a',
      anthropic_api_key: 'b',
      ANTHROPIC_AUTH_TOKEN: 'c',
      ANTHROPIC_BASE_URL: 'http://evil',
      CLAUDE_CODE_OAUTH_TOKEN: 'd',
      CLAUDE_CODE_USE_BEDROCK: '1',
      AWS_SECRET_ACCESS_KEY: 'e',
      GITHUB_TOKEN: 'f',
      DB_PASSWORD: 'g',
      MY_APIKEY: 'h'
    })
    expect(out).toEqual({ PATH: '/bin', HOME: '/home/bar' })
  })

  it('leaves out variables with no value', () => {
    expect(cleanEnvironment({ A: undefined, B: 'x' })).toEqual({ B: 'x' })
  })
})

describe('buildSpawnPlan', () => {
  const safeArgs = ['-p', '--output-format', 'json', '--model', 'opus']

  it('runs an exe directly with the same arguments', () => {
    expect(
      buildSpawnPlan({ path: 'C:\\Tools\\claude.exe', kind: 'exe' }, safeArgs, 'win32', {})
    ).toEqual({ ok: true, command: 'C:\\Tools\\claude.exe', args: safeArgs })
  })

  it('runs a shim through cmd.exe with one verbatim command line', () => {
    const plan = buildSpawnPlan(
      { path: 'C:\\Program Files\\npm\\claude.cmd', kind: 'shim' },
      safeArgs,
      'win32',
      { SystemRoot: 'D:\\Win' }
    )
    expect(plan).toEqual({
      ok: true,
      command: 'D:\\Win\\System32\\cmd.exe',
      args: ['/d', '/s', '/c', '""C:\\Program Files\\npm\\claude.cmd" -p --output-format json --model opus"'],
      windowsVerbatimArguments: true
    })
  })

  it('uses C:\\Windows when SystemRoot is missing, relative or has no drive', () => {
    for (const env of [{}, { SystemRoot: 'win' }, { SystemRoot: '\\Windows' }, { SystemRoot: '..\\x' }]) {
      const plan = buildSpawnPlan({ path: 'C:\\npm\\claude.cmd', kind: 'shim' }, safeArgs, 'win32', env)
      expect(plan).toMatchObject({ ok: true, command: 'C:\\Windows\\System32\\cmd.exe' })
    }
  })

  it('ignores ComSpec and never uses a bare cmd.exe name', () => {
    const plan = buildSpawnPlan({ path: 'C:\\npm\\claude.cmd', kind: 'shim' }, safeArgs, 'win32', {
      ComSpec: 'C:\\evil\\cmd.exe'
    })
    expect(plan).toMatchObject({ ok: true, command: 'C:\\Windows\\System32\\cmd.exe' })
  })

  it('reads SystemRoot whatever its letter case is', () => {
    const plan = buildSpawnPlan({ path: 'C:\\npm\\claude.cmd', kind: 'shim' }, safeArgs, 'win32', {
      SYSTEMROOT: 'E:\\W'
    })
    expect(plan).toMatchObject({ command: 'E:\\W\\System32\\cmd.exe' })
  })

  it('refuses a shim when an argument has characters cmd could misread', () => {
    for (const bad of ['{"a":1}', 'a b', 'a&b', 'a|b', '%PATH%', 'a^b', '', 'a"b', 'x>y']) {
      const plan = buildSpawnPlan({ path: 'C:\\npm\\claude.cmd', kind: 'shim' }, ['-p', bad], 'win32', {})
      expect(plan.ok, bad).toBe(false)
    }
  })

  it('refuses a shim whose own path has cmd special characters', () => {
    for (const p of ['C:\\a&b\\claude.cmd', 'C:\\%X%\\claude.cmd', 'C:\\a"b\\claude.cmd', '\\\\host\\x\\claude.cmd']) {
      const plan = buildSpawnPlan({ path: p, kind: 'shim' }, ['-p'], 'win32', {})
      expect(plan.ok, p).toBe(false)
    }
  })

  it('explains the refusal in plain words', () => {
    const plan = buildSpawnPlan({ path: 'C:\\npm\\claude.cmd', kind: 'shim' }, ['a b'], 'win32', {})
    if (plan.ok) throw new Error('should refuse')
    expect(plan.reason).toBe(
      "This copy of Claude Code can't be used for scanning. Install Claude Code from its official page (the Windows installer, not npm), then try again."
    )
  })
})

describe('killTreeCommand', () => {
  it('uses taskkill with a fixed argument list on Windows', () => {
    expect(killTreeCommand(1234, 'win32', { SystemRoot: 'D:\\Win' })).toEqual({
      command: 'D:\\Win\\System32\\taskkill.exe',
      args: ['/pid', '1234', '/T', '/F']
    })
  })

  it('uses the full path to taskkill.exe, never a bare name, even with a bad SystemRoot', () => {
    expect(killTreeCommand(1, 'win32', { SystemRoot: 'relative' })?.command).toBe(
      'C:\\Windows\\System32\\taskkill.exe'
    )
  })

  it('uses no helper program elsewhere', () => {
    expect(killTreeCommand(1234, 'linux')).toBeNull()
  })
})

describe('parseEnvelope', () => {
  it('reads a good answer', () => {
    const r = parseEnvelope(
      JSON.stringify({ is_error: false, result: 'ok', structured_output: { a: 1 }, total_cost_usd: 0.1 })
    )
    expect(r).toEqual({ ok: true, result: 'ok', structuredOutput: { a: 1 }, costUsd: 0.1 })
  })

  it('reads an error answer', () => {
    const r = parseEnvelope(
      JSON.stringify({ is_error: true, result: 'Not logged in', api_error_status: 401 })
    )
    expect(r).toEqual({ ok: false, text: 'Not logged in', apiStatus: 401 })
  })

  it('rejects text that is not JSON, and JSON that is not an envelope', () => {
    expect(parseEnvelope('nope').ok).toBe(false)
    expect(parseEnvelope('[1]').ok).toBe(false)
    expect(parseEnvelope('{"type":"x"}').ok).toBe(false)
  })
})
