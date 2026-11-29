---
"@viveeditor/collab": minor
"@viveeditor/ui": patch
---

New `diverged` provider status: when the server refuses the browser's own copy right after it connects (close code 4422, for example after a backup was restored with the old epoch), the provider stops reconnecting and keeps that copy as ProseMirror JSON in `provider.localDocument`, so the app can offer the text before reloading. A refusal later in the session still reports `refused`. The people button shows "Out of sync — copy your text" (Turkish: "Eşitlenemedi — metninizi kopyalayın").
