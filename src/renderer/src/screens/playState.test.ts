import { describe, expect, it } from 'vitest'
import { handsChipLabel, leadInEnd, loopAriaLabel, loopLabel, loopLegend, playView, soundIsRunning, SOUND_OFF, waitingText, firstTimeShown, noPianoText, keysPressed, NO_KEYS_LINE, FIRST_TIME_LINE, videoAdvice, waitedKeys, SILENT_END_LINE } from './playState'

describe('handsChipLabel', () => {
  it('reads Hands: Both, Hands: Right or Hands: Left', () => {
    expect(handsChipLabel('both')).toBe('Hands: Both')
    expect(handsChipLabel('right')).toBe('Hands: Right')
    expect(handsChipLabel('left')).toBe('Hands: Left')
  })
})

describe('loopLabel and loopLegend', () => {
  it('reads Loop: off when the loop is off, whatever the range', () => {
    expect(loopLabel({ on: false, fromBar: 5, toBar: 8 })).toBe('Loop: off')
  })
  it('names the bars when the loop is on', () => {
    expect(loopLabel({ on: true, fromBar: 5, toBar: 8 })).toBe('Loop: 5–8')
    expect(loopAriaLabel({ on: true, fromBar: 5, toBar: 8 })).toBe('Loop: 5–8 (bars 5 to 8)')
    expect(loopAriaLabel({ on: false, fromBar: 5, toBar: 8 })).toBe('Loop: off')
    expect(loopLegend({ on: true, fromBar: 5, toBar: 8 })).toBe('Looping bars 5 to 8')
  })
  it('says bar, not bars 3 to 3, for a one-bar section', () => {
    expect(loopLabel({ on: true, fromBar: 3, toBar: 3 })).toBe('Loop: 3')
    expect(loopAriaLabel({ on: true, fromBar: 3, toBar: 3 })).toBe('Loop: 3 (bar 3)')
    expect(loopLegend({ on: true, fromBar: 3, toBar: 3 })).toBe('Looping bar 3')
  })
})

describe('leadInEnd', () => {
  it('seeks the clock to 0 and sends 0, even when the timer fired a few ms late', () => {
    expect(leadInEnd()).toEqual({ seekS: 0, fromMs: 0 })
  })
})

describe('playView with the other hand playing', () => {
  it('says the other hand plays for you in Play along, and keeps the old words otherwise', () => {
    expect(playView({ activity: 'watch', otherHandPlays: true }).status).toBe('You play along. The other hand plays for you.')
    expect(playView({ activity: 'watch', otherHandPlays: false }).status).toBe('You play along. The song is silent.')
    expect(playView({ activity: 'watch' }).status).toBe('You play along. The song is silent.')
    expect(playView({ activity: 'learn', otherHandPlays: true }).status).toBe('Learn: the song waits for you.')
  })
})

