---
"@viveeditor/ui": patch
"viveeditor": patch
---

Menus opened with the mouse no longer show a thick keyboard focus ring on their first item. The editor root now records whether the last input was a pointer or a key (`data-input="pointer" | "keyboard"`) and hides focus outlines on buttons and menu items while the pointer is in use; any key press brings them back. A focused editor also sits one layer above its page neighbours (`z-index: 1` on `.ve-root:focus-within`), so its menus and submenus are no longer covered by a card or sidebar placed next to it.
