import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export type LocateResult =
  | { found: true; path: string; kind: 'exe' | 'shim' }
  | { found: false; reason: string }

export interface LocateOptions {
  platform?: NodeJS.Platform
  env?: Record<string, string | undefined>
  exists?: (file: string) => boolean
  homeDir?: string
}

export const NOT_FOUND_REASON =
  'Claude Code was not found on this PC. Install Claude Code from its official page, open it once and sign in.'

// Looks for the `claude` program. It only looks at files; it never starts anything.
// Order: a real program (.exe or plain file) first, a .cmd shim only as a last choice.
export function locateClaude(options: LocateOptions = {}): LocateResult {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const exists = options.exists ?? existsSync
  const win = platform === 'win32'
  const p = win ? path.win32 : path.posix
  const home = options.homeDir ?? homedir()

  // Only absolute folders count: a relative entry (".", "bin", "") would depend on where the app runs.
  const absolute = (dir: string | undefined): dir is string =>
    dir !== undefined && (win ? /^[A-Za-z]:[\\/]/.test(dir) : dir.startsWith('/'))

  const get = (name: string): string | undefined => {
    if (!win) return env[name]
    const key = Object.keys(env).find((k) => k.toLowerCase() === name.toLowerCase())
    return key === undefined ? undefined : env[key]
  }

  const pathDirs = (get('PATH') ?? '')
    .split(win ? ';' : ':')
    .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter(absolute)

  const first = (candidates: string[]): string | undefined =>
    candidates.filter(absolute).find((c) => exists(c))

  if (win) {
    const profileEnv = get('USERPROFILE')
    const profile = absolute(profileEnv) ? profileEnv : home
    const localEnv = get('LOCALAPPDATA')
    const local = absolute(localEnv) ? localEnv : undefined
    const roamingEnv = get('APPDATA')
    const roaming = absolute(roamingEnv) ? roamingEnv : undefined
    const exeCandidates = [
      ...pathDirs.map((d) => p.join(d, 'claude.exe')),
      p.join(profile, '.local', 'bin', 'claude.exe'),
      ...(local ? [p.join(local, 'Programs', 'claude', 'claude.exe')] : [])
    ]
    const exe = first(exeCandidates)
    if (exe) return { found: true, path: exe, kind: 'exe' }
    const shimCandidates = [
      ...pathDirs.map((d) => p.join(d, 'claude.cmd')),
      ...(roaming ? [p.join(roaming, 'npm', 'claude.cmd')] : [])
    ]
    const shim = first(shimCandidates)
    if (shim) return { found: true, path: shim, kind: 'shim' }
    return { found: false, reason: NOT_FOUND_REASON }
  }

  const candidates = [
    ...pathDirs.map((d) => p.join(d, 'claude')),
    p.join(home, '.local', 'bin', 'claude'),
    p.join(home, '.claude', 'local', 'claude'),
    p.join(home, '.npm-global', 'bin', 'claude'),
    '/usr/local/bin/claude',
    ...(platform === 'darwin' ? ['/opt/homebrew/bin/claude'] : [])
  ]
  const found = first(candidates)
  return found ? { found: true, path: found, kind: 'exe' } : { found: false, reason: NOT_FOUND_REASON }
}
