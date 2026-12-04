import { describe, expect, it } from 'vitest'
import { createJobQueue } from './jobQueue'
import { VIDEO_BUSY } from '../../shared/video'

// A job that ends when the test says so, and writes its name in the log when it starts.
function gate(log: string[], name: string): { work: () => Promise<string>; finish: () => void; fail: (e: Error) => void } {
  let finish: () => void = () => {}
  let fail: (e: Error) => void = () => {}
  const work = (): Promise<string> => {
    log.push(name)
    return new Promise<string>((resolve, reject) => {
      finish = () => resolve(name)
      fail = reject
    })
  }
  return { work, finish: () => finish(), fail: (e) => fail(e) }
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

describe('job queue order rules', () => {
  it('runs a job and gives its value', async () => {
    const q = createJobQueue()
    expect(await q.run('user', async () => 7)).toEqual({ ok: true, value: 7 })
  })

  it('turns a second user job away while a user job runs', async () => {
    const q = createJobQueue()
    const log: string[] = []
    const a = gate(log, 'a')
    const first = q.run('user', a.work)
    expect(await q.run('user', async () => 1)).toEqual({ ok: false, error: VIDEO_BUSY })
    a.finish()
    expect((await first).ok).toBe(true)
    expect((await q.run('user', async () => 1)).ok).toBe(true)
  })

  it('makes a user job wait for a running frame job instead of turning it away', async () => {
    const q = createJobQueue()
    const log: string[] = []
    const f = gate(log, 'frame')
    const frame = q.run('frame', f.work)
    const user = q.run('user', async () => (log.push('user'), 'u'))
    await tick()
    expect(log).toEqual(['frame'])
    f.finish()
    await frame
    expect(await user).toEqual({ ok: true, value: 'u' })
    expect(log).toEqual(['frame', 'user'])
  })

  it('makes a user job wait for a running background job', async () => {
    const q = createJobQueue()
    const log: string[] = []
    const b = gate(log, 'bg')
    const bg = q.run('background', b.work)
    const user = q.run('user', async () => (log.push('user'), 'u'))
    await tick()
    b.finish()
    await bg
    expect((await user).ok).toBe(true)
    expect(log).toEqual(['bg', 'user'])
  })

  it('makes a frame wait for anything running, and never turns it away', async () => {
    const q = createJobQueue()
    const log: string[] = []
    const u = gate(log, 'user')
    const user = q.run('user', u.work)
    const frame = q.run('frame', async () => (log.push('frame'), 'f'))
    await tick()
    expect(log).toEqual(['user'])
    u.finish()
    await user
    expect(await frame).toEqual({ ok: true, value: 'f' })
  })

  it('makes a background job wait while a user job is only waiting, so the user job goes first', async () => {
    const q = createJobQueue()
    const log: string[] = []
    const f = gate(log, 'frame')
    const frame = q.run('frame', f.work)
    const user = q.run('user', async () => (log.push('user'), 'u'))
    const bg = q.run('background', async () => (log.push('bg'), 'b'))
    await tick()
    f.finish()
    await Promise.all([frame, user, bg])
    expect(log).toEqual(['frame', 'user', 'bg'])
    expect(q.userActive()).toBe(false)
  })

  it('turns a job error into its message', async () => {
    const q = createJobQueue()
    expect(await q.run('user', async () => Promise.reject(new Error('Plain sentence.')))).toEqual({ ok: false, error: 'Plain sentence.' })
  })
})

describe('job queue stop', () => {
  it('ends the running job with the stopped text', async () => {
    const q = createJobQueue()
    const log: string[] = []
    const a = gate(log, 'a')
    const running = q.run('user', a.work, 'Stopped now.')
    q.stopAll()
    a.fail(new Error('helper died'))
    expect(await running).toEqual({ ok: false, error: 'Stopped now.' })
    expect((await q.run('user', async () => 1)).ok).toBe(true)
  })

  it('ends every waiting job at once, of every kind, without running them', async () => {
    const q = createJobQueue()
    const log: string[] = []
    const f = gate(log, 'frame')
    const frame = q.run('frame', f.work)
    const user = q.run('user', async () => (log.push('user'), 1), 'User stopped.')
    const frame2 = q.run('frame', async () => (log.push('frame2'), 1), 'Frame stopped.')
    const bg = q.run('background', async () => (log.push('bg'), 1), 'Bg stopped.')
    q.stopAll()
    expect(await user).toEqual({ ok: false, error: 'User stopped.' })
    expect(await frame2).toEqual({ ok: false, error: 'Frame stopped.' })
    expect(await bg).toEqual({ ok: false, error: 'Bg stopped.' })
    f.fail(new Error('x'))
    await frame
    expect(log).toEqual(['frame'])
  })

  it('ends a job that began waiting before the stop mark, even if it only reaches the queue after the stop', async () => {
    const q = createJobQueue()
    const mark = q.stopMark()
    q.stopAll()
    expect(await q.run('user', async () => 1, 'Late stop.', mark)).toEqual({ ok: false, error: 'Late stop.' })
  })

  it('lets jobs started after a stop run as usual', async () => {
    const q = createJobQueue()
    q.stopAll()
    expect(await q.run('frame', async () => 1)).toEqual({ ok: true, value: 1 })
  })
})
