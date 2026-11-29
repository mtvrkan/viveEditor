---
"@viveeditor/collab": patch
"@viveeditor/collab-server": patch
"@viveeditor/ext-track-changes": patch
"@viveeditor/ui": patch
"@viveeditor/core": patch
---

Harden collaboration after the security review. The server refuses text slipped inside someone else's suggestion under their name, binds each client id to the first person who writes with it, checks the children of new elements against the schema's content rules, refuses suggestions dated more than `clockSkew` ahead of its clock, counts the items of a change before decoding it, and adds the `roomsPerUser`, `documentItems` and `clockSkew` limits. Text typed inside someone else's suggestion is now written as the typist's own. The offline copy is wiped when the token address refuses access. The people button, the shared-file prompt and read-only editors pass WCAG checks: initials are drawn in CSS, the editor sets `aria-readonly`, and Bold and Italic collapse last on narrow toolbars.
