import { isLessonId } from '../../../shared/lessons'
import { removeText } from '../../../shared/localSetting'
import { appStorage } from '../appStorage'

// Which lessons Bar has finished. Kept in the app's saved settings (the database, or localStorage without it) as a JSON list of lesson ids.
// If storage is blocked or the saved value is broken, the screen still works: it just shows no lessons done.
const KEY = 'pianoLearner.lessons.v1'

// The ids of the lessons marked done. Unknown or broken entries are dropped.
export function readDone(): Set<string> {
  try {
    const raw = appStorage().getItem(KEY)
    if (raw === null) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && isLessonId(id)))
  } catch {
    return new Set()
  }
}

// Mark a lesson done. An unknown id is ignored.
export function markDone(id: string): void {
  if (!isLessonId(id)) return
  try {
    const done = readDone()
    done.add(id)
    appStorage().setItem(KEY, JSON.stringify([...done]))
  } catch {
    // Storage is not available: the lesson is simply not remembered.
  }
}

// Forget every done lesson.
export function clearDone(): void {
  removeText(appStorage(), KEY)
}
