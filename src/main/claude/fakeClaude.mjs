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
// Anything else answers a small empty reading as structured_output.
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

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

function run(text) {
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
    clef: { treble: true, bass: true },
    keyFifths: 0,
    startMeasure: 1,
    staves: [],
    measureCount: 0
  }
  process.stdout.write(envelope({ result: JSON.stringify(reading), structured_output: reading }))
}