describe('playView', () => {
  const idle = playView({ activity: 'idle' })
  it('says nothing and has nothing pressed before the first press', () => {
    expect(idle.status).toBe('')
    expect(idle.listenPressed).toBe(false)
    expect(idle.watchPressed).toBe(false)
    expect(idle.pauseDisabled).toBe(true)
    expect(idle.soundLink).toBe(false)
  })
  it('shows Listen pressed and enables Pause while it plays with sound', () => {
    const v = playView({ activity: 'listen' })
    expect(v.status).toBe('Playing with sound.')
    expect(v.listenPressed).toBe(true)
    expect(v.watchPressed).toBe(false)
    expect(v.pauseDisabled).toBe(false)
  })
  it('shows Watch pressed and enables Pause while it plays without sound', () => {
    const v = playView({ activity: 'watch' })
    expect(v.status).toBe('You play along. The song is silent.')
    expect(v.watchPressed).toBe(true)
    expect(v.listenPressed).toBe(false)
    expect(v.pauseDisabled).toBe(false)
  })
  it('says Paused and disables Pause when paused', () => {
    const v = playView({ activity: 'paused' })
    expect(v.status).toBe('Paused.')
    expect(v.pauseDisabled).toBe(true)
    expect(v.listenPressed).toBe(false)
    expect(v.watchPressed).toBe(false)
  })
  it('lights the mode that was used once the song has finished, and no other', () => {
    const learn = playView({ activity: 'finished', mode: 'learn' })
    expect([learn.listenPressed, learn.watchPressed, learn.learnPressed]).toEqual([false, false, true])
    expect(learn.listenClass).toBe('button button-secondary')
    expect(learn.learnClass).toBe('button')
    const watch = playView({ activity: 'finished', mode: 'watch' })
    expect([watch.listenPressed, watch.watchPressed, watch.learnPressed]).toEqual([false, true, false])
    const listen = playView({ activity: 'finished', mode: 'listen' })
    expect([listen.listenPressed, listen.watchPressed, listen.learnPressed]).toEqual([true, false, false])
  })

  it('tells how to hear the song again when it has finished', () => {
    const v = playView({ activity: 'finished' })
    expect(v.status).toBe('Song finished. Press Listen to hear it again.')
    expect(v.pauseDisabled).toBe(true)
  })
  it('says the sound was off, with the Open Sound link, when a Listen with no sound has finished', () => {
    const v = playView({ activity: 'finished', mode: 'listen', silentEnd: true })
    expect(SILENT_END_LINE).toBe('Song finished with no sound. Press Open Sound & Delay, then Listen.')
    expect(v.status).toBe(SILENT_END_LINE)
    expect(v.soundLink).toBe(true)
    expect(v.listenPressed).toBe(true)
    expect(v.pauseDisabled).toBe(true)
  })
  it('keeps "Press Listen to hear it again." with no link after a Listen that was heard', () => {
    const v = playView({ activity: 'finished', mode: 'listen', silentEnd: false })
    expect(v.status).toBe('Song finished. Press Listen to hear it again.')
    expect(v.soundLink).toBe(false)
  })
  it('does not use the sound-off end line after a Watch that finished', () => {
    const v = playView({ activity: 'finished', mode: 'watch', silentEnd: true })
    expect(v.status).toBe('Song finished. Press Listen to hear it again.')
    expect(v.soundLink).toBe(false)
  })
  it('shows the engine reason with the Sound link while the notes fall without sound', () => {
    const v = playView({ activity: 'watch', reason: SOUND_OFF })
    expect(v.status).toBe(SOUND_OFF)
    expect(v.soundLink).toBe(true)
    expect(v.watchPressed).toBe(true)
    expect(v.pauseDisabled).toBe(false)
  })
})

describe('soundIsRunning', () => {
  it('is true only when the engine phase is on', () => {
    expect(soundIsRunning({ phase: 'on' })).toBe(true)
    expect(soundIsRunning({ phase: 'off' })).toBe(false)
    expect(soundIsRunning({ phase: 'starting' })).toBe(false)
    expect(soundIsRunning({ phase: 'failed' })).toBe(false)
  })
  it('says how to turn the sound on', () => {
    expect(SOUND_OFF).toBe('Sound is off. Press Open Sound & Delay to turn it on.')
  })
})

describe('playView while waiting for the engine', () => {
  it('shows Starting the sound with Listen as the mode that is on, and no Sound link', () => {
    const v = playView({ activity: 'starting' })
    expect(v.status).toBe('Starting the sound…')
    expect(v.listenPressed).toBe(true)
    expect(v.soundLink).toBe(false)
    expect(v.pauseDisabled).toBe(true)
  })
})

