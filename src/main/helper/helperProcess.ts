import { spawn as nodeSpawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

// Runs the bundled Python helper and talks to it in JSON lines (see docs/plans/phase-4/python-helper.md).
// Safety rules kept here:
//  - never a shell: an argument list only
//  - a clean environment: the parent's environment (keys, tokens, Claude credentials) is never passed
//  - a bad line from the helper is dropped with a log line and never crashes the app

const MAX_LINE_BYTES = 1024 * 1024
const DEFAULT_TIMEOUT_MS = 30_000
const STOP_GRACE_MS = 2000
const RESTART_WINDOW_MS = 60_000
const MAX_STARTS_IN_WINDOW = 4 // the first start and 3 restarts

export const MSG_KEEPS_STOPPING = 'The video helper keeps stopping.'
const MSG_STOPPED = 'The video helper stopped before it could answer.'
const MSG_NOT_STARTED = 'The video helper could not be started.'
const MSG_TIMEOUT = 'The video helper took too long to answer.'
const MSG_CANCELLED = 'The request was cancelled.'

interface Readable {
  on(event: 'data', listener: (chunk: Buffer | string) => void): unknown
}

// The small part of a child process this module uses (so tests can fake it).
export interface HelperChild {
  stdin: {
    write(data: string): unknown
    end(): unknown
    on(event: 'error', listener: (e: Error) => void): unknown
  } | null
  stdout: Readable | null
  stderr: Readable | null
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown
  on(event: 'error', listener: (e: Error) => void): unknown
  kill(signal?: string): unknown
}

export interface HelperSpawnOptions {
  shell: false
  cwd: string
  env: Record<string, string>
  stdio: ['pipe', 'pipe', 'pipe']
  windowsHide: true
}

export type SpawnFn = (command: string, args: string[], options: HelperSpawnOptions) => HelperChild

export interface RequestOptions {
  timeoutMs?: number
  onProgress?: (fraction: number, note?: string) => void
  signal?: AbortSignal
}

export interface Helper {
  request(cmd: string, args: Record<string, unknown>, options?: RequestOptions): Promise<unknown>
  stop(): Promise<void>
  isRunning(): boolean
}

export interface HelperOptions {
  pythonPath: string
  scriptPath: string
  spawn?: SpawnFn
  log?: (message: string) => void
  parentEnv?: Record<string, string | undefined>
  now?: () => number
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (e: Error) => void
  onProgress?: (fraction: number, note?: string) => void
  cleanup: () => void
}

const defaultSpawn: SpawnFn = (command, args, options) =>
  nodeSpawn(command, args, options) as unknown as HelperChild

// Only what Python needs. SYSTEMROOT is needed on Windows for sockets and DLL loading.
function cleanEnv(parent: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = {}
  const key = Object.keys(parent).find((k) => k.toLowerCase() === 'systemroot')
  if (key && parent[key]) env.SYSTEMROOT = parent[key] as string
  env.PYTHONIOENCODING = 'utf-8'
  env.PYTHONUNBUFFERED = '1'
  env.PYTHONDONTWRITEBYTECODE = '1'
  return env
}

function folderOf(file: string): string {
  const i = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'))
  return i > 0 ? file.slice(0, i) : '.'
}

export function createHelper(options: HelperOptions): Helper {
  const spawn = options.spawn ?? defaultSpawn
  const log = options.log ?? ((m: string) => console.warn(m))
  const now = options.now ?? Date.now
  const pending = new Map<number, Pending>()
  let child: HelperChild | null = null
  let starts: number[] = []
  let nextId = 1
  let stopWaiters: Array<() => void> = []
  let killTimer: NodeJS.Timeout | undefined

  function failAll(message: string): void {
    const waiting = [...pending.values()]
    pending.clear()
    for (const p of waiting) {
      p.cleanup()
      p.reject(new Error(message))
    }
  }

  function onChildGone(gone: HelperChild, message: string): void {
    if (child !== gone) return
    child = null
    if (killTimer) clearTimeout(killTimer)
    killTimer = undefined
    failAll(message)
    const waiters = stopWaiters
    stopWaiters = []
    for (const w of waiters) w()
  }

  function handleLine(line: string): void {
    let msg: unknown
    try {
      msg = JSON.parse(line)
    } catch {
      log(`The video helper printed something that is not a protocol line (${line.length} characters).`)
      return
    }
    if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) {
      log('The video helper printed a line that is not a protocol message.')
      return
    }
    const m = msg as Record<string, unknown>
    if (typeof m.id !== 'number') {
      log('The video helper printed a message without an id.')
      return
    }
    const p = pending.get(m.id)
    if (!p) return // late or unknown: ignore
    if (typeof m.progress === 'number') {
      try {
        p.onProgress?.(m.progress, typeof m.note === 'string' ? m.note : undefined)
      } catch {
        log('A progress listener failed; the request goes on.')
      }
      return
    }
    if (m.ok === true) {
      pending.delete(m.id)
      p.cleanup()
      p.resolve(m.result)
    } else if (m.ok === false) {
      pending.delete(m.id)
      p.cleanup()
      p.reject(new Error(typeof m.error === 'string' ? m.error : 'The video helper reported an error.'))
    }
  }

  function readerFor(): (chunk: Buffer | string) => void {
    const decoder = new StringDecoder('utf8')
    let buffer = ''
    let dropping = false
    return (chunk) => {
      let text = typeof chunk === 'string' ? chunk : decoder.write(chunk)
      while (text.length > 0) {
        const nl = text.indexOf('\n')
        if (dropping) {
          if (nl < 0) return
          dropping = false
          text = text.slice(nl + 1)
          continue
        }
        if (nl < 0) {
          buffer += text
          if (Buffer.byteLength(buffer) > MAX_LINE_BYTES) {
            log('The video helper sent a line over 1 MB; it was dropped.')
            buffer = ''
            dropping = true
          }
          return
        }
        const line = buffer + text.slice(0, nl)
        buffer = ''
        text = text.slice(nl + 1)
        if (Buffer.byteLength(line) > MAX_LINE_BYTES) {
          log('The video helper sent a line over 1 MB; it was dropped.')
          continue
        }
        if (line.trim() !== '') handleLine(line)
      }
    }
  }

  function start(): HelperChild {
    const t = now()
    starts = starts.filter((s) => t - s < RESTART_WINDOW_MS)
    if (starts.length >= MAX_STARTS_IN_WINDOW) throw new Error(MSG_KEEPS_STOPPING)
    starts.push(t)
    let c: HelperChild
    try {
      c = spawn(options.pythonPath, ['-I', '-B', options.scriptPath], {
        shell: false,
        cwd: folderOf(options.scriptPath),
        env: cleanEnv(options.parentEnv ?? process.env),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      })
    } catch {
      throw new Error(MSG_NOT_STARTED)
    }
    child = c
    c.stdout?.on('data', readerFor())
    c.stderr?.on('data', () => {})
    c.stdin?.on('error', () => {})
    c.on('error', () => onChildGone(c, MSG_NOT_STARTED))
    c.on('exit', () => onChildGone(c, MSG_STOPPED))
    return c
  }

  function request(
    cmd: string,
    args: Record<string, unknown>,
    opts: RequestOptions = {}
  ): Promise<unknown> {
    if (opts.signal?.aborted) return Promise.reject(new Error(MSG_CANCELLED))
    let target: HelperChild
    try {
      target = child ?? start()
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(MSG_NOT_STARTED))
    }
    const id = nextId++
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pending.delete(id)) {
          cleanup()
          reject(new Error(MSG_TIMEOUT))
        }
      }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      const onAbort = (): void => {
        if (pending.delete(id)) {
          cleanup()
          reject(new Error(MSG_CANCELLED))
        }
      }
      function cleanup(): void {
        clearTimeout(timer)
        opts.signal?.removeEventListener('abort', onAbort)
      }
      pending.set(id, { resolve, reject, onProgress: opts.onProgress, cleanup })
      opts.signal?.addEventListener('abort', onAbort, { once: true })
      try {
        target.stdin?.write(JSON.stringify({ id, cmd, args }) + '\n')
      } catch {
        if (pending.delete(id)) {
          cleanup()
          reject(new Error(MSG_STOPPED))
        }
      }
    })
  }

  function stop(): Promise<void> {
    const c = child
    if (!c) return Promise.resolve()
    return new Promise<void>((resolve) => {
      stopWaiters.push(resolve)
      if (killTimer) return
      try {
        c.stdin?.write(JSON.stringify({ id: 0, cmd: 'quit', args: {} }) + '\n')
        c.stdin?.end()
      } catch {
        // the kill below still ends it
      }
      killTimer = setTimeout(() => {
        try {
          c.kill('SIGKILL')
        } catch {
          // already gone
        }
      }, STOP_GRACE_MS)
    })
  }

  return { request, stop, isRunning: () => child !== null }
}
