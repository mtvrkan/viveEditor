# Sunucuda temizleme

> Gönderilen HTML'i Node için @viveeditor/sanitize, PHP 8.4+ için viveeditor/sanitizer ile kaydederken ve gösterirken temizleyin.

URL: https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/
Son güncelleme: 2026-11-26

Editör yalnızca bilinen bir HTML kümesi üretir, ama herkes sunucunuza istediği HTML'i gönderebilir. Bu yüzden içeriği saklamadan ya da göstermeden önce sunucuda temizleyin. Node için `@viveeditor/sanitize` ve PHP 8.4+ için `viveeditor/sanitizer`, editörün ürettiğini olduğu gibi tutar ve geri kalan her şeyi atar. İkisi tek bir izin listesini ve tek bir test derlemini paylaşır, aynı çıktıyı verir.

## Kurulum

Node.js 22.12 ya da daha yeni sürüm için:

```sh
npm install @viveeditor/sanitize
```

Paket bir ES modülüdür. `import` ile ya da CommonJS kodunda `require('@viveeditor/sanitize')` ile yükleyin.

PHP 8.4 ya da daha yeni sürüm için; `dom` ve `mbstring` eklentileri dışında bağımlılığı yoktur:

```sh
composer require viveeditor/sanitizer
```

Laravel kullanıyorsanız PHP temizleyicisini de getiren [viveeditor/laravel](https://editor.vivepdf.com/dokumantasyon/laravel/) paketini kullanın.

## HTML'i temizleme

```ts
import { sanitizeHtml } from '@viveeditor/sanitize'

const clean = sanitizeHtml(request.body.html, { embeds: true })
```

```php
use Viveeditor\Sanitizer\Sanitizer;

$clean = Sanitizer::sanitize($html, ['embeds' => true]);
```

Her öğe ve öznitelik tam bir HTML5 ayrıştırıcısıyla (Node'da `parse5`, PHP'de `Dom\HTMLDocument`) yeniden kurulur; böylece çıktı her tarayıcıda aynı okunur. İki kez temizlemek aynı sonucu verir.

## Seçenekler

| Seçenek | Varsayılan | Etkisi |
| --- | --- | --- |
| `embeds` | `false` | Video ve ses yerleştirmelerini tutar. Oynatıcılar kopyalanmaz, sağlayıcı ve kimlikten yeniden kurulur. |
| `allowBase64` | `false` | `data:` adresi olarak saklanan görsellere (PNG, JPEG, GIF, WebP, AVIF) izin verir. |
| `allowRelativeImages` | `false` | Göreli görsel adreslerine izin verir. |
| `fontFamilies` | 8 yaygın aile | `span` üzerinde kalabilecek yazı tipi ailelerinin listesini değiştirir. Her girdi düz adlardan oluşan, virgülle ayrılmış bir aile listesidir: `Inter, sans-serif` ya da `'Fira Code', monospace` gibi. Başka bir şey içeren girdi, temizleyici başlarken hata fırlatır. Varsayılan liste: `serif`, `sans-serif`, `monospace`, `Arial, Helvetica, sans-serif`, `Georgia, serif`, `'Times New Roman', Times, serif`, `'Courier New', Courier, monospace` ve `Verdana, Geneva, sans-serif`. Editöre verdiğiniz listenin aynısını verin. |
| `comments` | `'strip'` | `'keep'`, yeniden düzenlenecek HTML için yorum işaretlerini (geçerli bir `data-vive-comment` kimliği taşıyan `span`) tutar. Yayınlarken varsayılanı kullanın. Bkz. [Yorumlar](https://editor.vivepdf.com/dokumantasyon/yorumlar/). |
| `suggestions` | `'reject'` | Bekleyen [önerilere](https://editor.vivepdf.com/dokumantasyon/degisiklik-izleme/) ne olacağı. `'reject'` yalnızca onaylanmış metni gösterir: önerilen eklemeler kaldırılır, önerilen silmeler düz metin olarak kalır. `'accept'` metni bütün öneriler kabul edilmiş gibi gösterir. `'keep'` yeniden düzenlenecek HTML için geçerli önerileri tutar. |
| `maxBytes` | 2 MB | Bundan büyük HTML `TOO_LARGE` hatası fırlatır. |
| `maxTags` | 100 000 | Bundan fazla açılış etiketi olan HTML `TOO_COMPLEX` hatası fırlatır. 2 MB'lık olağan içerikte yaklaşık 20 000 ile 40 000 etiket bulunur. |

`allowRelativeImages`'ı yalnızca gerçekten gerekiyorsa açın: göreli bir görsel adresi, her okurun tarayıcısının kendi sitenize bir GET isteği göndermesine yol açar; bir yazar bunu bir şeyi değiştiren bir adrese yöneltebilir.

## Hatalar

Temizleyici HTML'i hiçbir zaman yarıda kesmez. Girdiyi temizleyemediğinde hata fırlatır:

| Kod | Ne zaman |
| --- | --- |
| `TOO_LARGE` | HTML, `maxBytes` değerinden büyük. |
| `TOO_COMPLEX` | Yapı, ayrıştırıcıyı yavaşlatacak ya da çok bellek harcatacak türden: `maxTags` değerinden fazla açılış etiketi, bir etikette 64'ten fazla öznitelik, 512 düzeyden derin iç içe geçme, girdideki etiket sayısından çok daha fazla öğe ya da bir `<template>` etiketi. Editör böyle HTML yazmaz. |

Node'da hata, `code` alanı taşıyan bir `SanitizeError`'dır:

```ts
import { SanitizeError, sanitizeHtml } from '@viveeditor/sanitize'

export function cleanArticle(html: string): string | null {
  try {
    return sanitizeHtml(html)
  } catch (error) {
    if (error instanceof SanitizeError) return null
    throw error
  }
}
```

PHP'de ise `reason` değeri `SanitizeException::TOO_LARGE` ya da `SanitizeException::TOO_COMPLEX` olan bir `SanitizeException`'dır:

```php
use Viveeditor\Sanitizer\SanitizeException;
use Viveeditor\Sanitizer\Sanitizer;

try {
    $clean = Sanitizer::sanitize($html);
} catch (SanitizeException $error) {
    $clean = null;
    $reason = $error->reason;
}
```

## Neler korunur

- **Bağlantılar** `http`, `https`, `mailto`, `tel` ve göreli adresleri tutar ve her zaman `rel="noopener noreferrer nofollow"` alır.
- **Görseller** `https` adresi ister. `allowBase64` ve `allowRelativeImages` bunu genişletir. `width` ve `height` editörün sakladığı en büyük boyut olan 10 000'e kadar geçer; böylece fotoğraf doğal boyutunu korur.
- **Yerleştirmeler** `embeds: true` verilmedikçe kaldırılır.
- **Şekiller** `figure` ve `figcaption` olarak kalır; `data-align` yalnızca `left`, `center` ya da `right` ise korunur.
- **Tablolar** `data-width="full"`, `data-align="center"`, `data-border` (`rows` ya da `none`) ve `data-striped="true"` özelliklerini tutar. Tam genişlikteki tablonun sabit genişliği atılır. Tablo ve sütun genişlikleri 99 999 px'e kadar geçer, çünkü 100 sütunlu bir tablo haklı olarak geniştir. Kaydedilen içeriği, editörün kendi `style.css` dosyasındaki gibi görsellerde `max-width: 100%` ve tabloların çevresinde `overflow-x: auto` olan bir kapta gösterin; böylece büyük bir boyut sayfanızı germek yerine kaydırılır.
- **Numaralı listeler** `start` ile `a`, `A`, `i` ya da `I` değerli `type` özelliğini tutar.
- **`style`** yalnızca metin hizalamasını, paragraf girintisini (paragraf ve başlıklarda 2 em adımlarla en çok 16 em), satır aralığını (paragraf ve başlıklarda 1, 1.15, 1.5 ya da 2), `span` üzerindeki yazı boyutunu (editörün adımları ya da yarım punto hassasiyetle 6–96 pt), `fontFamilies` listesindeki yazı tiplerini, metin ve vurgu rengini, tablo genişliğiyle kenarlık rengini, `tr` üzerindeki satır yüksekliğini (piksel olarak `height`, en çok 2000), listenin madde biçimini (dolu daire, boş daire ya da kare) ve tablo hücrelerinin arka plan rengiyle yatay ve dikey hizasını (orta ya da alt) tutar. Başka bir yazı boyutunun içindeki yazı boyutu ve üst ya da alt simgenin içindeki üst ya da alt simge atılır; böylece iç içe yazarak metin büyütülemez ya da gizlenemez.
- **`id`, `name`, `form` ve olay işleyicileri** hiçbir zaman geçmez.
- **Betikler, stiller, çerçeveler, SVG ve benzeri öğeler** içerikleriyle birlikte kaldırılır.
- **Bahsetmeler, formüller ve dipnotlar** tam olarak editörün yazdığı biçimde tutulur. Kimliği ya da formülü denetimden geçmeyen, veya bir bağlantının ya da dipnotun içine konmuş bahsetme ve formüller düz metne indirilir. Dipnotlar yalnızca kalın, italik ve bağlantı tutar. Bir bağlantının içine konmuş dipnot düz metne indirilir.

## PHP bellek notu

PHP'de ayrıştırıcı içeriden durdurulamaz; bu yüzden PHP temizleyicisi yapıyı ayrıştırmadan önce denetler. Kısa kapatılmamış biçim etiketi dizileri ya da çok derin iç içe geçme gibi kötü niyetli girdiler, belge hiç kurulmadan bir saniyenin çok altında `TOO_COMPLEX` ile reddedilir.

Denetimden geçen girdiyi `maxBytes` ve `maxTags` sınırlar. Ölçümlerimizde 100 000 öğeli bir belge yaklaşık 70 MB kullandı; hiç öğe oluşturmayan 2 MB'lık bozuk işaretleme ise ayrıştırıcı karşılaştığı her hatayı kaydettiği için 130 MB'a kadar çıktı. Temizleme yapan uç noktalara 256 MB `memory_limit` verin ya da `maxBytes` ve `maxTags` değerlerini düşürün: sınırları yarıya indirmek gereken belleği de yaklaşık yarıya indirir.

Eski sistemlerin bazen yazdığı, biçim etiketleri yanlış iç içe geçmiş çok uzun HTML, PHP'de Node'dakinden daha erken reddedilebilir; çünkü PHP kararı ayrıştırmadan önce vermek zorundadır. Editör böyle HTML yazmaz.

## Ne zaman temizlenmeli

1. **Kaydederken.** Gönderilen HTML'i saklamadan önce temizleyin.
2. **Gösterirken.** Saklanan HTML'i de bir temizleme yardımcısıyla gösterin (Laravel'de `@viveHtml`). Böylece temizlemeyi eklemeden önce ya da formlarınızın dışında yazılmış kayıtlar da güvende kalır.

> **Ham HTML basmayın**
>
> Saklanan HTML'i, kaydederken bir kez temizlenmiş olsa bile, temizlemeden ve kaçışsız olarak sayfaya basmayın.

## İlgili sayfalar

- [Laravel](https://editor.vivepdf.com/dokumantasyon/laravel/)
- [Güvenlik ve CSP](https://editor.vivepdf.com/dokumantasyon/guvenlik-ve-csp/)
- [Görseller ve yükleme](https://editor.vivepdf.com/dokumantasyon/gorseller-ve-yukleme/)
- [Video](https://editor.vivepdf.com/dokumantasyon/video/)

## Editör zaten temiz HTML üretiyor; sunucuda neden yeniden temizlemeliyim?

Çünkü herkes editörü kullanmadan sunucunuza istediği HTML'i gönderebilir. Tarayıcı bir güvenlik sınırı değildir.

## Node ve PHP temizleyicileri aynı sonucu verir mi?

Evet. Aynı izin listesini ve aynı test setini paylaşırlar, aynı çıktıyı verirler.

## HTML çok büyük olursa ne olur?

Temizleyici HTML'i kesmek yerine TOO_LARGE hatası fırlatır. Varsayılan sınır 2 MB'tır.
