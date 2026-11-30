---
"@viveeditor/core": minor
"@viveeditor/collab": minor
"@viveeditor/collab-server": minor
"@viveeditor/ui": minor
"@viveeditor/ext-comments": minor
"viveeditor": minor
---

Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.

Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.

`@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.

`@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.

`viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.
