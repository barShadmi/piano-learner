import { describe, expect, it } from 'vitest'
import { LESSONS, isLessonId, lessonById, matchPlay, nextLessonId } from './lessons'

describe('lesson list', () => {
  it('has the four beginner lessons in order', () => {
    expect(LESSONS.map((l) => l.id)).toEqual([
      'middle-c',
      'finger-numbers',
      'five-finger-position',
      'two-staffs'
    ])
  })

  it('gives every lesson a title, a summary and at least three steps', () => {
    for (const lesson of LESSONS) {
      expect(lesson.title.trim()).not.toBe('')
      expect(lesson.summary.trim()).not.toBe('')
      expect(lesson.steps.length).toBeGreaterThanOrEqual(3)
      expect(lesson.steps.length).toBeLessThanOrEqual(5)
    }
  })

  it('has unique lesson ids', () => {
    const ids = LESSONS.map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives every play rule at least one note', () => {
    for (const lesson of LESSONS) {
      for (const step of lesson.steps) {
        if (step.play) expect(step.play.notes.length).toBeGreaterThan(0)
      }
    }
  })

  it('has unique step ids inside each lesson and text for every step', () => {
    for (const lesson of LESSONS) {
      const ids = lesson.steps.map((s) => s.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const step of lesson.steps) {
        expect(step.title.trim()).not.toBe('')
        expect(step.text.length).toBeGreaterThan(0)
        for (const line of step.text) expect(line.trim()).not.toBe('')
      }
    }
  })

  it('uses only keys on the 88-key piano (MIDI 21 to 108) and fingers 1 to 5', () => {
    for (const lesson of LESSONS) {
      for (const step of lesson.steps) {
        const pitches = [
          ...(step.show?.notes ?? []),
          ...(step.play?.notes ?? []),
          ...(step.staff?.notes.map((n) => n.pitch) ?? [])
        ]
        for (const pitch of pitches) {
          expect(pitch).toBeGreaterThanOrEqual(21)
          expect(pitch).toBeLessThanOrEqual(108)
        }
        for (const [pitch, finger] of Object.entries(step.show?.fingers ?? {})) {
          expect(Number(pitch)).toBeGreaterThanOrEqual(21)
          expect(Number(pitch)).toBeLessThanOrEqual(108)
          expect(finger).toBeGreaterThanOrEqual(1)
          expect(finger).toBeLessThanOrEqual(5)
        }
      }
    }
  })

  it('teaches middle C as MIDI 60 in the first lesson', () => {
    const lesson = lessonById('middle-c')
    expect(lesson).toBeDefined()
    const pitches = lesson!.steps.flatMap((s) => [
      ...(s.show?.notes ?? []),
      ...(s.play?.notes ?? [])
    ])
    expect(pitches).toContain(60)
  })

  it('teaches the five-finger position with C D E F G for each hand', () => {
    const lesson = lessonById('five-finger-position')
    expect(lesson).toBeDefined()
    const plays = lesson!.steps.flatMap((s) => (s.play ? [s.play.notes] : []))
    expect(plays).toContainEqual([60, 62, 64, 65, 67])
    expect(plays).toContainEqual([48, 50, 52, 53, 55])
  })
})

describe('lessonById and isLessonId', () => {
  it('finds a lesson by its id', () => {
    expect(lessonById('two-staffs')?.id).toBe('two-staffs')
  })

  it('returns undefined for an unknown id', () => {
    expect(lessonById('nope')).toBeUndefined()
    expect(lessonById('constructor')).toBeUndefined()
  })

  it('accepts every lesson id', () => {
    for (const lesson of LESSONS) expect(isLessonId(lesson.id)).toBe(true)
  })

  it('rejects other strings', () => {
    expect(isLessonId('')).toBe(false)
    expect(isLessonId('Middle-C')).toBe(false)
    expect(isLessonId('lessons')).toBe(false)
    expect(isLessonId('__proto__')).toBe(false)
  })
})

