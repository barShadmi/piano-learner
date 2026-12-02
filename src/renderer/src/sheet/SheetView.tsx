// The sheet view: the song as printed music, with a cursor that follows the song clock.
// It only draws. It never makes sound and never drives the clock.
import { memo, useEffect, useRef, useState } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { songToMusicXml } from '../../../shared/song/toMusicXml'
import type { Hand, Song } from '../../../shared/song/types'
import type { SongClock } from '../falling/clock'
import { useLatest } from '../useLatest'
import { barAtBeat, barWindow, windowsAfter, type BarWindow } from './barWindow'
import { MAX_WINDOWS, clockRunning, pickSwap, planDraw, windowKey } from './drawAhead'
import { disposeSlot, drawSlot, makeSlot, markHidden, markVisible, presentSlot, swapHosts, type Slot, type SlotEnv } from './sheetSlots'
import { beatAtSeconds, planCursor, stepAtBeat } from './cursorSteps'
import styles from './SheetView.module.css'

type Status = 'drawing' | 'ready' | 'failed'

// Wait this long after the last size change before drawing again.
const RESIZE_DELAY_MS = 250

const readToken = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Idle time: the browser's requestIdleCallback (at most 1 s of waiting), or a short timer where there is none.
const whenIdle = (f: () => void): number =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 1000 }) : window.setTimeout(f, 50)
const cancelIdle = (handle: number): void => {
  if (typeof cancelIdleCallback === 'function') cancelIdleCallback(handle)
  else clearTimeout(handle)
}

type Props = {
  song: Song
  clock: SongClock
  /** The hand Bar does not practise: its staff is drawn faded. Undefined draws both staves in full. */
  fadedHand?: Hand
  /** Called after each drawing with the height in pixels of the tallest system (one grand staff with its notes). */
  onSystemHeight?: (px: number) => void
  /** The loop, in bars counted from 0 (both given, or neither). Its start window is kept drawn, so a restart is a swap. */
  loopFromBar?: number
  loopToBar?: number
  /** Learn mode is on: its waits for a key pause the clock, but the next key may come at once, so that is still running. */
  learnActive?: boolean
}

