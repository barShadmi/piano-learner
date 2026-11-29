// A tiny stand-in for the `claude` program, used by tests and the app tests.
// It reads the prompt from standard input and answers like `--output-format json` does.
// What it does is chosen by words in the prompt (the picture name):
//   fail      exit code 1 with a short message on stderr
//   hang      never answer (also starts a child that never ends)
//   badjson   prints text that is not JSON
//   huge      prints more than 5 MB
//   notsignedin / limit   an error envelope like the real one
//   envcheck  answers with the names of key-like variables it can see
//   ok        (the check prompt) answers "ok"
// A scan prompt (it names line.png) is answered with a valid canned reading of two measures that starts
// on the measure the prompt says ("startMeasure 3"), so the lines of a test page chain up. These words
// are NOT read from a scan prompt, because a real prompt is full of ordinary words. What the fake does is
// chosen by a small JSON file whose path is in FAKE_CLAUDE_CONTROL (read at every call, so a test can
// change it between calls):
//   mode: 'hang' | 'fail' | 'badjson' | 'limit' | 'notsignedin'   (default: answer)
//   failMeasure: N   fail (exit 1) only for the line that starts on measure N
//   delayMs: N       wait this long before answering
//   shortBarFirst: true  a prompt without "A first reading of this line had these problems" gets a reading whose first treble bar is half a
//                    beat short; the second look (the prompt has that phrase) gets the correct one
//   callLog: FILE    append "short" or "good" to this file for every answered scan call
// A simplify prompt (it has a line "Level to write: melody" or "Level to write: melody-bass") is answered with a
// valid hand-made answer for the Canon opening sample (8 bars in D major), so the app tests can make both levels.
// It obeys the same mode, delayMs and callLog (it logs the level) words, and also:
//   badAnswer: 'melody' | 'melody-bass'   that level is answered with no notes, so the app refuses it
// Anything else answers a small empty reading as structured_output.
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

let prompt = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  prompt += chunk
})
process.stdin.on('end', () => run(prompt))

function envelope(fields) {
  return JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    api_error_status: null,
    duration_ms: 5,
    num_turns: 1,
    result: '',
    stop_reason: 'end_turn',
    session_id: '00000000-0000-0000-0000-000000000000',
    total_cost_usd: 0,
    usage: {},
    permission_denials: [],
    terminal_reason: 'completed',
    ...fields
  })
}

