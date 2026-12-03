# viveeditor

## 1.1.0

### Minor Changes

- 80ead82: Ship only the features you use. New `viveeditor/mount` entry with `mountEditorCore(host, { extensions, ui })`, which loads only `@viveeditor/core` and the extensions you pass; the toolbar comes from a `ui` function such as `(editor) => createUI(editor)`. `mountEditor` is unchanged and now builds on it. New `@viveeditor/react/core` entry with the same `ViveEditor` and `useViveEditor`, where `extensions` is required and the toolbar comes from `ui`. With text formatting, links and lists the editor is about 69 KB brotli (114 KB with the toolbar) instead of 155 KB. The install size does not change yet. The `@viveeditor/core` README documents TipTap JSON compatibility: node and mark names match TipTap's StarterKit, TipTap JSON loads as it is, and the differences are listed; it is checked against TipTap itself in both directions.

### Patch Changes

- Updated dependencies [80ead82]
  - @viveeditor/core@1.1.0
  - @viveeditor/collab@1.1.0
  - @viveeditor/docx@1.1.0
  - @viveeditor/ext-basic@1.1.0
  - @viveeditor/ext-code-block@1.1.0
  - @viveeditor/ext-comments@1.1.0
  - @viveeditor/ext-embed@1.1.0
  - @viveeditor/ext-format@1.1.0
  - @viveeditor/ext-image@1.1.0
  - @viveeditor/ext-list@1.1.0
  - @viveeditor/ext-office-paste@1.1.0
  - @viveeditor/ext-search@1.1.0
  - @viveeditor/ext-table@1.1.0
  - @viveeditor/ext-task-list@1.1.0
  - @viveeditor/ext-track-changes@1.1.0
  - @viveeditor/markdown@1.1.0
  - @viveeditor/ui@1.1.0

## 1.0.0

### Minor Changes

- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.
- 96ea657: Document tools and drafts. `@viveeditor/core` adds the queries `findNodes(names)` and `findMarks(names)`, which return `FoundItem { name, attrs, text, from, to }` in document order (at most 2000). `@viveeditor/ui` adds outline, accessibility check, keyboard shortcut list (Alt+0) and full screen to the toolbar, the `exclude` option to leave tools out, and autosave: `createAutosave(editor, options)` or `autosave` on `createUI` keeps a draft under `viveeditor:draft:<key>`, shows a bar to restore or delete it, and can call your own `save` function; `EditorUI` gains `autosave`. `messages` also accepts the new `DocumentMessages` keys. The panel kit exports `createOutlinePanel`, `createCheckPanel`, `createShortcutsPanel` and `documentMessages`. `viveeditor` reads `data-autosave="key"` on a textarea and clears the draft after a submit, and its panels add-on now carries the special characters panel and the new panels.
- 101a48a: Comments in the drop-in build. The classic preset now keeps comment anchors. Give a textarea `data-threads="<field id>"` (plus `data-user-id` and `data-user-name`) and it gets the comments panel, loaded as the new SRI-checked `viveeditor.review.iife.js` add-on, with its threads saved to that field.
- 2a59676: The one-script build includes track changes so suggested edits survive saving, and `data-suggest` (`on` or `locked`) on a textarea starts it in suggestion mode for the person named by `data-user-id` and `data-user-name`. Any `data-suggest` value other than `on` or `off` locks suggestion mode, and text still being composed is marked before the form is sent.
- 9f59c19: New toolbar controls: a font family menu that shows each font in its own face, a line height menu (single, 1.15, 1.5, double) and a list style panel for the bullet shape, the numbering type and the start number. The link panel can make a link open in a new tab, the image panel can link an image, and the code block Copy button is translated. The CDN build now also loads the font size panel.
  Opening a Word file from the File menu passes the editor's font family list to the reader.