describe('nextLessonId', () => {
  it('gives the lesson after each lesson', () => {
    expect(nextLessonId('middle-c')).toBe('finger-numbers')
    expect(nextLessonId('finger-numbers')).toBe('five-finger-position')
    expect(nextLessonId('five-finger-position')).toBe('two-staffs')
  })

  it('gives undefined after the last lesson and for an unknown id', () => {
    expect(nextLessonId('two-staffs')).toBeUndefined()
    expect(nextLessonId('nope')).toBeUndefined()
  })
})

describe('matchPlay any-of', () => {
  const play = { kind: 'any-of' as const, notes: [60, 62] }

  it('is done when one of the notes is pressed', () => {
    expect(matchPlay(play, [62])).toEqual({ done: true, progress: 1, total: 1 })
  })

  it('is not done for a wrong key only', () => {
    expect(matchPlay(play, [61, 63])).toEqual({ done: false, progress: 0, total: 1 })
  })

  it('is not done with nothing pressed', () => {
    expect(matchPlay(play, [])).toEqual({ done: false, progress: 0, total: 1 })
  })
})

describe('matchPlay all-of', () => {
  const play = { kind: 'all-of' as const, notes: [48, 50, 52] }

  it('is done when every note is pressed, in any order', () => {
    expect(matchPlay(play, [52, 48, 50])).toEqual({ done: true, progress: 3, total: 3 })
  })

  it('ignores a wrong key in between', () => {
    expect(matchPlay(play, [48, 61, 50, 52])).toEqual({ done: true, progress: 3, total: 3 })
  })

  it('counts a repeated note only once', () => {
    expect(matchPlay(play, [48, 48, 48, 50])).toEqual({ done: false, progress: 2, total: 3 })
  })
})

describe('matchPlay in-order', () => {
  const play = { kind: 'in-order' as const, notes: [60, 62, 64] }

  it('is done when the notes are pressed in order', () => {
    expect(matchPlay(play, [60, 62, 64])).toEqual({ done: true, progress: 3, total: 3 })
  })

  it('is not done when the notes are out of order', () => {
    expect(matchPlay(play, [64, 62, 60])).toEqual({ done: false, progress: 1, total: 3 })
  })

  it('restarts the sequence after a wrong key', () => {
    expect(matchPlay(play, [60, 62, 61, 64])).toEqual({ done: false, progress: 0, total: 3 })
    expect(matchPlay(play, [60, 62, 61, 60, 62, 64])).toEqual({
      done: true,
      progress: 3,
      total: 3
    })
  })

  it('a wrong key equal to the first note starts the sequence again', () => {
    expect(matchPlay(play, [60, 60, 62, 64])).toEqual({ done: true, progress: 3, total: 3 })
  })

  it('reports progress part way through', () => {
    expect(matchPlay(play, [60, 62])).toEqual({ done: false, progress: 2, total: 3 })
  })
})

describe('matchPlay with repeated notes', () => {
  it('in-order needs each repeat to be pressed', () => {
    const play = { kind: 'in-order' as const, notes: [60, 60, 62] }
    expect(matchPlay(play, [60, 62])).toEqual({ done: false, progress: 0, total: 3 })
    expect(matchPlay(play, [60, 60, 62])).toEqual({ done: true, progress: 3, total: 3 })
  })

  it('in-order falls back to the longest matching start after a wrong key', () => {
    const play = { kind: 'in-order' as const, notes: [60, 60, 62] }
    expect(matchPlay(play, [60, 60, 60, 62])).toEqual({ done: true, progress: 3, total: 3 })
  })

  it('in-order falls back to a repeated part of the sequence', () => {
    const play = { kind: 'in-order' as const, notes: [60, 62, 60, 64] }
    expect(matchPlay(play, [60, 62, 60, 62, 60, 64])).toEqual({
      done: true,
      progress: 4,
      total: 4
    })
  })

  it('all-of with a repeated note needs that note only once', () => {
    const play = { kind: 'all-of' as const, notes: [60, 60] }
    expect(matchPlay(play, [60])).toEqual({ done: true, progress: 1, total: 1 })
  })
})

describe('matchPlay with no notes', () => {
  it('is never done and has nothing to count for every kind', () => {
    for (const kind of ['any-of', 'all-of', 'in-order'] as const) {
      expect(matchPlay({ kind, notes: [] }, [60, 62])).toEqual({
        done: false,
        progress: 0,
        total: 0
      })
    }
  })
})
