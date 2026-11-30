---
"viveeditor": patch
"@viveeditor/ui": patch
---

The word count's readability panel now loads with the other panels on first open, so the CDN script and the initial `@viveeditor/ui` load are smaller (the CDN script drops from 144.22 KB to 144.00 KB). Until the panels arrive the usual loading notice sits in its place, and a failed load shows the message with Try again. The CDN panels add-on now also includes the crop dialog: without it, the add-on was refused when it loaded and every panel showed the load error.
