---
"@viveeditor/element": patch
---

`<vive-editor>` is a block that may shrink below its toolbar's width by default (`display: block; min-width: 0`, added with zero specificity so page styles still win). In a grid or flex form it no longer pushes the page sideways; the toolbar folds its tools into the More menu as in the other adapters.