- bd7fb9c: Selected images get four corner handles with a live size badge. Dragging a corner keeps the aspect ratio, stays between 16 px and the content width, and saves whole-pixel `width` and `height` in one undo step; double-clicking a handle returns to the natural size. Touch targets are 44 px and only the handles stop scrolling. The new `resizable` option turns the handles off, and the new `resizeImage`, `resetImageSize` and `replaceImage` commands and the `imageReplaceMode` query are available in code. The image panel adds width and height fields with "Keep aspect ratio" and "Reset size", and a "Crop" button that also sits in the image's right-click menu. The crop dialog, loaded with the other panels, offers Free, 1:1, 4:3, 16:9 and Original presets, works with mouse, touch and keyboard, and sends the cropped file through the `upload` function or embeds it when `allowBase64` is on. Cross-origin images without CORS show an explanation instead of failing.
- 7b60e61: Store documents as JSON. Every framework component can now take and give the editor's JSON instead of HTML: `format="json"` with `value`/`onChange` in React and with `[formControl]` or `ngModel` in Angular, `format="json"` with `v-model:json` in Vue and `bind:json` in Svelte, and `format="json"` on `<vive-editor>`, which then sends JSON text with the form. An empty document is `null` (`''` for `<vive-editor>`). Values are copies, the same document in another key order is not loaded again, a string is read as HTML so older rows still open, and a value that does not fit keeps the current document and goes to `onError` (Angular `editorError`, a cancelable `error` event on `<vive-editor>`, thrown where the browser shows it when nothing handles it). Svelte adds `onjsonchange`. `mountEditor` takes the same `format` option. New `cleanContent(schema, json)` in `@viveeditor/core` checks JSON on the server without a DOM, using the same rules as the editor (schema, schema version, nesting depth, link and other attribute checks), removes NUL characters and broken surrogate pairs, and returns it in the form `getJSON` writes (`null` for `null` or an empty document).
  
  Fixed: `getJSON` returns a copy and JSON given to the editor is copied on the way in, so changing either object (or passing a Vue or Svelte reactive proxy) no longer changes the document behind the editor's back or breaks `getJSON`, and `setContent`, `replaceContent` and `Editor.create` refuse JSON whose root is not a document instead of loading it as a broken document (`insertContent` still takes a single node).
- 06bd356: The one-script drop-in can upload images: a textarea with `data-upload-url` (same origin only) sends dropped and pasted images there as `POST` form data with the `data-upload-token` value as `X-CSRF-TOKEN`, and `data-upload-types` narrows the accepted image types. The answer must be same-origin JSON `{ src, width?, height? }`, and `src` goes through the same image address checks as every other image. `classicPreset` takes an `upload` option (`{ upload, mimeTypes? }`).
- 454c370: Content loading is stricter: headings keep only the configured levels (other levels become the closest allowed one), JSON nested more than 256 levels deep is refused with `INVALID_CONTENT` (`MAX_CONTENT_DEPTH`), and node specs can declare `cleanAttrs` to repair attributes that only make sense together; video embeds use it to turn an id that belongs to another provider into an inert block, and `holdsAttrRules(node)` lets a server check a document against these rules. A double-click selection is no longer lost when code colours, uploads, pasted Markdown or collaboration updates arrive at the same moment (`readPendingSelection` in core). The CDN script reads `data-addon-base` to find its add-ons behind a short or renamed address; fingerprints are still checked.

### Patch Changes

