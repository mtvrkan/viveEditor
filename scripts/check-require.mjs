import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))

const SKIPPED = {
  '@viveeditor/angular': 'published from dist by ng-packagr, consumed through the Angular compiler',
  '@viveeditor/element': 'defines a custom element, needs HTMLElement at load',
  '@viveeditor/svelte': 'ships .svelte components, needs the Svelte compiler',
}

const packages = readdirSync(root('packages'))
  .map((dir) => ({
    dir,
    pkg: JSON.parse(readFileSync(root(`packages/${dir}/package.json`), 'utf8')),
  }))
  .filter(({ pkg }) => !pkg.private)

const given = process.argv[2]
const out = given ? resolve(given) : mkdtempSync(join(tmpdir(), 'viveeditor-require-'))
const specifiers = []

try {
  for (const { dir, pkg } of packages) {
    const link = join(out, 'node_modules', pkg.name)
    mkdirSync(dirname(link), { recursive: true })
    rmSync(link, { recursive: true, force: true })
    symlinkSync(root(`packages/${dir}`), link, 'dir')
    if (SKIPPED[pkg.name]) {
      console.log(`- ${pkg.name} skipped: ${SKIPPED[pkg.name]}`)
      continue
    }
    for (const entry of Object.keys(pkg.exports ?? { '.': null })) {
      if (!/\.(css|json)$/.test(entry)) specifiers.push(`${pkg.name}${entry.slice(1)}`)
    }
  }
  writeFileSync(join(out, 'package.json'), '{ "private": true, "type": "commonjs" }\n')
  writeFileSync(
    join(out, 'check.cjs'),
    `const specifiers = ${JSON.stringify(specifiers)}
const failures = []
const main = async () => {
  for (const specifier of specifiers) {
    try {
      const required = Object.keys(require(specifier)).filter((key) => key !== 'module.exports' && key !== '__esModule').sort()
      const imported = Object.keys(await import(specifier)).sort()
      if (required.join() !== imported.join()) throw new Error('require() and import() exports differ')
      if (required.length === 0) throw new Error('no exports')
      console.log('✓ ' + specifier)
    } catch (error) {
      console.log('✗ ' + specifier)
      failures.push(specifier + ': ' + (error && error.message))
    }
  }
  if (failures.length > 0) {
    console.error('\\n' + failures.join('\\n'))
    process.exit(1)
  }
  console.log('\\n' + specifiers.length + ' entry points loaded with require().')
}
main()
`,
  )
  execFileSync(process.execPath, ['check.cjs'], { cwd: out, stdio: 'inherit' })
} catch (error) {
  process.exitCode = 1
  if (error.status === undefined) console.error(error)
} finally {
  if (!given) rmSync(out, { recursive: true, force: true })
}
