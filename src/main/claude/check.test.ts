import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { checkClaude, classifyProblem } from './check'
import { runClaude, type RunOptions, type RunResult } from './run'

const FAKE = fileURLToPath(new URL('./fakeClaude.mjs', import.meta.url))
const located = { found: true as const, path: 'C:\\Tools\\claude.exe', kind: 'exe' as const }

function result(over: Partial<RunResult>): RunResult {
  return { outcome: 'exited', exitCode: 0, stdout: '', stderr: '', errorText: '', ...over }
}

function envelope(fields: Record<string, unknown>): string {
  return JSON.stringify({ type: 'result', is_error: false, result: '', ...fields })
}

describe('checkClaude', () => {
  it('says not-installed when nothing is found, and never starts anything', async () => {
    let started = false
    const r = await checkClaude({
      locate: () => ({ found: false, reason: 'Claude Code was not found on this PC.' }),
      run: async () => {
        started = true
        return result({})
      }
    })
    expect(r.status).toBe('not-installed')
    expect(r.text).toMatch(/install Claude Code/i)
    expect(started).toBe(false)
  })

  it('says ready when the tiny question is answered', async () => {
    const r = await checkClaude({
      locate: () => located,
      run: async () => result({ stdout: envelope({ result: 'ok' }) })
    })
    expect(r).toMatchObject({ status: 'ready', path: located.path })
    expect(r.text).toBe('Claude Code is ready.')
  })

  it('says not-signed-in for a 401 answer', async () => {
    const r = await checkClaude({
      locate: () => located,
      run: async () =>
        result({
          exitCode: 1,
          stdout: envelope({ is_error: true, api_error_status: 401, result: 'Not logged in' })
        })
    })
    expect(r.status).toBe('not-signed-in')
    expect(r.text).toMatch(/sign in/i)
  })

  it('says limit for a 429 answer', async () => {
    const r = await checkClaude({
      locate: () => located,
      run: async () =>
        result({
          exitCode: 1,
          stdout: envelope({ is_error: true, api_error_status: 429, result: 'busy' })
        })
    })
    expect(r.status).toBe('limit')
    expect(r.text).toMatch(/limit/i)
  })

  it('says not-installed when the program cannot start', async () => {
    const r = await checkClaude({
      locate: () => located,
      run: async () => result({ outcome: 'spawn-error', exitCode: null, errorText: 'spawn ENOENT' })
    })
    expect(r.status).toBe('not-installed')
  })

  it('says unknown on a timeout, with plain text and no raw output', async () => {
    const r = await checkClaude({
      locate: () => located,
      run: async () => result({ outcome: 'timeout', exitCode: null })
    })
    expect(r.status).toBe('unknown')
    expect(r.text).toMatch(/did not answer/i)
  })

  it('says unknown on text that is not JSON', async () => {
    const r = await checkClaude({
      locate: () => located,
      run: async () => result({ stdout: 'garbage' })
    })
    expect(r.status).toBe('unknown')
  })

  it('does not pass the prompt or picture in the arguments', async () => {
    let seen: RunOptions | undefined
    await checkClaude({
      locate: () => located,
      run: async (o) => {
        seen = o
        return result({ stdout: envelope({ result: 'ok' }) })
      }
    })
    expect(seen?.stdin).toBe('Reply with the word ok')
    expect(seen?.args.join(' ')).not.toMatch(/Reply with/)
    expect(seen?.args).toContain('-p')
  })

  it('gives Claude no tools at all, and none of Bar\'s own settings, servers or commands', async () => {
    let seen: RunOptions | undefined
    await checkClaude({
      locate: () => located,
      run: async (o) => {
        seen = o
        return result({ stdout: envelope({ result: 'ok' }) })
      }
    })
    expect(seen?.args).toEqual([
      '-p',
      '--output-format',
      'json',
      '--no-session-persistence',
      '--permission-mode',
      'dontAsk',
      '--tools',
      '',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--setting-sources',
      'project'
    ])
  })

  it('runs in a private empty folder (not the shared temp folder) and removes it afterwards', async () => {
    let cwd = ''
    let contents: string[] = ['unset']
    await checkClaude({
      locate: () => located,
      run: async (o) => {
        cwd = o.cwd
        contents = readdirSync(o.cwd)
        return result({ stdout: envelope({ result: 'ok' }) })
      }
    })
    expect(cwd).not.toBe('')
    expect(cwd).not.toBe(tmpdir())
    expect(contents).toEqual([])
    expect(existsSync(cwd)).toBe(false)
  })

  it('refuses an unsafe shim up front when the scan arguments would not be safe', async () => {
    let started = false
    const r = await checkClaude({
      locate: () => ({ found: true, path: 'C:\\npm\\claude.cmd', kind: 'shim' }),
      platform: 'win32',
      scanArgs: ['-p', '--json-schema', '{"a":1}'],
      run: async () => {
        started = true
        return result({})
      }
    })
    expect(r.status).toBe('unknown')
    expect(r.text).toBe("This copy of Claude Code can't be used for scanning. Install Claude Code from its official page (the Windows installer, not npm), then try again.")
    expect(started).toBe(false)
  })

  it('works end to end with the fake program', async () => {
    const r = await checkClaude({
      locate: () => ({ found: true, path: process.execPath, kind: 'exe' }),
      run: (o) => runClaude({ ...o, command: process.execPath, args: [FAKE, ...o.args] })
    })
    expect(r.status).toBe('ready')
  })

  it('does the fake not-signed-in and limit answers end to end', async () => {
    const run = (word: string) => (o: RunOptions) =>
      runClaude({ ...o, command: process.execPath, args: [FAKE], stdin: word })
    const a = await checkClaude({
      locate: () => ({ found: true, path: process.execPath, kind: 'exe' }),
      run: run('notsignedin')
    })
    const b = await checkClaude({
      locate: () => ({ found: true, path: process.execPath, kind: 'exe' }),
      run: run('limit')
    })
    expect(a.status).toBe('not-signed-in')
    expect(b.status).toBe('limit')
  })
})

describe('classifyProblem', () => {
  it('uses the status number first', () => {
    expect(classifyProblem(401, 'whatever')).toBe('not-signed-in')
    expect(classifyProblem(429, 'whatever')).toBe('limit')
  })

  it('falls back to the words', () => {
    expect(classifyProblem(null, 'Not logged in · Please run /login')).toBe('not-signed-in')
    expect(classifyProblem(null, 'Claude usage limit reached')).toBe('limit')
    expect(classifyProblem(null, 'something else')).toBe('unknown')
  })
})