- da47091: Package metadata names the GitHub repository with its exact spelling (`mtvrkan/viveEditor`), and releases are published through npm trusted publishing with provenance instead of an npm token.
- f9eb638: `importDocx` reads image captions back: a paragraph in Word's built-in caption style (found by its style name, so localized documents work too) right after a picture paragraph becomes that image's `figcaption`. A caption paragraph anywhere else stays a normal paragraph. Picture alignment was already read.
- 96ea657: Fixes before 1.0. `@viveeditor/core` keeps leading, trailing and repeated spaces inside footnotes when the document is saved and loaded again. `@viveeditor/markdown` writes complete video links: the Vimeo private link part and the YouTube or Vimeo start time are kept. `@viveeditor/ui` applies the HTML typed in the source view before its form is submitted, also when a script calls `form.requestSubmit()`. `viveeditor`: `MountDestroyedError` is now a `ViveEditorError` with the code `DESTROYED`.
- f9eb638: Large photos are shrunk in the browser before they are uploaded. The new `downscale` option (default `{ maxPixels: 12_500_000, quality: 0.9 }`) redraws JPEG, PNG and WebP images above 12.5 million pixels at that size with the same shape and type, so 24 MP and 48 MP phone photos fit the Laravel default `max_pixels` and send far fewer bytes. `maxSize` is checked after shrinking, so a photo that is too large only before it is shrunk is no longer refused (inputs up to 64 MB are tried). GIF and AVIF are never changed, the original is kept when the browser cannot write the format, and `downscale: false` uploads files as they are.
- 1a1a861: Menus show the current item with accent text and a check mark, and keyboard focus as one inset ring. Headings 1, 2 and 3 have their own icons. The text colour, highlight and table colour panels have a built-in colour picker (colour area, hue slider, colour code, and an eyedropper where the browser has one) instead of the browser's colour window, start from the current colour, and work with touch and the keyboard. The `colorHue` and `colorEyedropper` message keys are new.
- f9eb638: Menus opened with the mouse no longer show a thick keyboard focus ring on their first item. The editor root now records whether the last input was a pointer or a key (`data-input="pointer" | "keyboard"`) and hides focus outlines on buttons and menu items while the pointer is in use; any key press brings them back. A focused editor also sits one layer above its page neighbours (`z-index: 1` on `.ve-root:focus-within`), so its menus and submenus are no longer covered by a card or sidebar placed next to it.
- 06bd356: The word count's readability panel now loads with the other panels on first open, so the CDN script and the initial `@viveeditor/ui` load are smaller (the CDN script drops from 144.22 KB to 144.00 KB). Until the panels arrive the usual loading notice sits in its place, and a failed load shows the message with Try again. The CDN panels add-on now also includes the crop dialog: without it, the add-on was refused when it loaded and every panel showed the load error.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- e1bf101: Add the **Suggest changes** toolbar button (`suggest` tool) that the review panel claims when track changes and a user are set, and fix review panel accessibility: focus no longer falls to the page after sending, cancelling, resolving or deleting; Escape returns to the opening control; the delete confirmation, accept and reject buttons, and the toolbar count are read correctly; comment fields have visible labels; a changed draft is marked invalid; the panel has headings; messages are announced once through a single live region, and a repeated message is announced again.
- e1bf101: The review panel stays fast in long documents: typing inside commented or suggested text rebuilds only the affected card instead of every card, date formatters are reused, and the thread store looks threads up by id instead of scanning the list. With 1,000 threads, typing inside commented text with the panel open dropped from 152 ms to 24 ms per key.
- f9eb638: The toolbar folds tools into the More menu when the review panel docks beside the text, and brings them back when it closes. Before, the last tools and the word count slid out of sight behind a scroll.
  
  The glass behind the toolbar, menus and panels is 96% opaque (was 90%), so text under the sticky toolbar no longer shows through where the browser does not blur it.
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [517535e]
- Updated dependencies [06bd356]
- Updated dependencies [454c370]
- Updated dependencies [1602a36]
- Updated dependencies [7b3b8ec]
- Updated dependencies [7b3b8ec]
- Updated dependencies [c70aa2f]
- Updated dependencies [454c370]
- Updated dependencies [9f59c19]
- Updated dependencies [e8c82d0]
- Updated dependencies [9f59c19]
- Updated dependencies [bd7fb9c]
- Updated dependencies [96ea657]
- Updated dependencies [101a48a]
- Updated dependencies [9f59c19]
- Updated dependencies [f9eb638]
- Updated dependencies [06bd356]
- Updated dependencies [2a59676]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [1a1a861]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [bd7fb9c]
- Updated dependencies [7b60e61]
- Updated dependencies [319b968]
- Updated dependencies [454c370]
- Updated dependencies [454c370]
- Updated dependencies [96ea657]
- Updated dependencies [1a1a861]
- Updated dependencies [bd7fb9c]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [9f59c19]
- Updated dependencies [06bd356]
- Updated dependencies [101a48a]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [e1bf101]
- Updated dependencies [101a48a]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [05a641f]
- Updated dependencies [05a641f]
- Updated dependencies [bd7fb9c]
- Updated dependencies [15de121]
- Updated dependencies [f9eb638]
- Updated dependencies [2a59676]
- Updated dependencies [d259f7c]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0
  - @viveeditor/ext-basic@1.0.0
  - @viveeditor/ext-code-block@1.0.0
  - @viveeditor/ext-embed@1.0.0
  - @viveeditor/ext-format@1.0.0
  - @viveeditor/ext-image@1.0.0
  - @viveeditor/ext-list@1.0.0
  - @viveeditor/ext-table@1.0.0
  - @viveeditor/ext-task-list@1.0.0
  - @viveeditor/ext-track-changes@1.0.0
  - @viveeditor/markdown@1.0.0
  - @viveeditor/docx@1.0.0
  - @viveeditor/ui@1.0.0
  - @viveeditor/collab@1.0.0
  - @viveeditor/ext-comments@1.0.0
  - @viveeditor/ext-office-paste@1.0.0
  - @viveeditor/ext-search@1.0.0

