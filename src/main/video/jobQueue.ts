// Who goes when, for every job that uses the video helper. One job runs at a time. The rules, written once:
//  - A "user" job is something Bar started: download, probe, scan. It waits for a running frame job or background
//    job instead of being turned away. A second user job while a user job runs gets VIDEO_BUSY.
//  - A "frame" job is a picture Bar asked for (the calibration or the review screen). It waits for anything running
//    and is never turned away.
//  - A "background" job is a picture taken without being asked for. It waits for anything running and also while
//    any user job is waiting or running, so Bar's own work always goes first.
//  - Stop ends the job that is running (the caller stops the helper, which makes the job fail, and the failure is
//    turned into the stopped text) and ends everything that is waiting, at once, without running it.
import { VIDEO_BUSY } from '../../shared/video'

export type JobKind = 'user' | 'frame' | 'background'
export type JobResult<T> = { ok: true; value: T } | { ok: false; error: string }

const MSG_STOPPED = 'Reading stopped. Press Try again to start over.'
const MSG_BAD_ANSWER = 'The video reader gave an answer the app could not read. Try again.'

export interface JobQueue {
  /** Runs `work` when the rules allow. `since` is a stopMark() taken earlier: a Stop after it ends the job unrun. */
  run<T>(kind: JobKind, work: () => Promise<T>, stoppedText?: string, since?: number): Promise<JobResult<T>>
  /** Ends what is running (its work must fail, as the helper does when stopped) and everything waiting. */
  stopAll(): void
  /** A mark to give run(), for a job that does other awaiting before it joins the queue. */
  stopMark(): number
  /** Is a user job waiting or running? Background work gives way while it is. */
  userActive(): boolean
}

export function createJobQueue(): JobQueue {
  let running: JobKind | null = null
  let users = 0
  let stops = 0
  let stopRunning = false
  let waiters: Array<() => void> = []

  const wakeAll = (): void => {
    const waiting = waiters
    waiters = []
    for (const wake of waiting) wake()
  }

  const blocked = (kind: JobKind): boolean => {
    if (kind === 'user') return running !== null && running !== 'user'
    if (kind === 'frame') return running !== null
    return running !== null || users > 0
  }

  async function run<T>(kind: JobKind, work: () => Promise<T>, stoppedText = MSG_STOPPED, since = stops): Promise<JobResult<T>> {
    if (kind === 'user') users++
    try {
      while (stops === since && blocked(kind)) await new Promise<void>((resolve) => waiters.push(resolve))
      if (stops !== since) return { ok: false, error: stoppedText }
      if (running !== null) return { ok: false, error: VIDEO_BUSY }
      running = kind
      stopRunning = false
      try {
        return { ok: true, value: await work() }
      } catch (error) {
        if (stopRunning) return { ok: false, error: stoppedText }
        return { ok: false, error: error instanceof Error && error.message ? error.message : MSG_BAD_ANSWER }
      } finally {
        running = null
      }
    } finally {
      if (kind === 'user') users--
      wakeAll()
    }
  }

  return {
    run,
    stopAll() {
      stops++
      if (running !== null) stopRunning = true
      wakeAll()
    },
    stopMark: () => stops,
    userActive: () => users > 0
  }
}
