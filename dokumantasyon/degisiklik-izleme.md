# Değişiklik izleme

> Yazarlar metni değiştirmek yerine öneride bulunur, her öneri tek tek kabul edilir ya da reddedilir; öneriler kaydederken ve Word dosyalarında korunur.

URL: https://editor.vivepdf.com/dokumantasyon/degisiklik-izleme/
Son güncelleme: 2026-11-26

Öneri modunda yazmak metni değiştirmez. Yeni metin ekleme olarak gösterilir, silinen metin üstü çizili olarak görünür kalır; biri kabul edene ya da reddedene kadar böyle durur. Her öneri yazarını ve zamanını taşır.

Değişiklik izleme tek betikli sürümün parçasıdır. npm ile uzantıyı ve inceleme panelini kendiniz eklersiniz.

## Öneri modunu kullanma

- Araç çubuğundaki **Öneri modu** düğmesi modu açar ve kapatır. Düğme açık olduğunu gösterir.
- Her zamanki gibi yazın, silin ya da `Enter`'a basın. Eklemelerin altı yazarın rengiyle çizilir, silmelerin üstü çizilir. Eklenen ya da kaldırılan paragraf bölmesi ¶ işaretiyle görünür.
- Kendi önerdiğiniz metni silmek onu gerçekten kaldırır; böylece kendi yazım hatalarınızı düzeltebilirsiniz.
- Öneri modunda biçimlendirme, listeye çevirme, tablo, görsel ve Markdown kısayolları kapalıdır. Birini denediğinizde kısa bir mesaj çıkar.
- İnceleme panelinin **Öneriler** sekmesi her öneriyi yazarı ve zamanıyla listeler. Birini ya da hepsini birden kabul edin veya reddedin. Her biri tek geri alma adımıdır.
- İmleci bir önerinin içine koymak paneldeki kartını vurgular.

## Tek betikli kurulum

Textarea'ya yazan kişiyle birlikte `data-suggest` ekleyin:

```html
<textarea name="body" data-editor data-suggest
  data-user-id="42" data-user-name="Ayşe Yılmaz">…</textarea>
```

- `data-suggest` (ya da `data-suggest="on"`) editörü öneri modunda açar. Yazar modu yine kapatabilir.
- `data-suggest="locked"` öneri modunu açık tutar, kabul ve reddet düğmelerini gizler. Yalnızca öneri yapabilecek kişiler için kullanın. `on` ve `off` dışındaki her değer (yazım hatası dahil) de kilitler; böylece bir hata kimseye kabul ve reddet yetkisi vermez.
- İki kullanıcı özniteliği birden yoksa kimse öneri yapamaz. Kullanıcısı olmayan kilitli bir editör hiçbir metin değişikliğini kabul etmez.
- Kaydedilmiş HTML'deki öneriler `data-suggest` olsa da olmasa da yüklenir ve gösterilir.

## npm ile

1. Paketleri kurun: `npm install @viveeditor/ext-track-changes @viveeditor/ui @viveeditor/core`.
2. `TrackChanges`'ı uzantılara ekleyin ve stil dosyasını içe aktarın.
3. `commentsPanel()`'i `createUI`'nin `plugins` listesine ekleyin. Uzantı varsa öneriler sekmesini gösterir.

```ts
import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { TrackChanges } from '@viveeditor/ext-track-changes'
import { createUI } from '@viveeditor/ui'
import { commentsPanel } from '@viveeditor/ui/review'
import '@viveeditor/ext-track-changes/style.css'

const user = { id: '42', name: 'Ayşe Yılmaz' }
const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [...basicExtensions, TrackChanges.configure({ user, suggesting: true })],
  content: savedHtml,
})

createUI(editor, { plugins: [commentsPanel({ user })] })
```

- Seçenekler: `user`, `suggesting` (öneri modunda başla), `locked` (öneri modu açık kalır, kabul ve reddet geri çevrilir) ve `types` (paragraf bölmesi önerisi taşıyabilen bloklar, varsayılan olarak paragraflar ve başlıklar).
- Komutlar: `setSuggesting(on)`, `toggleSuggesting()`, `setChangeAuthor(user)`, `acceptChange(id)`, `rejectChange(id)`, `acceptAllChanges()`, `rejectAllChanges()`, `commitSuggestions()` (giriş yöntemiyle hâlâ yazılan metni hemen işaretler; textarea kurulumu form gönderilmeden önce bunu çağırır).
- Sorgular: `isSuggesting()`, `changes()` (her öneri türü, yazarı, zamanı ve metniyle), `changesAt()` (imlecin altındakiler), `suggestionRefusals()`.

