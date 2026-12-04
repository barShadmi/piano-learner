// Fetches the Windows embeddable Python 3.12 into build/python and installs the
// helper's packages into it. Run by CI before `npm run dist:win` (npm run fetch:python).
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'

export const PYTHON_URL = 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip'

// The SHA-256 of python-3.12.10-embed-amd64.zip, taken from the first CI download over HTTPS from python.org.
// A different download stops the script.
export const EXPECTED_SHA256 = '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function checkSha256(bytes, expected) {
  const actual = sha256Hex(bytes)
  const want = String(expected).trim().toLowerCase()
  return { ok: want !== '' && actual === want, actual }
}

// Adds the site-packages folder and switches `import site` on, once.
export function editPth(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/).filter((l, i, all) => !(l === '' && i === all.length - 1))
  const out = lines.map((l) => (l.trim() === '#import site' ? 'import site' : l))
  if (!out.includes('Lib\\site-packages')) {
    const at = out.indexOf('import site')
    if (at === -1) out.push('Lib\\site-packages')
    else out.splice(at, 0, 'Lib\\site-packages')
  }
  if (!out.includes('import site')) out.push('import site')
  return out.join(eol) + eol
}

// The pip arguments that install the helper's packages. Every package in helper/requirements.txt is hash-pinned,
// and --require-hashes makes pip refuse any file whose SHA-256 is not listed there.
export function pipInstallArgs(root, target) {
  return [
    '-m', 'pip', 'install',
    '--no-cache-dir',
    '--require-hashes',
    '--only-binary=:all:',
    '--python-version', '3.12',
    '--platform', 'win_amd64',
    '--target', join(target, 'Lib', 'site-packages'),
    '-r', join(root, 'helper', 'requirements.txt')
  ]
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const target = join(root, 'build', 'python')

  console.log(`Downloading ${PYTHON_URL}`)
  const res = await fetch(PYTHON_URL)
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())

  const check = checkSha256(bytes, EXPECTED_SHA256)
  console.log(`Computed SHA-256: ${check.actual}`)
  if (!check.ok) {
    throw new Error(
      EXPECTED_SHA256 === ''
        ? 'EXPECTED_SHA256 is not set in scripts/fetch-python.mjs. Check the hash above against python.org, then put it in the script.'
        : `SHA-256 does not match. Expected ${EXPECTED_SHA256}, got ${check.actual}.`
    )
  }

  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  const files = unzipSync(new Uint8Array(bytes))
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith('/')) continue
    const dest = join(target, name)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, data)
  }

  const pthPath = join(target, 'python312._pth')
  if (!existsSync(pthPath)) throw new Error('python312._pth is missing from the Python zip.')
  writeFileSync(pthPath, editPth(readFileSync(pthPath, 'utf8')))

  // Install with the runner's own Python, aimed at the Windows 3.12 layout.
  const python = process.platform === 'win32' ? 'python' : 'python3'
  const pip = spawnSync(python, pipInstallArgs(root, target), { stdio: 'inherit' })
  if (pip.status !== 0) throw new Error('pip install failed.')
  console.log(`Python is ready in ${target}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
