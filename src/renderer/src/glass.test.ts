import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Liquid glass rules, checked on the CSS text: blur only where the browser supports it, a solid fallback first, and
// "reduce transparency" turns the glass off. CSS cannot run in unit tests, so this walks the rule tree of each file.
interface Rule {
  selector: string
  body: string
  children: Rule[]
  parents: string[]
}

function parse(css: string, parents: string[] = []): Rule[] {
  const rules: Rule[] = []
  let i = 0
  while (i < css.length) {
    const open = css.indexOf('{', i)
    if (open < 0) break
    let depth = 1
    let j = open + 1
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++
      else if (css[j] === '}') depth--
      j++
    }
    const selector = css.slice(i, open).trim()
    const body = css.slice(open + 1, j - 1)
    const nested = selector.startsWith('@') && /@(media|supports)/.test(selector)
    rules.push({ selector, body: nested ? '' : body, children: nested ? parse(body, [...parents, selector]) : [], parents })
    i = j
  }
  return rules
}

const flat = (rules: Rule[]): Rule[] => rules.flatMap((r) => [r, ...flat(r.children)])

const root = join(process.cwd(), 'src/renderer')
function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : cssFiles(path)
    return name.endsWith('.css') && name !== 'tokens.css' ? [path] : []
  })
}

const withBlur = cssFiles(root).filter((f) => /backdrop-filter/.test(readFileSync(f, 'utf8')))

describe('glass surfaces', () => {
  it('exist in the shell and the menu (so the tests below are not empty)', () => {
    const names = withBlur.map((f) => f.slice(root.length + 1))
    expect(names).toContain('src/Shell.module.css')
    expect(names).toContain('src/Menu.module.css')
  })

  for (const file of withBlur) {
    const name = file.slice(root.length + 1)
    const rules = flat(parse(readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')))
    const blurred = rules.filter((r) => /backdrop-filter:[ \t]*(?!none)\S/.test(r.body))

    it(`${name}: every blur is inside @supports for backdrop-filter and only uses the glass blur token`, () => {
      expect(blurred.length).toBeGreaterThan(0)
      for (const r of blurred) {
        expect(r.parents.some((p) => /^@supports[^{]*backdrop-filter/.test(p)), r.selector).toBe(true)
        expect(r.body.match(/backdrop-filter:\s*[^;]+/g)?.every((d) => /var\(--glass-blur\)/.test(d)), r.selector).toBe(true)
      }
    })

    it(`${name}: every blurred selector has a solid background declared before it, outside @supports`, () => {
      for (const r of blurred) {
        const at = rules.indexOf(r)
        const base = rules.slice(0, at).filter((b) => b.selector === r.selector && b.parents.length === 0)
        expect(base.length, `${r.selector} base rule`).toBeGreaterThan(0)
        const bg = base.map((b) => b.body.match(/background:\s*([^;]+)/)?.[1] ?? '').filter(Boolean)
        expect(bg.length, `${r.selector} fallback background`).toBeGreaterThan(0)
        for (const value of bg) expect(value, r.selector).not.toMatch(/glass|transparent/)
      }
    })

    it(`${name}: prefers-reduced-transparency turns every blur off and goes solid`, () => {
      const reduce = rules.filter((r) => r.parents.some((p) => /prefers-reduced-transparency:\s*reduce/.test(p)))
      for (const r of blurred) {
        const off = reduce.find((x) => x.selector === r.selector)
        expect(off, `${r.selector} in the reduced-transparency block`).toBeDefined()
        expect(off!.body).toMatch(/backdrop-filter:\s*none/)
        expect(off!.body).toMatch(/background:\s*var\(--(?!glass)[\w-]+\)/)
      }
    })
  }
})

describe('glass is kept off the live screens', () => {
  it('has no blur in the Play, Lesson, Replay, sheet, keyboard or falling-note styles', () => {
    for (const f of cssFiles(root)) {
      if (/(Play|Lesson|Replay|sheet|keyboard|falling)/i.test(f.slice(root.length)) && !/lessons\/Lessons/.test(f)) {
        expect(readFileSync(f, 'utf8'), f).not.toMatch(/backdrop-filter/)
      }
    }
  })
})

describe('the glass touch on small controls stays in the browsing screens', () => {
  it('only applies a --glass-* value in page.module.css under the Shell hook [data-glass]', () => {
    const css = readFileSync(join(root, 'src/styles/page.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const glassy = flat(parse(css)).filter((r) => /--glass-/.test(r.body))
    expect(glassy.length).toBeGreaterThan(0)
    for (const r of glassy) expect(r.selector, r.selector).toMatch(/\[data-glass\]/)
  })
  it('sets that hook on the Shell root only', () => {
    expect(readFileSync(join(root, 'src/Shell.tsx'), 'utf8')).toMatch(/className=\{styles\.shell\}[^>]*data-glass/)
    for (const f of ['screens/Lesson.tsx', 'screens/Replay.tsx', 'screens/Play.tsx']) {
      expect(readFileSync(join(root, 'src', f), 'utf8'), f).not.toMatch(/data-glass/)
    }
  })
})
