// Saves the review draft as it changes: 500 ms after the last change, when the screen closes, and on request.
import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { Draft } from '../../../shared/review'
import { SAVE_AFTER_MS, withText, type SaveReply, type Saved } from './reviewHelpers'

interface Options {
  scanId: string
  present: Draft | undefined
  title: string
  composer: string
  alive: MutableRefObject<boolean>
  setMessage: (text: string) => void
}

export function useReviewSave({ scanId, present, title, composer, alive, setMessage }: Options) {
  // What was last saved (null: nothing yet), and what is waiting for the timer.
  const lastSaved = useRef<Saved | null>(null)
  const pending = useRef<Saved | null>(null)
  const inFlight = useRef(0)
  const queue = useRef<Promise<SaveReply>>(Promise.resolve({ ok: true }))

  // Saves what is waiting. Saves go one after another, so an older save that fails can never land after a newer
  // one. Gives the reply of the last save, so Save to my songs can wait for it.
  const flush = (): Promise<SaveReply> => {
    const wanted = pending.current
    if (!wanted) return queue.current
    pending.current = null
    const before = lastSaved.current
    lastSaved.current = wanted
    const draft = withText(wanted.present, wanted.title, wanted.composer)
    const run = async (): Promise<SaveReply> => {
      let reply: SaveReply
      try {
        reply = await window.pianoLearner.scans.saveReview(scanId, draft)
      } catch (error) {
        console.error('The review could not be saved:', error)
        reply = { ok: false, error: 'The review could not be saved.' }
      }
      if (!reply.ok) {
        // Keep it waiting, so the next change or Save tries again, unless something newer was already sent.
        if (lastSaved.current === wanted) {
          lastSaved.current = before
          if (pending.current === null) pending.current = wanted
        }
        if (alive.current) setMessage(reply.error)
      }
      return reply
    }
    // With nothing in flight the save is sent at once (so a closing window still sends it), else it waits its turn.
    const task = inFlight.current === 0 ? run() : queue.current.then(run)
    inFlight.current++
    queue.current = task.then((reply) => {
      inFlight.current--
      return reply
    })
    return queue.current
  }

  // Every change is saved 500 ms after the last one. Going back to what is already saved saves nothing.
  useEffect(() => {
    if (!present) return
    const last = lastSaved.current
    if (last && last.present === present && last.title === title && last.composer === composer) {
      pending.current = null
      return
    }
    pending.current = { present, title, composer }
    const timer = setTimeout(() => void flush(), SAVE_AFTER_MS)
    return () => clearTimeout(timer)
    // flush only uses refs and the scan id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present, title, composer])

  // Leaving the screen, or closing the window, saves a change that is still waiting.
  useEffect(() => {
    const closing = (): void => void flush()
    window.addEventListener('pagehide', closing)
    window.addEventListener('beforeunload', closing)
    return () => {
      window.removeEventListener('pagehide', closing)
      window.removeEventListener('beforeunload', closing)
      void flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Save to my songs: the draft first (so the song is made from what is on the screen), then the song.
  const [saving, setSaving] = useState(false)
  const save = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    setMessage('Saving…')
    const written = await flush()
    if (!written.ok) {
      setMessage(written.error)
      setSaving(false)
      return
    }
    try {
      const reply = await window.pianoLearner.songs.saveReviewed(scanId, title, composer)
      if (reply.ok) {
        window.location.hash = '#/'
        return
      }
      if (alive.current) setMessage(reply.error)
    } catch (error) {
      console.error('The song could not be saved:', error)
      if (alive.current) setMessage('The song could not be saved.')
    }
    if (alive.current) setSaving(false)
  }

  // Says what is saved already (the draft that was opened), so opening it saves nothing.
  const markSaved = (saved: Saved): void => {
    lastSaved.current = saved
  }

  return { markSaved, save, saving }
}
