import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))

const ASSETS = [
  'viveeditor.classic.iife.js',
  'viveeditor.markdown.iife.js',
  'viveeditor.docx.iife.js',
  'viveeditor.panels.iife.js',
  'viveeditor.review.iife.js',
  'viveeditor.collab.iife.js',
  'viveeditor.css',
]

const missing = ASSETS.filter((name) => !existsSync(root(`packages/viveeditor/dist/${name}`)))
if (missing.length > 0) {
  console.error(`Missing ${missing.join(', ')}. Run "pnpm build" first.`)
  process.exit(1)
}

mkdirSync(root('integrations/laravel/resources/dist'), { recursive: true })
for (const name of ASSETS) {
  cpSync(
    root(`packages/viveeditor/dist/${name}`),
    root(`integrations/laravel/resources/dist/${name}`),
  )
}
const sha384 = (path) =>
  `sha384-${createHash('sha384').update(readFileSync(path)).digest('base64')}`
const { version } = JSON.parse(readFileSync(root('packages/viveeditor/package.json'), 'utf8'))
const files = Object.fromEntries(
  ASSETS.map((name) => [name, sha384(root(`integrations/laravel/resources/dist/${name}`))]),
)
writeFileSync(
  root('integrations/laravel/resources/dist/integrity.json'),
  `${JSON.stringify({ version, files }, null, 2)}\n`,
)
console.log('Laravel assets ready in integrations/laravel/resources/dist.')
