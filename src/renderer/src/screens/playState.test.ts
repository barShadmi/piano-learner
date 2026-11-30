import { describe, expect, it } from 'vitest'
import { engineStart, practiceStartS, leadInEnd, loopAriaLabel, loopLabel, loopLeadStartS, loopLegend, nextTempoAfterRun, stepUpText, playView, soundIsRunning, SOUND_OFF, waitingText, firstTimeShown, noPianoText, keysPressed, FIRST_TIME_LINE } from './playState'

describe('engineStart', () => {
  it('waits for the rest of the lead-in when the clock is before 0', () => {
    expect(engineStart(-2)).toEqual({ kind: 'wait', waitMs: 2000 })
    expect(engineStart(-0.5)).toEqual({ kind: 'wait', waitMs: 500 })
  })
  it('starts at once from the clock position when it is 0 or later', () => {
    expect(engineStart(0)).toEqual({ kind: 'now', fromMs: 0 })
    expect(engineStart(12.5)).toEqual({ kind: 'now', fromMs: 12500 })
  })
})

describe('engineStart at a slower tempo', () => {
  it('divides the lead-in wait by the speed', () => {
    expect(engineStart(-2, 0.5)).toEqual({ kind: 'wait', waitMs: 4000 })
    expect(engineStart(-0.5, 0.25)).toEqual({ kind: 'wait', waitMs: 2000 })
  })
  it('starts the engine song at the song position divided by the speed', () => {
    expect(engineStart(12.5, 0.5)).toEqual({ kind: 'now', fromMs: 25000 })
    expect(engineStart(1, 0.25)).toEqual({ kind: 'now', fromMs: 4000 })
  })
  it('is the same as before at full speed', () => {
    expect(engineStart(-2, 1)).toEqual(engineStart(-2))
  })
})

describe('nextTempoAfterRun', () => {
  const good = { total: 20, hit: 19, wrong: 1 }
  const base = { percent: 60, auto: true, changedByHand: false, mode: 'learn' as const, summary: good }
  it('steps up after a good Watch or Learn run', () => {
    expect(nextTempoAfterRun(base)).toBe(70)
    expect(nextTempoAfterRun({ ...base, mode: 'watch' })).toBe(70)
  })
  it('never steps up in Listen', () => {
    expect(nextTempoAfterRun({ ...base, mode: 'listen' })).toBeUndefined()
  })
  it('never steps up when Bar changed the tempo during the run', () => {
    expect(nextTempoAfterRun({ ...base, changedByHand: true })).toBeUndefined()
  })
  it('never steps up when the box is off, at 100, or after a poor run', () => {
    expect(nextTempoAfterRun({ ...base, auto: false })).toBeUndefined()
    expect(nextTempoAfterRun({ ...base, percent: 100 })).toBeUndefined()
    expect(nextTempoAfterRun({ ...base, summary: { total: 20, hit: 10, wrong: 0 } })).toBeUndefined()
  })
  it('does nothing when no mode has run', () => {
    expect(nextTempoAfterRun({ ...base, mode: undefined })).toBeUndefined()
  })
})

describe('stepUpText', () => {
  it('names the next tempo', () => {
    expect(stepUpText(70)).toBe('Nice run. Next time: 70% speed.')
  })
  it('says pass for a pass of a loop', () => {
    expect(stepUpText(70, 'pass')).toBe('Nice round. Next time: 70% speed.')
  })
})

describe('loopLeadStartS', () => {
  const notes = [{ startS: 4.8 }, { startS: 5.4 }]
  it('starts one second before a section that is not at the start of the song', () => {
    expect(loopLeadStartS(4.8, notes, 2, -2)).toBeCloseTo(3.8)
  })
  it('starts at the normal lead-in before the first practised note when the section starts with the song', () => {
    expect(loopLeadStartS(0, [{ startS: 0.5 }, { startS: 1 }], 2, -2)).toBeCloseTo(-1.5)
  })
  it('uses the fallback when the section at the song start has no practised notes', () => {
    expect(loopLeadStartS(0, [], 2, -2)).toBe(-2)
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
  it('tells how to hear the song again when it has finished', () => {
    const v = playView({ activity: 'finished' })
    expect(v.status).toBe('Song finished. Press Listen to hear it again.')
    expect(v.pauseDisabled).toBe(true)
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
    expect(SOUND_OFF).toBe('Sound is off. Press Open Sound to turn it on.')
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
    expect(v.status).toBe('Playing: it waits for you.')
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
  it('names one key', () => {
    expect(waitingText([50])).toBe('Waiting for you: D3.')
  })
  it('names two keys with "and"', () => {
    expect(waitingText([50, 54])).toBe('Waiting for you: D3 and F#3.')
  })
  it('names three keys with commas and "and"', () => {
    expect(waitingText([48, 52, 55])).toBe('Waiting for you: C3, E3 and G3.')
  })
  it('is empty when nothing is waited for', () => {
    expect(waitingText([])).toBe('')
  })
})

describe('practiceStartS', () => {
  const notes = [{ startS: 9.6 }, { startS: 12 }]
  it('is the first practised note minus the lead-in', () => {
    expect(practiceStartS(notes, 2, 0)).toBe(7.6)
  })
  it('uses the first note in time even when the list is not sorted', () => {
    expect(practiceStartS([{ startS: 12 }, { startS: 9.6 }], 2, 0)).toBe(7.6)
  })
  it('falls back when there are no practised notes', () => {
    expect(practiceStartS([], 2, -2)).toBe(-2)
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
