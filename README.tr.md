<div align="center">

<img src="apps/site/public/icon-256.png" width="96" height="96" alt="viveEditor simgesi">

# viveEditor

**Her siteye yakışan ücretsiz metin editörü.**

Tek bir script ve bir textarea ile her sayfaya, ya da React, Vue, Svelte ve Angular uygulamalarına eklenen açık kaynaklı bir editör. Görsel yükleme, tablolar, video, Word ve Markdown dosyaları dahil; ücretli katmanı yok.

[English](README.md) · **Türkçe**

[Web sitesi](https://editor.vivepdf.com/tr/) · [Dokümantasyon](https://editor.vivepdf.com/dokumantasyon/) · [Canlı deneme](https://editor.vivepdf.com/tr/#dene) · [npm](https://www.npmjs.com/package/viveeditor) · [Değişiklikler](CHANGELOG.md)

[![npm](https://img.shields.io/npm/v/viveeditor?label=npm)](https://www.npmjs.com/package/viveeditor)
[![Lisans: MIT](https://img.shields.io/github/license/mtvrkan/viveeditor?label=lisans)](LICENSE)
![WCAG 2.2 AA](https://img.shields.io/badge/eri%C5%9Filebilirlik-WCAG%202.2%20AA-2F8FE6)

<img src=".github/readme/og-tr.png" width="800" alt="viveEditor: her siteye yakışan ücretsiz metin editörü">

</div>

## Neden viveEditor

- **Her şey ücretsiz.** MIT lisanslı: görsel yükleme, tablolar, video, Word içe ve dışa aktarma, değişiklik izleme ve yorumlar. Ücretli katman yok, anahtarla açılan özellik yok.
- **Takıp çalıştır.** Bir `<script>` ve bir `<textarea>` yeter; React, Vue, Svelte, Angular için tipli npm paketleri ve `<vive-editor>` form alanı da var.
- **Varsayılan olarak güvenli.** Belge şeması bir izin listesidir; bilinmeyen işaretleme çıktıya hiç ulaşmaz. Aynı kurallar sunucuda Node, PHP ve Laravel'de de çalışır.
- **Küçük ve hızlı.** Her özellik ayrı bir pakettir; ağır parçalar yalnızca kullanılınca yüklenir.
- **Erişilebilir.** WCAG 2.2 AA, tam klavye kontrolü ve ekran okuyucu duyuruları; Türkçe ve İngilizce.
- **Yazı kaybolmaz.** Sekme kapansa ya da tarayıcı çökse bile taslak saklı kalır.

## Özellikler

- **Yazma** — başlıklar, listeler, yapılacaklar listesi, alıntılar, kod blokları, yazı rengi, vurgu, hizalama, bağlantılar, alt ve üst simge, özel karakterler, `/` blok menüsü ve seçim balonu.
- **Office'ten yapıştırma** — Word, Google Docs ve LibreOffice'ten yapıştırılan içerik temiz gelir; sahte madde işaretleri gerçek iç içe listelere dönüşür.
- **Dosyalar** — `.docx`, `.md`, `.html` ve `.txt` açar; Word, Markdown ya da HTML olarak kaydeder ve yazdırır.
- **Görsel ve video** — adresi denetlenen, kendi sunucunuza yüklenen görseller, alt yazı ve alternatif metin hatırlatması; oynat'a basılana kadar hiçbir şey yüklemeyen YouTube, Vimeo ve Spotify oynatıcıları.
- **Tablolar** — birleştirilmiş hücreler, başlık satırları, sütun genişlikleri ve hücre renkleri; Word dosyalarında da korunur.
- **Bul ve değiştir** — Türkçe büyük harfleri doğru eşleştirir: “İSTANBUL” “istanbul”u bulur.
- **İnceleme** — değişiklik izleme, yorumlar ve canlı işbirliği.
- **npm ekleri** — LaTeX formülleri, dipnotlar, `@` ile bahsetme, emoji, şablonlar ve kendi sunucunuzu çağıran yapay zekâ yardımcısı.
- **Denetimler** — okunabilirlik puanı, kelime sayısı ve karakter sınırı, ana hat ve eksik alternatif metin, atlanan başlık düzeyi ve düşük kontrast için erişilebilirlik denetimi.
- **Kendi saklama biçiminiz** — HTML ya da editörün JSON'u; sunucu için DOM gerektirmeyen `cleanContent` denetimi.

## Kurulum

### Tek script

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/viveeditor@x.y.z/dist/viveeditor.css" />
<script src="https://cdn.jsdelivr.net/npm/viveeditor@x.y.z/dist/viveeditor.classic.iife.js"></script>

<form method="post">
  <label for="body">Makale</label>
  <textarea id="body" name="body" data-editor required></textarea>
</form>
```

`x.y.z` yerine kullandığınız tam sürümü yazın. Form, textarea'nın adıyla temiz HTML gönderir; yine de [sunucuda her zaman temizleyin](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/).

### npm

```sh
npm install viveeditor @viveeditor/react
```

```tsx
import 'viveeditor/style.css'
import { ViveEditor } from '@viveeditor/react'

;<ViveEditor value={html} onChange={setHtml} locale="tr" label="Makale metni" />
```

Vue (`v-model`), Svelte (`bind:value`), Angular (`ngModel` ve reactive forms) ve `<vive-editor>` form alanı aynı şekilde çalışır. HTML yerine JSON saklamak için bileşene `format="json"` verin. İkisi de [Çerçeveler](https://editor.vivepdf.com/dokumantasyon/cerceveler/) sayfasında.

Adım adım rehberler: [İlk editör](https://editor.vivepdf.com/dokumantasyon/ilk-editor/), [Kurulum](https://editor.vivepdf.com/dokumantasyon/kurulum/), [Görseller ve yükleme](https://editor.vivepdf.com/dokumantasyon/gorseller-ve-yukleme/), [Güvenlik ve CSP](https://editor.vivepdf.com/dokumantasyon/guvenlik-ve-csp/), [Laravel](https://editor.vivepdf.com/dokumantasyon/laravel/), [Sorun giderme](https://editor.vivepdf.com/dokumantasyon/sorun-giderme/), [SSS](https://editor.vivepdf.com/dokumantasyon/sss/).

## Paketler

Bütün npm paketleri tek bir sürüm numarasıyla birlikte yayımlanır; bkz. [Sürüm politikası](https://editor.vivepdf.com/dokumantasyon/surum-politikasi/). Paket açıklamaları npm'de göründüğü için İngilizcedir.

<details>
<summary>Bütün paketler</summary>

| Package                        | Description                                                        |
| ------------------------------ | ------------------------------------------------------------------ |
| `viveeditor`                   | One script that turns textareas into editors, with the toolbar     |
| `@viveeditor/core`             | Editor engine and extension system built on ProseMirror            |
| `@viveeditor/ui`               | Floating toolbar, selection bubble, `/` menu and panels            |
| `@viveeditor/ext-basic`        | Text formatting, links, headings, quotes, rules, line breaks       |
| `@viveeditor/ext-list`         | Bullet and ordered lists                                           |
| `@viveeditor/ext-format`       | Text alignment, text colour and highlight                          |
| `@viveeditor/ext-task-list`    | Checklists                                                         |
| `@viveeditor/ext-code-block`   | Code blocks with a language picker and optional syntax colouring   |
| `@viveeditor/ext-table`        | Tables with merged cells and column widths                         |
| `@viveeditor/ext-search`       | Find and replace that handles Turkish capitals                     |
| `@viveeditor/ext-image`        | Images with checked addresses, safe uploads and alt-text reminders |
| `@viveeditor/ext-embed`        | YouTube, Vimeo and Spotify players rebuilt from checked links      |
| `@viveeditor/ext-office-paste` | Clean paste from Word, Google Docs and LibreOffice with real lists |
| `@viveeditor/ext-mention`      | `@` mentions with checked ids                                      |
| `@viveeditor/ext-math`         | LaTeX formulas drawn by your own KaTeX                             |
| `@viveeditor/ext-footnote`     | Footnotes edited in place, numbered on published pages             |
| `@viveeditor/emoji-data`       | Compact emoji list for the emoji menu                              |
| `@viveeditor/markdown`         | Markdown import and export, and Markdown-aware paste               |
| `@viveeditor/docx`             | Word (`.docx`) import and export with limits for untrusted files   |
| `@viveeditor/react`            | React component and `useViveEditor` hook                           |
| `@viveeditor/vue`              | Vue component with `v-model` and `useViveEditor` composable        |
| `@viveeditor/svelte`           | Svelte component with `bind:value` and a `use:viveEditor` action   |
| `@viveeditor/angular`          | Angular component for `ngModel` and reactive forms                 |
| `@viveeditor/element`          | `<vive-editor>` form field for any page                            |
| `@viveeditor/sanitize`         | Server-side HTML cleaning for Node that matches the editor output  |
| `viveeditor/sanitizer` (PHP)   | The same sanitizer for PHP 8.4+, without dependencies              |
| `viveeditor/laravel` (PHP)     | Blade component, local editor files and `@viveHtml` for Laravel    |

</details>

## Geliştirme

Gerekenler: Node.js 22.12+ ve pnpm 10.

```sh
pnpm install
pnpm dev        # http://localhost:5173 adresinde deneme sayfası
pnpm verify     # lint, tip denetimi, birim testleri, derleme, boyut bütçesi, e2e
```

PHP paketleri, özetiyle sabitlenmiş imajlarla Docker'da çalışır:

```sh
scripts/php.sh sanitizer install && scripts/php.sh sanitizer test
node scripts/build-laravel.mjs   # derlenen editör dosyalarını Laravel paketine kopyalar
scripts/php.sh laravel install && scripts/php.sh laravel test
```

Her paketin genel API'si `api/` klasöründe kayıtlıdır (`pnpm api:check`, `pnpm api:update`); oradaki bir değişiklik incelemede görünür.

## Web sitesi

https://editor.vivepdf.com adresindeki site `apps/site` içindedir (Astro; İngilizce ana sayfa `/`, Türkçe ana sayfa `/tr/`, dokümantasyon `/en/docs/` ve `/dokumantasyon/` altında) ve bu depodan derlenen canlı bir editör çalıştırır. `pnpm --filter @viveeditor/site dev` yerelde açar. `scripts/deploy-site.sh` siteyi GitHub Pages için `gh-pages` dalına derler; yayımlamak için `--push` ekleyin.

## Katkı ve destek

Hata bildirimleri ve öneriler [Issues](https://github.com/mtvrkan/viveeditor/issues) sayfasına. Çekme istekleri memnuniyetle karşılanır, bkz. [CONTRIBUTING.md](CONTRIBUTING.md). Güvenlik sorunları için lütfen herkese açık bir issue açmak yerine [SECURITY.md](SECURITY.md)'deki yolu izleyin.

## Lisans

MIT — bkz. [LICENSE](LICENSE). viveEditor, [vivePDF](https://vivepdf.com) ailesinin bir parçasıdır.
