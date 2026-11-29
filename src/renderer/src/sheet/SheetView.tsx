// The sheet view: the song as printed music, with a cursor that follows the song clock.
// It only draws. It never makes sound and never drives the clock.
import { useEffect, useRef, useState } from 'react'
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { songToMusicXml } from '../../../shared/song/toMusicXml'
import type { Song } from '../../../shared/song/types'
import type { SongClock } from '../falling/clock'
import { beatAtSeconds, planCursor, stepAtBeat } from './cursorSteps'
import styles from './SheetView.module.css'

type Status = 'drawing' | 'ready' | 'failed'

// Wait this long after the last size change before drawing again.
const RESIZE_DELAY_MS = 250

const readToken = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function SheetView({ song, clock }: { song: Song; clock: SongClock }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<Status>('drawing')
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
    let osmd: OpenSheetMusicDisplay | undefined
    let raf = 0
    setStatus('drawing')

    const run = async (): Promise<void> => {
      try {
        const { OpenSheetMusicDisplay: Osmd } = await import('opensheetmusicdisplay')
        if (cancelled) return
        const { xml, onsets } = songToMusicXml(song)
        const ink = readToken('--text')
        const instance = new Osmd(host, {
          backend: 'svg',
          autoResize: false,
          drawTitle: false,
          drawSubtitle: false,
          drawComposer: false,
          drawPartNames: false,
          followCursor: false,
          defaultColorMusic: ink,
          cursorsOptions: [{ type: 0, color: readToken('--accent'), alpha: 0.2, follow: false }]
        })
        osmd = instance
        // OSMD leaves about 50 px empty above the first line; the screen has room for two lines without it.
        instance.EngravingRules.PageTopMargin = 0
        instance.EngravingRules.PageTopMarginNarrow = 0
        await instance.load(xml)
        if (cancelled) return
        instance.render()
        const cursor = instance.cursor
        cursor.show()
        setStatus('ready')

        const last = Math.max(0, onsets.length - 1)
        let current = 0
        const keepInView = (): void => {
          const el = cursor.cursorElement
          if (!el) return
          const box = wrap.getBoundingClientRect()
          const at = el.getBoundingClientRect()
          const margin = at.height
          let top: number | undefined
          if (at.bottom + margin > box.bottom) top = wrap.scrollTop + (at.top - box.top) - margin
          else if (at.top - margin < box.top) top = wrap.scrollTop + (at.top - box.top) - margin
          if (top !== undefined) wrap.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        }
        const tick = (): void => {
          const beat = beatAtSeconds(song, clock.nowSeconds())
          const target = Math.min(stepAtBeat(onsets, beat), last)
          if (target !== current) {
            const plan = planCursor(current, target)
            if (plan.reset) cursor.reset()
            for (let i = 0; i < plan.advance; i++) cursor.next()
            current = target
            keepInView()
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
      cancelAnimationFrame(raf)
      // clear() leaves the cursor picture on the page, so it is removed first. Otherwise every redraw adds one more.
      try {
        osmd?.cursor?.Dispose()
      } catch {
        // Nothing to remove.
      }
      try {
        osmd?.clear()
      } catch {
        // Nothing to clear.
      }
      host.replaceChildren()
    }
  }, [song, clock, layoutKey])

  return (
    <div
      className={styles.wrap}
      ref={wrapRef}
      data-sheet={status}
      tabIndex={0}
      role="region"
      aria-label="Sheet music"
    >
      {status === 'drawing' ? (
        <p className={styles.message} role="status">
          Drawing the music...
        </p>
      ) : null}
      {status === 'failed' ? (
        <p className={styles.message} role="status">
          The music could not be drawn.
        </p>
      ) : null}
      <div className={styles.host} ref={hostRef} />
    </div>
  )
}
