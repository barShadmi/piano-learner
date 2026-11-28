import { describe, expect, it } from 'vitest'
import { locateClaude } from './locate'

function fakeFiles(...files: string[]): (p: string) => boolean {
  const set = new Set(files)
  return (p) => set.has(p)
}

describe('locateClaude on Windows', () => {
  const base = {
    platform: 'win32' as const,
    homeDir: 'C:\\Users\\Bar'
  }

  it('finds claude.exe on PATH', () => {
    const r = locateClaude({
      ...base,
      env: { PATH: 'C:\\Windows;C:\\Tools' },
      exists: fakeFiles('C:\\Tools\\claude.exe')
    })
    expect(r).toEqual({ found: true, path: 'C:\\Tools\\claude.exe', kind: 'exe' })
  })

  it('reads the PATH variable whatever its letter case is', () => {
    const r = locateClaude({
      ...base,
      env: { Path: 'C:\\Tools' },
      exists: fakeFiles('C:\\Tools\\claude.exe')
    })
    expect(r).toMatchObject({ found: true, kind: 'exe' })
  })

  it('finds claude.exe in the .local\\bin folder when PATH does not list it', () => {
    const r = locateClaude({
      ...base,
      env: { PATH: 'C:\\Windows', USERPROFILE: 'C:\\Users\\Bar' },
      exists: fakeFiles('C:\\Users\\Bar\\.local\\bin\\claude.exe')
    })
    expect(r).toEqual({
      found: true,
      path: 'C:\\Users\\Bar\\.local\\bin\\claude.exe',
      kind: 'exe'
    })
  })

  it('prefers an exe in an install folder over a cmd shim on PATH', () => {
    const r = locateClaude({
      ...base,
      env: { PATH: 'C:\\npm', USERPROFILE: 'C:\\Users\\Bar' },
      exists: fakeFiles('C:\\npm\\claude.cmd', 'C:\\Users\\Bar\\.local\\bin\\claude.exe')
    })
    expect(r).toMatchObject({ found: true, kind: 'exe' })
  })

  it('reports a cmd shim as a shim', () => {
    const r = locateClaude({
      ...base,
      env: { PATH: 'C:\\Users\\Bar\\AppData\\Roaming\\npm' },
      exists: fakeFiles('C:\\Users\\Bar\\AppData\\Roaming\\npm\\claude.cmd')
    })
    expect(r).toEqual({
      found: true,
      path: 'C:\\Users\\Bar\\AppData\\Roaming\\npm\\claude.cmd',
      kind: 'shim'
    })
  })

  it('finds the npm shim in %APPDATA%\\npm even when PATH misses it', () => {
    const r = locateClaude({
      ...base,
      env: { PATH: '', APPDATA: 'C:\\Users\\Bar\\AppData\\Roaming' },
      exists: fakeFiles('C:\\Users\\Bar\\AppData\\Roaming\\npm\\claude.cmd')
    })
    expect(r).toMatchObject({ found: true, kind: 'shim' })
  })

  it('ignores empty PATH entries and quotes around entries', () => {
    const r = locateClaude({
      ...base,
      env: { PATH: ';"C:\\Tools";' },
      exists: fakeFiles('C:\\Tools\\claude.exe')
    })
    expect(r).toMatchObject({ found: true, path: 'C:\\Tools\\claude.exe' })
  })

  it('gives a plain reason when nothing is found', () => {
    const r = locateClaude({ ...base, env: { PATH: 'C:\\Windows' }, exists: () => false })
    expect(r.found).toBe(false)
    if (!r.found) expect(r.reason).toMatch(/Claude Code was not found/)
  })
})

describe('locateClaude on macOS and Linux', () => {
  const base = { homeDir: '/home/bar' }

  it('finds claude on PATH', () => {
    const r = locateClaude({
      ...base,
      platform: 'linux',
      env: { PATH: '/usr/bin:/opt/tools/bin' },
      exists: fakeFiles('/opt/tools/bin/claude')
    })
    expect(r).toEqual({ found: true, path: '/opt/tools/bin/claude', kind: 'exe' })
  })

  it('finds claude in ~/.local/bin without PATH', () => {
    const r = locateClaude({
      ...base,
      platform: 'linux',
      env: {},
      exists: fakeFiles('/home/bar/.local/bin/claude')
    })
    expect(r).toMatchObject({ found: true, path: '/home/bar/.local/bin/claude' })
  })

  it('finds the Homebrew install on macOS', () => {
    const r = locateClaude({
      ...base,
      platform: 'darwin',
      env: { PATH: '/usr/bin' },
      exists: fakeFiles('/opt/homebrew/bin/claude')
    })
    expect(r).toMatchObject({ found: true, kind: 'exe' })
  })

  it('does not look for .exe or .cmd files', () => {
    const r = locateClaude({
      ...base,
      platform: 'linux',
      env: { PATH: '/bin' },
      exists: fakeFiles('/bin/claude.exe', '/bin/claude.cmd')
    })
    expect(r.found).toBe(false)
  })
})

describe('locateClaude ignores PATH entries that are not absolute', () => {
  it('skips relative, dot and empty entries on Linux', () => {
    const asked: string[] = []
    const r = locateClaude({
      platform: 'linux',
      homeDir: '/home/bar',
      env: { PATH: '.:bin:::/usr/bin' },
      exists: (f) => {
        asked.push(f)
        return f === 'bin/claude' || f === 'claude' || f === 'claude'
      }
    })
    expect(r.found).toBe(false)
    expect(asked.every((f) => f.startsWith('/'))).toBe(true)
  })

  it('skips relative entries on Windows, including drive-less rooted ones', () => {
    const asked: string[] = []
    const r = locateClaude({
      platform: 'win32',
      homeDir: 'C:\\Users\\Bar',
      env: { PATH: '.;tools;\\tools;C:tools' },
      exists: (f) => {
        asked.push(f)
        return true
      }
    })
    expect(asked.some((f) => /^(\.|tools|\\tools|C:tools)/.test(f))).toBe(false)
    if (r.found) expect(r.path).toMatch(/^[A-Za-z]:\\/)
  })

  it('always returns an absolute path', () => {
    const r = locateClaude({
      platform: 'win32',
      homeDir: 'C:\\Users\\Bar',
      env: { PATH: 'C:\\Tools', USERPROFILE: 'relative\\profile' },
      exists: (f) => f === 'C:\\Tools\\claude.exe'
    })
    expect(r).toEqual({ found: true, path: 'C:\\Tools\\claude.exe', kind: 'exe' })
  })

  it('does not trust a relative USERPROFILE', () => {
    const asked: string[] = []
    locateClaude({
      platform: 'win32',
      homeDir: 'C:\\Users\\Bar',
      env: { PATH: '', USERPROFILE: 'relative' },
      exists: (f) => {
        asked.push(f)
        return false
      }
    })
    expect(asked.some((f) => f.startsWith('relative'))).toBe(false)
  })
})