describe('playView button looks', () => {
  it('before any press: Listen is primary, Watch secondary', () => {
    const v = playView({ activity: 'idle' })
    expect(v.listenClass).toBe('button')
    expect(v.watchClass).toBe('button button-secondary')
  })
  it('while Listen runs: Listen primary, Watch secondary', () => {
    const v = playView({ activity: 'listen' })
    expect(v.listenClass).toBe('button')
    expect(v.watchClass).toBe('button button-secondary')
  })
  it('while Watch runs: Watch primary, Listen secondary', () => {
    const v = playView({ activity: 'watch' })
    expect(v.watchClass).toBe('button')
    expect(v.listenClass).toBe('button button-secondary')
  })
  it('when paused, the mode that was running stays primary and pressed', () => {
    const w = playView({ activity: 'paused', mode: 'watch' })
    expect(w.watchPressed).toBe(true)
    expect(w.watchClass).toBe('button')
    expect(w.listenClass).toBe('button button-secondary')
    const l = playView({ activity: 'paused', mode: 'listen' })
    expect(l.listenPressed).toBe(true)
    expect(l.listenClass).toBe('button')
    expect(l.watchClass).toBe('button button-secondary')
    expect(l.pauseDisabled).toBe(true)
  })
  it('after a restart (idle) nothing is pressed even if a mode ran before', () => {
    const v = playView({ activity: 'idle', mode: 'watch' })
    expect(v.watchPressed).toBe(false)
    expect(v.listenClass).toBe('button')
  })
})

describe('playView in Learn', () => {
  it('shows Learn pressed and primary, says it waits for you, and enables Pause', () => {
    const v = playView({ activity: 'learn' })
    expect(v.status).toBe('Learn: the song waits for you.')
    expect(v.learnPressed).toBe(true)
    expect(v.learnClass).toBe('button')
    expect(v.listenPressed).toBe(false)
    expect(v.watchPressed).toBe(false)
    expect(v.listenClass).toBe('button button-secondary')
    expect(v.watchClass).toBe('button button-secondary')
    expect(v.pauseDisabled).toBe(false)
  })
  it('keeps Learn pressed while paused, and Pause disabled', () => {
    const v = playView({ activity: 'paused', mode: 'learn' })
    expect(v.learnPressed).toBe(true)
    expect(v.learnClass).toBe('button')
    expect(v.pauseDisabled).toBe(true)
  })
  it('Learn is secondary and not pressed in the other modes and before any press', () => {
    expect(playView({ activity: 'idle' }).learnClass).toBe('button button-secondary')
    expect(playView({ activity: 'idle' }).learnPressed).toBe(false)
    expect(playView({ activity: 'watch' }).learnPressed).toBe(false)
    expect(playView({ activity: 'listen' }).learnClass).toBe('button button-secondary')
    expect(playView({ activity: 'paused', mode: 'watch' }).learnPressed).toBe(false)
  })
})

describe('waitingText', () => {
  const note = (pitch: number, hand: 'left' | 'right', finger: 1 | 2 | 3 | 4 | 5 | undefined, startS = 0) => ({ id: `${pitch}@${startS}`, pitch, hand, finger, startS, endS: startS + 1 })
  it('names one key with its hand and finger', () => {
    expect(waitingText([78], [note(78, 'right', 3)], 0)).toBe('Waiting for you: F♯5 (right hand, finger 3).')
  })
  it('names a key with a hand but no finger', () => {
    expect(waitingText([50], [note(50, 'left', undefined)], 0)).toBe('Waiting for you: D3 (left hand).')
  })
  it('names two keys of a chord with the hand letter and finger, joined with "and"', () => {
    const notes = [note(50, 'left', 5), note(54, 'left', 3)]
    expect(waitingText([50, 54], notes, 0)).toBe('Waiting for you: D3 (L5) and F♯3 (L3).')
  })
  it('names three keys with commas and "and"', () => {
    const notes = [note(48, 'left', 5), note(52, 'left', 3), note(55, 'left', 1)]
    expect(waitingText([48, 52, 55], notes, 0)).toBe('Waiting for you: C3 (L5), E3 (L3) and G3 (L1).')
  })
  it('takes the note of that pitch that is nearest to the time the song waits at', () => {
    const notes = [note(60, 'left', 5, 0), note(60, 'right', 1, 10)]
    expect(waitingText([60], notes, 9.9)).toBe('Waiting for you: C4 (right hand, finger 1).')
  })
  it('names the key alone when the song has no such note', () => {
    expect(waitingText([50], [], 0)).toBe('Waiting for you: D3.')
    expect(waitingText([50])).toBe('Waiting for you: D3.')
  })
  it('is empty when nothing is waited for', () => {
    expect(waitingText([])).toBe('')
  })
  it('has a spoken form with sharps spelled out and the hand in words, also in a chord', () => {
    expect(waitingText([78], [note(78, 'right', 3)], 0, true)).toBe('Waiting for you: F sharp 5 (right hand, finger 3).')
    const notes = [note(50, 'left', 5), note(54, 'left', 3)]
    expect(waitingText([50, 54], notes, 0, true)).toBe('Waiting for you: D3 (left hand, finger 5) and F sharp 3 (left hand, finger 3).')
    expect(waitingText([], [], 0, true)).toBe('')
  })
})

