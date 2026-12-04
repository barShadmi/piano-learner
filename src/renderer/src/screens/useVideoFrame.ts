// Asks the main side for the picture at a moment in the video and draws it on a canvas.
// One request is in flight at a time; while it runs, only the latest moment is remembered and asked for next.
import { useEffect, useRef, useState, type RefObject } from 'react'

export interface Frame {
  width: number
  height: number
  scale: number
}

const FRAME_DELAY_MS = 200
const NOT_READ = 'The picture could not be read. Try again.'

export function useVideoFrame(
  videoId: string,
  ready: boolean,
  timeS: number,
  canvas: RefObject<HTMLCanvasElement | null>
): { frame: Frame | undefined; error: string } {
  const [frame, setFrame] = useState<Frame | undefined>(undefined)
  const [error, setError] = useState('')
  const wanted = useRef(timeS)
  const shown = useRef<number | undefined>(undefined)
  const busy = useRef(false)
  const alive = useRef(true)
  const first = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    wanted.current = timeS

    const load = async (at: number): Promise<void> => {
      try {
        const reply = await window.pianoLearner.video.frame(videoId, at)
        if (!alive.current) return
        if (!reply.ok) {
          setError(reply.error)
          return
        }
        const bitmap = await createImageBitmap(new Blob([reply.data.slice()], { type: 'image/jpeg' }))
        if (!alive.current) {
          bitmap.close()
          return
        }
        const target = canvas.current
        if (target) {
          target.width = reply.width
          target.height = reply.height
          target.getContext('2d', { willReadFrequently: true })?.drawImage(bitmap, 0, 0, reply.width, reply.height)
        }
        bitmap.close()
        setError('')
        setFrame({ width: reply.width, height: reply.height, scale: reply.scale })
      } catch (problem) {
        console.error('The picture could not be shown:', problem)
        if (alive.current) setError(NOT_READ)
      }
    }

    const pump = async (): Promise<void> => {
      if (busy.current) return
      busy.current = true
      try {
        while (alive.current && shown.current !== wanted.current) {
          const at = wanted.current
          shown.current = at
          await load(at)
        }
      } finally {
        busy.current = false
      }
    }

    // The first picture comes at once, later ones wait until the slider rests.
    const timer = setTimeout(() => void pump(), first.current ? 0 : FRAME_DELAY_MS)
    first.current = false
    return () => clearTimeout(timer)
  }, [videoId, ready, timeS, canvas])

  return { frame, error }
}
