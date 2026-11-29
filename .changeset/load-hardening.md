---
"@viveeditor/core": minor
"@viveeditor/ext-basic": patch
"@viveeditor/ext-embed": patch
"@viveeditor/ext-code-block": patch
"@viveeditor/ext-image": patch
"@viveeditor/markdown": patch
"@viveeditor/collab": patch
"@viveeditor/collab-server": patch
"viveeditor": minor
---

Content loading is stricter: headings keep only the configured levels (other levels become the closest allowed one), JSON nested more than 256 levels deep is refused with `INVALID_CONTENT` (`MAX_CONTENT_DEPTH`), and node specs can declare `cleanAttrs` to repair attributes that only make sense together; video embeds use it to turn an id that belongs to another provider into an inert block, and `holdsAttrRules(node)` lets a server check a document against these rules. A double-click selection is no longer lost when code colours, uploads, pasted Markdown or collaboration updates arrive at the same moment (`readPendingSelection` in core). The CDN script reads `data-addon-base` to find its add-ons behind a short or renamed address; fingerprints are still checked.
