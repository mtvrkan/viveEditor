---
"@viveeditor/collab-server": patch
"@viveeditor/core": minor
---

When a document's byte budget runs out, the collaboration server now closes only a writer who used more than an even share of it recently; others keep writing on a slower allowance. The schema fingerprint (version 3) also covers each attribute's validator name and whether an attribute or node has a cleaner, so update the editor and the server together.

After each change the server also checks the existing elements it added to or removed from against their content rules; a failure is kept, since simultaneous honest edits reach the same states, and reported to `onEvent` as `failed` with stage `check` and the writer's `userId`. Elements deleted in the same change are not reported, the check walks at most 4096 items per change, and each writer is reported at most once every 10 seconds.
