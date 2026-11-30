# Frameworks

> Use viveEditor in React, Vue, Svelte and Angular, or as a <vive-editor> form field, with notes for server rendering.

URL: https://editor.vivepdf.com/en/docs/frameworks/
Last updated: 2026-11-29

viveEditor has a small component package for React, Vue, Svelte and Angular, and a `<vive-editor>` custom element for any page. Each one gives you the same editor as the one-script build, with every extension and the toolbar, and keeps no editor logic of its own.

## What every component shares

- The value is HTML, and an empty document is `''`.
- Pass `extensions` to choose your own list, or `ui: false` to leave out the toolbar. `ui` also takes the toolbar options, such as `{ theme: 'dark' }`.
- `locale` picks Turkish or English, and `label` names the editing area for screen readers.
- A new value from outside is applied without firing a change event and without entering the undo history. Setting the current value again does nothing.
- File menu converters are not loaded by default. Pass them in `ui.files`; see [Open, save and print](https://editor.vivepdf.com/en/docs/open-save-print/).
- Load the styles once with `import 'viveeditor/style.css'`.

Install the component next to `viveeditor`:

```sh
npm install @viveeditor/react viveeditor
```

## React

React 18 and 19.

```tsx
import { useState } from 'react'
import { ViveEditor } from '@viveeditor/react'
import 'viveeditor/style.css'

export function ArticleForm() {
  const [html, setHtml] = useState('')
  return <ViveEditor value={html} onChange={setHtml} locale="en" label="Article body" />
}
```

- Use `value` with `onChange`, or `defaultValue` alone.
- `onReady`, `onFocus`, `onBlur` and `onError` receive the editor or the error. `editable`, `id`, `className` and `style` are also accepted.
- A `ref` on the component gives you the `Editor`.
- `useViveEditor(options)` returns `{ ref, editor }` for your own markup: put `ref` on a `div`.
- If the component unmounts before the editor is ready, as in StrictMode, the editor is destroyed as soon as it exists and `onReady` is never called.

## Vue

Vue 3.5.

```vue
<script setup>
import { ref } from 'vue'
import { ViveEditor } from '@viveeditor/vue'
import 'viveeditor/style.css'

const html = ref('')
</script>

<template>
  <ViveEditor v-model="html" locale="en" label="Article body" />
</template>
```

- Props: `v-model`, `extensions`, `ui`, `locale`, `label`, `editable`.
- Events: `ready`, `focus`, `blur` and `error`. The component exposes `editor`.
- `useViveEditor(() => options)` returns `{ el, editor }` for your own markup.

## Svelte

Svelte 5.

```svelte
<script>
  import { ViveEditor } from '@viveeditor/svelte'
  import 'viveeditor/style.css'
  let html = $state('')
</script>

<ViveEditor bind:value={html} locale="en" label="Article body" />
```

- `bind:value` and `bind:editor` keep the HTML and the editor in your state.
- Callbacks: `onchange`, `onready`, `onfocus`, `onblur` and `onerror`.
- The `use:viveEditor` action puts the editor on any element and takes the same options.

## Angular

Angular 21 and 22, with `ngModel` or reactive forms.

```ts
import { Component } from '@angular/core'
import { FormControl, ReactiveFormsModule } from '@angular/forms'
import { ViveEditorComponent } from '@viveeditor/angular'

@Component({
  selector: 'app-article-form',
  imports: [ViveEditorComponent, ReactiveFormsModule],
  template: `<vive-ng-editor [formControl]="body" locale="en" label="Article body" />`,
})
export class ArticleForm {
  body = new FormControl('')
}
```

- The selector is `vive-ng-editor`. `vive-editor` is the custom element below.
- Inputs: `extensions`, `ui`, `locale`, `label`, `readonly`.
- Outputs: `ready`, `editorFocus` and `editorBlur`. The component's `editor` property gives the editor.
- Add `node_modules/viveeditor/dist/viveeditor.css` to `styles` in `angular.json`.
- A new `ng new` app with the editor on its first page comes to about 700 kB (190 kB compressed), past Angular's default 500 kB `initial` budget. Load the form on its own route, or wrap the editor in `@defer`, instead of raising the budget:

```ts
export const routes: Routes = [
  { path: 'write', loadComponent: () => import('./article-form').then((m) => m.ArticleForm) },
]
```

## The `<vive-editor>` element

`@viveeditor/element` works as a form field on any page and in any framework.

```html
<script type="module">
  import '@viveeditor/element/define'
</script>

<form>
  <vive-editor name="body" required locale="en" label="Article body"></vive-editor>
</form>
```

- It sends its HTML with the form, returns to its first value when the form resets, and blocks submit while `required` and empty.
- Attributes: `value` (the first value), `name`, `locale`, `label`, `readonly`, `disabled`, `required` and `toolbar="false"`.
- It fires `input` on every change and `change` on blur when the value changed.
- It uses no shadow DOM, so your page styles reach it. Moving it in the page keeps its value.
- `defineViveEditor('my-editor')` registers it under another tag name.

The element is an npm package; the CDN script does not include it.

## Collaboration

Every component works with [real-time collaboration](https://editor.vivepdf.com/en/docs/collaboration/) through `extensions` and `ui.plugins`. They are read once, when the editor starts, so:

- Create the provider and the shared thread store before the component, and destroy them when it goes away.
- Start a new component when the document changes, for example with `key={documentId}` in React or `{#key documentId}` in Svelte.
- The shared text belongs to the server. A new `value`, `v-model`, `bind:value` or form value never replaces it; only the starting value of a document the server has never stored is used. Changes from other people also fire `onChange`.
- Call `followCollabUser(editor, provider)` once the editor is ready, so suggestions carry the signed-in person.

```tsx
import { useEffect, useMemo, useState } from 'react'
import {
  Collaboration,
  type CollabProvider,
  createCollabProvider,
  followCollabUser,
} from '@viveeditor/collab'
import { createSharedThreads, type SharedThreads } from '@viveeditor/collab/threads'
import { ViveEditor } from '@viveeditor/react'
import { collabPresence } from '@viveeditor/ui/collab'
import { commentsPanel } from '@viveeditor/ui/review'
import { classicPreset, type Editor } from 'viveeditor'

type Shared = { provider: CollabProvider; threads: SharedThreads }

function useShared(document: string) {
  const [shared, setShared] = useState<Shared | null>(null)
  useEffect(() => {
    const provider = createCollabProvider({
      url: 'wss://collab.example.com/collab',
      document,
      getToken: () => askToken(document),
    })
    const threads = createSharedThreads(provider)
    setShared({ provider, threads })
    return () => {
      threads.destroy()
      provider.destroy()
    }
  }, [document])
  return shared
}

function SharedEditor({ provider, threads }: Shared) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const options = useMemo(
    () => ({
      extensions: [...classicPreset('en'), Collaboration.configure({ provider })],
      ui: {
        plugins: [
          collabPresence({ provider }),
          commentsPanel({ threads, user: () => threads.author }),
        ],
      },
    }),
    [provider, threads],
  )
  useEffect(() => (editor ? followCollabUser(editor, provider) : undefined), [editor, provider])
  return <ViveEditor {...options} locale="en" label="Shared report" onReady={setEditor} />
}

export function Report({ document }: { document: string }) {
  const shared = useShared(document)
  return shared ? <SharedEditor key={document} {...shared} /> : null
}
```

Create the provider only in the browser: in Vue in `onMounted`, destroyed in `onBeforeUnmount`; in Svelte in an `$effect`, destroyed in its cleanup; in Angular in `afterNextRender`, destroyed through `DestroyRef`. Render the editor once the provider exists. Pass `extensions` and `ui` to the component as above. The `<vive-editor>` element has no collaboration attributes; use a component or `mountEditor` from `viveeditor` instead.

## Server rendering

With Next.js, Nuxt, SvelteKit or Angular SSR, the server renders an empty element and the editor starts in the browser. Each package mounts only there: React in `useEffect`, Vue in `onMounted`, Svelte through its action, Angular in `afterNextRender`, and the element in `connectedCallback`. The React package is marked `'use client'`.

When you print stored HTML on a page, pass it through the server sanitizer first; see [Server sanitizing](https://editor.vivepdf.com/en/docs/server-sanitizing/).
