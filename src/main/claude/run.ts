import { spawn } from 'node:child_process'

// Starts the `claude` program. Safety rules kept here:
//  - never a shell: spawn with shell:false and an argument list
//  - the prompt goes in on standard input, never into a command string
//  - key-like environment variables are removed, so an API key can never be used
//  - nothing is logged; at most the first 200 characters of an error are handed back

export const MAX_OUTPUT_BYTES = 5 * 1024 * 1024
const MAX_STDERR_BYTES = 64 * 1024
const MAX_ERROR_TEXT = 200
const KILL_GRACE_MS = 3000

export const SHIM_REFUSAL =
  "This copy of Claude Code can't be used for scanning. Install Claude Code with the Windows installer from its official page, then try again."

export interface RunOptions {
  command: string
  args: string[]
  stdin: string
  cwd: string
  timeoutMs: number
  signal?: AbortSignal
  env?: Record<string, string | undefined>
  windowsVerbatimArguments?: boolean
}

export type RunOutcome = 'exited' | 'timeout' | 'aborted' | 'too-large' | 'spawn-error'

export interface RunResult {
  outcome: RunOutcome
  exitCode: number | null
  stdout: string
  stderr: string
  // First 200 characters of what went wrong. Empty when there is nothing to say.
  errorText: string
}

const SECRET_LIKE = /API_?KEY|TOKEN|SECRET|PASSW|CREDENTIAL/i
const ROUTING = /^ANTHROPIC_|^CLAUDE_CODE_(USE_|OAUTH)/i

export function cleanEnvironment(
  env: Record<string, string | undefined>
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (SECRET_LIKE.test(name) || ROUTING.test(name)) continue
    out[name] = value
  }
  return out
}

export type Platform = NodeJS.Platform

// The helper that ends a whole process tree on Windows. Elsewhere the group is killed directly.
export function killTreeCommand(
  pid: number,
  platform: Platform,
  env: Record<string, string | undefined> = process.env
): { command: string; args: string[] } | null {
  if (platform !== 'win32') return null
  return {
    command: `${systemRoot(env)}\\System32\\taskkill.exe`,
    args: ['/pid', String(pid), '/T', '/F']
  }
}

// The Windows folder, from the environment, only if it is an absolute path with a drive letter.
// Programs are started by full path so a look-alike in the current folder or PATH is never run.
function systemRoot(env: Record<string, string | undefined>): string {
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'systemroot')
  const value = key ? env[key]?.replace(/[\\/]+$/, '') : undefined
  return value && /^[A-Za-z]:\\[A-Za-z0-9 _.()\\-]*$/.test(value) && !/\.\./.test(value)
    ? value
    : 'C:\\Windows'
}

function killTree(pid: number | undefined): void {
  if (pid === undefined) return
  const helper = killTreeCommand(pid, process.platform)
  try {
    if (helper) {
      const k = spawn(helper.command, helper.args, { shell: false, windowsHide: true, stdio: 'ignore' })
      k.on('error', () => {})
    } else {
      process.kill(-pid, 'SIGKILL')
    }
  } catch {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // already gone
    }
  }
}

export type SpawnPlan =
  | { ok: true; command: string; args: string[]; windowsVerbatimArguments?: boolean }
  | { ok: false; reason: string }

const SAFE_SHIM_ARG = /^[A-Za-z0-9_.:\\/=+-]+$/
const SAFE_SHIM_PATH = /^[A-Za-z]:\\[A-Za-z0-9 _.()\\-]+$/

// How to start the located program. An exe is started directly. A .cmd shim can only go through
// cmd.exe, so it is allowed only when the shim path and every argument use plain characters that
// cmd.exe cannot misread. Otherwise it is refused (no guessing at quoting).
export function buildSpawnPlan(
  located: { path: string; kind: 'exe' | 'shim' },
  args: string[],
  platform: Platform,
  env: Record<string, string | undefined>
): SpawnPlan {
  if (located.kind === 'exe' || platform !== 'win32') {
    return { ok: true, command: located.path, args }
  }
  if (!SAFE_SHIM_PATH.test(located.path) || !args.every((a) => SAFE_SHIM_ARG.test(a))) {
    return { ok: false, reason: SHIM_REFUSAL }
  }
  const command = `${systemRoot(env)}\\System32\\cmd.exe`
  return {
    ok: true,
    command,
    args: ['/d', '/s', '/c', `""${located.path}" ${args.join(' ')}"`],
    windowsVerbatimArguments: true
  }
}