function SheetView({ song, clock, fadedHand, onSystemHeight, loopFromBar, loopToBar, learnActive }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<Status>('drawing')
  const latest = useLatest({ onSystemHeight, fadedHand, loopFromBar, loopToBar, learnActive })
  // Fades one staff of the current drawing. Set when a drawing is ready, so a change of hands does not draw again.
  const fadeRef = useRef<((hand: Hand | undefined) => void) | undefined>(undefined)
  // Changes when the width or the theme changes, so the music is drawn again.
  const [layoutKey, setLayoutKey] = useState('')

  // Watch the width (debounced) and the theme.
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = (): void => {
      setLayoutKey(`${Math.round(wrap.clientWidth)}|${document.documentElement.dataset.theme ?? ''}`)
    }
    update()
    const later = (): void => {
      clearTimeout(timer)
      timer = setTimeout(update, RESIZE_DELAY_MS)
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : undefined
    resize?.observe(wrap)
    const theme = new MutationObserver(later)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      clearTimeout(timer)
      resize?.disconnect()
      theme.disconnect()
    }
  }, [])

  useEffect(() => {
    const host = hostRef.current
    const wrap = wrapRef.current
    if (!host || !wrap || layoutKey === '') return
    let cancelled = false
    let raf = 0
    let idleHandle: number | undefined
    // The hidden hosts: windows are drawn into them while they are hidden, and swapped in at the boundary.
    const spareHosts: HTMLDivElement[] = []
    const slots: Slot[] = []
    // Start clean: an earlier run may have swapped and left its marks on this host.
    markVisible(host)
    setStatus('drawing')

    // The wrap's rectangle is read again only after it may have changed (a resize or any scroll), not on every cursor step.
    let wrapBox: DOMRect | undefined
    const forgetBox = (): void => {
      wrapBox = undefined
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(forgetBox) : undefined
    resize?.observe(wrap)
    window.addEventListener('scroll', forgetBox, { capture: true, passive: true })
    window.addEventListener('resize', forgetBox, { passive: true })

    const run = async (): Promise<void> => {
      try {
        const { OpenSheetMusicDisplay: Osmd } = await import('opensheetmusicdisplay')
        if (cancelled) return
        const made = songToMusicXml(song)
        const { xml, onsets, barStarts } = made
        const totalBars = barStarts.length
        const env: SlotEnv = { Osmd, xml, onsets, barStarts, ink: readToken('--text'), accent: readToken('--accent') }
        const register = (slot: Slot): void => {
          slots.push(slot)
        }
        const present = (slot: Slot): void => {
          presentSlot(
            slot,
            latest.current.fadedHand,
            (fade) => {
              fadeRef.current = fade
            },
            latest.current.onSystemHeight
          )
        }
        const barAt = (beat: number): number => barAtBeat(barStarts, beat)
        const startBeat = beatAtSeconds(song, clock.nowSeconds())
        let front = await makeSlot(env, host, register)
        if (cancelled) return
        drawSlot(env, front, barWindow(barAt(startBeat), totalBars))
        present(front)
        const cursor = (): OpenSheetMusicDisplay['cursor'] => front.osmd.cursor
        // A window starts the cursor on its first bar; the loop below steps it to the clock position.
        if (front.drawn) cursor().reset()
        cursor().show()
        setStatus('ready')

        const last = Math.max(0, onsets.length - 1)
        // The step the cursor is on (counted from the first step of the song, not of the drawing). A new drawing starts on its base.
        let current = front.base
        const keepInView = (): void => {
          const el = cursor().cursorElement
          if (!el) return
          wrapBox ??= wrap.getBoundingClientRect()
          const box = wrapBox
          const at = el.getBoundingClientRect()
          const margin = at.height
          let top: number | undefined
          if (at.bottom + margin > box.bottom) top = wrap.scrollTop + (at.top - box.top) - margin
          else if (at.top - margin < box.top) top = wrap.scrollTop + (at.top - box.top) - margin
          if (top !== undefined) wrap.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        }

        // Drawing ahead. While the clock is not running (not started, paused, Learn waiting for a key) the next windows are drawn
        // right away, one load or one drawing per idle callback, so the run finds them ready and the boundary is a swap.
        // While it runs, only the next window is drawn, in idle time, from a few bars before the boundary.
        const spares: Slot[] = []
        let busy = false
        let bar = barAt(startBeat)
        // The clock counts as running when it is playing, unless the position has not moved for 1.5 s (Learn waiting for a key,
        // or stuck at a ceiling). A shorter wait is still running: the next key may come at once.
        let lastSeconds = clock.nowSeconds()
        let stuckSince: number | undefined
        const running = (): boolean => clockRunning(clock.isPlaying || latest.current.learnActive === true, stuckSince, performance.now())
        // What to draw next. This is the only place that decides it, so the check in the idle callback and the one before it agree.
        // The only drawing that can happen while the clock runs is from here, in idle time: the next window from 4 bars before
        // the boundary (a song of 4 or more windows: bars 20 and 28 of 40), and a loop start window that is not held, from
        // 4 bars before the loop end. Nothing is drawn in the tick except a jump to a window that nobody drew.
        const nextPlan = (): ReturnType<typeof planDraw> => {
          const { loopFromBar: from, loopToBar: to } = latest.current
          const looping = from !== undefined && to !== undefined
          // The clock never passes the loop end, so only the windows that begin by it can be reached.
          const ahead = windowsAfter(bar, totalBars, MAX_WINDOWS - 1, looping ? to : undefined)
          let pin: { window: BarWindow; drawFromBar: number } | undefined
          if (looping) {
            const start = barWindow(from, totalBars)
            if (start && (!front.drawn || windowKey(start) !== windowKey(front.drawn))) {
              pin = { window: start, drawFromBar: Math.max(0, to - 4) }
            }
          }
          return planDraw(ahead, spares.map((x) => x.drawn), bar, running(), pin)
        }
        const pump = (): void => {
          if (busy || cancelled || !front.drawn) return
          const plan = nextPlan()
          if (!plan) return
          busy = true
          idleHandle = whenIdle(() => {
            idleHandle = undefined
            void step()
          })
        }
        const step = async (): Promise<void> => {
          let again = false
          try {
            if (cancelled) return
            // The plan is made again now: the bar or the clock may have changed while waiting for idle time.
            const plan = nextPlan()
            if (!plan) return
            let into = spares[plan.into]
            if (!into) {
              const div = document.createElement('div')
              div.className = styles.host
              markHidden(div)
              wrap.append(div)
              spareHosts.push(div)
              into = await makeSlot(env, div, register)
              if (cancelled) return
              spares.push(into)
              // The load took one idle callback; the drawing comes in the next one.
              again = true
              return
            }
            try {
              drawSlot(env, into, plan.window)
              again = true
            } catch {
              // A drawing that failed is never taken for a finished one: the window is then drawn on the spot, as before.
              into.drawn = undefined
            }
          } finally {
            busy = false
            if (again) pump()
          }
        }
        // Swaps the drawing that was made ahead onto the screen. The old one becomes a spare.
        const swapIn = (next: Slot): void => {
          swapHosts(next, front)
          spares[spares.indexOf(next)] = front
          front = next
          present(front)
        }

        if (front.drawn) pump()

        let pumpedFor = ''
        // The window whose drawing failed: not tried again on every frame, only when the cursor needs another window.
        let failedFor: string | undefined
        // A short song has no window: the step target that failed, and how many times it has failed at that target.
        // One retry is allowed (a step can fail once by chance); after two failures the target is skipped until it changes.
        let failedTarget: { target: number; tries: number } | undefined
        const tick = (): void => {
          const seconds = clock.nowSeconds()
          if (seconds !== lastSeconds) stuckSince = undefined
          else stuckSince ??= performance.now()
          lastSeconds = seconds
          const beat = beatAtSeconds(song, seconds)
          const target = Math.min(stepAtBeat(onsets, beat), last)
          bar = barAt(beat)
          const wanted = barWindow(bar, totalBars)
          const wantedKey = wanted ? `${wanted.from}-${wanted.to}` : ''
          // A short song has no window: it is skipped while its target is the one that failed, so it is tried again only for a new target.
          const skipping =
            failedFor !== undefined &&
            (wanted !== undefined
              ? wantedKey === failedFor
              : failedTarget !== undefined && target === failedTarget.target && failedTarget.tries >= 2)
          try {
            // A window that failed is left alone, cursor included, until the cursor needs another one.
            if (skipping) {
              // nothing
            } else if (wanted && (wanted.from !== front.drawn?.from || wanted.to !== front.drawn?.to)) {
              // The cursor left the bars that are drawn. Use the window drawn ahead when it is the one needed; otherwise draw it now.
              const ready = pickSwap(spares, wanted)
              if (ready) swapIn(ready)
              else {
                drawSlot(env, front, wanted)
                present(front)
              }
              cursor().reset()
              cursor().show()
              for (let i = front.base; i < target; i++) cursor().next()
              current = target
              wrap.scrollTop = 0
              keepInView()
            } else if (target !== current) {
              // Steps are counted from the first step of the drawing (base).
              const plan = planCursor(current - front.base, target - front.base)
              if (plan.reset) cursor().reset()
              for (let i = 0; i < plan.advance; i++) cursor().next()
              current = target
              keepInView()
            }
            // A tick that is not skipped and did not throw clears the alert.
            if (failedFor !== undefined && !skipping) {
              failedFor = undefined
              failedTarget = undefined
              setStatus('ready')
            }
          } catch (error) {
            // A swap or a drawing that failed: say so, and keep asking for frames. This window is not drawn again until the cursor needs another one.
            if (wantedKey !== failedFor) console.error('Sheet window could not be drawn', wantedKey, error)
            failedFor = wantedKey
            setStatus('failed')
            // A short song has no window: the cursor may be part way along a run of steps. Put it back on the first step,
            // so the next frame steps the full distance from a known place instead of from the partial step.
            if (wanted === undefined) {
              const tries = failedTarget?.target === target ? failedTarget.tries + 1 : 1
              failedTarget = { target, tries }
              try {
                cursor().reset()
                current = front.base
              } catch {
                // The cursor cannot even reset: leave `current` as it is. A short song is skipped while its target is unchanged, so the retry waits for the next step; the alert stays and the error is logged once.
              }
            }
          }
          // Look for something to draw ahead only when the bar or the running state changed.
          const now = `${bar}|${running()}|${front.drawn ? windowKey(front.drawn) : ''}|${latest.current.loopFromBar}-${latest.current.loopToBar}`
          if (now !== pumpedFor) {
            pumpedFor = now
            pump()
          }
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch {
        if (!cancelled) setStatus('failed')
      }
    }
    void run()

    return () => {
      cancelled = true
      fadeRef.current = undefined
      cancelAnimationFrame(raf)
      if (idleHandle !== undefined) cancelIdle(idleHandle)
      resize?.disconnect()
      window.removeEventListener('scroll', forgetBox, { capture: true })
      window.removeEventListener('resize', forgetBox)
      for (const slot of slots) disposeSlot(slot)
      host.replaceChildren()
      markVisible(host)
      for (const div of spareHosts) div.remove()
    }
  }, [song, clock, layoutKey, latest])

  // The other hand's staff is faded. It runs again when a drawing is ready, because a new drawing has no marks.
  useEffect(() => {
    if (status === 'ready') fadeRef.current?.(fadedHand)
  }, [fadedHand, status])

  return (
    <div
      className={styles.wrap}
      ref={wrapRef}
      data-sheet={status}
      tabIndex={0}
      role="region"
      aria-label="Sheet music"
      aria-busy={status === 'drawing'}
    >
      {status === 'drawing' ? (
        <p className={styles.message}>
          Drawing the music...
        </p>
      ) : null}
      {status === 'failed' ? (
        <p className={styles.message} role="alert">
          The music could not be drawn.
        </p>
      ) : null}
      <div className={styles.host} ref={hostRef} />
    </div>
  )
}

export default memo(SheetView)