## 1.0.0-rc.2

### Minor Changes

- 7b60e61: Store documents as JSON. Every framework component can now take and give the editor's JSON instead of HTML: `format="json"` with `value`/`onChange` in React and with `[formControl]` or `ngModel` in Angular, `format="json"` with `v-model:json` in Vue and `bind:json` in Svelte, and `format="json"` on `<vive-editor>`, which then sends JSON text with the form. An empty document is `null` (`''` for `<vive-editor>`). Values are copies, the same document in another key order is not loaded again, a string is read as HTML so older rows still open, and a value that does not fit keeps the current document and goes to `onError` (Angular `editorError`, a cancelable `error` event on `<vive-editor>`, thrown where the browser shows it when nothing handles it). Svelte adds `onjsonchange`. `mountEditor` takes the same `format` option. New `cleanContent(schema, json)` in `@viveeditor/core` checks JSON on the server without a DOM, using the same rules as the editor (schema, schema version, nesting depth, link and other attribute checks), removes NUL characters and broken surrogate pairs, and returns it in the form `getJSON` writes (`null` for `null` or an empty document).
  
  Fixed: `getJSON` returns a copy and JSON given to the editor is copied on the way in, so changing either object (or passing a Vue or Svelte reactive proxy) no longer changes the document behind the editor's back or breaks `getJSON`, and `setContent`, `replaceContent` and `Editor.create` refuse JSON whose root is not a document instead of loading it as a broken document (`insertContent` still takes a single node).

### Patch Changes

- Updated dependencies [517535e]
- Updated dependencies [7b60e61]
  - @viveeditor/collab@1.0.0-rc.2
  - @viveeditor/core@1.0.0-rc.2
  - @viveeditor/docx@1.0.0-rc.2
  - @viveeditor/ext-basic@1.0.0-rc.2
  - @viveeditor/ext-code-block@1.0.0-rc.2
  - @viveeditor/ext-comments@1.0.0-rc.2
  - @viveeditor/ext-embed@1.0.0-rc.2
  - @viveeditor/ext-format@1.0.0-rc.2
  - @viveeditor/ext-image@1.0.0-rc.2
  - @viveeditor/ext-list@1.0.0-rc.2
  - @viveeditor/ext-office-paste@1.0.0-rc.2
  - @viveeditor/ext-search@1.0.0-rc.2
  - @viveeditor/ext-table@1.0.0-rc.2
  - @viveeditor/ext-task-list@1.0.0-rc.2
  - @viveeditor/ext-track-changes@1.0.0-rc.2
  - @viveeditor/markdown@1.0.0-rc.2
  - @viveeditor/ui@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- Updated dependencies [d259f7c]
  - @viveeditor/ext-track-changes@1.0.0-rc.1
  - @viveeditor/collab@1.0.0-rc.1
  - @viveeditor/ui@1.0.0-rc.1
  - @viveeditor/core@1.0.0-rc.1
  - @viveeditor/docx@1.0.0-rc.1
  - @viveeditor/ext-basic@1.0.0-rc.1
  - @viveeditor/ext-code-block@1.0.0-rc.1
  - @viveeditor/ext-comments@1.0.0-rc.1
  - @viveeditor/ext-embed@1.0.0-rc.1
  - @viveeditor/ext-format@1.0.0-rc.1
  - @viveeditor/ext-image@1.0.0-rc.1
  - @viveeditor/ext-list@1.0.0-rc.1
  - @viveeditor/ext-office-paste@1.0.0-rc.1
  - @viveeditor/ext-search@1.0.0-rc.1
  - @viveeditor/ext-table@1.0.0-rc.1
  - @viveeditor/ext-task-list@1.0.0-rc.1
  - @viveeditor/markdown@1.0.0-rc.1

## 1.0.0-rc.0

### Minor Changes