export type Envelope =
  | { ok: true; result: string; structuredOutput: unknown; costUsd: number | null }
  | { ok: false; text: string; apiStatus: number | null }

// The answer of `claude -p --output-format json`: one JSON object with is_error, result,
// structured_output (when a schema was given), api_error_status, total_cost_usd, ...
export function parseEnvelope(stdout: string): Envelope {
  const unreadable: Envelope = {
    ok: false,
    text: 'Claude Code did not return an answer the app could read.',
    apiStatus: null
  }
  let data: unknown
  try {
    data = JSON.parse(stdout)
  } catch {
    return unreadable
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return unreadable
  const d = data as Record<string, unknown>
  if (typeof d.is_error !== 'boolean') return unreadable
  const result = typeof d.result === 'string' ? d.result : ''
  const apiStatus = typeof d.api_error_status === 'number' ? d.api_error_status : null
  const succeeded = !d.is_error && (d.subtype === undefined || d.subtype === 'success')
  if (!succeeded) {
    const text = result || (typeof d.subtype === 'string' ? d.subtype : 'Claude Code reported an error.')
    return { ok: false, text: text.slice(0, MAX_ERROR_TEXT), apiStatus }
  }
  return {
    ok: true,
    result,
    structuredOutput: d.structured_output,
    costUsd: typeof d.total_cost_usd === 'number' ? d.total_cost_usd : null
  }
}

export function runClaude(options: RunOptions): Promise<RunResult> {
  const empty = (outcome: RunOutcome, errorText = ''): RunResult => ({
    outcome,
    exitCode: null,
    stdout: '',
    stderr: '',
    errorText: errorText.slice(0, MAX_ERROR_TEXT)
  })

  if (options.signal?.aborted) return Promise.resolve(empty('aborted'))
  if (/\.(cmd|bat)$/i.test(options.command)) {
    return Promise.resolve(
      empty('spawn-error', 'A .cmd shim cannot be started directly; use the standard install.')
    )
  }

  return new Promise<RunResult>((resolve) => {
    const out: Buffer[] = []
    const err: Buffer[] = []
    let outBytes = 0
    let errBytes = 0
    let outcome: RunOutcome | null = null
    let finished = false
    let grace: NodeJS.Timeout | undefined

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(options.command, options.args, {
        shell: false,
        cwd: options.cwd,
        env: cleanEnvironment(options.env ?? process.env),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        windowsVerbatimArguments: options.windowsVerbatimArguments === true
      })
    } catch (e) {
      resolve(empty('spawn-error', e instanceof Error ? e.message : 'Could not start Claude Code.'))
      return
    }

    const finish = (exitCode: number | null, spawnError?: string): void => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      if (grace) clearTimeout(grace)
      options.signal?.removeEventListener('abort', onAbort)
      const stderr = Buffer.concat(err).toString('utf8')
      resolve({
        outcome: outcome ?? 'exited',
        exitCode,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr,
        errorText: (spawnError ?? (outcome === null ? stderr.trim() : '')).slice(0, MAX_ERROR_TEXT)
      })
    }

    const stop = (why: RunOutcome): void => {
      if (outcome !== null) return
      outcome = why
      killTree(child.pid)
      grace = setTimeout(() => finish(null), KILL_GRACE_MS)
    }

    function onAbort(): void {
      stop('aborted')
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      if (outcome !== null) return
      const room = MAX_OUTPUT_BYTES - outBytes
      if (chunk.length > room) {
        out.push(chunk.subarray(0, room))
        outBytes = MAX_OUTPUT_BYTES
        stop('too-large')
        return
      }
      out.push(chunk)
      outBytes += chunk.length
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      const room = MAX_STDERR_BYTES - errBytes
      if (room <= 0) return
      err.push(chunk.subarray(0, room))
      errBytes += Math.min(chunk.length, room)
    })
    child.on('error', (e) => {
      outcome = outcome ?? 'spawn-error'
      finish(null, e.message)
    })
    child.on('close', (code) => finish(code))

    child.stdin?.on('error', () => {})
    child.stdin?.end(options.stdin)

    const timer = setTimeout(() => stop('timeout'), options.timeoutMs)
    options.signal?.addEventListener('abort', onAbort, { once: true })
  })
}
