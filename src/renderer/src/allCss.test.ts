import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Every stylesheet of the screens takes its values from the tokens (styles/tokens.css): no colour of its own, no px type
// size, no px radius. CSS cannot run in unit tests, so this reads the files; the contrast test checks the tokens themselves.
const root = join(process.cwd(), 'src/renderer')
function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : cssFiles(path)
    return name.endsWith('.css') && name !== 'tokens.css' ? [path] : []
  })
}
const files = cssFiles(root)
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('every stylesheet except tokens.css', () => {
  it('finds the stylesheets (so the test is not empty)', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  for (const file of files) {
    const name = file.slice(root.length + 1)
    it(`${name} has no hex, rgb or hsl colour, no px font size and no px radius`, () => {
      const css = strip(readFileSync(file, 'utf8'))
      expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], 'hex colours').toEqual([])
      expect(css.match(/\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/g) ?? [], 'colour functions').toEqual([])
      expect(css.match(/font-size:\s*[^;]*\d+(\.\d+)?px/g) ?? [], 'px font sizes').toEqual([])
      expect(css.match(/(?<!-)font:\s*[^;]*\d+(\.\d+)?px/g) ?? [], 'px sizes in the font shorthand').toEqual([])
      expect(css.match(/border(?:-[a-z]+)*-radius:\s*[^;]*\d+(\.\d+)?px/g) ?? [], 'px radii').toEqual([])
    })
  }
})
