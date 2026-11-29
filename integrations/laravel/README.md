# viveeditor/laravel

viveEditor for Laravel: a Blade editor component, local assets and server-side HTML cleaning.

Part of [viveEditor](https://github.com/mtvrkan/viveeditor#readme), a free, open-source rich text editor.

## Install

```sh
composer require viveeditor/laravel
php artisan vendor:publish --tag=viveeditor-assets
```

## Usage

```blade
<head>
  @viveeditorScripts
</head>

<x-viveeditor::editor name="body" id="body" :value="old('body', $post->body)" required />

<article>@viveHtml($post->body)</article>
```

Laravel 12+ and PHP 8.4+. Editor files are served from your own `public/vendor/viveeditor`; `@viveHtml` and the `ViveHtml` cast clean HTML with `viveeditor/sanitizer`. The cast keeps comment anchors and pending suggestions so a stored draft can be edited again, while `@viveHtml` removes the anchors and publishes only approved text (pending insertions dropped, pending deletions kept); the `ViveThreads` cast stores only valid comment threads. `suggest` (`true` or `'locked'`) starts the editor in suggestion mode for `user`; `'locked'` keeps it on and hides accept and reject. See [Laravel](https://github.com/mtvrkan/viveeditor#laravel).

Image uploads (off by default, `VIVEEDITOR_UPLOAD=true`, needs `ext-gd`): a throttled `viveeditor.upload` route for signed-in users that accepts PNG, JPEG, GIF and WebP only, checks the size before decoding and always stores a newly drawn copy under a random name, so scripts and metadata are removed. Every editor component gets the address and CSRF token; `:upload="false"` turns it off. Serve uploads from a cookie-less domain or with `nosniff` and a sandbox policy.

CDN assets: set `VIVEEDITOR_ASSET_URL` (an `https` address, `{version}` is filled in) and `@viveeditorScripts` prints tags with the package's sha384 `integrity`, `crossorigin="anonymous"` and `referrerpolicy="no-referrer"`. The CDN files must come from the same build as the published npm artefact of that version, or the fingerprints do not match. Without it the files come from `public/vendor/viveeditor`.

Validation: `ViveHtml::rule()` or `'vive_html'` (`:not_empty`, `:strict`) answers `422` for HTML that is too large or too complex to clean, before the cast would fail. Its size limit can only narrow the sanitizer's. `:not_empty` / `notEmpty()` is not implicit: combine it with `required`.

## License

MIT