describe('firstTimeShown', () => {
  it('shows the first-time line for a song with no saved setting that has not started a run', () => {
    expect(firstTimeShown({ savedSetting: false, started: false })).toBe(true)
  })

  it('hides it once the song has a saved tempo or hands setting', () => {
    expect(firstTimeShown({ savedSetting: true, started: false })).toBe(false)
  })

  it('hides it once Bar has started a run', () => {
    expect(firstTimeShown({ savedSetting: false, started: true })).toBe(false)
  })

  it('has the words the plan asks for', () => {
    expect(FIRST_TIME_LINE).toBe('New? Choose Hands: Right, then press Learn.')
  })
})

describe('noPianoText', () => {
  it('asks for the piano before Learn', () => {
    expect(noPianoText('learn')).toBe('Connect your piano and switch it on, then press Learn.')
  })

  it('asks for the piano before Play along', () => {
    expect(noPianoText('watch')).toBe('Connect your piano and switch it on, then press Play along.')
  })
})

describe('NO_KEYS_LINE', () => {
  it('says no keys were played, points to Learn and to Sound', () => {
    expect(NO_KEYS_LINE).toBe('No keys were played. Try Learn: it waits for you. If you were playing, check Sound & Delay.')
  })
})

describe('keysPressed', () => {
  it('is false when the run has no right and no wrong key', () => {
    expect(keysPressed({ hit: 0, wrong: 0 })).toBe(false)
  })

  it('is true for a wrong key alone', () => {
    expect(keysPressed({ hit: 0, wrong: 1 })).toBe(true)
  })

  it('is true for a right key alone', () => {
    expect(keysPressed({ hit: 1, wrong: 0 })).toBe(true)
  })
})

describe('waitedKeys', () => {
  const note = (pitch: number, hand: 'left' | 'right', finger: 1 | 2 | 3 | 4 | 5 | undefined, startS = 0) => ({ id: `${pitch}@${startS}`, pitch, hand, finger, startS, endS: startS + 1 })
  it('gives each waited key its hand and finger, from the note nearest to where the song waits', () => {
    const notes = [note(60, 'left', 5, 0), note(60, 'right', 1, 10), note(64, 'right', 3, 10)]
    const { lit, fingers } = waitedKeys([60, 64], notes, 9.9)
    expect([...lit]).toEqual([[60, 'right'], [64, 'right']])
    expect([...fingers]).toEqual([[60, 1], [64, 3]])
  })
  it('leaves the finger out when the note has none, and skips a key the song has no note for', () => {
    const { lit, fingers } = waitedKeys([50, 70], [note(50, 'left', undefined)], 0)
    expect([...lit]).toEqual([[50, 'left']])
    expect(fingers.size).toBe(0)
  })
  it('is empty when nothing is waited for', () => {
    expect(waitedKeys([], [], 0).lit.size).toBe(0)
  })
})

describe('videoAdvice', () => {
  it('says the song starts slow, with the real speed', () => {
    expect(videoAdvice(50)).toBe('New song from a video: choose Hands: Right, then press Learn. It starts slow, at 50%.')
    expect(videoAdvice(60)).toBe('New song from a video: choose Hands: Right, then press Learn. It starts slow, at 60%.')
  })

  it('does not say slow when the speed was raised', () => {
    expect(videoAdvice(100)).toBe('New song from a video: choose Hands: Right, then press Learn. The speed is 100%. Try 60% or less first.')
  })
})
