import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHelper, type HelperChild, type SpawnFn } from './helperProcess'

class FakeChild extends EventEmitter {
  written: string[] = []
  ended = false
  killed: string[] = []
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  stdin = {
    write: (s: string): boolean => {
      this.written.push(s)
      return true
    },
    end: (): void => {
      this.ended = true
    },
    on: (): void => {}
  }
  pid = 4321
  kill(signal?: string): boolean {
    this.killed.push(signal ?? 'SIGTERM')
    return true
  }
  // What the program printed on stdout.
  say(text: string): void {
    this.stdout.emit('data', Buffer.from(text, 'utf8'))
  }
  reply(obj: unknown): void {
    this.say(JSON.stringify(obj) + '\n')
  }
  sent(): Array<{ id: number; cmd: string; args: unknown }> {
    return this.written.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  }
  die(code = 1): void {
    this.emit('exit', code, null)
  }
}

function setup(extra: Record<string, unknown> = {}) {
  const children: FakeChild[] = []
  const calls: Array<{ command: string; args: string[]; options: Record<string, unknown> }> = []
  const spawn: SpawnFn = (command, args, options) => {
    const c = new FakeChild()
    children.push(c)
    calls.push({ command, args, options: options as unknown as Record<string, unknown> })
    return c as unknown as HelperChild
  }
  const log = vi.fn()
  const helper = createHelper({
    pythonPath: '/py/python',
    scriptPath: '/app/helper/main.py',
    spawn,
    log,
    parentEnv: { SYSTEMROOT: 'C:\\Windows', ANTHROPIC_API_KEY: 'sk-secret', PATH: '/bin', TOKEN: 'x' },
    ...extra
  })
  return { helper, children, calls, log }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('createHelper', () => {
  it('does not start the process until the first request', () => {
    const { helper, children } = setup()
    expect(children).toHaveLength(0)
    expect(helper.isRunning()).toBe(false)
  })

  it('starts python with safe flags, the helper folder and a clean environment', () => {
    const { helper, calls } = setup()
    void helper.request('ping', {})
    expect(calls).toHaveLength(1)
    const call = calls[0]
    expect(call.command).toBe('/py/python')
    expect(call.args).toEqual(['-I', '-B', '/app/helper/main.py'])
    expect(call.options.shell).toBe(false)
    expect(call.options.cwd).toBe('/app/helper')
    expect(call.options.env).toEqual({
      SYSTEMROOT: 'C:\\Windows',
      PYTHONIOENCODING: 'utf-8',
      PYTHONUNBUFFERED: '1',
      PYTHONDONTWRITEBYTECODE: '1'
    })
    expect(helper.isRunning()).toBe(true)
  })

  it('sends one JSON line and resolves with the result of the reply with the same id', async () => {
    const { helper, children } = setup()
    const p = helper.request('ping', { a: 1 })
    const [first] = children[0].sent()
    expect(children[0].written[0].endsWith('\n')).toBe(true)
    expect(first).toMatchObject({ cmd: 'ping', args: { a: 1 } })
    children[0].reply({ id: first.id, ok: true, result: { pong: true } })
    await expect(p).resolves.toEqual({ pong: true })
  })

  it('matches replies by id when answers arrive out of order', async () => {
    const { helper, children } = setup()
    const a = helper.request('one', {})
    const b = helper.request('two', {})
    const [ra, rb] = children[0].sent()
    children[0].reply({ id: rb.id, ok: true, result: 'B' })
    children[0].reply({ id: ra.id, ok: true, result: 'A' })
    await expect(a).resolves.toBe('A')
    await expect(b).resolves.toBe('B')
    expect(children).toHaveLength(1)
  })

  it('rejects with the helper error sentence on ok:false', async () => {
    const { helper, children } = setup()
    const p = helper.request('nope', {})
    children[0].reply({ id: children[0].sent()[0].id, ok: false, error: 'Unknown command.' })
    await expect(p).rejects.toThrow('Unknown command.')
  })

  it('uses a plain sentence without the word helper when the error has no text', async () => {
    const { helper, children } = setup()
    const p = helper.request('nope', {})
    children[0].reply({ id: children[0].sent()[0].id, ok: false })
    await expect(p).rejects.toThrow('Reading the video stopped. Close PianoLearner, open it again and try once more.')
  })

  it('passes progress lines to onProgress and keeps waiting', async () => {
    const { helper, children } = setup()
    const seen: Array<[number, string | undefined]> = []
    const p = helper.request('long', {}, { onProgress: (f, n) => seen.push([f, n]) })
    const id = children[0].sent()[0].id
    children[0].reply({ id, progress: 0.5, note: 'half' })
    children[0].reply({ id, ok: true, result: 1 })
    await expect(p).resolves.toBe(1)
    expect(seen).toEqual([[0.5, 'half']])
  })

  it('logs an onProgress callback that throws and keeps the request going', async () => {
    const { helper, children, log } = setup()
    const p = helper.request('long', {}, {
      onProgress: () => {
        throw new Error('boom')
      }
    })
    const id = children[0].sent()[0].id
    expect(() => children[0].reply({ id, progress: 0.5, note: 'half' })).not.toThrow()
    expect(log).toHaveBeenCalled()
    children[0].reply({ id, ok: true, result: 2 })
    await expect(p).resolves.toBe(2)
  })

  it('ignores a reply for an unknown id', async () => {
    const { helper, children } = setup()
    const p = helper.request('ping', {})
    children[0].reply({ id: 9999, ok: true, result: 'stray' })
    children[0].reply({ id: children[0].sent()[0].id, ok: true, result: 'mine' })
    await expect(p).resolves.toBe('mine')
  })

  it('times out the late request and stops the helper without writing quit', async () => {
    const { helper, children } = setup()
    const slow = helper.request('slow', {}, { timeoutMs: 1000 })
    const other = helper.request('other', {}, { timeoutMs: 60000 })
    const slowResult = expect(slow).rejects.toThrow('took too long')
    const otherResult = expect(other).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(1001)
    await slowResult
    expect(children[0].ended).toBe(true)
    expect(children[0].sent().map((m) => m.cmd)).not.toContain('quit')
    await vi.advanceTimersByTimeAsync(2001)
    expect(children[0].killed).toEqual(['SIGKILL'])
    children[0].die(null as unknown as number)
    await otherResult
    expect(helper.isRunning()).toBe(false)
  })

  it('rejects when the abort signal fires and drops a late reply', async () => {
    const { helper, children } = setup()
    const ctl = new AbortController()
    const p = helper.request('long', {}, { signal: ctl.signal })
    const id = children[0].sent()[0].id
    const rejected = expect(p).rejects.toThrow('Reading stopped. Press Try again to start over.')
    ctl.abort()
    await rejected
    expect(() => children[0].reply({ id, ok: true, result: 1 })).not.toThrow()
  })

  it('rejects at once when the signal is already aborted', async () => {
    const { helper, children } = setup()
    const ctl = new AbortController()
    ctl.abort()
    await expect(helper.request('x', {}, { signal: ctl.signal })).rejects.toThrow('Reading stopped. Press Try again to start over.')
    expect(children).toHaveLength(0)
  })

  it('rejects every waiting request when the process exits, then starts a fresh one', async () => {
    const { helper, children } = setup()
    const a = helper.request('a', {})
    const b = helper.request('b', {})
    const ra = expect(a).rejects.toThrow('stopped')
    const rb = expect(b).rejects.toThrow('stopped')
    children[0].die(3)
    await ra
    await rb
    expect(helper.isRunning()).toBe(false)
    const c = helper.request('c', {})
    expect(children).toHaveLength(2)
    children[1].reply({ id: children[1].sent()[0].id, ok: true, result: 'again' })
    await expect(c).resolves.toBe('again')
  })

  it('rejects the request when the program cannot be started', async () => {
    const { helper, children } = setup()
    const p = helper.request('a', {})
    const rejected = expect(p).rejects.toThrow('could not be started')
    children[0].emit('error', new Error('spawn ENOENT'))
    await rejected
    expect(helper.isRunning()).toBe(false)
  })

  it('rejects the request when spawn throws', async () => {
    const helper = createHelper({
      pythonPath: 'p',
      scriptPath: '/h/main.py',
      spawn: () => {
        throw new Error('boom')
      },
      log: () => {}
    })
    await expect(helper.request('a', {})).rejects.toThrow('could not be started')
    expect(helper.isRunning()).toBe(false)
  })

  it('refuses after 3 restarts in a minute, and allows again later', async () => {
    const { helper, children } = setup()
    for (let i = 0; i < 4; i++) {
      const p = helper.request('x', {})
      const r = expect(p).rejects.toThrow()
      children[i].die()
      await r
    }
    expect(children).toHaveLength(4)
    await expect(helper.request('x', {})).rejects.toThrow('The video reader keeps stopping. Close PianoLearner and open it again.')
    expect(children).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(61_000)
    void helper.request('x', {}).catch(() => {})
    expect(children).toHaveLength(5)
  })

  it('does not count starts that follow Stop, a timeout or the idle stop as crashes', async () => {
    const { helper, children } = setup()
    // Stop (while working) then try again, six times over.
    for (let i = 0; i < 6; i++) {
      const p = helper.request('x', {})
      const r = expect(p).rejects.toThrow()
      const stopped = helper.stop()
      children[i].die(0)
      await stopped
      await r
    }
    expect(children).toHaveLength(6)
    // A timeout ends the helper too; asking again right after is not a crash.
    const slow = helper.request('slow', {}, { timeoutMs: 1000 })
    const slowResult = expect(slow).rejects.toThrow('took too long')
    await vi.advanceTimersByTimeAsync(1001)
    await slowResult
    children[6].die(0)
    await vi.advanceTimersByTimeAsync(0)
    const again = helper.request('y', {})
    expect(children).toHaveLength(8)
    children[7].reply({ id: children[7].sent()[0].id, ok: true, result: 'fine' })
    await expect(again).resolves.toBe('fine')
  })

  it('still counts a crash that nobody asked for', async () => {
    const { helper, children } = setup()
    for (let i = 0; i < 4; i++) {
      const p = helper.request('x', {})
      const r = expect(p).rejects.toThrow()
      children[i].die(1)
      await r
    }
    await expect(helper.request('x', {})).rejects.toThrow('keeps stopping')
  })

  it('handles a reply split over several chunks and several replies in one chunk', async () => {
    const { helper, children } = setup()
    const a = helper.request('a', {})
    const b = helper.request('b', {})
    const [ra, rb] = children[0].sent()
    const l1 = JSON.stringify({ id: ra.id, ok: true, result: 'A' })
    const l2 = JSON.stringify({ id: rb.id, ok: true, result: 'B' })
    children[0].say(l1.slice(0, 5))
    children[0].say(l1.slice(5) + '\n' + l2 + '\n')
    await expect(a).resolves.toBe('A')
    await expect(b).resolves.toBe('B')
  })

  it('decodes a multi-byte character split between chunks', async () => {
    const { helper, children } = setup()
    const p = helper.request('a', {})
    const id = children[0].sent()[0].id
    const bytes = Buffer.from(JSON.stringify({ id, ok: true, result: 'é' }) + '\n', 'utf8')
    const cut = bytes.indexOf(0xc3) + 1
    children[0].stdout.emit('data', bytes.subarray(0, cut))
    children[0].stdout.emit('data', bytes.subarray(cut))
    await expect(p).resolves.toBe('é')
  })

  it('drops non-JSON lines with a log line and keeps working', async () => {
    const { helper, children, log } = setup()
    const p = helper.request('a', {})
    children[0].say('hello from a stray print\n')
    children[0].say('42\n')
    children[0].say('{"no":"id"}\n')
    expect(log).toHaveBeenCalled()
    children[0].reply({ id: children[0].sent()[0].id, ok: true, result: 'ok' })
    await expect(p).resolves.toBe('ok')
  })

  it('rejects the waiting request at once when a line goes over 1 MB, and keeps working', async () => {
    const { helper, children, log } = setup()
    const p = helper.request('a', {}, { timeoutMs: 3_600_000 })
    const failed = expect(p).rejects.toThrow('That video has too many notes to read. Try a shorter video.')
    children[0].say('x'.repeat(600 * 1024))
    children[0].say('y'.repeat(600 * 1024))
    await failed
    expect(log).toHaveBeenCalled()
    children[0].say('z'.repeat(1000) + '\n')
    const q = helper.request('b', {})
    children[0].reply({ id: children[0].sent()[1].id, ok: true, result: 'after' })
    await expect(q).resolves.toBe('after')
  })

  it('rejects at once for a complete line over 1 MB that arrives in one chunk', async () => {
    const { helper, children, log } = setup()
    const p = helper.request('a', {}, { timeoutMs: 3_600_000 })
    const id = children[0].sent()[0].id
    const failed = expect(p).rejects.toThrow('That video has too many notes to read. Try a shorter video.')
    children[0].say(JSON.stringify({ id, ok: true, result: 'q'.repeat(1024 * 1024 + 10) }) + '\n')
    await failed
    expect(log).toHaveBeenCalled()
  })

  it('does not crash on stderr output', () => {
    const { helper, children } = setup()
    void helper.request('a', {})
    expect(() => children[0].stderr.emit('data', Buffer.from('trace\n'))).not.toThrow()
  })

  it('stop with nothing running asks the program to quit, closes stdin and resolves on exit', async () => {
    const { helper, children } = setup()
    const p = helper.request('a', {})
    children[0].reply({ id: children[0].sent()[0].id, ok: true, result: 1 })
    await p
    const stopped = helper.stop()
    expect(children[0].sent().map((m) => m.cmd)).toContain('quit')
    expect(children[0].ended).toBe(true)
    children[0].die(0)
    await stopped
    expect(children[0].killed).toEqual([])
    expect(helper.isRunning()).toBe(false)
  })

  it('stop during a request ends stdin without quit, so the program sees the end and the request fails', async () => {
    const { helper, children } = setup()
    const p = helper.request('a', {})
    const rejected = expect(p).rejects.toThrow()
    const stopped = helper.stop()
    expect(children[0].sent().map((m) => m.cmd)).toEqual(['a'])
    expect(children[0].ended).toBe(true)
    children[0].die(0)
    await stopped
    await rejected
  })

  it('stop immediately kills at once', async () => {
    const { helper, children } = setup()
    void helper.request('a', {}).catch(() => {})
    const stopped = helper.stop({ immediately: true })
    expect(children[0].killed).toEqual(['SIGKILL'])
    children[0].die(null as unknown as number)
    await stopped
  })

  it('stops itself after 2 minutes with nothing to do, but not while a request runs', async () => {
    const { helper, children } = setup()
    const p = helper.request('a', {}, { timeoutMs: 600_000 })
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(children[0].ended).toBe(false)
    children[0].reply({ id: children[0].sent()[0].id, ok: true, result: 1 })
    await p
    await vi.advanceTimersByTimeAsync(119_000)
    expect(children[0].ended).toBe(false)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(children[0].ended).toBe(true)
    expect(children[0].sent().map((m) => m.cmd)).toContain('quit')
    children[0].die(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(helper.isRunning()).toBe(false)
  })

  it('lowers the helper priority after it starts, and carries on if that fails', () => {
    const setPriority = vi.fn()
    const first = setup({ setPriority })
    void first.helper.request('a', {})
    expect(setPriority).toHaveBeenCalledWith(4321)
    const broken = setup({
      setPriority: () => {
        throw new Error('no')
      }
    })
    expect(() => void broken.helper.request('a', {})).not.toThrow()
    expect(broken.children).toHaveLength(1)
  })

  it('stop kills the process after 2 seconds if it does not exit', async () => {
    const { helper, children } = setup()
    void helper.request('a', {}).catch(() => {})
    const stopped = helper.stop()
    await vi.advanceTimersByTimeAsync(1999)
    expect(children[0].killed).toEqual([])
    await vi.advanceTimersByTimeAsync(2)
    expect(children[0].killed).toEqual(['SIGKILL'])
    children[0].die(null as unknown as number)
    await stopped
  })

  it('stop with nothing running does nothing', async () => {
    const { helper, children } = setup()
    await helper.stop()
    expect(children).toHaveLength(0)
  })

  it('starts a fresh process after stop, and ignores the old one', async () => {
    const { helper, children } = setup()
    void helper.request('a', {}).catch(() => {})
    const stopped = helper.stop()
    children[0].die(0)
    await stopped
    const p = helper.request('b', {})
    expect(children).toHaveLength(2)
    children[0].emit('exit', 0, null)
    expect(helper.isRunning()).toBe(true)
    children[1].reply({ id: children[1].sent()[0].id, ok: true, result: 'new' })
    await expect(p).resolves.toBe('new')
  })
})
