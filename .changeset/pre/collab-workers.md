---
"@viveeditor/collab-server": minor
"@viveeditor/core": patch
"@viveeditor/ext-basic": patch
"@viveeditor/ext-format": patch
"@viveeditor/ext-image": patch
"@viveeditor/ext-embed": patch
"@viveeditor/ext-mention": patch
"@viveeditor/ext-table": patch
"@viveeditor/ext-track-changes": patch
---

The collaboration server can check and share changes in worker threads (`workers: { module, count }`), so one large change no longer holds up other documents; a worker that stops closes only its own documents, is reported as a `failed` event with stage `worker` and is started again. Each person may ask for at most `outgoingBytes` (40 MB) of document state and comment snapshots a minute across their connections, and the client id owners are stored with the document (`StoredDocument.owners`) so the first-writer rule holds after a reload. The schema fingerprint now covers the `configure()` options that change what a document may hold (fingerprint version 2), so update the editor and the server together. Suggestions no longer split when the browser rewrites a letter it already had, as Firefox does while typing accented letters.
