// The pictures of the line shown: the cut picture of the sheet, or (for a song read from a video) the video itself.
import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { LineSpan } from '../../../shared/review'
import { videoTimeWords } from './reviewHelpers'

export interface VideoPicture {
  url: string
  words: string
  /** The picture's size in pixels, and how much smaller it is than the video (the keyboard marks are in video pixels). */
  width: number
  height: number
  scale: number
}

interface Options {
  scanId: string
  isVideo: boolean
  span: LineSpan | undefined
  alive: MutableRefObject<boolean>
  urls: MutableRefObject<Set<string>>
  /** The timing of the song (start time and tempo) the pictures belong to; undefined while it is not known to the main side yet. */
  timing: string | undefined
  /** How many beats the picture is moved from the start of the line. */
  shift: number
}

export function useReviewPictures({ scanId, isVideo, span, alive, urls, timing, shift }: Options) {
  // The blob address of each line picture, by "page:line" (null when it could not be opened).
  const [pictures, setPictures] = useState<Record<string, string | null>>({})
  // The video picture of each line of a video song, by timing, move and where the line starts (null when there is none).
  const [videoPictures, setVideoPictures] = useState<Record<string, VideoPicture | null>>({})
  const videoAsked = useRef(new Set<string>())
  const asked = useRef(new Set<string>())

  const pictureKey = span ? `${span.page}:${span.line}` : undefined
  useEffect(() => {
    if (isVideo || !span || !pictureKey || asked.current.has(pictureKey)) return
    asked.current.add(pictureKey)
    void (async () => {
      let url: string | null = null
      try {
        const reply = await window.pianoLearner.scans.lineImage(scanId, span.page - 1, span.line - 1)
        if (reply.ok && alive.current) {
          url = URL.createObjectURL(new Blob([new Uint8Array(reply.data)], { type: 'image/png' }))
          urls.current.add(url)
        }
      } catch (error) {
        console.error('The line picture could not be opened:', error)
      }
      if (alive.current) setPictures((old) => ({ ...old, [pictureKey]: url }))
    })()
  }, [scanId, span, pictureKey, isVideo, alive, urls])

  // The video picture of the line shown, for a video song: the video at the start of the line, moved by `shift` beats.
  // When the video is gone (the app was closed since), only a picture that was looked at before is there.
  const startBeat = span?.startBeat
  const videoKey = timing === undefined || startBeat === undefined ? undefined : `${timing}|${shift}|${startBeat}`
  useEffect(() => {
    if (!isVideo || startBeat === undefined || videoKey === undefined || videoAsked.current.has(videoKey)) return
    videoAsked.current.add(videoKey)
    const key = videoKey
    void (async () => {
      let found: VideoPicture | null = null
      try {
        const reply = await window.pianoLearner.video.frameForScan({ scanId, beat: Math.max(0, startBeat + shift) })
        if (reply.ok && alive.current) {
          const url = URL.createObjectURL(new Blob([new Uint8Array(reply.data)], { type: 'image/jpeg' }))
          urls.current.add(url)
          found = { url, words: videoTimeWords(reply.timeS), width: reply.width, height: reply.height, scale: reply.scale }
        }
      } catch (error) {
        console.error('The video picture could not be opened:', error)
      }
      if (alive.current) setVideoPictures((old) => ({ ...old, [key]: found }))
    })()
  }, [scanId, startBeat, shift, videoKey, isVideo, alive, urls])

  return {
    picture: pictureKey ? pictures[pictureKey] : undefined,
    videoPicture: videoKey === undefined ? undefined : videoPictures[videoKey]
  }
}