function readControl() {
  const file = process.env.FAKE_CLAUDE_CONTROL
  if (!file) return {}
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

// Two measures: the treble staff plays four quarter notes and then four more, the bass a whole note each.
// A line that does not start on measure 1 has one note it is "unsure" about.
function cannedReading(start) {
  const quarters = (names, unsure) =>
    names.map((name, i) => ({
      kind: 'note',
      pitches: [name],
      start: i,
      duration: 1,
      ...(unsure && i === 3 ? { unsure: 'smudged' } : {})
    }))
  const bar = (number, items) => ({ number, voices: [{ voice: 1, items }] })
  const whole = (name) => [{ kind: 'note', pitches: [name], start: 0, duration: 4 }]
  return {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    timeSignature: { beats: 4, beatUnit: 4 },
    startMeasure: start,
    measureCount: 2,
    staves: [
      {
        staff: 'treble',
        measures: [
          bar(start, quarters(['C4', 'D4', 'E4', 'F4'], start > 1)),
          bar(start + 1, quarters(['G4', 'A4', 'B4', 'C5'], false))
        ]
      },
      { staff: 'bass', measures: [bar(start, whole('C3')), bar(start + 1, whole('G2'))] }
    ]
  }
}

// Answers the way the control file says: hang, fail, bad text, an error envelope, or a good answer from
// `good()`. `failNow` is true when this very call must fail (the scan's failMeasure).
function respond(control, failNow, good) {
  const answer = () => {
    if (control.mode === 'hang') return setInterval(() => {}, 1000)
    if (control.mode === 'fail' || failNow) {
      process.stderr.write('fake claude failed on purpose')
      process.exit(1)
    }
    if (control.mode === 'badjson') return process.stdout.write('this is not json')
    if (control.mode === 'limit') {
      process.stdout.write(
        envelope({ is_error: true, api_error_status: 429, result: 'Claude usage limit reached.' })
      )
      process.exit(1)
    }
    if (control.mode === 'notsignedin') {
      process.stdout.write(
        envelope({ is_error: true, api_error_status: 401, result: 'Not logged in · Please run /login' })
      )
      process.exit(1)
    }
    good()
  }
  if (typeof control.delayMs === 'number' && control.delayMs > 0) setTimeout(answer, control.delayMs)
  else answer()
}

function scan(text) {
  const control = readControl()
  const found = /startMeasure (\d+)/.exec(text)
  const start = found ? Number(found[1]) : 1
  respond(control, control.failMeasure === start, () => {
    const reading = cannedReading(start)
    const short = control.shortBarFirst === true && !text.includes('A first reading of this line had these problems')
    if (short) reading.staves[0].measures[0].voices[0].items[3].duration = 0.5
    if (typeof control.callLog === 'string') appendFileSync(control.callLog, (short ? 'short' : 'good') + '\n')
    process.stdout.write(envelope({ result: JSON.stringify(reading), structured_output: reading }))
  })
}

// The tune of bars 5 to 8 of the Canon opening, and a low bass note in each of its 8 bars.
function cannedSimplified(level) {
  const note = (pitch, hand, bar, start, duration) => ({ pitch, hand, bar, start, duration })
  const tune = [
    ['F#5', 5, 0], ['E5', 5, 2], ['D5', 6, 0], ['C#5', 6, 2],
    ['B4', 7, 0], ['A4', 7, 2], ['B4', 8, 0], ['C#5', 8, 2]
  ].map(([pitch, bar, start]) => note(pitch, 'right', bar, start, 2))
  const bass = ['D3', 'A2', 'B2', 'F#2', 'G2', 'D3', 'G2', 'A2'].map((pitch, i) => note(pitch, 'left', i + 1, 0, 4))
  return { level, notes: level === 'melody' ? tune : [...tune, ...bass] }
}

function simplify(level) {
  const control = readControl()
  respond(control, false, () => {
    if (typeof control.callLog === 'string') appendFileSync(control.callLog, 'simplify ' + level + '\n')
    const answer = control.badAnswer === level ? { level, notes: [] } : cannedSimplified(level)
    process.stdout.write(envelope({ result: JSON.stringify(answer), structured_output: answer }))
  })
}

function run(text) {
  const level = /^Level to write: (melody-bass|melody)$/m.exec(text)
  if (level) return simplify(level[1])
  if (text.includes('line.png')) return scan(text)
  const pidFile = process.env.FAKE_CLAUDE_PIDFILE
  if (text.includes('hang')) {
    if (pidFile) {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        stdio: 'ignore'
      })
      writeFileSync(pidFile, JSON.stringify({ self: process.pid, child: child.pid }))
    }
    setInterval(() => {}, 1000)
    return
  }
  if (text.includes('fail')) {
    process.stderr.write('fake claude failed on purpose')
    process.exit(1)
  }
  if (text.includes('badjson')) {
    process.stdout.write('this is not json')
    return
  }
  if (text.includes('huge')) {
    const block = 'x'.repeat(1024 * 1024)
    for (let i = 0; i < 7; i++) process.stdout.write(block)
    return
  }
  if (text.includes('notsignedin')) {
    process.stdout.write(
      envelope({
        subtype: 'success',
        is_error: true,
        api_error_status: 401,
        result: 'Not logged in · Please run /login'
      })
    )
    process.exit(1)
  }
  if (text.includes('limit')) {
    process.stdout.write(
      envelope({
        is_error: true,
        api_error_status: 429,
        result: 'Claude usage limit reached.'
      })
    )
    process.exit(1)
  }
  if (text.includes('envcheck')) {
    const names = Object.keys(process.env).filter((n) => /API_?KEY|ANTHROPIC/i.test(n))
    process.stdout.write(envelope({ result: JSON.stringify(names) }))
    return
  }
  if (text.includes('Reply with the word ok')) {
    process.stdout.write(envelope({ result: 'ok' }))
    return
  }
  const reading = {
    clef: { treble: 'treble', bass: 'bass' },
    keyFifths: 0,
    startMeasure: 1,
    staves: [],
    measureCount: 0
  }
  process.stdout.write(envelope({ result: JSON.stringify(reading), structured_output: reading }))
}
