# viveeditor/sanitizer

Server-side sanitizer that keeps exactly the HTML viveEditor produces and removes everything else.

Part of [viveEditor](https://github.com/mtvrkan/viveeditor#readme), a free, open-source rich text editor.

## Install

```sh
composer require viveeditor/sanitizer
```

## Usage

```php
use Viveeditor\Sanitizer\Sanitizer;

$clean = Sanitizer::sanitize($html, ['embeds' => true]);
```

Comment anchors (`<span data-vive-comment>`) are removed unless you pass `'comments' => 'keep'` (for stored drafts, not for published pages). Pending suggestions (`<ins data-vive-change>`, `<del data-vive-change>`) are rejected by default so only approved text is published; pass `'suggestions' => 'accept'` to apply them or `'keep'` to keep them with validated attributes in a stored draft. Paragraph breaks of pending suggestions stay as breaks unless kept. `Threads::cleanJson($json)` validates the comment threads saved next to the content with the same rules as the Node package and returns clean JSON (broken JSON throws `INVALID_JSON`, nesting deeper than 16 throws `TOO_COMPLEX`, over 2 MB throws `TOO_LARGE`). `Threads::reconcile($stored, $incoming, ['user' => [...], 'moderator' => false])` merges submitted threads into the stored ones so people can only change their own comments; see the comments docs for the rules. `Suggestions::reconcile($stored, $incoming, ['user' => [...]])` does the same for pending suggestions in a stored draft: a suggestion whose id, content and surrounding paragraph match the stored one keeps its stored author and time, every other one (moved, edited, or in an edited paragraph) gets the user and the current time. Comment anchors are always kept.

PHP 8.4+ with `ext-dom` and `ext-mbstring`, no other dependencies. Shares one allowlist and one test corpus with the Node package `@viveeditor/sanitize` and gives the same output. Keep `memory_limit` and the request body size at their usual values on endpoints that sanitize. See [Sanitize on the server](https://github.com/mtvrkan/viveeditor#sanitize-on-the-server).

## License

MIT
