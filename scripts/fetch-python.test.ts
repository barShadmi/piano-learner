import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script without type declarations
import { sha256Hex, checkSha256, editPth, PYTHON_URL } from './fetch-python.mjs'

describe('fetch-python pure functions', () => {
  it('sha256Hex matches the node crypto hash of the same bytes', () => {
    const bytes = Buffer.from('piano')
    expect(sha256Hex(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'))
  })

  it('checkSha256 accepts a matching hash in any letter case', () => {
    const bytes = Buffer.from('piano')
    const good = sha256Hex(bytes)
    expect(checkSha256(bytes, good.toUpperCase()).ok).toBe(true)
  })

  it('checkSha256 reports the computed hash when it differs', () => {
    const bytes = Buffer.from('piano')
    const result = checkSha256(bytes, 'abc')
    expect(result.ok).toBe(false)
    expect(result.actual).toBe(sha256Hex(bytes))
  })

  it('checkSha256 refuses an unset expected hash and still reports the computed one', () => {
    const bytes = Buffer.from('piano')
    const result = checkSha256(bytes, '')
    expect(result.ok).toBe(false)
    expect(result.actual).toBe(sha256Hex(bytes))
  })

  it('editPth adds the site-packages line and keeps import site on', () => {
    const original = 'python312.zip\r\n.\r\n\r\n# Uncomment to run site.main() automatically\r\n#import site\r\n'
    const edited = editPth(original)
    const lines = edited.split(/\r?\n/)
    expect(lines).toContain('Lib\\site-packages')
    expect(lines).toContain('import site')
    expect(lines).not.toContain('#import site')
    expect(lines).toContain('python312.zip')
  })

  it('editPth does not add the line twice or duplicate import site', () => {
    const once = editPth('python312.zip\n.\n#import site\n')
    const twice = editPth(once)
    expect(twice).toBe(once)
    expect(twice.split(/\r?\n/).filter((l: string) => l === 'import site')).toHaveLength(1)
  })

  it('editPth adds import site when the file has no such line', () => {
    expect(editPth('python312.zip\n.\n').split(/\r?\n/)).toContain('import site')
  })

  it('downloads the pinned 3.12.10 embeddable zip from python.org', () => {
    expect(PYTHON_URL).toBe('https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip')
  })
})
