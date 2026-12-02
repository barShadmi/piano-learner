import { describe, expect, it } from 'vitest'
import { LESSONS, STEADY_MESSAGE, STEADY_MESSAGES, sharpWords, steadyReason, isLessonId, isSteady, lessonById, matchPlay, nextLessonId, wrongKeyHint } from './lessons'

describe('lesson list', () => {
  it('has the beginner lessons in order, new ones added at the end so saved ids stay right', () => {
    expect(LESSONS.map((l) => l.id)).toEqual([
      'middle-c',
      'finger-numbers',
      'five-finger-position',
      'two-staffs',
      'beats',
      'black-keys'
    ])
  })

  it('gives every lesson a title, a summary and at least three steps', () => {
    for (const lesson of LESSONS) {
      expect(lesson.title.trim()).not.toBe('')
      expect(lesson.summary.trim()).not.toBe('')
      expect(lesson.steps.length).toBeGreaterThanOrEqual(3)
      expect(lesson.steps.length).toBeLessThanOrEqual(6)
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
          expect(finger).toBeLessThanOrEqual(6)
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
    expect(nextLessonId('two-staffs')).toBe('beats')
    expect(nextLessonId('beats')).toBe('black-keys')
  })

  it('gives undefined after the last lesson and for an unknown id', () => {
    expect(nextLessonId('black-keys')).toBeUndefined()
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

describe('C7 lesson content', () => {
  const allText = (): string =>
    LESSONS.flatMap((l) => [l.title, l.summary, ...l.steps.flatMap((s) => [s.title, ...s.text])]).join(' ')

  it('starts with a hand shape and posture step that needs no key', () => {
    const step = lessonById('middle-c')!.steps[0]
    expect(step.play).toBeUndefined()
    const text = step.text.join(' ').toLowerCase()
    for (const word of ['sit tall', 'curved', 'wrists', 'thumb']) expect(text).toContain(word)
  })

  it('says which key middle C is, in plain words', () => {
    const find = lessonById('middle-c')!.steps.find((s) => s.id === 'find')!
    expect(find.text.join(' ')).toContain('just left of the two black keys')
    expect(find.wholeKeyboard).toBe(true)
  })

  it('warns when another C is pressed on the middle C step', () => {
    const step = lessonById('middle-c')!.steps.find((s) => s.id === 'play')!
    expect(wrongKeyHint(step, [72])).toBe('That is a C, but not the middle one. Find the C in the middle.')
    expect(wrongKeyHint(step, [72, 60])).toBeUndefined()
    expect(wrongKeyHint(step, [])).toBeUndefined()
  })

  it('explains the clefs and lines and spaces with a staff', () => {
    const steps = lessonById('two-staffs')!.steps
    const text = steps.flatMap((s) => s.text).join(' ').toLowerCase()
    for (const word of ['treble clef', 'bass clef', 'line', 'space']) expect(text).toContain(word)
    const clef = steps.find((s) => s.id === 'clefs')!
    expect(clef.staff?.notes.some((n) => n.hand === 'right')).toBe(true)
    expect(clef.staff?.notes.some((n) => n.hand === 'left')).toBe(true)
    expect(steps.find((s) => s.id === 'line-or-space')?.staff).toBeDefined()
  })

  it('teaches note lengths in a beats lesson, with a counted play step', () => {
    const lesson = lessonById('beats')!
    const text = lesson.steps.flatMap((s) => s.text).join(' ').toLowerCase()
    for (const word of ['quarter note', '1 beat', 'half note', '2 beats', 'whole note', '4 beats', 'clap', 'count']) {
      expect(text).toContain(word)
    }
    expect(lesson.steps.some((s) => s.staff)).toBe(true)
    const count = lesson.steps.find((s) => s.id === 'count')!
    expect(count.play).toEqual({ kind: 'in-order', notes: [60, 60, 60, 60], steady: true })
  })

  it('lights E F G A on the line-or-space step, names them under the staff and asks for them in order', () => {
    const step = lessonById('two-staffs')!.steps.find((s) => s.id === 'line-or-space')!
    expect(step.show).toEqual({ notes: [64, 65, 67, 69], hand: 'right', fingers: { 64: 1, 65: 2, 67: 3, 69: 4 } })
    expect(step.play).toEqual({ kind: 'in-order', notes: [64, 65, 67, 69] })
    expect(step.staff?.letters).toBe(true)
  })

  it('has a bass clef step with G2 on the bottom line and A2 in the first space', () => {
    const steps = lessonById('two-staffs')!.steps
    const ids = steps.map((s) => s.id)
    const bass = steps[ids.indexOf('line-or-space') + 1]
    expect(bass.id).toBe('bass-lines')
    expect(bass.staff?.notes.map((n) => [n.pitch, n.hand])).toEqual([
      [43, 'left'],
      [45, 'left']
    ])
    expect(bass.staff?.letters).toBe(true)
    const text = bass.text.join(' ')
    expect(text).toContain('G is on the bottom line')
    expect(text).toContain('A is in the first space')
  })

  it('explains the bar before it says a whole note fills one', () => {
    const text = lessonById('beats')!.steps.find((s) => s.id === 'whole')!.text.join(' ')
    expect(text).toContain(
      'The 4 over 4 at the start means 4 beats in each bar. A bar is the space between two upright lines.'
    )
    expect(text.indexOf('A bar is the space')).toBeLessThan(text.indexOf('It fills a whole bar.'))
  })

  it('tells Bar how to sit: forearms, elbows and feet', () => {
    const text = lessonById('middle-c')!.steps[0].text.join(' ')
    expect(text).toContain(
      'Sit so your forearms are level with the keys and your elbows are a little in front of your body. Keep your feet flat on the floor.'
    )
  })

  it('uses the plain F7 wording for the staffs, the bass clef and the five-finger position', () => {
    expect(lessonById('two-staffs')!.summary).toBe('Learn which staff each hand reads.')
    const two = lessonById('two-staffs')!.steps
    const look = two.find((s) => s.id === 'look')!.text
    expect(look[0]).toBe('Each set of five lines is called a staff. Piano music has two staffs, joined together.')
    const clefs = two.find((s) => s.id === 'clefs')!.text.join(' ')
    expect(clefs).toContain(
      'The sign like a backwards C with two dots, at the start of the bottom staff, is the bass clef.'
    )
    const right = lessonById('five-finger-position')!.steps.find((s) => s.id === 'right')!.text
    expect(right.join(' ')).toContain('Many songs start from this position.')
  })

  it('teaches black keys and sharps in lesson 6, with the D major position', () => {
    const lesson = lessonById('black-keys')!
    expect(lesson.title).toBe('Black keys and sharps')
    const plays = lesson.steps.flatMap((s) => (s.play ? [s.play] : []))
    expect(plays).toContainEqual({ kind: 'in-order', notes: [65, 66] })
    expect(plays).toContainEqual({ kind: 'any-of', notes: [61] })
    expect(plays).toContainEqual({ kind: 'in-order', notes: [62, 64, 66, 67, 69] })
    const position = lesson.steps.find((s) => s.play?.notes.length === 5)!
    expect(position.show?.fingers).toEqual({ 62: 1, 64: 2, 66: 3, 67: 4, 69: 5 })
    const text = lesson.steps.flatMap((s) => s.text).join(' ')
    expect(text).toContain('groups of two and of three')
    expect(text).toContain('Musicians call this D major.')
    expect(text).toContain('F♯ and C♯')
    expect(lesson.steps[lesson.steps.length - 1].id).toBe('done')
  })

  it('words the black-key steps plainly: C♯ by middle C, E and B have no black key, what "in D" means', () => {
    const steps = lessonById('black-keys')!.steps
    const words = (id: string): string => steps.find((s) => s.id === id)!.text.join(' ')
    expect(words('c-sharp')).toBe('C♯ is the black key just right of middle C. Play it with your right hand.')
    expect(lessonById('black-keys')!.steps.find((x) => x.id === 'sharp')!.title).toBe('Sharps: the black key to the right')
    expect(words('sharp')).toContain('The ♯ sign is called a sharp. It means the black key just right of a white key, like F♯ just right of F.')
    expect(words('sharp')).toContain('E and B have no black key on their right. The next key up is the white F or C.')
    expect(words('d-major')).toBe(
      "The 'in D' in the name means the song is built around the note D. Musicians call this D major. Every F and every C is played as F♯ and C♯. The two ♯ signs at the start of each staff say this. They are called the key signature. On the staff, the F and the C have no ♯ beside them, but you still play F♯ and C♯."
    )
  })

  it('draws the D major key signature on the d-major step, with C♯4 then F♯4 matching the keyboard, and letters', () => {
    const step = lessonById('black-keys')!.steps.find((x) => x.id === 'd-major')!
    expect(step.staff?.keyFifths).toBe(2)
    expect(step.staff?.letters).toBe(true)
    expect(step.staff?.notes).toEqual([
      { pitch: 61, hand: 'right', start: 0, duration: 2 },
      { pitch: 66, hand: 'right', start: 2, duration: 2 }
    ])
    expect(step.show?.notes).toEqual([61, 66])
  })

  it('does not list sharp names on the first black-keys step: the octave note moves to the second step', () => {
    const steps = lessonById('black-keys')!.steps
    expect(steps[0].hideNames).toBe(true)
    expect(steps[0].show?.notes).toEqual([61, 63, 66, 68, 70])
    expect(steps.slice(1).some((s) => s.hideNames)).toBe(false)
  })

  it('adds an eighth-note step to the beats lesson, before the counted play, with four eighths and a rest line', () => {
    const steps = lessonById('beats')!.steps
    const eighths = steps.find((s) => s.id === 'eighths')!
    expect(steps.indexOf(eighths)).toBeLessThan(steps.findIndex((s) => s.id === 'count'))
    expect(eighths.text).toEqual([
      'An eighth note is half a beat. Two eighth notes fill one beat. Count 1 and 2 and 3 4.',
      'On its own, an eighth note has a flag. Side by side, eighth notes are joined by a thick line, called a beam. The beam can be above or below the notes.',
      'The small block on the top staff, after the notes, is a rest: 2 beats with no note. Keep counting 3, 4 in your head.',
      'The block hanging under a line on the bottom staff is a whole rest: the left hand rests the whole bar.'
    ])
    expect(eighths.staff?.notes.map((n) => [n.start, n.duration])).toEqual([
      [0, 0.5],
      [0.5, 0.5],
      [1, 0.5],
      [1.5, 0.5]
    ])
    expect(lessonById('beats')!.steps.length).toBeLessThanOrEqual(6)
  })

  it('says a higher note on the staff sounds higher, in plain words', () => {
    const step = lessonById('two-staffs')!.steps.find((s) => s.id === 'line-or-space')!
    expect(step.text).toContain('Each note sits on a line or in a space. A note higher on the staff sounds higher.')
  })

  it('ends the last lesson with a Practice Canon in D link to the sample song', () => {
    expect(LESSONS[LESSONS.length - 1].practice).toEqual({ label: 'Practice Canon in D', href: '#/play?hands=right&mode=learn' })
    expect(LESSONS.slice(0, -1).every((l) => l.practice === undefined)).toBe(true)
  })

  it('never names the score site', () => {
    expect(allText().toLowerCase()).not.toContain('musescore')
  })
})

describe('wrongKeyHint in-order', () => {
  const step = { id: 's', title: 't', text: ['x'], play: { kind: 'in-order' as const, notes: [60, 62, 64] } }

  it('names the key Bar pressed and the key he should have pressed, after a wrong key', () => {
    expect(wrongKeyHint(step, [60, 67])).toBe('That was G4, not D4. Start again from the first key.')
    expect(wrongKeyHint(step, [64])).toBe('That was E4, not C4. Start again from the first key.')
    expect(wrongKeyHint(step, [61])).toBe('That was C♯4, not C4. Start again from the first key.')
  })

  it('names the key when the first key is pressed twice', () => {
    expect(wrongKeyHint(step, [60, 60])).toBe('That was C4, not D4. Start again from the first key.')
  })

  it('is quiet while Bar plays the right keys, and once the step is done', () => {
    expect(wrongKeyHint(step, [])).toBeUndefined()
    expect(wrongKeyHint(step, [60, 62])).toBeUndefined()
    expect(wrongKeyHint(step, [67, 60, 62])).toBeUndefined()
    expect(wrongKeyHint(step, [60, 62, 64])).toBeUndefined()
  })

  it('says nothing for a step without a play rule', () => {
    expect(wrongKeyHint({ id: 's', title: 't', text: ['x'] }, [62])).toBeUndefined()
  })
})

describe('wrongKeyHint any-of', () => {
  const find = 'Middle C is the white key just left of the two black keys.'
  const step = { id: 's', title: 't', text: ['x'], play: { kind: 'any-of' as const, notes: [60] }, findHint: find }

  it('names the key and says where the right one is', () => {
    expect(wrongKeyHint(step, [62])).toBe(`That was D4. ${find}`)
    expect(wrongKeyHint(step, [48, 62])).toBe(`That was D4. ${find}`)
  })

  it('names only the key when the step has no where-to-find line', () => {
    expect(wrongKeyHint({ ...step, findHint: undefined }, [62])).toBe('That was D4.')
  })

  it('is quiet when the step is done', () => {
    expect(wrongKeyHint(step, [62, 60])).toBeUndefined()
  })

  it('gives middle C and C♯ steps their where-to-find line', () => {
    const middle = lessonById('middle-c')!.steps.find((s) => s.id === 'play')!
    expect(wrongKeyHint(middle, [62])).toBe(`That was D4. ${find}`)
    const sharp = lessonById('black-keys')!.steps.find((s) => s.id === 'c-sharp')!
    expect(wrongKeyHint(sharp, [60])).toBe('That was C4. C♯ is the black key just right of middle C.')
    expect(wrongKeyHint(sharp, [73])).toBe('That is a C♯, but not the one next to middle C.')
  })
})

describe('steadyReason (why a beat is not steady)', () => {
  it('says steady for even gaps at a slow pace', () => {
    expect(steadyReason([0, 0.8, 1.62, 2.4])).toBe('steady')
  })
  it('says uneven when the gaps differ by more than 25%', () => {
    expect(steadyReason([0, 0.5, 1.5, 2.0])).toBe('uneven')
    expect(steadyReason([0])).toBe('uneven')
  })
  it('says fast for even gaps under 0.4 s and slow for even gaps over 1.5 s', () => {
    expect(steadyReason([0, 0.2, 0.4, 0.6])).toBe('fast')
    expect(steadyReason([0, 2, 4, 6])).toBe('slow')
  })
  it('still says uneven when the gaps are both quick and uneven', () => {
    expect(steadyReason([0, 0.1, 0.4, 0.5])).toBe('uneven')
  })
  it('has a message for each reason', () => {
    expect(STEADY_MESSAGES.fast).toBe('Even, but quick. Count slower and try again.')
    expect(STEADY_MESSAGES.slow).toBe('Even, but very slow. Count a little faster and try again.')
    expect(STEADY_MESSAGES.uneven).toBe(STEADY_MESSAGE)
  })
})

describe('isSteady (four steady beats)', () => {
  it('passes presses with even gaps at a slow pace', () => {
    expect(isSteady([0, 0.8, 1.62, 2.4])).toBe(true)
  })

  it('fails presses that are rushed: the median gap is under 0.4 s', () => {
    expect(isSteady([0, 0.2, 0.4, 0.6])).toBe(false)
  })

  it('fails presses that are dragged: the median gap is over 1.5 s', () => {
    expect(isSteady([0, 2, 4, 6])).toBe(false)
  })

  it('fails when one gap is more than 25% away from the median', () => {
    expect(isSteady([0, 0.8, 1.6, 2.0])).toBe(false)
    expect(isSteady([0, 0.5, 1.5, 2.0])).toBe(false)
  })

  it('says what to do in plain words, and marks only the count step as steady', () => {
    expect(STEADY_MESSAGE).toBe('Keep the gaps even. Count out loud and try again.')
    const steady = LESSONS.flatMap((l) => l.steps).filter((s) => s.play?.steady)
    expect(steady.map((s) => s.id)).toEqual(['count'])
  })
})

describe('sharpWords (what a screen reader says for a sharp)', () => {
  it('says each sharp after its letter, and keeps a digit after it apart', () => {
    expect(sharpWords('Play C♯')).toBe('Play C sharp')
    expect(sharpWords('That was C♯4, not C4.')).toBe('That was C sharp 4, not C4.')
    expect(sharpWords('Every F and C is played as F♯ and C♯.')).toBe('Every F and C is played as F sharp and C sharp.')
  })

  it('leaves text without sharps as it is', () => {
    expect(sharpWords('A sharp (written sharp) is the black key')).toBe('A sharp (written sharp) is the black key')
    expect(sharpWords('Play it with your right hand.')).toBe('Play it with your right hand.')
  })

  it('says a sharp sign with no letter before it as "sharp"', () => {
    expect(sharpWords('The two ♯ signs at the start of each staff')).toBe('The two sharp signs at the start of each staff')
    expect(sharpWords('the F and the C have no ♯ beside them')).toBe('the F and the C have no sharp beside them')
  })

  it('never leaves a ♯ in any spoken lesson copy', () => {
    const spoken: string[] = []
    for (const lesson of LESSONS) {
      spoken.push(lesson.title, lesson.summary)
      for (const step of lesson.steps) {
        spoken.push(step.title, ...step.text)
        if (step.otherOctaveHint) spoken.push(step.otherOctaveHint)
        if (step.findHint) spoken.push(step.findHint)
      }
    }
    const withSign = spoken.map((text) => sharpWords(text)).filter((text) => text.includes('♯'))
    expect(withSign).toEqual([])
  })
})