- 7b3b8ec: Add the collaboration client: the `Collaboration` extension and `createCollabProvider` in `@viveeditor/collab`, and `createSchema`, `schemaFingerprint` and the `isRemoteTransaction` extension hook in core. Fix a crash when a plugin dispatched a transaction while the editor view was still being created.
  
  Add the collaboration server `createCollabServer` in `@viveeditor/collab-server`: host sign-in, read and write access, limits, persistence hooks, a schema check of every change before it applies and a comment channel that writes each comment under the signed-in person. Fix a crash when a plugin dispatched a transaction after the editor was destroyed.
  
  `@viveeditor/ui` turns autosave off in a shared document and File > Open asks before inserting a file there. The new `@viveeditor/ui/collab` entry adds `collabPresence`, a toolbar button with the people in the document and the connection state, and plugins can add toolbar buttons through `UiPluginInstance.toolbar`.
  
  `@viveeditor/ext-comments/threads` exports `cleanAuthor`, and a thread store may offer `onReject`. `@viveeditor/collab/threads` adds `createSharedThreads`, which connects the comments panel to the server, and the panel removes the mark of a comment the server refused.
  
  `viveeditor` turns a textarea with `data-collab-document` and `data-collab-token-url` (whose JSON answer names the server and the token) into a live shared editor through the new SRI-checked `viveeditor.collab.iife.js` add-on. The CDN add-ons now take ProseMirror from the main script (`@viveeditor/core/prosemirror`), so the Markdown add-on is about 8 KB smaller.
- 96ea657: Document tools and drafts. `@viveeditor/core` adds the queries `findNodes(names)` and `findMarks(names)`, which return `FoundItem { name, attrs, text, from, to }` in document order (at most 2000). `@viveeditor/ui` adds outline, accessibility check, keyboard shortcut list (Alt+0) and full screen to the toolbar, the `exclude` option to leave tools out, and autosave: `createAutosave(editor, options)` or `autosave` on `createUI` keeps a draft under `viveeditor:draft:<key>`, shows a bar to restore or delete it, and can call your own `save` function; `EditorUI` gains `autosave`. `messages` also accepts the new `DocumentMessages` keys. The panel kit exports `createOutlinePanel`, `createCheckPanel`, `createShortcutsPanel` and `documentMessages`. `viveeditor` reads `data-autosave="key"` on a textarea and clears the draft after a submit, and its panels add-on now carries the special characters panel and the new panels.
- 101a48a: Comments in the drop-in build. The classic preset now keeps comment anchors. Give a textarea `data-threads="<field id>"` (plus `data-user-id` and `data-user-name`) and it gets the comments panel, loaded as the new SRI-checked `viveeditor.review.iife.js` add-on, with its threads saved to that field.
- 2a59676: The one-script build includes track changes so suggested edits survive saving, and `data-suggest` (`on` or `locked`) on a textarea starts it in suggestion mode for the person named by `data-user-id` and `data-user-name`. Any `data-suggest` value other than `on` or `off` locks suggestion mode, and text still being composed is marked before the form is sent.
- 9f59c19: New toolbar controls: a font family menu that shows each font in its own face, a line height menu (single, 1.15, 1.5, double) and a list style panel for the bullet shape, the numbering type and the start number. The link panel can make a link open in a new tab, the image panel can link an image, and the code block Copy button is translated. The CDN build now also loads the font size panel.
  Opening a Word file from the File menu passes the editor's font family list to the reader.
- bd7fb9c: Selected images get four corner handles with a live size badge. Dragging a corner keeps the aspect ratio, stays between 16 px and the content width, and saves whole-pixel `width` and `height` in one undo step; double-clicking a handle returns to the natural size. Touch targets are 44 px and only the handles stop scrolling. The new `resizable` option turns the handles off, and the new `resizeImage`, `resetImageSize` and `replaceImage` commands and the `imageReplaceMode` query are available in code. The image panel adds width and height fields with "Keep aspect ratio" and "Reset size", and a "Crop" button that also sits in the image's right-click menu. The crop dialog, loaded with the other panels, offers Free, 1:1, 4:3, 16:9 and Original presets, works with mouse, touch and keyboard, and sends the cropped file through the `upload` function or embeds it when `allowBase64` is on. Cross-origin images without CORS show an explanation instead of failing.
- 06bd356: The one-script drop-in can upload images: a textarea with `data-upload-url` (same origin only) sends dropped and pasted images there as `POST` form data with the `data-upload-token` value as `X-CSRF-TOKEN`, and `data-upload-types` narrows the accepted image types. The answer must be same-origin JSON `{ src, width?, height? }`, and `src` goes through the same image address checks as every other image. `classicPreset` takes an `upload` option (`{ upload, mimeTypes? }`).
- 454c370: Content loading is stricter: headings keep only the configured levels (other levels become the closest allowed one), JSON nested more than 256 levels deep is refused with `INVALID_CONTENT` (`MAX_CONTENT_DEPTH`), and node specs can declare `cleanAttrs` to repair attributes that only make sense together; video embeds use it to turn an id that belongs to another provider into an inert block, and `holdsAttrRules(node)` lets a server check a document against these rules. A double-click selection is no longer lost when code colours, uploads, pasted Markdown or collaboration updates arrive at the same moment (`readPendingSelection` in core). The CDN script reads `data-addon-base` to find its add-ons behind a short or renamed address; fingerprints are still checked.

