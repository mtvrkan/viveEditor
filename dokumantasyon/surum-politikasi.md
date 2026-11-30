# Sürüm politikası

> viveEditor paketlerini nasıl sürümler, 1.0'dan itibaren hangi değişiklik uyumu bozar, kullanımdan kaldırma nasıl işler ve 0.x'ten nasıl geçilir.

URL: https://editor.vivepdf.com/dokumantasyon/surum-politikasi/
Son güncelleme: 2026-11-21

viveEditor, alışılmış 0.x kuralıyla anlamsal sürümlemeyi izler ve tüm npm paketleri tek bir sürüm numarasını paylaşır. Bu sayfa sürümler arasında nelerin değişebileceğini, nelerin hiç bozulmayacağını ve bir sürümü nasıl güvenle sabitleyeceğinizi anlatıyor.

## 0.x kuralı

viveEditor şu anda ilk kararlı sürümünden önceki 0.x aşamasında.

- Uyumu bozan bir değişiklik, 0.1'den 0.2'ye geçiş gibi bir ara sürümde gelebilir ve o sürümün notlarında anlatılır.
- 0.1.0'dan 0.1.1'e geçiş gibi yama sürümleri hiçbir şeyi bozmaz.

Yeni bir ara sürüme geçmeden önce sürüm notlarını okuyun. Her sürüm etiketlenir ve bir [GitHub sürümü](https://github.com/mtvrkan/viveeditor/releases) olarak yayımlanır.

## 1.0'dan itibaren

1.0.0 ile alışılmış anlamsal sürümleme kuralları geçerli olur:

- **Ana sürüm** (1.x'ten 2.0'a): uyumu bozan değişikliklerin geldiği tek yer. Sürüm notları her değişikliği ve ne yapmanız gerektiğini listeler.
- **Ara sürüm** (1.1'den 1.2'ye): yeni özellikler ve yeni seçenekler. Daha önceki bir 1.x için yazılmış kod çalışmaya devam eder.
- **Yama sürümü** (1.1.0'dan 1.1.1'e): yalnızca hata ve güvenlik düzeltmeleri.

### Hangi değişiklik uyumu bozar

Aşağıdakiler genel arayüzdür; bunları mevcut kodu bozacak şekilde yalnızca bir ana sürüm değiştirir:

- `api/` raporundaki her şey: dışa açılan fonksiyonlar, sınıflar, türler, eklenti seçenekleri, komut ve sorgu adları ve bunların parametreleri.
- Kayıtlı içeriğin okunması: 0.x dahil önceki herhangi bir sürümle kaydedilen HTML ve JSON aynı belge olarak açılır.
- Editörün zaten var olan içerik için yazdığı HTML: etiketler, öznitelikler ve `data-*` öznitelikleri. Yeni bir özellik yeni işaretleme ekleyebilir.
- `dist/` içindeki CDN dosya adları ve tek betikli sürümün `data-autosave`, `data-required-message` gibi `data-*` öznitelikleri.
- `--ve-accent` gibi belgelenmiş CSS değişkenleri ve kayıtlı içerikteki `vive-*` sınıfları.

Aşağıdakiler bir ara sürümde değişebilir:

- Araç çubuğunun ve panellerin görünümü, araçların sırası, arayüzün iç `ve-*` sınıf adları ve DOM yapısı.
- Arayüz metinleri ve varsayılan araç listesi. Araç çubuğunda yeni bir araç görünebilir; istemiyorsanız `exclude` seçeneğiyle kaldırın.
- Paket boyutları, yayımlanan bütçelerin içinde kaldıkları sürece.
- Adı karma (hash) ile biten ve yalnızca derlemenin yüklediği parça dosyalarının adları.

### Kullanımdan kaldırma

Bir özellik hiçbir zaman haber verilmeden kaldırılmaz:

1. Bir ara sürüm onu sürüm notlarında ve bu belgelerde kullanımdan kaldırılmış olarak işaretler ve yerine geçeni söyler.
2. Kullanımdan kaldırılan özellik o ana sürümün sonuna kadar, en az da altı ay çalışmaya devam eder.
3. Yalnızca bir sonraki ana sürümde kaldırılır ve o sürüm onu uyumu bozan değişiklikler arasında listeler.

Çalışma sırasında konsola uyarı yazılmaz; böylece bir kullanımdan kaldırma kullanıcılarınızın tarayıcı konsolunda hiç görünmez. Güncellerken sürüm notlarını okuyun.

## Her paket için tek sürüm

`viveeditor` ve tüm `@viveeditor/*` paketleri, yani bütün npm paketleri aynı sürüm numarasıyla birlikte yayımlanır. Editör, eklentileri ve çerçeve bileşeniniz her zaman uyuşsun diye hepsini aynı sürümde kurun.

PHP paketleri `viveeditor/sanitizer` ve `viveeditor/laravel` ise Composer üzerinden ayrı sürümlenir.

## Kayıtlı içerik okunabilir kalır

Herhangi bir 0.x sürümüyle kaydedilen HTML ve JSON, sonraki her 0.x sürümünde okunabilir kalır. Güncelleme yaptığınızda kayıtlı içerik için hiçbir zaman taşıma gerekmez.

Asıl saklama biçimi ProseMirror JSON'udur (`editor.getJSON()`); HTML (`editor.getHTML()`) bir gösterim biçimidir. İkisinden birini saklayabilirsiniz.

1.0'dan itibaren `editor.getJSON()` belgenin en üstüne bir `schemaVersion` numarası yazar. Bu alanı taşımayan JSON, 0.x ile kaydedilmiş içerik sayılır ve eskisi gibi açılır. Editörün bildiğinden daha yeni bir şemayla kaydedilmiş JSON, eksik parçalarla açılmak yerine kodu `SCHEMA_TOO_NEW` olan bir `ViveEditorError` ile reddedilir; `commands.replaceContent` ve `commands.insertContent` bu içerik için `false` döndürür. Daha yeni bir sürümle kaydedilmiş içeriği açmadan önce editörü güncelleyin.

Yazarken editör içeriği en çok `MAX_EDIT_DEPTH` (32) düzey derinlikte tutar: listede, alıntıda ya da tabloda daha derine inecek Tab hiçbir şey yapmaz; `commands.insertContent`, `commands.replaceContent` ve yapıştırma daha derine düşecek blokları bir üst düzeye taşır, metinlerin tamamı aynı sırada kalır. Yine de daha derine inen bir değişiklik uygulanmaz ve `error` dinleyicilerine kodu `TOO_DEEP` olan bir `ViveEditorError` olarak bildirilir. 256 düzeye kadar derin kaydedilmiş içerik `setContent` ile yine açılır ve düzenlenebilir, ama daha derine indirilemez.

Test paketi 0.1.0 ile kaydedilmiş bir belgeyi HTML, JSON ve Markdown olarak saklar ve her sürümün HTML ile JSON'u aynı belge olarak okuduğunu denetler.

## Genel API kayıt altında

Her paketin genel API'si deponun [`api/` klasöründe](https://github.com/mtvrkan/viveeditor/tree/main/api) `.d.ts` dosyaları olarak kayıtlıdır. API bu dosyalar güncellenmeden değişirse derleme başarısız olur; böylece genel API'deki her değişiklik incelemede görünür. İki sürüm arasında neyin değiştiğini görmek için `api/` klasörünü iki sürümün etiketinde karşılaştırın.

## CDN sürümünü sabitleyin

CDN betiğini her zaman tam sürümle yükleyin:

```html
<script src="https://cdn.jsdelivr.net/npm/viveeditor@x.y.z/dist/viveeditor.classic.iife.js"></script>
```

`x.y.z` yerine kullandığınız sürümü tam olarak yazın. Betik ek dosyalarını aynı klasörden yükler ve onları o sürüme gömülü parmak izleriyle denetler; bir ek dosya yalnızca sürümü birebir tutuyorsa kabul edilir. `cdn.jsdelivr.net/npm/viveeditor` gibi kısa bir adres bu dosyaları bulamaz. `viveeditor.css` dosyasını da aynı sürüm klasöründen yükleyin.

## Güvenlik düzeltmeleri

1.0'a kadar yalnızca yayımlanmış en son ara sürüm güvenlik düzeltmesi alır. Tüm paketler aynı sürüm numarasını paylaştığı için düzeltme, her paketin yama sürümü olarak çıkar. Bu düzeltmeleri almanın yolu en son ara sürümde kalmaktır. Bkz. [Güvenlik ve CSP](https://editor.vivepdf.com/dokumantasyon/guvenlik-ve-csp/).

1.0'dan itibaren geçerli ana sürümün en son ara sürümü güvenlik düzeltmesi alır. Yeni bir ana sürüm çıktığında önceki ana sürümün son ara sürümü altı ay daha güvenlik düzeltmesi almaya devam eder.

## 0.x'ten 1.0'a geçiş

Kayıtlı HTML ve JSON'da hiçbir değişiklik gerekmez. Güncellerken şunlara bakın:

1. **Tüm paketleri birlikte**, aynı sürüme güncelleyin: `viveeditor`, tüm `@viveeditor/*` paketleri ve çatı bileşeniniz.
2. **Sunucudaki temizleyiciyi de aynı anda güncelleyin.** 1.0 yazı boyutlarını, üst ve alt simgeyi, paragraf girintisini, görsel alt yazısı ile hizalamasını ve tablo hücresi renklerini ekler. Eski bir `@viveeditor/sanitize` ya da `viveeditor/sanitizer`, içerik kaydedilirken bunları siler.
3. **Araç çubuğunda yeni araçlar var.** Araç çubuğu artık biçimi temizleme, biçim boyacısı, yazı boyutu, üst ve alt simge, girinti, özel karakterler, ana hat, erişilebilirlik denetimi, klavye kısayolları ve tam ekran sunuyor. İstemediklerinizi `exclude` seçeneğiyle kaldırın; bkz. [Araç çubuğu ve kısayollar](https://editor.vivepdf.com/dokumantasyon/arac-cubugu-ve-kisayollar/).
4. **Alt+0 kısayol listesini açar.** Mac'te Option+0 birçok klavye düzeninde `º` yazdığı için orada Control+Option+0 kullanılır. Listeyi kaldırmak için `exclude` listesine `'shortcuts'` ekleyin.
5. **JSON artık `schemaVersion` taşır.** `editor.getJSON()` belgenin en üstüne `schemaVersion: 1` yazar. Kayıtlı JSON'u kendi katı şemanızla doğruluyorsanız bu alana izin verin.
6. **Markdown'daki video bağlantıları eksiksiz.** Markdown dışa aktarımı artık Vimeo gizli bağlantı parçasını ve YouTube ya da Vimeo başlangıç süresini korur, örneğin `https://vimeo.com/76979871/abcdef12`. Önceki dışa aktarımlar yalnızca videonun kendisini gösteriyordu.
7. **CDN kullanıcıları**: yeni sürümün betiğini ve `viveeditor.css` dosyasını aynı tam sürüm klasöründen yükleyin. Dosyaları kendiniz barındırıyorsanız ek dosyalar dahil `dist/` içindeki her dosyayı kopyalayın.
8. **`MountDestroyedError`** artık kodu `DESTROYED` olan bir `ViveEditorError`. `instanceof MountDestroyedError` çalışmaya devam eder.
9. **JSON'daki güvensiz öznitelik değerleri yüklenirken onarılır.** HTML çıktısının atacağı bir değer artık belgede kalmaz; örneğin bir `javascript:` bağlantısı ya da fazladan CSS taşıyan bir renk. Değer temizlenir, varsayılanına döner ya da bağlantı veya bahsetme düşer, metni kalır. Yalnızca temizlenmesi gereken değerler, örneğin `http` ile başlayan bir görsel adresi ya da boşluklu bir bağlantı, `getJSON()` içinden temiz halleriyle döner. Markdown dışa aktarımı artık metindeki `<` işaretini `\<` olarak yazar. 1.0'dan önce böyle bir bağlantı HTML'de yazılmasa da `getJSON()` içinde kalıyordu, bazı geçersiz değerler de yüklemeyi bozuyordu. Böyle bir değer yazan komut ya da betik artık `RangeError` fırlatır.
