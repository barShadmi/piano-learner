// The exact, fixed argument list for reading one line picture. The prompt is not here (it goes
// on standard input) and neither is the picture name (the prompt names it, relative to the
// working folder).
export interface ScanArgsInput {
  // LINE_READING_SCHEMA as JSON text.
  schema: string
  // A model alias such as `opus`.
  model: string
}

// Keeps Bar's own Claude Code setup out of these calls: no MCP servers of his, no slash commands, and
// only the project's settings (none here). Sign-in still works (checked with a real `claude -p` call).
export const HARDENING_ARGS: readonly string[] = [
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--setting-sources',
  'project'
]

// Throws when the model alias or the schema is not safe to put in an argument list.
export function assertArgInputs(input: ScanArgsInput): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(input.model)) {
    throw new Error('The model name has characters that are not allowed.')
  }
  try {
    JSON.parse(input.schema)
  } catch {
    throw new Error('The schema is not valid JSON.')
  }
}

export function buildScanArgs(input: ScanArgsInput): string[] {
  assertArgInputs(input)
  return [
    '-p',
    '--output-format',
    'json',
    '--json-schema',
    input.schema,
    '--tools',
    'Read',
    '--allowedTools',
    'Read(./line.png)',
    '--permission-mode',
    'dontAsk',
    '--no-session-persistence',
    ...HARDENING_ARGS,
    '--model',
    input.model
  ]
}
