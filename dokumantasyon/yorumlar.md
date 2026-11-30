# Yorumlar

> Seçili metne yorum ekleyin, yanıtlayın ve konuşmayı çözüldü olarak işaretleyin; yorumlar Word'e kaydederken korunur, verisi HTML'in yanında saklanır.

URL: https://editor.vivepdf.com/dokumantasyon/yorumlar/
Son güncelleme: 2026-11-29

Yazarlar bir metni seçer, yorum ekler ve metnin yanındaki panelde konuşur. Diğer kişiler yanıt verir; iş bitince konuşma çözüldü olarak işaretlenir. Telefonda panel ekranın altından açılan bir sayfa olarak gelir.

Yorumlar tek betikli kurulumun içindedir. npm ile eklentiyi ve paneli kendiniz eklersiniz.

## Yorumları kullanma

- Metni seçin ve seçimin üstündeki yorum düğmesine basın ya da `Ctrl+Alt+M` (Mac'te `⌘+⌥+M`) tuşlarına basın.
- Araç çubuğundaki yorumlar aracı paneli açar. Üstündeki sayı açık konuşmaları sayar.
- Panelde yanıt verebilir, kendi yorumlarınızı düzenleyip silebilir, bir konuşmayı çözebilir ve yeniden açabilirsiniz.
- İmleci yorumlu metne koymak o konuşmayı öne çıkarır.
- Yorumlar birbirinin üstüne binebilir ve birden çok paragrafa yayılabilir.
- Salt okunur editörde araç çubuğunda yalnızca yorumlar aracı kalır; okurlar paneli açıp konuşmaları okuyabilir.

## Tek betikli kurulum

Yorum verisi için gizli bir alan ekleyin ve metin kutusunu `data-threads` ile bu alana bağlayın. `data-user-id` ve `data-user-name` yazan kişiyi tanıtır:

```html
<form method="post">
  <textarea name="body" data-editor data-threads="body-threads"
    data-user-id="42" data-user-name="Ayşe Yılmaz">…</textarea>
  <input type="hidden" name="threads" id="body-threads" value="[]">
</form>
```

- Panel ilk gerektiğinde `viveeditor.review.iife.js` dosyasından yüklenir. Diğer ek dosyalar gibi bir `sha384` parmak iziyle denetlenir.
- Her değişiklik gizli alana JSON olarak yazılır; form HTML'i ve yorumları birlikte gönderir.
- İki kullanıcı özniteliği birden yoksa panel salt okunurdur.
- Alanda bozuk JSON varsa editör yorumsuz başlar. Formu sıfırlamak, sayfa açıldığındaki yorumları geri getirir.
- Ek dosya yüklenemezse editör panelsiz çalışmaya devam eder.

## npm ile

1. Paketleri kurun: `npm install @viveeditor/ext-comments @viveeditor/ui @viveeditor/core`.
2. `Comments` eklentisini editörün eklentilerine ekleyin ve stil dosyasını içe aktarın.
3. Bir yorum deposu oluşturun ve `createUI` içindeki `plugins` listesine `commentsPanel()` ekleyin.

```ts
import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { Comments } from '@viveeditor/ext-comments'
import { createThreadStore } from '@viveeditor/ext-comments/threads'
import { createUI } from '@viveeditor/ui'
import { commentsPanel } from '@viveeditor/ui/review'
import '@viveeditor/ext-comments/style.css'

const threads = createThreadStore(savedThreads)
const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [...basicExtensions, Comments],
  content: savedHtml,
})

createUI(editor, {
  plugins: [commentsPanel({ threads, user: { id: '42', name: 'Ayşe Yılmaz' } })],
})

threads.subscribe(() => save({ html: editor.getHTML(), threads: threads.toJSON() }))
```

- `user` oturum açan kişinin değişebildiği uygulamalar için bir fonksiyon da olabilir. `null` paneli salt okunur yapar.
- `threads.load(value)` bütün konuşmaları değiştirir; örneğin başka bir belge açıldığında.
- `threads.apply(action)` konuşmaları kendi kodunuzdan değiştirir ve reddettiği bir işlemde `false` döner.

## Ne saklanır

HTML yorumlanan metni işaretler:

```html
<p><span data-vive-comment="V1StGXR8_Z5jdHi6B-myT">Çıkış tarihi</span> kesinleşti.</p>
```

Konuşmalar HTML'in yanında saklanan bir JSON listesidir:

```json
[{
  "id": "V1StGXR8_Z5jdHi6B-myT",
  "resolved": false,
  "comments": [{
    "id": "q2Hk9…",
    "author": { "id": "42", "name": "Ayşe Yılmaz" },
    "body": "Bu kesin mi?",
    "created": "2026-11-23T10:00:00.000Z"
  }]
}]
```

Yorum metinleri düz metindir ve en çok 5.000 karakter olabilir. Bir belgede en çok 1.000 konuşma, her konuşmada en çok 200 yorum bulunur. Kimlikler 1 ile 64 arasında harf, rakam, `-` ya da `_` karakterinden oluşur. Bu kurallara uymayan veri yüklenirken atılır.

Yorumlu metni kopyalayıp başka yere yapıştırmak yorumu taşımaz. Markdown olarak kaydetmek metni yorumsuz yazar.

## Sunucuda

- [Sunucu temizleyicisi](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) yorum işaretlerini varsayılan olarak kaldırır. Yeniden düzenlenecek HTML'i temizlerken `comments: 'keep'`, yayınlarken varsayılanı kullanın.
- Yorum JSON'unu da temizleyin: Node'da `@viveeditor/ext-comments/threads` içindeki `cleanThreads`, PHP'de `Viveeditor\Sanitizer\Threads::clean()` ya da `Threads::cleanJson()`. İkisi de aynı kuralları uygular. `Threads::cleanJson()` okuyamadığı JSON'da boş liste kaydetmek yerine `SanitizeException` (`INVALID_JSON`) fırlatır; böylece bozuk bir istek saklanan yorumları silemez.
- Laravel'de editör bileşeni yorumları ve kullanıcıyı alır, `ViveThreads` dönüştürücüsü temiz JSON saklar. Bkz. [Laravel](https://editor.vivepdf.com/dokumantasyon/laravel/).

> **Yorumları kim değiştirebilir**
>
> Başkasının yorumunu düzenlemek ve silmek yalnızca panelde, yalnızca tarayıcıda engellenir. Belgeyi kaydedebilen herkes, başka adlar altındaki yorumlar dahil her türlü yorum verisini gönderebilir. Bir belgeyi kimin kaydedebileceğine sunucunuzda karar verin. Yazarlara güvenmeniz gerekiyorsa, kaydederken gelen yorumları `reconcileThreads` (Node) ya da `Threads::reconcile()` (PHP) ile saklananlarla birleştirin.

```ts
import { reconcileThreads } from '@viveeditor/ext-comments/threads'

const threads = reconcileThreads(storedThreads, request.body.threads, {
  user: { id: session.userId, name: session.userName },
  moderator: session.isModerator,
})
```

```php
use Viveeditor\Sanitizer\Threads;

$threads = Threads::reconcile($storedThreads, $request->input('threads', '[]'), [
    'user' => ['id' => $user->id, 'name' => $user->name],
    'moderator' => $user->isModerator(),
]);
```

İkisi de önce iki listeyi temizler ve aynı kuralları uygular:

- Yeni bir yorumun `author` değeri kaydeden kişi, `created` değeri sunucu saati olur; tarayıcının gönderdiği değerler kullanılmaz.
- Var olan bir yorumun saklanan `author` ve `created` değerleri korunur. Değişen metin yalnızca yorumun yazarından ya da bir moderatörden kabul edilir ve `edited` sunucu saati olur; aksi halde saklanan metin kalır.
- Gelen listede olmayan bir yorum yalnızca yazarı ya da bir moderatör kaydettiğinde silinir; aksi halde geri gelir. Kaybolan bir konuşma, başka kişilerin yorumlarını korur.
- Kaydetme izni olan herkes bir konuşmayı çözebilir ya da yeniden açabilir.
- Sonuç gelen listenin sırasını izler, geri gelen konuşmalar sona eklenir. 1.000 konuşma sınırına önce saklanan konuşmalar sayılır.
- `now`, yeni ve düzenlenen yorumlarda kullanılacak zamanı belirler (varsayılan: şu an). Kullanıcı eksik ya da geçersizse hata fırlatılır.

- `author.id` için uygulamanızın dışında anlamı olmayan bir kimlik kullanın, asla e-posta adresi kullanmayın: belgeyi açabilen herkes yorumları alır.
- Konuşmaları belge başına saklayın. Bir konuşma kimliği yalnızca kendi belgesinde benzersizdir.
- PHP temizleyicisi 2 MB'tan büyük yorum JSON'unu reddeder; alan boyutunu doğrulamanızda da sınırlayın.
- Yayındaki HTML'i temizleyicinin varsayılanıyla ya da Laravel'de `@viveHtml` ile gösterin; okurlar hangi metne yorum yapıldığını görmesin.

## Word dosyaları

Dosya menüsü ve yorum paneli birlikte olduğunda:

- **Word olarak kaydet** her konuşmayı yanıtları ve çözüldü durumuyla bir Word yorumu olarak yazar. Metni silinmiş konuşmalar dosyaya girmez.
- Bir Word dosyası **açıldığında** yorumları yazarları, tarihleri, yanıtları ve çözüldü durumuyla panele gelir; sitenizdeki kişilerle karışmasınlar diye yazar adının yanında küçük bir Word rozeti görünür. Paneldeki mevcut konuşmalar yerinde kalır.

Yorum paneli yoksa Word dosyası açılırken yorumları alınmaz. npm ile `exportDocx(editor, { threads })` ve `importDocx` sonucundaki `threads` alanı aynı işi yapar.

## İlgili sayfalar

- [Dosya açma, kaydetme ve yazdırma](https://editor.vivepdf.com/dokumantasyon/dosya-ac-kaydet-yazdir/)
- [Sunucuda temizleme](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/)
- [Laravel](https://editor.vivepdf.com/dokumantasyon/laravel/)
- [Gerçek zamanlı işbirliği](https://editor.vivepdf.com/dokumantasyon/isbirligi/)

## Yorumlar HTML'in içinde mi saklanıyor?

HTML'de yalnızca yorumun ilgili olduğu yer, yorum kimliğini taşıyan bir span olarak saklanır. Yorum metni, yazarlar ve yanıtlar ayrı bir JSON olarak saklanır.

## Bir yazar başkasının yorumunu değiştirebilir mi?

Panel herkesin yalnızca kendi yorumunu düzenlemesine ve silmesine izin verir, ama bu tarayıcıdaki bir kuraldır. Belgeyi kaydedebilen herkes farklı yorum verisi gönderebilir; belgeyi kimin kaydedebileceğine sunucunuzda karar verin ve gönderilenleri `reconcileThreads` ya da `Threads::reconcile()` ile birleştirin.

## Okurlar yayındaki sayfada yorumları görür mü?

Hayır. Sunucu temizleyicisi yorum işaretlerini varsayılan olarak kaldırır, yayındaki sayfa düz metin gösterir.
