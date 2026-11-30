---
"viveeditor": minor
---

The one-script drop-in can upload images: a textarea with `data-upload-url` (same origin only) sends dropped and pasted images there as `POST` form data with the `data-upload-token` value as `X-CSRF-TOKEN`, and `data-upload-types` narrows the accepted image types. The answer must be same-origin JSON `{ src, width?, height? }`, and `src` goes through the same image address checks as every other image. `classicPreset` takes an `upload` option (`{ upload, mimeTypes? }`).
