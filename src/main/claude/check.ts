import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HARDENING_ARGS } from './scanArgs'
import { locateClaude, type LocateResult } from './locate'
import {
  SHIM_REFUSAL,
  buildSpawnPlan,
  parseEnvelope,
  runClaude,
  type RunOptions,
  type RunResult
} from './run'

export type ClaudeStatus = 'ready' | 'not-installed' | 'not-signed-in' | 'limit' | 'unknown'

export interface ClaudeCheck {
  status: ClaudeStatus
  // Plain words for Bar.
  text: string
  // Where Claude Code was found (shown on the screen). Never anything about his account.
  path?: string
}

export interface CheckOptions {
  locate?: () => LocateResult
  run?: (options: RunOptions) => Promise<RunResult>
  platform?: NodeJS.Platform
  env?: Record<string, string | undefined>
  cwd?: string
  timeoutMs?: number
  // The arguments the scan will use, so a Windows shim that could not run them is caught here.
  scanArgs?: string[]
}

export const CHECK_PROMPT = 'Reply with the word ok'
const CHECK_ARGS = [
  '-p',
  '--output-format',
  'json',
  '--no-session-persistence',
  '--permission-mode',
  'dontAsk',
  '--tools',
  '',
  ...HARDENING_ARGS
]

const TEXT: Record<Exclude<ClaudeStatus, 'unknown'>, string> = {
  ready: 'Claude Code is ready.',
  'not-installed':
    'Claude Code was not found. Install Claude Code from its official page, open it once and sign in, then try again.',
  'not-signed-in':
    'Claude Code is not signed in. Open Claude Code once and sign in with your Claude account, then try again.',
  limit: 'Your Claude plan limit has been reached. Wait for it to reset, then try again.'
}

const NOT_SIGNED_IN_WORDS = /not logged in|\/login|sign in|log in|unauthori[sz]ed|invalid api key|authentication|oauth/i
const LIMIT_WORDS = /usage limit|limit reached|rate limit|too many requests|quota|out of (extra )?usage/i

// Sorts an error from Claude into a kind. The status number is trusted first, then the words.
export function classifyProblem(
  apiStatus: number | null,
  text: string
): 'not-signed-in' | 'limit' | 'unknown' {
  if (apiStatus === 401 || apiStatus === 403) return 'not-signed-in'
  if (apiStatus === 429) return 'limit'
  if (NOT_SIGNED_IN_WORDS.test(text)) return 'not-signed-in'
  if (LIMIT_WORDS.test(text)) return 'limit'
  return 'unknown'
}

export async function checkClaude(options: CheckOptions = {}): Promise<ClaudeCheck> {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const located = (options.locate ?? (() => locateClaude({ platform, env })))()
  if (!located.found) return { status: 'not-installed', text: TEXT['not-installed'] }

  const refuse = (): ClaudeCheck => ({ status: 'unknown', text: SHIM_REFUSAL, path: located.path })
  const plan = buildSpawnPlan(located, CHECK_ARGS, platform, env)
  if (!plan.ok) return refuse()
  if (options.scanArgs && !buildSpawnPlan(located, options.scanArgs, platform, env).ok) {
    return refuse()
  }

  const run = options.run ?? runClaude
  // Claude has no tools here, but it still starts in a private empty folder, not the shared temp folder.
  const privateFolder = options.cwd === undefined ? await mkdtemp(join(tmpdir(), 'pl-check-')) : undefined
  let result: RunResult
  try {
    result = await run({
      command: plan.command,
      args: plan.args,
      windowsVerbatimArguments: plan.windowsVerbatimArguments,
      stdin: CHECK_PROMPT,
      cwd: options.cwd ?? privateFolder ?? tmpdir(),
      timeoutMs: options.timeoutMs ?? 60000,
      env
    })
  } finally {
    if (privateFolder !== undefined) await rm(privateFolder, { recursive: true, force: true }).catch(() => undefined)
  }

  const path = located.path
  if (result.outcome === 'spawn-error') {
    return { status: 'not-installed', text: TEXT['not-installed'], path }
  }
  if (result.outcome === 'timeout') {
    return { status: 'unknown', text: 'Claude Code did not answer in time. Try again in a minute.', path }
  }
  if (result.outcome !== 'exited') {
    return { status: 'unknown', text: 'The check was stopped.', path }
  }

  const envelope = parseEnvelope(result.stdout)
  if (envelope.ok) return { status: 'ready', text: TEXT.ready, path }
  const kind = classifyProblem(envelope.apiStatus, `${envelope.text} ${result.errorText}`)
  if (kind === 'unknown') {
    return { status: 'unknown', text: 'Claude Code did not answer as expected. Try again.', path }
  }
  return { status: kind, text: TEXT[kind], path }
}
