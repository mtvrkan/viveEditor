# Çerçeveler

> viveEditor'ü React, Vue, Svelte ve Angular'da ya da <vive-editor> form alanı olarak kullanın; sunucu tarafı işleme notlarıyla.

URL: https://editor.vivepdf.com/dokumantasyon/cerceveler/
Son güncelleme: 2026-12-03

viveEditor'ün React, Vue, Svelte ve Angular için küçük birer bileşen paketi, herhangi bir sayfa için de `<vive-editor>` özel öğesi var. Hepsi tek betikli sürümdeki editörün aynısını, tüm eklentiler ve araç çubuğuyla birlikte verir; kendilerine ait editör mantığı taşımazlar. React'te yalnızca verdiğiniz özellikleri yükleyen bir giriş de var; bkz. [Yalnızca kullandığınız özellikler](#yalnızca-kullandığınız-özellikler).

## Bütün bileşenlerde ortak olanlar

- Değer HTML'dir; boş belge `''` olur. `format="json"` verilince değer editörün JSON'u olur; bkz. [HTML yerine JSON saklama](#html-yerine-json-saklama).
- Kendi eklenti listeniz için `extensions`, araç çubuğunu kaldırmak için `ui: false` verin. `ui`, `{ theme: 'dark' }` gibi araç çubuğu seçeneklerini de alır.
- `locale` Türkçe ya da İngilizceyi seçer; `label` yazma alanına ekran okuyucuların okuyacağı adı verir.
- Dışarıdan gelen yeni değer, değişiklik olayı tetiklenmeden ve geri alma geçmişine girmeden uygulanır. Aynı değeri yeniden vermek hiçbir şey yapmaz.
- Dosya menüsü dönüştürücüleri varsayılan olarak yüklenmez. Onları `ui.files` içinde verin; bkz. [Dosya aç, kaydet, yazdır](https://editor.vivepdf.com/dokumantasyon/dosya-ac-kaydet-yazdir/).
- Stilleri bir kez `import 'viveeditor/style.css'` ile yükleyin.

Bileşeni `viveeditor` ile birlikte kurun:

```sh
npm install @viveeditor/react viveeditor
```

## React

React 18 ve 19.

```tsx
import { useState } from 'react'
import { ViveEditor } from '@viveeditor/react'
import 'viveeditor/style.css'

export function ArticleForm() {
  const [html, setHtml] = useState('')
  return <ViveEditor value={html} onChange={setHtml} locale="tr" label="Makale metni" />
}
```

- `value` ile `onChange` birlikte ya da tek başına `defaultValue` kullanın.
- `onReady`, `onFocus`, `onBlur` ve `onError` editörü ya da hatayı alır. `editable`, `id`, `className` ve `style` de kabul edilir.
- Bileşene verilen `ref` size `Editor` nesnesini verir.
- `useViveEditor(options)` kendi işaretlemeniz için `{ ref, editor }` döndürür; `ref` değerini bir `div` öğesine bağlayın.
- Bileşen, StrictMode'da olduğu gibi editör hazır olmadan kaldırılırsa editör oluşur oluşmaz kapatılır ve `onReady` hiç çağrılmaz.

### Yalnızca kullandığınız özellikler

`@viveeditor/react`, tek betikli sürüm gibi bütün eklentileri getirir. `@viveeditor/react/core` aynı `ViveEditor` ve `useViveEditor` ile gelir, ama yalnızca verdiğiniz eklentileri yükler; paketinize başka bir şey girmez:

```tsx
import { useState } from 'react'
import '@viveeditor/core/style.css'
import '@viveeditor/ui/style.css'
import { basicExtensions } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'
import { createUI } from '@viveeditor/ui'
import { ViveEditor } from '@viveeditor/react/core'

const extensions = [...basicExtensions, ...listExtensions]

export function ArticleForm() {
  const [html, setHtml] = useState('')
  return (
    <ViveEditor
      extensions={extensions}
      ui={(editor) => createUI(editor, { locale: 'tr' })}
      value={html}
      onChange={setHtml}
      label="Makale metni"
    />
  )
}
```

- `extensions` zorunludur. `locale` özelliği yoktur; dili `createUI`'a verin.
- Araç çubuğu `ui` işlevinden gelir; verilmezse araç çubuğu olmaz.
- `@viveeditor/core`, `@viveeditor/ui` ve kullandığınız `@viveeditor/ext-*` paketlerini `@viveeditor/react` ile birlikte kurun; `viveeditor/style.css` yerine onların stil dosyalarını yükleyin.
- Metin biçimlendirme, bağlantılar ve listelerle editör brotli ile yaklaşık 69 KB, araç çubuğuyla 114 KB tutar; tüm özelliklerle yaklaşık 155 KB'tır.

Vue, Svelte, Angular ve `<vive-editor>` için böyle bir giriş henüz yok. React dışında aynı editörü `viveeditor/mount` içindeki `mountEditorCore` kurar; bkz. [Kurulum](https://editor.vivepdf.com/dokumantasyon/kurulum/#yaln%C4%B1zca-gereken-par%C3%A7alar).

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
  <ViveEditor v-model="html" locale="tr" label="Makale metni" />
</template>
```

- Özellikler: `v-model`, `extensions`, `ui`, `locale`, `label`, `editable`.
- Olaylar: `ready`, `focus`, `blur` ve `error`. Bileşen `editor` değerini dışarı açar.
- `useViveEditor(() => options)` kendi işaretlemeniz için `{ el, editor }` döndürür.

## Svelte

Svelte 5.

```svelte
<script>
  import { ViveEditor } from '@viveeditor/svelte'
  import 'viveeditor/style.css'
  let html = $state('')
</script>

<ViveEditor bind:value={html} locale="tr" label="Makale metni" />
```

- `bind:value` ve `bind:editor` HTML'i ve editörü durumunuzda tutar.
- Geri çağırmalar: `onchange`, `onready`, `onfocus`, `onblur` ve `onerror`.
- `use:viveEditor` eylemi editörü herhangi bir öğeye yerleştirir ve aynı seçenekleri alır.

## Angular

Angular 21 ve 22; `ngModel` ya da reaktif formlarla.

```ts
import { Component } from '@angular/core'
import { FormControl, ReactiveFormsModule } from '@angular/forms'
import { ViveEditorComponent } from '@viveeditor/angular'

@Component({
  selector: 'app-article-form',
  imports: [ViveEditorComponent, ReactiveFormsModule],
  template: `<vive-ng-editor [formControl]="body" locale="tr" label="Makale metni" />`,
})
export class ArticleForm {
  body = new FormControl('')
}
```

- Seçici `vive-ng-editor`'dür. `vive-editor` aşağıda anlatılan özel öğedir.
- Girdiler: `extensions`, `ui`, `locale`, `label`, `readonly`.
- Çıktılar: `ready`, `editorFocus` ve `editorBlur`. Bileşenin `editor` özelliği editörü verir.
- `node_modules/viveeditor/dist/viveeditor.css` dosyasını `angular.json` içindeki `styles` listesine ekleyin.
- Editörü ilk sayfasında taşıyan yeni bir `ng new` uygulaması yaklaşık 700 kB (sıkıştırılmış 190 kB) tutar ve Angular'ın varsayılan 500 kB'lık `initial` bütçesini aşar. Bütçeyi büyütmek yerine formu kendi rotasında yükleyin ya da editörü `@defer` içine alın:

```ts
export const routes: Routes = [
  { path: 'yaz', loadComponent: () => import('./article-form').then((m) => m.ArticleForm) },
]
```

## `<vive-editor>` öğesi

`@viveeditor/element` her sayfada ve her çerçevede form alanı olarak çalışır.

```html
<script type="module">
  import '@viveeditor/element/define'
</script>

<form>
  <vive-editor name="body" required locale="tr" label="Makale metni"></vive-editor>
</form>
```

- HTML'ini formla birlikte gönderir, form sıfırlanınca ilk değerine döner ve `required` iken boşsa gönderimi engeller.
- Öznitelikler: `value` (ilk değer), `name`, `locale`, `label`, `readonly`, `disabled`, `required` ve `toolbar="false"`.
- Her değişiklikte `input`, değer değiştiyse odak çıkınca `change` olayını tetikler.
- Shadow DOM kullanmaz; sayfanızın stilleri ona ulaşır. Sayfada yeri değişse de değerini korur.
- `defineViveEditor('my-editor')` öğeyi başka bir etiket adıyla kaydeder.

Öğe bir npm paketidir; CDN betiğinde yer almaz.

## HTML yerine JSON saklama

Uygulamanız belgeleri kendi yapısında tutuyorsa ya da veritabanında hiç HTML olmasın istiyorsanız bileşene `format="json"` verin. Bileşen o zaman editörün JSON'unu (`editor.getJSON()` ne veriyorsa onu) alır ve verir; boş belge `null` olur:

```tsx
const [doc, setDoc] = useState<JSONContent | null>(null)

;<ViveEditor format="json" value={doc} onChange={setDoc} label="Duyuru" />
```

Vue'da `<ViveEditor format="json" v-model:json="doc" />`, Svelte'te `<ViveEditor format="json" bind:json={doc} />` (ya da `onjsonchange`), Angular'da `<vive-ng-editor format="json" [formControl]="body" />` kullanılır; `<vive-editor format="json">` JSON'u formla metin olarak gönderir (boşken `''`).

- Aldığınız değer bir kopyadır: istediğiniz gibi değiştirin, editör bundan etkilenmez. Aynı belgeyi taşıyan bir değer, anahtar sırası farklı ya da `schemaVersion` eksik olsa bile yeniden yüklenmez; kaydedip geri yüklemek imleci yerinden oynatmaz.
- Metin olarak gelen değer HTML sayılır; geçişten önce kaydedilmiş satırlar yine açılır, ilk değişiklikten sonra JSON gelir. `<vive-editor>`'de değer her zaman metindir: `{` ile başlayan metin JSON, `null` ya da boş metin boş belge, geri kalanı HTML olarak okunur. Açılamayan kayıtlı metin formla olduğu gibi gönderilir; sunucu onun yerine boş bir değer almaz.
- Editöre uymayan bir değer (kökü `doc` olmayan, editörde olmayan bir düğüm ya da biçim içeren) mevcut belgeyi korur ve `onError`'a gider (Vue'da `@error`, Svelte'te `onerror`, Angular'da `(editorError)` ile birlikte `ErrorHandler`, `<vive-editor>`'de iptal edilebilir bir `error` olayı). Dinleyen yoksa hata tarayıcının gösterdiği yere fırlatılır. Hiç açılamayan bir ilk değer, örneğin daha yeni bir editörün yazdığı belge, üzerine kaydedilebilecek boş bir sayfa göstermek yerine editörün açılmasını durdurur.

Dönüştürürken bir şey kaybolmasın diye yalnızca saklama yapınızın tutabildiği özellikleri verin. Araç çubuğu yalnızca eklentilerin sağladıklarını gösterir; listenin tutamadığı yapıştırılan içerik düz metne döner ya da dışarıda kalır:

```ts
import { Bold, Heading, Italic, Link } from '@viveeditor/ext-basic'
import { listExtensions } from '@viveeditor/ext-list'

const announcement = [Heading, Bold, Italic, Link, ...listExtensions]
```

JSON'u sunucuda aynı listeyle denetleyin. `cleanContent` DOM gerektirmez; editörün kendi kurallarını (şema, şema sürümü, iç içe geçme derinliği, bağlantı adresleri ve diğer bütün nitelikler) uygular, PostgreSQL gibi veritabanlarının reddettiği NUL karakterlerini ve bozuk vekil çiftlerini temizler ve belgeyi `getJSON`'un yazdığı biçimde, boş belge için `null` olarak döndürür. Bunun dışındaki her şey `INVALID_CONTENT` ya da `SCHEMA_TOO_NEW` kodlu bir `ViveEditorError` fırlatır. HTML'de olduğu gibi istek gövdesinin boyutunu ayrıştırmadan önce sınırlayın; `<vive-editor>` boş belge için `''` gönderir, onu `null` olarak okuyun.

```ts
import { cleanContent, createSchema } from '@viveeditor/core'

const schema = createSchema(announcement)
const clean = cleanContent(schema, request.body.doc)
```

### TipTap JSON

Editörün JSON'u TipTap'in StarterKit'iyle aynı düğüm ve biçim adlarını kullanır (`paragraph`, `heading`, `bulletList`, `orderedList`, `listItem`, `blockquote`, `codeBlock`, `horizontalRule`, `hardBreak`, `bold`, `italic`, `underline`, `strike`, `code`, `link`). Bu yüzden TipTap JSON'u okuyan ya da yazan kod onunla da çalışır; `value`, `setContent` ve `Editor.create` TipTap JSON'unu olduğu gibi alır. Farklar:

| Ne | viveEditor | TipTap |
| --- | --- | --- |
| Kökteki `schemaVersion` anahtarı | `getJSON()` yazar | yüklerken yok sayılır |
| Ek nitelikler (`bulletList.bulletStyle`, `paragraph.textAlign`, …) | yazılır, ayarlanmamışsa `null` | yüklerken yok sayılır |
| `link` nitelikleri `rel` ve `class` | yüklerken atılır (`rel`, `Link` seçeneklerinden gelir) | yazılır |
| Metin rengi, vurgu, yazı boyutu ve yazı tipi | `textColor`, `highlight`, `fontSize`, `fontFamily` biçimleri | `textStyle` ve `highlight` |

Editörün eklentilerinin tanımadığı bir düğüm, örneğin `@viveeditor/ext-code-block` olmadan `codeBlock`, içeriği geçersiz kılar (`INVALID_CONTENT`). Test paketi bu uyumu TipTap'in kendisiyle iki yönde de denetler.

## Gerçek zamanlı işbirliği

Her bileşen [gerçek zamanlı işbirliğiyle](https://editor.vivepdf.com/dokumantasyon/isbirligi/) `extensions` ve `ui.plugins` üzerinden çalışır. Bunlar editör açılırken bir kez okunur, bu yüzden:

- Sağlayıcıyı ve paylaşılan yorum deposunu bileşenden önce oluşturun, bileşen kalkınca yok edin.
- Belge değişince yeni bir bileşen başlatın; örneğin React'te `key={documentId}`, Svelte'te `{#key documentId}` ile.
- Paylaşılan metin sunucuya aittir. Yeni bir `value`, `v-model`, `bind:value` ya da form değeri onun yerine asla geçmez; yalnızca sunucunun hiç saklamadığı bir belgenin başlangıç değeri kullanılır. Diğer kişilerin değişiklikleri de `onChange` tetikler.
- Editör hazır olunca `followCollabUser(editor, provider)` çağırın; öneriler oturum açmış kişinin adını taşısın.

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
      extensions: [...classicPreset('tr'), Collaboration.configure({ provider })],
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
  return <ViveEditor {...options} locale="tr" label="Ortak rapor" onReady={setEditor} />
}

export function Report({ document }: { document: string }) {
  const shared = useShared(document)
  return shared ? <SharedEditor key={document} {...shared} /> : null
}
```

Sağlayıcıyı yalnızca tarayıcıda oluşturun: Vue'da `onMounted` içinde oluşturup `onBeforeUnmount` içinde, Svelte'te bir `$effect` içinde oluşturup temizliğinde, Angular'da `afterNextRender` içinde oluşturup `DestroyRef` ile yok edin. Editörü sağlayıcı hazır olunca gösterin. `extensions` ve `ui` değerlerini bileşene yukarıdaki gibi verin. `<vive-editor>` öğesinin işbirliği öznitelikleri yoktur; onun yerine bir bileşen ya da `viveeditor` paketindeki `mountEditor` kullanın.

## Sunucu tarafı işleme

Next.js, Nuxt, SvelteKit ya da Angular SSR ile sunucu boş bir öğe üretir ve editör tarayıcıda başlar. Her paket editörü yalnızca orada kurar: React `useEffect` içinde, Vue `onMounted` içinde, Svelte eylemiyle, Angular `afterNextRender` içinde, özel öğe de `connectedCallback` içinde. React paketi `'use client'` olarak işaretlidir.

Kayıtlı HTML'i bir sayfada gösterirken önce sunucu temizleyicisinden geçirin; bkz. [Sunucuda temizleme](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/).
