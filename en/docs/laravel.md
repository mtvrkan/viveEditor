# Laravel

> Add viveEditor to Laravel with a Blade component, local editor files, the @viveHtml directive and the ViveHtml cast for clean HTML.

URL: https://editor.vivepdf.com/en/docs/laravel/
Last updated: 2026-11-29

`viveeditor/laravel` brings viveEditor to Laravel 12 and newer on PHP 8.4 and newer. It adds a Blade component for the editor, serves the editor files from your own site and cleans HTML with [the PHP sanitizer](https://editor.vivepdf.com/en/docs/server-sanitizing/) when you save it and when you show it.

## Install

1. Add the package: `composer require viveeditor/laravel`. Laravel finds the service provider and the `ViveEditor` facade on its own.
2. Publish the editor files to `public/vendor/viveeditor`: `php artisan vendor:publish --tag=viveeditor-assets`.
3. Optionally publish the config file: `php artisan vendor:publish --tag=viveeditor-config`.

```sh
composer require viveeditor/laravel
php artisan vendor:publish --tag=viveeditor-assets
```

The editor files are published as copies. After you update the package, publish them again with `--force` so they match the new version. They are also tagged `laravel-assets`.

## Show the editor

Put `@viveeditorScripts` in the page's `<head>`. It prints the stylesheet and the editor script from your own `public/vendor/viveeditor`. Then use the component inside your form:

```blade
<head>
  @viveeditorScripts
</head>

<form method="post">
  @csrf
  <label for="body">Article</label>
  <x-viveeditor::editor name="body" id="body" :value="old('body', $post->body)" required />
  <button type="submit">Save</button>
</form>
```

The component renders a `<textarea>` that the editor takes over. The form posts the HTML under the field's `name`.

| Attribute | Meaning |
| --- | --- |
| `name` | Required. The form field name. |
| `value` | The starting HTML. Escaped for you. |
| `label` | Optional. Becomes the field's `aria-label` when there is no visible `<label>`. |
| `threads-name` | Optional. Adds a hidden field with this name that holds the [comment](https://editor.vivepdf.com/en/docs/comments/) threads, and turns on the comments panel. |
| `threads` | The starting threads, as an array or JSON. Cleaned for you. |
| `user` | `['id' => …, 'name' => …]` for the person writing. Without it the comments panel is read-only. |
| `suggest` | `true` or `'locked'` starts the editor in [suggestion mode](https://editor.vivepdf.com/en/docs/track-changes/) for `user`. `'locked'` keeps it on and hides accept and reject. |
| `upload` | `false` turns [image uploads](#image-uploads) off for this editor; by default it follows the config. |

Other attributes, such as `id`, `required` or `data-files="false"` to hide the File menu, are passed to the textarea.

The component uses the one-script build, so the npm-only extras (mentions, emoji, formulas, footnotes, templates and the AI assistant) are not part of it.

## Show stored HTML

Print stored HTML with `@viveHtml(...)`. It cleans while printing, so rows written before you added cleaning, and rows written outside your forms, are safe too.

```blade
<article>@viveHtml($post->body)</article>
```

> **Never use the unescaped echo**
>
> Never print editor HTML with `{!! !!}`. It skips cleaning.

## Clean on save

The `ViveHtml` cast cleans on save and again on read, so rows written before the cast or by raw queries come back clean.

```php
use Illuminate\Database\Eloquent\Model;
use Viveeditor\Laravel\Casts\ViveHtml;

class Post extends Model
{
    protected function casts(): array
    {
        return ['body' => ViveHtml::class];
    }
}
```

A row the cast cannot clean on read (too large or too complex) reads as an empty string, and the error goes to your exception handler. On save the error is thrown.

`ViveHtml` keeps comment anchors and pending suggestions so they survive editing; `@viveHtml` removes the anchors and shows only approved text when you show the HTML. Store the threads in their own column with the `ViveThreads` cast, which keeps only valid threads:

```php
use Viveeditor\Laravel\Casts\ViveThreads;

return ['body' => ViveHtml::class, 'threads' => ViveThreads::class];
```

```blade
<x-viveeditor::editor name="body" :value="old('body', $post->body)"
  threads-name="threads" :threads="old('threads', $post->threads)"
  :user="['id' => auth()->id(), 'name' => auth()->user()->name]" />
```

The cast checks the shape of the threads, not who wrote them, and throws a `SanitizeException` when the submitted JSON is broken. To let people change only their own comments, merge the submitted threads into the stored ones before saving. See [Comments](https://editor.vivepdf.com/en/docs/comments/) for the rules:

```php
use Viveeditor\Sanitizer\Threads;

$post->threads = Threads::reconcile($post->threads, $request->input('threads', '[]'), [
    'user' => ['id' => $request->user()->id, 'name' => $request->user()->name],
    'moderator' => $request->user()->can('moderate', $post),
]);
```

`ViveHtml` also keeps the author written on each pending suggestion as the browser sent it. To make sure a new suggestion carries the person who saved it, merge the submitted HTML into the stored one before saving. A suggestion whose id, content (text, formatting, links, images) and the paragraph around it match the stored one keeps its stored author and time; every other suggestion, including one moved elsewhere or in a paragraph someone edited, gets the signed-in user and the current time:

```php
$post->body = ViveEditor::reconcileSuggestions($post->body, $request->input('body'), [
    'id' => $request->user()->id,
    'name' => $request->user()->name,
]);
```

To clean anywhere else, use the facade. The second argument overrides the config options for that call:

```php
use Viveeditor\Laravel\Facades\ViveEditor;

$clean = ViveEditor::sanitize($request->input('body'));
$withEmbeds = ViveEditor::sanitize($html, ['embeds' => true]);
```

`ViveEditor::sanitize()` and `@viveHtml` throw `Viveeditor\Sanitizer\SanitizeException` for HTML that is too large or too complex. See [Server sanitizing](https://editor.vivepdf.com/en/docs/server-sanitizing/) for the limits.

## Collaboration

The component passes `data-collab-document` and `data-collab-token-url` to the textarea, so a Blade form can open a [shared document](https://editor.vivepdf.com/en/docs/collaboration/). The collaboration server itself is the Node package `@viveeditor/collab-server`; run it next to your Laravel app behind TLS.

```blade
<x-viveeditor::editor name="body" :value="$post->body"
  threads-name="threads" :user="['id' => $user->public_id, 'name' => $user->name]"
  data-collab-document="post-{{ $post->id }}"
  data-collab-token-url="{{ url('/collab-token') }}" />
```

- Serve the token address from a Laravel route behind your `auth` middleware. Decide the document, access and moderator rights from your own policies for `$request->user()`, and answer `401` or `403` when they may not open it.
- The editor sends `POST` with a JSON body and your session cookie, but no CSRF token, so Laravel would answer `419`. Leave only this route out of CSRF checks in `bootstrap/app.php` with `$middleware->validateCsrfTokens(except: ['collab-token'])`, and check in the route instead that `Sec-Fetch-Site` is `same-origin` and `Content-Type` is `application/json`.
- Sign the token with the scheme your server's `authenticate` hook checks, and answer with `Cache-Control: private, no-store`. The [collaboration page](https://editor.vivepdf.com/en/docs/collaboration/#tokens) lists the rules.
- In a shared document the hidden threads field is not written and resetting the form does not replace the shared text. Keep saving the posted HTML through `ViveHtml` as before; the collaboration server keeps its own copy through `store`.

## Image uploads

Uploads are off by default. Turn them on with `VIVEEDITOR_UPLOAD=true`, then run `php artisan storage:link` for the `public` disk. The package adds a `POST viveeditor/upload` route named `viveeditor.upload`, and every editor component gets its address, your CSRF token and the allowed types. Turn it off for one editor with `:upload="false"`.

The route needs a signed-in user: the controller answers `401` without one even if you remove `auth` from the middleware, and no guest can upload. It keeps the `web` group for the session and CSRF check, refuses a request whose `Sec-Fetch-Site` is not `same-origin`, and always has the `throttle:viveeditor-upload` limit (per user, or per IP without one). With `ability` set, `Gate::denies` answers `403`.

Every image is checked and drawn again with PHP's `gd` extension (required for uploads; `exif` is optional and turns JPEG photos upright first):

- Only PNG, JPEG, GIF and WebP are accepted; `types` can only narrow that list, and `svg` or an unknown type stops the app at boot. The file contents, the image header and the file extension must all name the same type.
- Width, height and pixel count are checked from the header before the image is decoded, so a small file that unpacks to a huge image is refused.
- The stored file is always the newly drawn image under a random name such as `viveeditor/3f9c…e1.png`. Nothing the browser sent is written as is, so hidden scripts and metadata (EXIF, GPS) are removed. GIF animations keep only their first frame.
- The answer is `{ src, width, height }` with an absolute address, `Cache-Control: no-store` and `nosniff`. Refusals answer `422` with a `code` (`TYPE`, `SIZE`, `DIMENSIONS`, `DECODE`) and a translated message.

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `env('VIVEEDITOR_UPLOAD', false)` | Adds the route. |
| `uri` | `'viveeditor/upload'` | The route address. |
| `middleware` | `['web', 'auth']` | Route middleware; the throttle is always added. |
| `ability` | `null` | A Gate ability the user must have. |
| `disk` | `env('VIVEEDITOR_UPLOAD_DISK', 'public')` | The filesystem disk. |
| `path` | `'viveeditor'` | Folder on the disk: lowercase letters, digits, `_` and `-`. |
| `types` | `['png', 'jpeg', 'gif', 'webp']` | Allowed types. |
| `max_kb` | `5120` | Largest file in KB. |
| `max_width`, `max_height` | `6000` | Largest size in pixels. |
| `max_pixels` | `12_600_000` | Largest width × height. |
| `jpeg_quality` | `85` | JPEG quality, 0–100. |
| `per_minute`, `per_day` | `20`, `200` | Uploads per person. |

- The editor accepts only absolute `https` image addresses (an `http` address is upgraded), so with `APP_URL=http://…` on a local machine uploaded images show as broken. Use `https` locally or an S3 disk.
- Serve uploads from a separate cookie-less domain, or from S3 with a CDN. If they stay under your own domain, send `nosniff` and a sandbox policy for that folder, for example in nginx:

```nginx
location /storage/viveeditor/ {
    add_header X-Content-Type-Options "nosniff" always;
    add_header Content-Security-Policy "default-src 'none'; sandbox" always;
}
```

- Allow the upload domain in your page's CSP `img-src`.
- PHP's `upload_max_filesize` and `post_max_size` must be at least `max_kb`, and `memory_limit` must hold a decoded image: about 4 bytes per pixel, so a 12 MP phone photo (4032 × 3024) needs roughly 64 MB more. Before decoding, the upload is refused with `DIMENSIONS` if the image would not fit in the memory still free (twice as much for a JPEG that has to be turned upright). The default `max_pixels` fits 12 MP photos; the editor shrinks larger JPEG, PNG and WebP photos to 12.5 million pixels before uploading them (`downscale`), so 24 MP and 48 MP phone photos also fit. Uploads that do not come from the editor still need a larger `max_pixels` and `memory_limit`. Animated WebP images are refused with their own message; animated GIFs keep their first frame.
- Removing an image from the text does not delete its file. Clean up unused files with your own job if you need to.
- After changing `uri` or `middleware` with cached routes, run `php artisan route:cache` again. Turning `enabled` off takes effect at once, also with cached routes: the address answers `404`.

## Assets from a CDN

Set `VIVEEDITOR_ASSET_URL` to load the stylesheet and the script from a CDN instead of your own site. `{version}` is replaced with the version the package was built with, so the address always matches the fingerprints:

```dotenv
VIVEEDITOR_ASSET_URL=https://cdn.jsdelivr.net/npm/viveeditor@{version}/dist
```

The tags get `integrity` (sha384 from the package's own `integrity.json`, never fetched at run time), `crossorigin="anonymous"`, `referrerpolicy="no-referrer"` and your CSP nonce. The address must be `https` with a host and no user name, query or fragment; a wrong address or a missing manifest throws instead of printing tags without fingerprints. Pin the version rather than using a moving tag, allow the CDN in `script-src` and `style-src`, and note that the CDN sees your visitors' IP addresses, which may matter under GDPR or KVKK. The fingerprints describe the files in this package's `resources/dist`, so the CDN files must come from the same build as the published npm package of that version; a different build fails the integrity check and the editor does not load.

## Validation

The `vive_html` rule checks a submitted field before you save it, so HTML the cast could not clean answers `422` instead of a server error:

```php
use Viveeditor\Laravel\Rules\ViveHtml;

$request->validate([
    'body' => ['required', ViveHtml::rule()->notEmpty()],
    'summary' => ['nullable', 'vive_html'],
]);
```

The rule refuses values that are not text, larger than `maxBytes()` (default `validation.max_bytes`, or the sanitizer limit) before cleaning them; `maxBytes()` and `validation.max_bytes` can only narrow the sanitizer limit (`sanitize.maxBytes`), never raise it, and HTML too complex to clean with the cast's options. `notEmpty()` (`vive_html:not_empty`) refuses a field with no text or image; the rule is not implicit, so an empty or missing field skips it: add `required` too. `strict()` (`vive_html:strict`) also refuses HTML that cleaning would change; it is off by default because browsers and editors write harmless variations that would be refused. Messages never repeat the submitted value and come in English and Turkish.

## Configuration

`config/viveeditor.php` holds the asset folder, the optional CDN address, the sanitizer options used by `@viveHtml`, the cast and the facade, the upload settings above and the validation limit:

```php
return [

    'asset_path' => env('VIVEEDITOR_ASSET_PATH', 'vendor/viveeditor'),

    'asset_url' => env('VIVEEDITOR_ASSET_URL'),

    'sanitize' => [
        'embeds' => false,
        'allowBase64' => false,
        'allowRelativeImages' => false,
        'fontFamilies' => null,
    ],

    'upload' => [
        'enabled' => env('VIVEEDITOR_UPLOAD', false),
        'uri' => 'viveeditor/upload',
        'middleware' => ['web', 'auth'],
        'ability' => null,
        'disk' => env('VIVEEDITOR_UPLOAD_DISK', 'public'),
        'path' => 'viveeditor',
        'types' => ['png', 'jpeg', 'gif', 'webp'],
        'max_kb' => 5120,
        'max_width' => 6000,
        'max_height' => 6000,
        'max_pixels' => 12_600_000,
        'jpeg_quality' => 85,
        'per_minute' => 20,
        'per_day' => 200,
    ],

    'validation' => [
        'max_bytes' => null,
    ],

];
```

If you enable video embeds in the editor, set `embeds` to `true` here, or they are removed when the HTML is cleaned. If you give the editor your own font list, put the same list in `fontFamilies`; `null` keeps the default list.

## Content Security Policy

When you use `Vite::useCspNonce()`, the tags printed by `@viveeditorScripts` get the nonce. The editor copies that nonce to the add-on scripts it loads on first use (the Word and Markdown converters and the panels), which sit in the same folder. Your `script-src` must allow that folder. See [Laravel's Vite documentation](https://laravel.com/docs/vite) for setting the nonce, and [Security and CSP](https://editor.vivepdf.com/en/docs/security-and-csp/) for the rest of the policy.

## Language

The editor follows `<html lang="...">` for its language. Set it from the app locale in your layout:

```blade
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
```

## Related pages

- [Server sanitizing](https://editor.vivepdf.com/en/docs/server-sanitizing/)
- [Security and CSP](https://editor.vivepdf.com/en/docs/security-and-csp/)
- [Installation](https://editor.vivepdf.com/en/docs/installation/)

## Does the Laravel package load anything from a CDN?

Not by default. The editor files are published to your own public/vendor/viveeditor folder and served from there. If you set asset_url, the tags point at your CDN and carry sha384 fingerprints from the package, so a changed file does not run.

## Can I print stored HTML with the unescaped Blade echo?

No. Show stored HTML with @viveHtml, which cleans it while printing, so old rows and rows written outside your forms are safe too.