### Patch Changes

- f9eb638: `importDocx` reads image captions back: a paragraph in Word's built-in caption style (found by its style name, so localized documents work too) right after a picture paragraph becomes that image's `figcaption`. A caption paragraph anywhere else stays a normal paragraph. Picture alignment was already read.
- 96ea657: Fixes before 1.0. `@viveeditor/core` keeps leading, trailing and repeated spaces inside footnotes when the document is saved and loaded again. `@viveeditor/markdown` writes complete video links: the Vimeo private link part and the YouTube or Vimeo start time are kept. `@viveeditor/ui` applies the HTML typed in the source view before its form is submitted, also when a script calls `form.requestSubmit()`. `viveeditor`: `MountDestroyedError` is now a `ViveEditorError` with the code `DESTROYED`.
- f9eb638: Large photos are shrunk in the browser before they are uploaded. The new `downscale` option (default `{ maxPixels: 12_500_000, quality: 0.9 }`) redraws JPEG, PNG and WebP images above 12.5 million pixels at that size with the same shape and type, so 24 MP and 48 MP phone photos fit the Laravel default `max_pixels` and send far fewer bytes. `maxSize` is checked after shrinking, so a photo that is too large only before it is shrunk is no longer refused (inputs up to 64 MB are tried). GIF and AVIF are never changed, the original is kept when the browser cannot write the format, and `downscale: false` uploads files as they are.
- 1a1a861: Menus show the current item with accent text and a check mark, and keyboard focus as one inset ring. Headings 1, 2 and 3 have their own icons. The text colour, highlight and table colour panels have a built-in colour picker (colour area, hue slider, colour code, and an eyedropper where the browser has one) instead of the browser's colour window, start from the current colour, and work with touch and the keyboard. The `colorHue` and `colorEyedropper` message keys are new.
- f9eb638: Menus opened with the mouse no longer show a thick keyboard focus ring on their first item. The editor root now records whether the last input was a pointer or a key (`data-input="pointer" | "keyboard"`) and hides focus outlines on buttons and menu items while the pointer is in use; any key press brings them back. A focused editor also sits one layer above its page neighbours (`z-index: 1` on `.ve-root:focus-within`), so its menus and submenus are no longer covered by a card or sidebar placed next to it.
- 06bd356: The word count's readability panel now loads with the other panels on first open, so the CDN script and the initial `@viveeditor/ui` load are smaller (the CDN script drops from 144.22 KB to 144.00 KB). Until the panels arrive the usual loading notice sits in its place, and a failed load shows the message with Try again. The CDN panels add-on now also includes the crop dialog: without it, the add-on was refused when it loaded and every panel showed the load error.
- 06bd356: Every entry point now has a `default` export condition next to `import`, pointing to the same ES module, so CommonJS code on Node.js 22.12 or newer can load the package with `require()`.
- e1bf101: Add the **Suggest changes** toolbar button (`suggest` tool) that the review panel claims when track changes and a user are set, and fix review panel accessibility: focus no longer falls to the page after sending, cancelling, resolving or deleting; Escape returns to the opening control; the delete confirmation, accept and reject buttons, and the toolbar count are read correctly; comment fields have visible labels; a changed draft is marked invalid; the panel has headings; messages are announced once through a single live region, and a repeated message is announced again.
- e1bf101: The review panel stays fast in long documents: typing inside commented or suggested text rebuilds only the affected card instead of every card, date formatters are reused, and the thread store looks threads up by id instead of scanning the list. With 1,000 threads, typing inside commented text with the panel open dropped from 152 ms to 24 ms per key.
- f9eb638: The toolbar folds tools into the More menu when the review panel docks beside the text, and brings them back when it closes. Before, the last tools and the word count slid out of sight behind a scroll.
  
  The glass behind the toolbar, menus and panels is 96% opaque (was 90%), so text under the sticky toolbar no longer shows through where the browser does not blur it.
