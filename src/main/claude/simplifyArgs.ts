// The exact, fixed argument list for making one simpler version of a song. The prompt is not here (it
// goes on standard input). Claude gets NO tools at all (`--tools ""`) and no permission to use any, so it
// can only answer with text: it cannot read a file, run a command or reach the web.
import { HARDENING_ARGS, assertArgInputs, type ScanArgsInput } from './scanArgs'

export type SimplifyArgsInput = ScanArgsInput

export function buildSimplifyArgs(input: SimplifyArgsInput): string[] {
  assertArgInputs(input)
  return [
    '-p',
    '--output-format',
    'json',
    '--json-schema',
    input.schema,
    '--tools',
    '',
    '--permission-mode',
    'dontAsk',
    '--no-session-persistence',
    ...HARDENING_ARGS,
    '--model',
    input.model
  ]
}
