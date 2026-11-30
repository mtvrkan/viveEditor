---
"@viveeditor/core": minor
"@viveeditor/ext-basic": patch
"@viveeditor/ext-code-block": patch
"@viveeditor/ext-embed": patch
"@viveeditor/ext-format": patch
"@viveeditor/ext-image": patch
"@viveeditor/ext-list": patch
"@viveeditor/ext-mention": patch
"@viveeditor/ext-table": patch
"@viveeditor/ext-task-list": patch
"@viveeditor/ext-track-changes": patch
"@viveeditor/markdown": patch
"@viveeditor/docx": patch
"@viveeditor/ui": patch
---

Every node and mark attribute now has a validator built on the same cleaners the HTML output uses, so a value the output would drop (an unsafe link or image address, a style injection in a colour) is refused when the node or mark is created, by commands, transactions and remote steps alike. JSON content is repaired on load with the new `repairContent(schema, json)`: an invalid value falls back to its default, a mark or node with an invalid required value is dropped, and a tracked insertion with invalid attributes is dropped with its text. `toMarkdown` and `exportDocx` repair the JSON they are given the same way, and Markdown skips images without a source. Validators accept a value only in its clean form; an attribute spec may carry a `clean` function, and `repairContent` uses it before falling back to the default. Core exports `attributeValidator`, `nullOr`, `cleanAttribute`, `exactValidator` and `cleanUrl` for extension authors. Table cell spans are limited to 100 and column widths to 99999 px. Markdown export escapes `<` in text and percent-encodes `<`, `>` and spaces in link and image addresses.