- Updated dependencies [e1bf101]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [454c370]
- Updated dependencies [1602a36]
- Updated dependencies [7b3b8ec]
- Updated dependencies [7b3b8ec]
- Updated dependencies [c70aa2f]
- Updated dependencies [454c370]
- Updated dependencies [9f59c19]
- Updated dependencies [e8c82d0]
- Updated dependencies [9f59c19]
- Updated dependencies [bd7fb9c]
- Updated dependencies [96ea657]
- Updated dependencies [101a48a]
- Updated dependencies [9f59c19]
- Updated dependencies [f9eb638]
- Updated dependencies [06bd356]
- Updated dependencies [2a59676]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [1a1a861]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [bd7fb9c]
- Updated dependencies [319b968]
- Updated dependencies [454c370]
- Updated dependencies [454c370]
- Updated dependencies [96ea657]
- Updated dependencies [1a1a861]
- Updated dependencies [bd7fb9c]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
- Updated dependencies [96ea657]
- Updated dependencies [f9eb638]
- Updated dependencies [9f59c19]
- Updated dependencies [06bd356]
- Updated dependencies [101a48a]
- Updated dependencies [06bd356]
- Updated dependencies [e1bf101]
- Updated dependencies [e1bf101]
- Updated dependencies [101a48a]
- Updated dependencies [96ea657]
- Updated dependencies [06bd356]
- Updated dependencies [095b69b]
- Updated dependencies [9f59c19]
- Updated dependencies [9f59c19]
- Updated dependencies [05a641f]
- Updated dependencies [05a641f]
- Updated dependencies [bd7fb9c]
- Updated dependencies [15de121]
- Updated dependencies [f9eb638]
- Updated dependencies [2a59676]
- Updated dependencies [06bd356]
- Updated dependencies [06bd356]
- Updated dependencies [96ea657]
  - @viveeditor/core@1.0.0-rc.0
  - @viveeditor/ext-basic@1.0.0-rc.0
  - @viveeditor/ext-code-block@1.0.0-rc.0
  - @viveeditor/ext-embed@1.0.0-rc.0
  - @viveeditor/ext-format@1.0.0-rc.0
  - @viveeditor/ext-image@1.0.0-rc.0
  - @viveeditor/ext-list@1.0.0-rc.0
  - @viveeditor/ext-table@1.0.0-rc.0
  - @viveeditor/ext-task-list@1.0.0-rc.0
  - @viveeditor/ext-track-changes@1.0.0-rc.0
  - @viveeditor/markdown@1.0.0-rc.0
  - @viveeditor/docx@1.0.0-rc.0
  - @viveeditor/ui@1.0.0-rc.0
  - @viveeditor/collab@1.0.0-rc.0
  - @viveeditor/ext-comments@1.0.0-rc.0
  - @viveeditor/ext-office-paste@1.0.0-rc.0
  - @viveeditor/ext-search@1.0.0-rc.0

## 0.1.0

### Minor Changes

- 7f36bb3: First public release of viveEditor: the one-script editor, the core engine and its extensions, the toolbar, React, Vue, Svelte, Angular and custom-element components, Markdown and Word conversion, and the Node sanitizer.

### Patch Changes

- Updated dependencies [7f36bb3]
  - @viveeditor/core@0.1.0
  - @viveeditor/docx@0.1.0
  - @viveeditor/ext-basic@0.1.0
  - @viveeditor/ext-code-block@0.1.0
  - @viveeditor/ext-embed@0.1.0
  - @viveeditor/ext-format@0.1.0
  - @viveeditor/ext-image@0.1.0
  - @viveeditor/ext-list@0.1.0
  - @viveeditor/ext-office-paste@0.1.0
  - @viveeditor/ext-search@0.1.0
  - @viveeditor/ext-table@0.1.0
  - @viveeditor/ext-task-list@0.1.0
  - @viveeditor/markdown@0.1.0
  - @viveeditor/ui@0.1.0
