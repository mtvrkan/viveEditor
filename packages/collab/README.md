# @viveeditor/collab

Real-time collaboration for viveEditor: a Yjs binding, remote cursors and a provider that talks to `@viveeditor/collab-server`.

Part of [viveEditor](https://github.com/mtvrkan/viveeditor#readme), a free, open-source rich text editor.

## Install

```sh
npm install @viveeditor/collab @viveeditor/core
```

## Usage

```ts
import { Editor } from '@viveeditor/core'
import '@viveeditor/core/style.css'
import { Collaboration, createCollabProvider } from '@viveeditor/collab'
import '@viveeditor/collab/style.css'

const provider = createCollabProvider({
  url: 'wss://collab.example.com',
  document: 'report-2026',
  getToken: () => fetch('/collab-token', { method: 'POST' }).then((response) => response.text()),
})

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [Collaboration.configure({ provider })],
})

provider.on('status', ({ status }) => console.log(status))
```

The status is `connecting`, `connected`, `offline`, `too-large`, `refused`, `denied` or `reset`. `refused` means the server did not accept a change (close code `4422`) and closed the connection; the provider stops sending, and a reload continues with the shared copy. `too-large` means your last change is larger than the server takes (`provider.tooLarge` says by how much, with the reason `update` or `document`): it stays on this device only, the connection stays open and others' changes keep arriving. It is sent as soon as it fits again, for example after undoing it; a change for a full document waits for an edit or `provider.reconnect()`. `provider.unsent` is `true` meanwhile, and the change is lost if the tab closes, unless the offline copy is on.

The server decides who may read or write. A reader gets an editor that cannot be changed, and the editor stays read-only until the server grants write access. Undo and redo only touch your own changes.

## Shared comments

With `@viveeditor/ext-comments` and the comments panel, `createSharedThreads` keeps everyone's comments in step through the server:

```ts
import { createSharedThreads } from '@viveeditor/collab/threads'
import { commentsPanel } from '@viveeditor/ui/review'

const threads = createSharedThreads(provider)
const ui = createUI(editor, {
  plugins: [commentsPanel({ threads, user: () => threads.author })],
})
```

Create it before the editor. Your changes show at once and the server confirms them under your signed-in name and its own time; a refused change is taken back and the panel says why. The server needs `loadThreads` and `storeThreads`.

`getToken` may throw an error with `denied: true` (for example after a `401` or `403`) to stop at once; after five failed calls in a row the status becomes `denied` as well.

Addresses must use `wss://`; `ws://` is accepted for `localhost` only. Tokens should be short-lived and tied to the user, the document and the audience.

## License

MIT
