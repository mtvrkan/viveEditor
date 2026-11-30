---
"@viveeditor/ext-image": minor
"viveeditor": patch
---

Large photos are shrunk in the browser before they are uploaded. The new `downscale` option (default `{ maxPixels: 12_500_000, quality: 0.9 }`) redraws JPEG, PNG and WebP images above 12.5 million pixels at that size with the same shape and type, so 24 MP and 48 MP phone photos fit the Laravel default `max_pixels` and send far fewer bytes. `maxSize` is checked after shrinking, so a photo that is too large only before it is shrunk is no longer refused (inputs up to 64 MB are tried). GIF and AVIF are never changed, the original is kept when the browser cannot write the format, and `downscale: false` uploads files as they are.
