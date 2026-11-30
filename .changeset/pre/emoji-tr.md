---
"@viveeditor/emoji-data": minor
"@viveeditor/ui": minor
---

Turkish emoji search. `@viveeditor/emoji-data/tr` holds Turkish names and keywords generated from the Unicode CLDR 49 annotations (Unicode License v3, see `NOTICE`), and `emojiMenu` takes `locales: { tr: () => import('@viveeditor/emoji-data/tr') }`. When the editor's locale is `tr` the menu loads it with the English list, shows the Turkish name and matches Turkish and English words without regard to case or accents, with Turkish İ/ı casing; English editors never download it.
