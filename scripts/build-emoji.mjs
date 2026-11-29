import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'emoji-data')
const require = createRequire(join(ROOT, 'package.json'))
const COMPONENT_GROUP = 2
const MAX_KEYWORDS = 12
const LOCALES = ['en']
const CLDR_LOCALES = ['tr']
const VARIATION_SELECTOR = /\uFE0F/g

function rowsFor(locale) {
  const emojis = require(`emojibase-data/${locale}/compact.json`)
  const shortcodes = require(`emojibase-data/${locale}/shortcodes/emojibase.json`)
  return emojis
    .filter((emoji) => emoji.group !== undefined && emoji.group !== COMPONENT_GROUP)
    .sort((a, b) => a.order - b.order)
    .map((emoji) => {
      const codes = [shortcodes[emoji.hexcode] ?? []].flat()
      const keywords = [...new Set([...codes, ...(emoji.tags ?? [])])]
        .map((keyword) => keyword.toLowerCase())
        .filter((keyword) => keyword !== emoji.label.toLowerCase())
        .slice(0, MAX_KEYWORDS)
      return [emoji.unicode, emoji.label, keywords]
    })
}

function cldrRowsFor(locale, baseRows) {
  const annotations = {
    ...require(`cldr-annotations-derived-full/annotationsDerived/${locale}/annotations.json`)
      .annotationsDerived.annotations,
    ...require(`cldr-annotations-full/annotations/${locale}/annotations.json`).annotations
      .annotations,
  }
  return baseRows.flatMap(([emoji]) => {
    const entry = annotations[emoji.replace(VARIATION_SELECTOR, '')] ?? annotations[emoji]
    const name = entry?.tts?.[0]
    if (!name) return []
    const nameWords = new Set(name.toLocaleLowerCase(locale).split(/\s+/))
    const keywords = [
      ...new Set(
        (entry.default ?? []).flatMap((keyword) =>
          keyword
            .toLocaleLowerCase(locale)
            .split(/\s+/)
            .map((word) => word.replace(/[:,]+$/, '')),
        ),
      ),
    ]
      .filter((word) => word && !nameWords.has(word))
      .slice(0, MAX_KEYWORDS)
    return [[emoji, name, keywords]]
  })
}

function writeRows(dataDir, locale, rows, source) {
  const body = rows.map((row) => JSON.stringify(row)).join(',\n')
  writeFileSync(join(dataDir, `${locale}.js`), `export default [\n${body}\n]\n`)
  writeFileSync(
    join(dataDir, `${locale}.d.ts`),
    'declare const rows: ReadonlyArray<readonly [emoji: string, name: string, keywords: readonly string[]]>\nexport default rows\n',
  )
  console.log(`${locale}: ${rows.length} emoji from ${source}`)
}

const version = require('emojibase-data/package.json').version
const cldrVersion = require('cldr-annotations-full/package.json').version
const dataDir = join(ROOT, 'data')
mkdirSync(dataDir, { recursive: true })
const baseRows = rowsFor('en')
for (const locale of LOCALES) {
  writeRows(
    dataDir,
    locale,
    locale === 'en' ? baseRows : rowsFor(locale),
    `emojibase-data ${version}`,
  )
}
for (const locale of CLDR_LOCALES) {
  writeRows(dataDir, locale, cldrRowsFor(locale, baseRows), `CLDR annotations ${cldrVersion}`)
}