## Ne saklanır

Öneriler HTML'in parçasıdır:

```html
<p>Lansman <del data-vive-change="k3Jd…" data-author="42" data-name="Ayşe Yılmaz"
  data-time="2026-11-26T09:00:00.000Z">pazartesi</del><ins data-vive-change="k3Jd…"
  data-author="42" data-name="Ayşe Yılmaz" data-time="2026-11-26T09:00:00.000Z">salı</ins>.</p>
<p data-vive-break="insert" data-vive-change="p8Qa…" data-author="42"
  data-name="Ayşe Yılmaz" data-time="2026-11-26T09:01:00.000Z">Yeni bir paragraf.</p>
```

- `data-author` kullanıcı kimliği, `data-name` panelde görünen addır. Kimlikler 1–64 harf, rakam, `-` ya da `_`; yazar kimlikleri en çok 128, adlar en çok 100 karakterdir. Bu kurallara uymayan öneriler HTML yüklenirken atılır.
- Bir paragraftaki `data-vive-break`, ondan önceki bölmenin eklenmesinin (`insert`) ya da kaldırılmasının (`delete`) önerildiği anlamına gelir.
- `data-vive-change` taşımayan düz bir `<del>` sıradan üstü çizili metindir.
- Öneri içeren metni kopyalayıp başka yere yapıştırmak metni önerisiz yapıştırır. Markdown olarak kaydetmek yalnızca onaylanmış metni yazar.

## Sunucuda

- [Sunucu temizleyicisi](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) varsayılan olarak yalnızca onaylanmış metni gösterir (`suggestions: 'reject'`). Yeniden düzenlenecek HTML'i temizlerken `'keep'`, metni bütün öneriler kabul edilmiş gibi önizlemek için `'accept'` kullanın.
- Laravel'de `ViveHtml` cast'ı önerileri tutar, `@viveHtml` onaylanmış metni gösterir. Editör bileşeni `suggest` özelliğini alır. Bkz. [Laravel](https://editor.vivepdf.com/dokumantasyon/laravel/).

> **Önerileri kim kabul edebilir**
>
> Kilitli mod kabul ve reddet düğmelerini yalnızca tarayıcıda gizler. Belgeyi kaydedebilen herkes, önerileri kabul edilmiş, silinmiş ya da başka adlarla yazılmış herhangi bir HTML gönderebilir. Belgeyi kimin kaydedebileceğine sunucunuzda karar verin; yazarlık önemliyse sürüm geçmişi tutun.

- `data-author` için uygulamanızın dışında anlam taşımayan bir kimlik kullanın, asla e-posta adresi kullanmayın: belgeyi açabilen herkes onu görür.

## Word dosyaları

Dosya menüsüyle:

- **Word olarak kaydet**, önerileri yazarları ve zamanlarıyla birlikte Word'ün izlenen değişiklikleri olarak yazar.
- İzlenen değişiklikler içeren bir Word dosyasını **Aç**tığınızda, editörde değişiklik izleme varsa değişiklikler öneri olarak gelir; yoksa kabul edilir. Word'den gelen yazarlar sitenizdeki kişilerle karışmasın diye işaretlenir.

npm ile `importDocx(file, { trackedChanges: 'keep' })` değişiklikleri tutar, varsayılan `'accept'` onları kabul eder.

## İlgili sayfalar

- [Yorumlar](https://editor.vivepdf.com/dokumantasyon/yorumlar/)
- [Sunucuda temizleme](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/)
- [Laravel](https://editor.vivepdf.com/dokumantasyon/laravel/)
- [Gerçek zamanlı işbirliği](https://editor.vivepdf.com/dokumantasyon/isbirligi/)

## Okurlar yayındaki sayfada bekleyen önerileri görür mü?

Hayır. Sunucu temizleyicisi varsayılan olarak yalnızca onaylanmış metni gösterir; biri kabul edene kadar önerilen eklemeler görünmez, önerilen silmeler düz metin olarak kalır.

## Kalın ya da liste gibi biçim değişiklikleri önerebilir miyim?

Bu sürümde hayır. Öneri modu yazılan metni, silinen metni ve paragraf bölmelerini izler. Mod açıkken biçim ve yapı değişiklikleri kapalıdır ve editör bunu söyler.

## Bir gözden geçiren kendi önerisini kabul edebilir mi?

Kilitli olmayan herkes her öneriyi kabul edip reddedebilir. Yalnızca öneri yapabilecek kişiler için kilitli modu kullanın ve belgeyi kimin kaydedebileceğini sunucunuzda denetleyin.
